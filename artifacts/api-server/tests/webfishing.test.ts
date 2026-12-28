import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import { patchPack, readPack } from "../src/lib/webfishing/pack";
import { createWebfishing } from "../src/lib/webfishing/server";

/** A pack laid out as Godot 3 does, with stand-ins for the files the patch touches. */
function pack(files: Record<string, string>) {
  const names = Object.entries(files), head = Buffer.alloc(88), rows: Buffer[] = [], data: Buffer[] = [];
  head.write("GDPC"); head.writeUInt32LE(1, 4); head.writeUInt32LE(3, 8); head.writeUInt32LE(5, 12); head.writeUInt32LE(names.length, 84);
  let at = 88 + names.reduce((sum, [name]) => sum + 36 + name.length, 0);
  for (const [name, text] of names) {
    const row = Buffer.alloc(36 + name.length);
    row.writeUInt32LE(name.length); row.write(name, 4);
    row.writeBigUInt64LE(BigInt(at), 4 + name.length); row.writeBigUInt64LE(BigInt(Buffer.byteLength(text)), 12 + name.length);
    rows.push(row); data.push(Buffer.from(text)); at += Buffer.byteLength(text);
  }
  return Buffer.concat([head, ...rows, ...data]);
}
const network = "res://Scenes/Singletons/Network.gd", menu = "res://Scenes/Menus/main_menu.tscn";
const original = pack({
  [`${network}.remap`]: `[remap]\n\npath="${network}c"\n`,
  [`${network}c`]: "compiled",
  [menu]: 'text = "Play Offical Server"\ntext = "Play Custom Server"\n',
  "res://other": "untouched",
});

const patched = readPack(patchPack(original));
assert.equal(patched.get("res://other")?.toString(), "untouched");
assert.equal(patched.get(`${network}c`)?.toString(), "compiled");
assert.match(patched.get(`${network}.remap`)!.toString(), /path="res:\/\/maxnet\/network\.gd"/);
assert.match(patched.get("res://maxnet/network.gd")!.toString(), /^extends "res:\/\/Scenes\/Singletons\/Network\.gdc"/);
assert.match(patched.get(menu)!.toString(), /text = "Multiplayer"\nvisible = false/);
assert.throws(() => patchPack(pack({ "res://other": "x" })), /not the one/);
assert.throws(() => patchPack(Buffer.alloc(200)), /Not a Godot 3/);

const directory = await mkdtemp(path.join(tmpdir(), "webfishing-"));
const game = path.join(directory, "ported-games", "web-fishing");
await mkdir(game, { recursive: true });
const third = Math.ceil(original.length / 3);
for (let i = 0; i < 3; i++) await writeFile(path.join(game, `webfishing.pck.part${i + 1}`), original.subarray(i * third, (i + 1) * third));

// Stands in for Godot: a WebSocket server that sends back what it is told.
const program = path.join(directory, "tools", "godot-server-3.5");
await mkdir(path.dirname(program), { recursive: true });
await writeFile(program, `#!${process.execPath}
const { createServer } = require("node:http"), { createHash } = require("node:crypto");
const port = +process.argv.find(a => a.startsWith("--maxnet-server=")).split("=")[1];
if (process.env.SESSION_SECRET) process.exit(1);
createServer().on("upgrade", (request, socket) => {
  const accept = createHash("sha1").update(request.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  socket.write("HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: " + accept + "\\r\\n\\r\\n");
  socket.on("error", () => {}).on("data", (data) => {
    while (data.length > 5) {
      const size = data[1] & 127, mask = data.subarray(2, 6), body = Buffer.from(data.subarray(6, 6 + size).map((b, i) => b ^ mask[i % 4]));
      if ((data[0] & 15) === 8) { socket.end(); return; }
      socket.write(Buffer.concat([Buffer.from([0x82, size]), body]));
      data = data.subarray(6 + size);
    }
  });
}).listen(port, "127.0.0.1");
`);
await chmod(program, 0o755);
process.env.SESSION_SECRET = "must not reach the game server";

const { router, upgrade } = createWebfishing(directory);
const app = express().use(router);
app.use((_request, response) => { response.status(404).end(); });
const server = app.listen(0, "127.0.0.1");
server.on("upgrade", (request, socket, head) => { if (!upgrade(request, socket, head)) socket.destroy(); });
await once(server, "listening");
const { port } = server.address() as { port: number };
const base = `http://127.0.0.1:${port}/ported-games/web-fishing`;
try {
  // The three parts put together are the patched game.
  const parts = await Promise.all([1, 2, 3].map(async (part) => Buffer.from(await (await fetch(`${base}/webfishing.pck.part${part}`)).arrayBuffer())));
  assert.ok(Buffer.concat(parts).equals(patchPack(original)));
  assert.equal((await fetch(`${base}/webfishing.pck.part4`)).status, 404);
  const first = await fetch(`${base}/webfishing.pck.part1`, { method: "HEAD" });
  assert.equal((await fetch(`${base}/webfishing.pck.part1`, { headers: { "if-none-match": first.headers.get("etag")! } })).status, 304);

  // By WebSocket.
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ported-games/web-fishing/multiplayer`);
  socket.binaryType = "arraybuffer";
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const echo = new Promise<Buffer>((resolve) => { socket.onmessage = (event) => resolve(Buffer.from(event.data)); });
  socket.send(Buffer.from("hello"));
  assert.equal((await echo).toString(), "hello");
  socket.close();
  await assert.rejects(new Promise((resolve, reject) => { const other = new WebSocket(`ws://127.0.0.1:${port}/elsewhere`); other.onopen = resolve; other.onerror = () => reject(new Error("refused")); }));

  // By ordinary requests.
  const stop = new AbortController();
  const stream = await fetch(`${base}/multiplayer`, { signal: stop.signal });
  assert.equal(stream.headers.get("access-control-allow-origin"), "*");
  const reader = stream.body!.getReader();
  let held = Buffer.alloc(0);
  const message = async () => {
    while (held.length < 4 || held.length < 4 + held.readUInt32LE()) held = Buffer.concat([held, (await reader.read()).value!]);
    const size = held.readUInt32LE(), data = held.subarray(4, 4 + size);
    held = held.subarray(4 + size);
    return data.toString();
  };
  const id = await message();
  const framed = (text: string) => { const size = Buffer.alloc(4); size.writeUInt32LE(text.length); return Buffer.concat([size, Buffer.from(text)]); };
  const post = (link: string, body: Buffer) => fetch(`${base}/multiplayer/${link}`, { method: "POST", body });
  assert.equal((await post(id, Buffer.concat([framed("one"), framed("two")]))).status, 204);
  assert.deepEqual([await message(), await message()], ["one", "two"]);
  assert.equal((await post(id, Buffer.from([9, 0, 0, 0, 1]))).status, 400);
  assert.equal((await post("unknown", framed("x"))).status, 410);
  stop.abort();
  await reader.read().catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal((await post(id, framed("x"))).status, 410);
  console.log("Web Fishing multiplayer checks passed");
} finally {
  server.closeAllConnections();
  server.close();
  await rm(directory, { recursive: true, force: true });
}
process.exit(0);
