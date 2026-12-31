// The secure connection of the old-Mac app, against a pretend site.   node --test legacy-mac/test/bridge.test.mjs
// Set BRIDGE to a build of bridge-alone.c (legacy-mac/build.mjs --bridge makes one).
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";

const dir = mkdtempSync(path.join(tmpdir(), "bridge-"));
const at = (name) => path.join(dir, name);
const openssl = (...args) => execFileSync("openssl", args, { stdio: ["ignore", "ignore", "pipe"] });
openssl("req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-days", "30", "-subj", "/CN=Test authority", "-keyout", at("ca.key"), "-out", at("ca.pem"));
function certificate(name, host, days, authority = true) {
  openssl("req", "-newkey", "rsa:2048", "-nodes", "-subj", `/CN=${host}`, "-keyout", at(name + ".key"), "-out", at(name + ".csr"));
  writeFileSync(at("ext"), `subjectAltName=DNS:${host}`);
  openssl("x509", "-req", "-in", at(name + ".csr"), ...(authority ? ["-CA", at("ca.pem"), "-CAkey", at("ca.key"), "-CAcreateserial"] : ["-signkey", at(name + ".key")]), "-days", String(days), "-extfile", at("ext"), "-out", at(name + ".pem"));
  return { key: readFileSync(at(name + ".key")), cert: readFileSync(at(name + ".pem")) };
}
const closing = [];
after(() => { closing.forEach((close) => close()); rmSync(dir, { recursive: true, force: true }); });

const big = randomBytes(3_000_000);
async function site(keys, options = {}) {
  const seen = [];
  const server = https.createServer({ ...keys, ...options }, (req, res) => {
    const parts = [];
    req.on("data", (part) => parts.push(part)).on("end", () => {
      seen.push({ url: req.url, method: req.method, headers: req.headers, body: Buffer.concat(parts) });
      if (req.url === "/big") { res.end(big); return; }
      if (req.url === "/move") { res.writeHead(302, { Location: `https://localhost:${server.address().port}/there` }).end(); return; }
      res.setHeader("Set-Cookie", ["connect.sid=abc; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=60", "pd_device=xyz; Path=/"]);
      res.setHeader("Strict-Transport-Security", "max-age=1");
      res.write("in "); setTimeout(() => res.end("pieces"), 20);
    });
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  closing.push(() => { server.closeAllConnections(); server.close(); });
  return { port: server.address().port, seen };
}
async function bridge(port, host = "localhost") {
  const child = spawn(process.env.BRIDGE, [host, String(port), at("ca.pem")]);
  closing.push(() => child.kill());
  const line = await new Promise((said) => child.stdout.once("data", (data) => said(String(data))));
  assert.notEqual(parseInt(line), 0, line);
  return { port: parseInt(line), child };
}
const ask = (port, url, { method = "GET", headers = {}, body } = {}) => new Promise((done, fail) => {
  const req = http.request({ host: "127.0.0.1", port, path: url, method, headers, agent: false }, (res) => {
    const parts = [];
    res.on("data", (part) => parts.push(part)).on("end", () => done({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
  });
  req.on("error", fail).end(body);
});

const good = await site(certificate("good", "localhost", 20));
const way = await bridge(good.port);
const here = `http://127.0.0.1:${way.port}`, there = `https://localhost:${good.port}`;

test("a page arrives, with cookies an old Mac keeps and the site's address turned into the app's", async () => {
  const page = await ask(way.port, "/legacy/?a=1", { headers: { Cookie: "connect.sid=old", Referer: here + "/legacy/" } });
  assert.equal(page.body.toString(), "in pieces");
  assert.deepEqual(page.headers["set-cookie"], ["connect.sid=abc; Path=/; HttpOnly; Max-Age=60", "pd_device=xyz; Path=/"]);
  assert.equal(page.headers["strict-transport-security"], undefined);
  const { url, headers } = good.seen.at(-1);
  assert.equal(url, "/legacy/?a=1");
  assert.equal(headers.host, `localhost:${good.port}`);
  assert.equal(headers.cookie, "connect.sid=old");
  assert.equal(headers.referer, there + "/legacy/");
  assert.equal((await ask(way.port, "/move")).headers.location, here + "/there");
});

test("large answers and large messages arrive whole", async () => {
  const sum = (data) => createHash("sha256").update(data).digest("hex");
  assert.equal(sum((await ask(way.port, "/big")).body), sum(big));
  assert.equal((await ask(way.port, "/send", { method: "POST", headers: { Origin: here, "Content-Type": "application/json", "Content-Length": big.length }, body: big })).status, 200);
  assert.equal(sum(good.seen.at(-1).body), sum(big));
  assert.equal(good.seen.at(-1).headers.origin, there);
});

test("many at once", async () => {
  const all = await Promise.all(Array.from({ length: 40 }, (_, i) => ask(way.port, i % 4 ? "/x" + i : "/big")));
  assert.ok(all.every((one, i) => one.status === 200 && one.body.length === (i % 4 ? 9 : big.length)));
});

test("other pages and other names for this computer get nothing", async () => {
  const before = good.seen.length;
  assert.equal((await ask(way.port, "/x", { method: "POST", headers: { Origin: "http://evil.example", "Content-Length": 0 } })).status, 403);
  assert.equal((await ask(way.port, "/x", { headers: { Host: "evil.example:" + way.port } })).status, 403);
  assert.equal((await ask(way.port, "http://evil.example/")).status, 400);
  assert.equal(good.seen.length, before);
});

test("a site that can't prove who it is gets nothing", async () => {
  for (const [name, host, trusted] of [["other", "elsewhere.example", true], ["self", "localhost", false]]) {
    const wrong = await site(certificate(name, host, 20, trusted));
    const answer = await ask((await bridge(wrong.port)).port, "/x", { headers: { Cookie: "secret" } });
    assert.equal(answer.status, 502);
    assert.match(answer.body.toString(), /couldn't prove/);
    assert.equal(wrong.seen.length, 0);
  }
});

test("old ways of connecting are refused, and a site that is down says so", async () => {
  const old = await site(certificate("old", "localhost", 20), { minVersion: "TLSv1", maxVersion: "TLSv1.1", ciphers: "DEFAULT@SECLEVEL=0" });
  assert.equal((await ask((await bridge(old.port)).port, "/x")).status, 502);
  const down = await ask((await bridge(9)).port, "/x");
  assert.equal(down.status, 502);
  assert.match(down.body.toString(), /can't be reached/);
});

test("it is still running after all that", () => assert.equal(way.child.exitCode, null));
