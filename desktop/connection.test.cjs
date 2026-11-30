const { test } = require("node:test");
const assert = require("node:assert/strict");
const { COMPANION_URL, isCompanionUrl, isCompanionOrigin, checkCompanion, connectionFailureReason } = require("./connection.cjs");

test("the desktop opens the self-hosted companion, never an old saved address", () => {
  assert.equal(COMPANION_URL, "https://moonbat.ddns.net/companion/");
  assert.equal(isCompanionUrl(COMPANION_URL), true);
  assert.equal(isCompanionUrl(`${COMPANION_URL}api/healthz`), true);
  for (const url of [
    "https://moonbat.ddns.net/", "https://moonbat.ddns.net/companion-other/",
    "https://moonbat.ddns.net/companion/../../api/",
    "https://moonbat.ddns.net.evil.example/companion/",
    "http://moonbat.ddns.net/companion/", "https://user:pass@moonbat.ddns.net/companion/",
    "file:///companion/", "not a URL",
  ]) assert.equal(isCompanionUrl(url), false, url);
  assert.equal(isCompanionOrigin("https://moonbat.ddns.net"), true);
});

test("startup checks the exact companion health endpoint without following redirects", async () => {
  await checkCompanion(async (url, options) => {
    assert.equal(String(url), `${COMPANION_URL}api/healthz`);
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    assert.ok(options.signal);
    return new Response('{"status":"ok"}', { headers: { "x-maxnet-service": "companion" } });
  });
});

test("connection errors identify network codes, timeouts and HTTP failures", async () => {
  assert.equal(connectionFailureReason(new Error("failed", { cause: { code: "ENOTFOUND" } })), "Connection error: ENOTFOUND.");
  assert.equal(connectionFailureReason({ name: "TimeoutError" }), "The connection timed out.");
  assert.equal(connectionFailureReason(new Error("net::ERR_CERT_DATE_INVALID")), "net::ERR_CERT_DATE_INVALID");
  await assert.rejects(checkCompanion(async () => new Response("", { status: 503 })), /HTTP 503/);
});

test("an old site, HTML fallback, error or unreachable server cannot pass startup", async () => {
  for (const response of [
    new Response('{"status":"ok"}'),
    new Response("<html>website</html>", { headers: { "x-maxnet-service": "companion" } }),
    new Response('{"status":"error"}', { headers: { "x-maxnet-service": "companion" } }),
    new Response("offline", { status: 503 }),
  ]) await assert.rejects(checkCompanion(async () => response));
  await assert.rejects(checkCompanion(async () => { throw new Error("network offline"); }));
});
