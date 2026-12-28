// Run through run-rename-tests.mjs, which supplies a disposable database and upload folder.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { pool, storageJournalPool } from "@workspace/db";
import app from "../src/app";
import { ensureSchema } from "../src/lib/ensure-schema";
import { drainStorageCleanup } from "../src/lib/storage-mutations";

const PASSWORD = "disposable-password";
const folder = path.join(process.env.UPLOAD_STORAGE_DIR!, "videos");
const server = app.listen(0, "127.0.0.1");
let base = "";
const cookies: Record<string, string> = { guest: "" };

async function send(who: string, method: string, route: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(base + route, {
    method,
    headers: { "Content-Type": Buffer.isBuffer(body) ? "application/octet-stream" : "application/json", Cookie: cookies[who]!, ...headers },
    body: body === undefined ? undefined : Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body),
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  let json: any = null;
  try { json = JSON.parse(bytes.toString()); } catch { /* a video */ }
  return { status: response.status, headers: response.headers, bytes, json };
}
const files = async () => (await readdir(folder)).filter((name) => name !== "incoming");
const waiting = () => readdir(path.join(folder, "incoming"));

// Two and a half pieces, starting like an MP4.
const movie = Buffer.concat([Buffer.from("0000001c6674797069736f6d", "hex"), randomBytes(10_000_000)]);
async function upload(who: string, name: string, bytes: Buffer) {
  const { id, pieceBytes } = (await send(who, "POST", "/videos/uploads", { name, size: bytes.length })).json;
  for (let sent = 0; sent < bytes.length;) {
    const result = await send(who, "PUT", `/videos/uploads/${id}?offset=${sent}`, bytes.subarray(sent, sent + pieceBytes));
    assert.equal(result.status, 200, JSON.stringify(result.json));
    sent = result.json.received;
  }
  return send(who, "POST", `/videos/uploads/${id}/finish`);
}

before(async () => {
  await ensureSchema();
  if (!server.listening) await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  for (const username of ["boss", "deputy", "viewer"]) {
    assert.equal((await fetch(`${base}/auth/signup`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password: PASSWORD }) })).status, 200);
    await pool.query("UPDATE users SET is_admin = $2 WHERE username = $1", [username, username !== "viewer"]);
    const response = await fetch(`${base}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password: PASSWORD }) });
    cookies[username] = response.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
  }
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await pool.end();
  await storageJournalPool.end();
});

test("an uploaded video becomes a tape anyone can watch and seek", async () => {
  assert.deepEqual((await send("guest", "GET", "/videos")).json, { canManage: false, videos: [] });
  const added = await upload("boss", "  Summer   1994 ", movie);
  assert.equal(added.status, 201, JSON.stringify(added.json));
  assert.equal(added.json.name, "Summer 1994");
  const list = await send("guest", "GET", "/videos");
  assert.deepEqual(list.json.videos.map((v: any) => Object.keys(v)), [["id", "name", "createdAt"]]);
  assert.equal((await send("boss", "GET", "/videos")).json.canManage, true);

  const route = `/videos/${added.json.id}/file`;
  const whole = await send("guest", "GET", route);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get("content-type"), "video/mp4");
  assert(whole.bytes.equals(movie));
  const middle = await send("guest", "GET", route, undefined, { Range: "bytes=5000000-5000099" });
  assert.equal(middle.status, 206);
  assert(middle.bytes.equals(movie.subarray(5_000_000, 5_000_100)));
  assert.deepEqual(await waiting(), []);

  await drainStorageCleanup();
  assert.equal((await files()).length, 1, "cleanup must keep a tape's file");
});

test("only administrators can change the shelf", async () => {
  const [{ id }] = (await send("guest", "GET", "/videos")).json.videos;
  for (const who of ["guest", "viewer"]) {
    for (const [method, route, body] of [
      ["POST", "/videos/uploads", { name: "x", size: 10 }], ["PUT", "/videos/uploads/x?offset=0", Buffer.from("x")],
      ["POST", "/videos/uploads/x/finish"], ["DELETE", "/videos/uploads/x"], ["PATCH", `/videos/${id}`, { name: "x" }], ["DELETE", `/videos/${id}`],
    ] as const) assert.equal((await send(who, method, route, body)).status, 403, `${who} ${method} ${route}`);
  }
});

test("pieces can be repeated, and belong to whoever started the upload", async () => {
  const { id } = (await send("boss", "POST", "/videos/uploads", { name: "Repeat", size: 20 })).json;
  const piece = movie.subarray(0, 12);
  assert.equal((await send("deputy", "PUT", `/videos/uploads/${id}?offset=0`, piece)).status, 404);
  assert.equal((await send("boss", "PUT", `/videos/uploads/${id}?offset=0`, piece)).json.received, 12);
  assert.equal((await send("boss", "PUT", `/videos/uploads/${id}?offset=0`, piece)).json.received, 12, "a repeated piece is not added twice");
  assert.equal((await send("boss", "PUT", `/videos/uploads/${id}?offset=12`, Buffer.alloc(9))).status, 400, "more than was promised");
  assert.equal((await send("boss", "POST", `/videos/uploads/${id}/finish`)).status, 409, "not complete yet");
  assert.equal((await send("boss", "PUT", `/videos/uploads/${id}?offset=12`, Buffer.alloc(5_000_000))).status, 413);
  assert.equal((await send("boss", "DELETE", `/videos/uploads/${id}`)).status, 200);
  assert.deepEqual(await waiting(), []);
});

test("bad names, sizes and files are refused", async () => {
  for (const [body, status] of [
    [{ name: " ", size: 10 }, 400], [{ name: "x".repeat(61), size: 10 }, 400], [{ name: "x", size: 0 }, 400], [{ name: "x", size: "10" }, 400],
    [{ size: 10 }, 400], [{ name: "x", size: 8_000_000_001 }, 413],
  ] as const) assert.equal((await send("boss", "POST", "/videos/uploads", body)).status, status, JSON.stringify(body));
  const page = await upload("boss", "Not a film", Buffer.from("<!doctype html><script>alert(1)</script>"));
  assert.equal(page.status, 415);
  assert.deepEqual(await waiting(), []);
  assert.equal((await send("guest", "GET", "/videos")).json.videos.length, 1);
});

test("tapes can be renamed and deleted, file included", async () => {
  const [{ id }] = (await send("guest", "GET", "/videos")).json.videos;
  assert.equal((await send("deputy", "PATCH", `/videos/${id}`, { name: "Winter 1995" })).json.name, "Winter 1995");
  assert.equal((await send("deputy", "PATCH", `/videos/${id}`, { name: "" })).status, 400);
  assert.equal((await send("deputy", "DELETE", `/videos/${id}`)).status, 200);
  assert.deepEqual(await files(), []);
  assert.deepEqual((await send("guest", "GET", "/videos")).json.videos, []);
  assert.equal((await send("guest", "GET", `/videos/${id}/file`)).status, 404);
  assert.equal((await send("deputy", "DELETE", `/videos/${id}`)).status, 404);
  assert.equal((await send("guest", "GET", "/videos/99999999999/file")).status, 404);
  const log = await pool.query("SELECT action, actor, target FROM chat_audit_log WHERE area = 'videos' ORDER BY id");
  assert.deepEqual(log.rows, [{ action: "add", actor: "boss", target: "Summer 1994" }, { action: "delete", actor: "deputy", target: "Winter 1995" }]);
});

test("a tape whose file is missing says so", async () => {
  const { json } = await upload("boss", "Lost", movie.subarray(0, 100));
  for (const name of await files()) await rm(path.join(folder, name));
  const result = await send("guest", "GET", `/videos/${json.id}/file`);
  assert.equal(result.status, 404);
  assert.equal(result.json.error, "This tape is blank.");
});
