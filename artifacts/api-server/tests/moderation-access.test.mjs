import assert from "node:assert/strict";
import test from "node:test";
import { getModerationCapabilities } from "../src/lib/moderation-access.ts";

test("regular users receive no moderation capabilities", () => {
  assert.deepEqual(getModerationCapabilities({
    authenticated: true,
    isAdmin: false,
    permissions: [],
  }), {
    canOpen: false,
    canBan: false,
    canDeleteMessages: false,
    canPostNews: false,
    canReviewDmReports: false,
    canViewBans: false,
    canViewChatMutes: false,
    canViewAudit: false,
  });
});

test("moderators get only the actions granted by their website permissions", () => {
  const capabilities = getModerationCapabilities({
    authenticated: true,
    isAdmin: false,
    permissions: ["ban", "deleteMessages", "staffChat"],
  });

  assert.equal(capabilities.canOpen, true);
  assert.equal(capabilities.canBan, true);
  assert.equal(capabilities.canDeleteMessages, true);
  assert.equal(capabilities.canViewChatMutes, true);
  assert.equal(capabilities.canViewBans, false);
  assert.equal(capabilities.canReviewDmReports, false);
  assert.equal(capabilities.canViewAudit, false);
});

test("staff-room access alone does not grant moderation access", () => {
  const capabilities = getModerationCapabilities({
    authenticated: true,
    isAdmin: false,
    permissions: ["staffChat"],
  });

  assert.equal(capabilities.canOpen, false);
  assert.equal(capabilities.canBan, false);
  assert.equal(capabilities.canDeleteMessages, false);
});

test("posting news follows its own permission and does not open the staff tools", () => {
  const writer = getModerationCapabilities({ authenticated: true, isAdmin: false, permissions: ["postNews"] });
  assert.equal(writer.canPostNews, true);
  assert.equal(writer.canOpen, false);
  assert.equal(getModerationCapabilities({ authenticated: true, isAdmin: false, permissions: ["ban", "deleteMessages"] }).canPostNews, false);
  assert.equal(getModerationCapabilities({ authenticated: true, isAdmin: true, permissions: [] }).canPostNews, true);
});

test("admins retain admin-only lists, audit, and DM report controls", () => {
  const capabilities = getModerationCapabilities({
    authenticated: true,
    isAdmin: true,
    permissions: [],
  });

  assert.equal(capabilities.canOpen, true);
  assert.equal(capabilities.canBan, true);
  assert.equal(capabilities.canDeleteMessages, true);
  assert.equal(capabilities.canViewBans, true);
  assert.equal(capabilities.canReviewDmReports, true);
  assert.equal(capabilities.canViewAudit, true);
});

test("unauthenticated requests cannot gain access from supplied permissions", () => {
  const capabilities = getModerationCapabilities({
    authenticated: false,
    isAdmin: false,
    permissions: ["ban", "deleteMessages"],
  });

  assert.equal(capabilities.canOpen, false);
  assert.equal(capabilities.canBan, false);
  assert.equal(capabilities.canDeleteMessages, false);
});
