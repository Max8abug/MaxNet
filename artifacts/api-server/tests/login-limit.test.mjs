import assert from "node:assert/strict";
import test from "node:test";
import { beginPasswordAttempt, limitKey } from "../src/lib/login-limit.ts";

test("blocks after 20 failures, per address, until the window ends", () => {
  for (let i = 0; i < 20; i++) assert(beginPasswordAttempt("192.0.2.1", 1000));
  assert.equal(beginPasswordAttempt("192.0.2.1", 1000), null);
  assert(beginPasswordAttempt("192.0.2.2", 1000));
  assert(beginPasswordAttempt("192.0.2.1", 1000 + 15 * 60_000));
});

test("successful sign-ins do not use up attempts or clear earlier failures", () => {
  for (let i = 0; i < 100; i++) beginPasswordAttempt("192.0.2.3", 1000)();
  for (let i = 0; i < 19; i++) assert(beginPasswordAttempt("192.0.2.3", 1000));
  beginPasswordAttempt("192.0.2.3", 1000)();
  assert(beginPasswordAttempt("192.0.2.3", 1000));
  assert.equal(beginPasswordAttempt("192.0.2.3", 1000), null);
});

test("an IPv6 /64 shares one limit", () => {
  assert.equal(limitKey("2001:db8::1"), limitKey("2001:0db8:0:0:ffff::9"));
  assert.notEqual(limitKey("2001:db8:0:1::1"), limitKey("2001:db8::1"));
  assert.equal(limitKey("192.0.2.1"), "192.0.2.1");
});
