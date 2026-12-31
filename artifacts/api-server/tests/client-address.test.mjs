import assert from "node:assert/strict";
import test from "node:test";
import { isLocal, isThisMachine, plainAddress, trustProxy } from "../src/lib/client-address.ts";

test("private and public addresses are told apart", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.16.0.1", "172.31.9.9", "100.64.0.1", "100.127.1.1", "::1", "fd00::1", "fe80::1"]) assert.ok(isLocal(ip), ip);
  for (const ip of ["68.42.0.10", "172.32.0.1", "172.15.0.1", "100.63.0.1", "100.128.0.1", "192.169.1.1", "2601:400::1", "11.0.0.1"]) assert.ok(!isLocal(ip), ip);
  assert.equal(plainAddress(" ::ffff:192.168.1.5"), "192.168.1.5");
});
test("only the nearest proxy and this machine are believed", () => {
  assert.ok(trustProxy("172.17.0.1", 0));
  assert.ok(trustProxy("127.0.0.1", 1) && trustProxy("::ffff:127.0.0.1", 1) && isThisMachine("::1"));
  assert.ok(!trustProxy("192.168.255.254", 1) && !trustProxy("68.42.0.10", 1));
});
