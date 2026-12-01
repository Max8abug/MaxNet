import test from "node:test";
import assert from "node:assert/strict";
import {
  chatMediaId,
  chatMediaMime,
  isKlipyGifUrl,
  newChatMediaKey,
  parseChatAttachment,
} from "../src/lib/chat-attachments.ts";

test("accepts supported image and video data URLs within their respective size limits", () => {
  const image = parseChatAttachment(`data:image/png;base64,${Buffer.from("image").toString("base64")}`);
  const video = parseChatAttachment(`data:video/mp4;base64,${Buffer.from("video").toString("base64")}`);
  assert.equal(image?.kind, "image");
  assert.equal(image?.mime, "image/png");
  assert.equal(video?.kind, "video");
  assert.equal(video?.mime, "video/mp4");
});

test("rejects unsupported media types, malformed base64, and oversized uploads", () => {
  assert.equal(parseChatAttachment("data:image/svg+xml;base64,PHN2Zz4="), null);
  assert.equal(parseChatAttachment("data:image/png;base64,not base64"), null);
  const oversizedImage = Buffer.alloc(3 * 1024 * 1024 + 1).toString("base64");
  const oversizedVideo = Buffer.alloc(6 * 1024 * 1024 + 1).toString("base64");
  assert.equal(parseChatAttachment(`data:image/png;base64,${oversizedImage}`), null);
  assert.equal(parseChatAttachment(`data:video/webm;base64,${oversizedVideo}`), null);
});

test("media object keys contain unpredictable IDs and validate against their scope", () => {
  const stored = newChatMediaKey("chat", "image/jpeg");
  assert.match(stored.key, /^chat\/[0-9a-f-]{36}\.jpg$/i);
  assert.equal(chatMediaId("chat", stored.key), stored.id);
  assert.equal(chatMediaId("dms", stored.key), null);
  assert.equal(chatMediaId("chat", "chat/../../secret.jpg"), null);
  assert.equal(chatMediaMime(stored.id), "image/jpeg");
});

test("only direct KLIPY static GIF URLs are accepted as app GIF selections", () => {
  assert.equal(isKlipyGifUrl("https://static.klipy.com/abc/reaction.gif"), "https://static.klipy.com/abc/reaction.gif");
  assert.equal(isKlipyGifUrl("https://example.com/reaction.gif"), null);
  assert.equal(isKlipyGifUrl("http://static.klipy.com/reaction.gif"), null);
  assert.equal(isKlipyGifUrl("https://static.klipy.com/reaction.png"), null);
});
