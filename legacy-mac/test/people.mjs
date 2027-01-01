// Two people, a room, and something to read, on a throwaway copy of the site.
import assert from "node:assert/strict";
import { crc32, deflateSync } from "node:zlib";
export async function setUp(site) {
  assert(site && ["localhost", "127.0.0.1"].includes(new URL(site).hostname), "SITE must be a copy on this computer.");
  const stamp = Date.now().toString(36).slice(-5), password = "old-mac-password-1", names = { admin: "Max8abug", user: `imac_${stamp}`, friend: `pal_${stamp}` }, cookies = {};
  async function ask(who, method, route, body, mayFail) {
    const reply = await fetch(site + route, { method, headers: { "Content-Type": "application/json", Origin: site, cookie: cookies[who] ?? "" }, body: body && JSON.stringify(body) });
    const text = await reply.text();
    if (mayFail && !reply.ok) return null;
    assert(reply.ok, `${method} ${route}: ${reply.status} ${text}`);
    if (route.includes("/auth/")) cookies[who] = reply.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
    return JSON.parse(text);
  }
  const act = (who, body) => ask(who, "POST", "/companion/api/desktop/action", body);
  const adminPassword = process.env.ADMIN_PASSWORD ?? password;
  await ask("admin", "POST", "/api/auth/signup", { username: names.admin, password: adminPassword }, true) ?? await ask("admin", "POST", "/api/auth/login", { username: names.admin, password: adminPassword });
  await ask("admin", "GET", "/api/ranks"); // makes the standard ranks on a new site
  for (const who of ["user", "friend"]) {
    await ask(who, "POST", "/api/auth/signup", { username: names[who], password });
    await ask("admin", "POST", "/api/ranks/assign", { username: names[who], rank: "vip" }); // direct messages need a rank
  }
  await ask("admin", "POST", "/api/news", { title: "Old Macs welcome", body: "There is now an app for Mac OS X 10.6: https://moonbat.ddns.net/ \ud83d\ude00" });
  await act("friend", { action: "send", source: "global", body: "MaxNet for old Macs says hi \ud83d\ude02 https://example.com/page" });
  const roomName = `Rec room ${stamp}`, room = { ...await act("friend", { action: "createRoom", name: roomName }), name: roomName };
  const state = await ask("friend", "GET", "/companion/api/desktop/state");
  const channel = state.rooms.find((one) => one.id === room.id).channels.find((one) => one.kind !== "voice");
  await act("friend", { action: "send", source: "room", target: room.id, channel: channel.id, body: "welcome to the room" });
  await ask("user", "GET", "/companion/api/desktop/state"); // introduces this person to Social
  const invite = await act("friend", { action: "invite", target: room.id });
  await act("user", { action: "joinRoom", code: invite.code });
  await act("friend", { action: "send", source: "dm", target: names.user, body: "are you around?" });
  return { ...names, password, adminPassword, room, ask, act };
}
/** A photo as phones save them: 60 wide and 40 high, red on the left, with a note that it has to be turned to the right. */
export const sidewaysPhoto = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAoADwDASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAQF/8QAFxABAAMAAAAAAAAAAAAAAAAAAARCgf/EABcBAAMBAAAAAAAAAAAAAAAAAAAFBgf/xAAaEQEAAQUAAAAAAAAAAAAAAAAAAQIFNIGx/9oADAMBAAIRAxEAPwDBALFymmU1KqmU1Ks7Th0b7KOuuXXrkABiXgADTAZ20FNMpqVVMpqVZ2nDo32UddcuvXIADEvAAGmAztoKaZTUoLO04dG+yjrrl165AAYl4AA//9k=";
/** A PNG larger than the site accepts, so that it has to be made smaller first. */
export function largePicture(wide, high) {
  const rows = Buffer.alloc((wide * 3 + 1) * high);
  for (let y = 0, at = 0; y < high; y++) { at++; for (let x = 0; x < wide; x++, at += 3) { rows[at] = x * 255 / wide; rows[at + 1] = y * 255 / high; rows[at + 2] = (x * 7919 ^ y * 104729) & 255; } }
  const part = (kind, data) => { const all = Buffer.concat([Buffer.from(kind), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4); size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(all)); return Buffer.concat([size, all, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(wide, 0); head.writeUInt32BE(high, 4); head.set([8, 2], 8);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), part("IHDR", head), part("IDAT", deflateSync(rows, { level: 1 })), part("IEND", Buffer.alloc(0))]);
}
