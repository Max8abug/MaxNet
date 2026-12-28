// Starts the laptop copy the way a person would, uses it, edits it and stops it.
//   node local/test.mjs            (uses local/data; meant for a fresh checkout)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const windows = process.platform === "win32";
if (existsSync(path.join(here, "data", "database"))) throw new Error("local/data already has a database. Run this in a fresh checkout.");
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

let output = "", child;
async function start() {
  output = "";
  child = windows ? spawn("cmd", ["/c", "start-windows.cmd", "--no-open"], { cwd: here }) : spawn("bash", [path.join(here, "start.sh"), "--no-open"]);
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (text) => { output += text; process.stdout.write(text); });
  await until(() => /Ready: {2}(\S+)/.test(output) || child.exitCode !== null, 900);
  const url = output.match(/Ready: {2}(\S+)/)?.[1];
  assert(url, "it should start");
  return { url, stop: async () => { child.stdin.write("q\n"); await until(() => child.exitCode !== null, 60); assert.equal(child.exitCode, 0); } };
}
async function until(check, seconds) {
  for (let i = 0; i < seconds * 4; i++) { if (await check()) return; await wait(250); }
  throw new Error(`Timed out waiting for ${check}`);
}
const send = (url, body, cookie = "") => fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Origin: new URL(url).origin, cookie }, body: JSON.stringify(body) });

try {
  let site = await start();
  let reply = await send(`${site.url}/api/auth/signup`, { username: "LaptopTester", password: "laptop-password-1" });
  assert(reply.ok, `registering: ${reply.status} ${await reply.text()}`);
  assert.match(await (await fetch(`${site.url}/`, { headers: { accept: "text/html" } })).text(), /@vite\/client/, "the site should reload itself");
  reply = await fetch(`${site.url}/src/App.tsx`);
  assert(reply.ok, "the site's code should compile");
  reply = await fetch(`${site.url}/companion/`, { headers: { accept: "text/html" } });
  assert(reply.ok); assert.match(await reply.text(), /\/companion\/assets\//, "Social should be the built companion");
  reply = await send(`${site.url}/companion/api/desktop/action`, { action: "login", username: "LaptopTester", password: "laptop-password-1" });
  assert(reply.ok, `signing in to Social: ${reply.status} ${await reply.text()}`);

  // Editing the server rebuilds and restarts it.
  const file = path.join(here, "..", "artifacts", "api-server", "src", "routes", "health.ts");
  const original = await readFile(file, "utf8");
  try {
    await writeFile(file, `${original}\nrouter.get("/laptop-test", (_req, res) => { res.json({ edited: true }); });\n`);
    await until(async () => (await fetch(`${site.url}/api/laptop-test`).then((r) => r.json()).catch(() => ({}))).edited === true, 60);
  } finally { await writeFile(file, original); }
  await until(async () => {
    const [healthy, answer] = await Promise.all(["healthz", "laptop-test"].map((name) => fetch(`${site.url}/api/${name}`).then((r) => r.json()).catch(() => null)));
    return healthy && !answer?.edited;
  }, 60);
  await site.stop();

  // A second start keeps what was made and downloads nothing.
  site = await start();
  assert.doesNotMatch(output, /Downloading|empty database/);
  reply = await send(`${site.url}/api/auth/login`, { username: "LaptopTester", password: "laptop-password-1" });
  assert(reply.ok, "the account should still be there");
  await site.stop();
} catch (error) {
  if (child?.exitCode === null) { child.stdin.write("q\n"); await until(() => child.exitCode !== null, 60).catch(() => {}); } // leave nothing running
  throw error;
}
console.log("\nPASS: starts, serves the site and Social, reloads edits, stops, and starts again without the internet's help");
process.exit(0);
