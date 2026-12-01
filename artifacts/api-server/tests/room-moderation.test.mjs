import assert from "node:assert/strict";
import test from "node:test";
import { canChangeRoomModerator, canModerateRoomMember } from "../src/companion/lib/room-moderation.ts";

test("only room owners and moderators can manage regular members", () => {
  assert.equal(canModerateRoomMember("owner", "member", "room-a", "room-a"), true);
  assert.equal(canModerateRoomMember("moderator", "member", "room-a", "room-a"), true);
  assert.equal(canModerateRoomMember("member", "member", "room-a", "room-a"), false);
  assert.equal(canModerateRoomMember("moderator", "moderator", "room-a", "room-a"), false);
  assert.equal(canModerateRoomMember("moderator", "owner", "room-a", "room-a"), false);
  assert.equal(canModerateRoomMember("owner", "moderator", "room-a", "room-a"), false);
  assert.equal(canModerateRoomMember("moderator", "member", null, "room-a"), false, "outsiders cannot act");
  assert.equal(canModerateRoomMember("moderator", "member", "room-a", "room-b"), false, "members in another room cannot be managed");
});

test("only owners can promote or demote moderators", () => {
  assert.equal(canChangeRoomModerator("owner", "member", "room-a", "room-a"), true);
  assert.equal(canChangeRoomModerator("owner", "moderator", "room-a", "room-a"), true);
  assert.equal(canChangeRoomModerator("owner", "owner", "room-a", "room-a"), false);
  assert.equal(canChangeRoomModerator("moderator", "member", "room-a", "room-a"), false);
  assert.equal(canChangeRoomModerator("member", "member", "room-a", "room-a"), false);
  assert.equal(canChangeRoomModerator("owner", "member", "room-a", "room-b"), false);
});
