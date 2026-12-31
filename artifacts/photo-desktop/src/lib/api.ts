const BASE = "/api";

const opts: RequestInit = { credentials: "include" };

export interface Drawing {
  id: number;
  author: string;
  dataUrl: string;
  createdAt: string;
  score: number;
  myVote: number;
}

export interface ChatMessage {
  id: number;
  author: string;
  room: ChatRoom;
  body: string;
  imageUrl?: string | null;
  videoUrl?: string | null;
  replyTo?: number | null;
  createdAt: string;
}

export const CHAT_ROOMS = [
  { id: "lobby", label: "Lobby" },
  { id: "media", label: "Media" },
  { id: "games", label: "Games" },
  { id: "random", label: "Random" },
  { id: "pixelplace", label: "Pixel Place" },
  { id: "staff", label: "Staff Room" },
] as const;
export type ChatRoom = typeof CHAT_ROOMS[number]["id"];
export interface ChatRoomStatus {
  room: ChatRoom;
  latestMessageId: number;
  latestAuthor: string | null;
  typing: string[];
}

export interface GuestbookEntry {
  id: number;
  author: string;
  body: string;
  createdAt: string;
}

export interface SharedPhoto {
  id: number;
  caption: string;
  dataUrl: string;
  createdAt: string;
}

export type MaxNetServicePreference = "website" | "companion_app" | "both";

export interface AuthUser {
  id: number;
  username: string;
  isAdmin: boolean;
  avatarUrl?: string | null;
  bio?: string;
  backgroundUrl?: string | null;
  darkBackgroundUrl?: string | null;
  backgroundColor?: string | null;
  rank?: string | null;
  timeZone?: string | null;
  servicePreference?: MaxNetServicePreference | null;
  displayTheme?: string | null;
}

export type NotificationChannelPreferences = {
  directMessages: boolean;
  chat: "all" | "mentions" | "off";
  siteNews: boolean;
  planner: boolean;
};
export type NotificationPreferences = { push: NotificationChannelPreferences; email: NotificationChannelPreferences };
export async function fetchNotificationSettings(): Promise<{ preferences: Partial<NotificationPreferences>; email: string; emailVerified: boolean }> {
  return jsonOrThrow(await fetch(`${BASE}/push/preferences`, opts));
}
export async function saveNotificationPreferences(preferences: NotificationPreferences): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/push/preferences`, {
    ...opts, method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ preferences }),
  }));
}
export async function requestNotificationEmail(email: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/push/email`, {
    ...opts, method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  }));
}

export async function updateProfile(data: { avatarUrl?: string | null; bio?: string; backgroundUrl?: string | null; darkBackgroundUrl?: string | null; backgroundColor?: string | null; timeZone?: string | null; displayTheme?: string; servicePreference?: MaxNetServicePreference | null }): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/auth/profile`, {
    ...opts, method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }));
}
export async function changeUsername(currentPassword: string, username: string): Promise<{ username: string }> {
  return jsonOrThrow(await fetch(`${BASE}/auth/username`, {
    ...opts, method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword, username }),
  }));
}

export async function fetchServerTime(): Promise<string> {
  const j = await jsonOrThrow(await fetch(`${BASE}/time`, { ...opts, cache: "no-store" }));
  return j.serverNow;
}

export interface PublicUser {
  username: string;
  isAdmin: boolean;
  avatarUrl: string | null;
  rank?: string | null;
  lastSeen?: string | null;
  hasPage?: boolean;
  hasHostedSite?: boolean;
  upvotes?: number;
  myVote?: boolean;
}
export async function fetchUsers(): Promise<PublicUser[]> {
  return jsonOrThrow(await fetch(`${BASE}/users`, opts));
}
export async function fetchUserProfile(username: string): Promise<PublicUser | null> {
  const j = await jsonOrThrow(await fetch(`${BASE}/users/${encodeURIComponent(username)}`, opts));
  return j.user ?? null;
}

async function jsonOrThrow(r: Response) {
  if (!r.ok) {
    let msg = `HTTP ${r.status}`;
    let payload: any = null;
    try {
      payload = await r.json();
      if (payload?.error) msg = payload.error;
    } catch {}
    const error = new Error(msg) as Error & { code?: string; payload?: any };
    error.code = payload?.code;
    error.payload = payload;
    throw error;
  }
  return r.json();
}

// ----- Auth -----
export async function getMe(): Promise<AuthUser | null> {
  const r = await fetch(`${BASE}/auth/me`, opts);
  const j = await jsonOrThrow(r);
  return j.user ?? null;
}
export async function login(username: string, password: string): Promise<AuthUser> {
  const r = await fetch(`${BASE}/auth/login`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const j = await jsonOrThrow(r);
  return j.user;
}
export interface DeviceAppealSubmission {
  ok: true;
  appealId: number;
  status: string;
}
export async function submitDeviceAppeal(username: string, password: string, message: string): Promise<DeviceAppealSubmission> {
  return jsonOrThrow(await fetch(`${BASE}/auth/device-appeals`, {
    ...opts,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password, message }),
  }));
}
export async function signup(username: string, password: string): Promise<AuthUser> {
  const r = await fetch(`${BASE}/auth/signup`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const j = await jsonOrThrow(r);
  return j.user;
}
export async function logout(): Promise<void> {
  await fetch(`${BASE}/auth/logout`, { ...opts, method: "POST" });
}
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/auth/password`, {
    ...opts,
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword, newPassword }),
  }));
}

// ----- Drawings -----
export async function fetchDrawings(): Promise<Drawing[]> {
  return jsonOrThrow(await fetch(`${BASE}/drawings`, opts));
}
export async function deleteDrawing(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/drawings/${id}`, { ...opts, method: "DELETE" }));
}
export async function submitDrawing(dataUrl: string, author: string): Promise<Drawing> {
  return jsonOrThrow(await fetch(`${BASE}/drawings`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dataUrl, author }),
  }));
}
export interface PixelBoardPixel {
  x: number;
  y: number;
  color: string;
  username: string;
  updatedAt: string;
}
export interface PixelBoardSnapshot {
  size: number;
  cooldownMs: number;
  palette: string[];
  pixels: PixelBoardPixel[];
  serverTime: number;
  cooldownUntil: number | null;
}
export async function fetchPixelBoard(since?: number): Promise<PixelBoardSnapshot> {
  const query = since === undefined ? "" : `?since=${encodeURIComponent(since)}`;
  return jsonOrThrow(await fetch(`${BASE}/pixel-board${query}`, { ...opts, cache: "no-store" }));
}
export async function placePixel(x: number, y: number, color: string, adminCooldownBypass = false): Promise<{ pixel: PixelBoardPixel; cooldownUntil: number }> {
  return jsonOrThrow(await fetch(`${BASE}/pixel-board`, {
    ...opts,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ x, y, color, adminCooldownBypass }),
  }));
}
export interface SiteSettings {
  logoDataUrl: string;
  networkIconDataUrl: string;
  networkBotBio: string;
  networkBotAvatarDataUrl: string;
  darkLogoDataUrl: string;
  backgroundDataUrl: string;
  darkBackgroundDataUrl: string;
  mobileBackgroundDataUrl: string;
  mobileDarkBackgroundDataUrl: string;
  chatCooldownEnabled: boolean;
  siteName: string;
  customButtons: CustomSiteButton[];
  archivedFeatures: string[];
  usernameBlockedPhrases: string[];
  chatBlockedPhrases: string[];
  forumBlockedPhrases: string[];
}
export interface CustomSiteButton { label: string; url: string; }
export async function fetchFeatureArchiveState(etag?: string | null): Promise<{ archivedFeatures: string[]; etag: string | null } | null> {
  const response = await fetch(`${BASE}/site-settings/feature-archives`, {
    ...opts,
    // Keep validation tied to the store's current archive snapshot, not an
    // unrelated browser cache entry (especially after a local mutation).
    cache: "no-store",
    headers: etag ? { "If-None-Match": etag } : {},
  });
  if (response.status === 304) return null;
  const state: { archivedFeatures: string[] } = await jsonOrThrow(response);
  return { archivedFeatures: state.archivedFeatures, etag: response.headers.get("ETag") };
}
export async function setFeatureArchived(featureId: string, archived: boolean): Promise<{ archivedFeatures: string[] }> {
  return jsonOrThrow(await fetch(`${BASE}/site-settings/features/${encodeURIComponent(featureId)}`, {
    ...opts, method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ archived }),
  }));
}
export async function fetchPortedGameApprovals(): Promise<{ approvedGamePorts: string[] }> {
  return jsonOrThrow(await fetch(`${BASE}/site-settings/game-ports`, {
    ...opts, cache: "no-store",
  }));
}
export async function setPortedGameApproved(gameId: string, approved: boolean): Promise<{ approvedGamePorts: string[] }> {
  return jsonOrThrow(await fetch(`${BASE}/site-settings/game-ports/${encodeURIComponent(gameId)}`, {
    ...opts, method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ approved }),
  }));
}

export type GamePortDataFile = { path: string; bytes: number };
export type GamePortDataGame = {
  id: string;
  assetId: string;
  title: string;
  needs: string;
  uploadable: boolean;
  files: GamePortDataFile[];
};
export async function fetchGamePortData(): Promise<{ games: GamePortDataGame[] }> {
  return jsonOrThrow(await fetch(`${BASE}/site-settings/game-data`, {
    ...opts, cache: "no-store",
  }));
}
export async function uploadGamePortData(
  gameId: string,
  relativePath: string,
  file: File,
): Promise<GamePortDataFile> {
  const response = await fetch(
    `${BASE}/site-settings/game-data/${encodeURIComponent(gameId)}/upload?path=${encodeURIComponent(relativePath)}`,
    {
      ...opts,
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Game-File-Size": String(file.size),
      },
      body: file,
    },
  );
  const result = await jsonOrThrow(response) as GamePortDataFile;
  return result;
}

export async function fetchGameSave(gameId: string): Promise<{ storage: Record<string, string>; exists: boolean }> {
  return jsonOrThrow(await fetch(`${BASE}/game-saves/${encodeURIComponent(gameId)}`, {
    ...opts, cache: "no-store",
  }));
}
export async function putGameSave(gameId: string, storage: Record<string, string>): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/game-saves/${encodeURIComponent(gameId)}`, {
    ...opts,
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ storage }),
  }));
}
export async function fetchGameSaveFile(gameId: string, name: string): Promise<ArrayBuffer | null> {
  const response = await fetch(
    `${BASE}/game-saves/${encodeURIComponent(gameId)}/files/${encodeURIComponent(name)}`,
    { ...opts, cache: "no-store" },
  );
  if (response.status === 404) return null;
  if (!response.ok) await jsonOrThrow(response);
  return response.arrayBuffer();
}
export async function putGameSaveFile(gameId: string, name: string, bytes: ArrayBuffer): Promise<void> {
  const response = await fetch(
    `${BASE}/game-saves/${encodeURIComponent(gameId)}/files/${encodeURIComponent(name)}`,
    {
      ...opts,
      method: "PUT",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Save-File-Size": String(bytes.byteLength),
      },
      body: bytes,
    },
  );
  await jsonOrThrow(response);
}

export async function fetchGameIcons(): Promise<{ gameIcons: Record<string, string> }> {
  return jsonOrThrow(await fetch(`${BASE}/site-settings/game-icons`, { cache: "no-store" }));
}

export async function setGameIcon(gameId: string, iconUrl: string | null): Promise<{ gameIcons: Record<string, string> }> {
  return jsonOrThrow(await fetch(`${BASE}/site-settings/game-icons`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ gameId, iconUrl }),
  }));
}
export async function uploadGameIcon(gameId: string, dataUrl: string): Promise<{ gameIcons: Record<string, string> }> {
  return jsonOrThrow(await fetch(`${BASE}/site-settings/game-icons/${encodeURIComponent(gameId)}/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dataUrl }),
  }));
}
export async function fetchSiteSettings(): Promise<SiteSettings> {
  return jsonOrThrow(await fetch(`${BASE}/site-settings`, opts));
}
export async function updateSiteSettings(data: Partial<SiteSettings>): Promise<SiteSettings> {
  return jsonOrThrow(await fetch(`${BASE}/site-settings`, {
    ...opts, method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }));
}

export interface NewsPost { id: number; author: string; title: string; body: string; images: string[]; createdAt: string; updatedAt: string; }
export interface NewsComment { id: number; newsPostId: number; author: string; body: string; createdAt: string; }
export async function fetchNews(): Promise<NewsPost[]> {
  return jsonOrThrow(await fetch(`${BASE}/news`, opts));
}
export async function createNews(data: { title: string; body: string; images: string[] }): Promise<NewsPost> {
  return jsonOrThrow(await fetch(`${BASE}/news`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }));
}
export async function updateNews(id: number, data: { title?: string; body?: string; images?: string[] }): Promise<NewsPost> {
  return jsonOrThrow(await fetch(`${BASE}/news/${id}`, {
    ...opts, method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }));
}
export async function deleteNews(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/news/${id}`, { ...opts, method: "DELETE" }));
}
export async function fetchNewsComments(postId: number): Promise<NewsComment[]> {
  return jsonOrThrow(await fetch(`${BASE}/news/${postId}/comments`, opts));
}
export async function postNewsComment(postId: number, body: string): Promise<NewsComment> {
  return jsonOrThrow(await fetch(`${BASE}/news/${postId}/comments`, {
    ...opts, method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body }),
  }));
}
export async function deleteNewsComment(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/news/comments/${id}`, { ...opts, method: "DELETE" }));
}

export interface IpRecord {
  ip: string;
  firstSeen: string;
  lastSeen: string;
  hits: number;
  banned: boolean;
  alts: { username: string; firstSeen: string; lastSeen: string; hits: number }[];
}
export interface UserIpReport { username: string; ips: IpRecord[]; }
export async function fetchUserIps(username: string): Promise<UserIpReport> {
  return jsonOrThrow(await fetch(`${BASE}/users/${encodeURIComponent(username)}/ips`, opts));
}
export interface IpBan { id: number; ip: string; bannedBy: string; reason: string; createdAt: string; }
export async function fetchIpBans(): Promise<IpBan[]> {
  return jsonOrThrow(await fetch(`${BASE}/ip-bans`, opts));
}
export async function addIpBan(ip: string, reason?: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/ip-bans`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ip, reason: reason || "" }),
  }));
}
export async function removeIpBan(ip: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/ip-bans/${encodeURIComponent(ip)}`, { ...opts, method: "DELETE" }));
}
export interface BanEverythingResult { ok: true; username: string; bannedIps: number; totalIps: number; }
export async function banAccountAndAllIps(username: string, reason?: string): Promise<BanEverythingResult> {
  return jsonOrThrow(await fetch(`${BASE}/users/${encodeURIComponent(username)}/ban-everything`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason: reason || "" }),
  }));
}

export async function adminDeleteUser(username: string, reason?: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/users/${encodeURIComponent(username)}`, {
    ...opts, method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason: reason || "" }),
  }));
}
export async function adminUpdateAccount(username: string, data: { username?: string; password?: string }): Promise<{ username: string }> {
  return jsonOrThrow(await fetch(`${BASE}/users/${encodeURIComponent(username)}/credentials`, {
    ...opts, method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }));
}
export async function adminRemoveAvatar(username: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/users/${encodeURIComponent(username)}/avatar`, {
    ...opts,
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
  }));
}
export interface DeviceAppeal {
  id: number;
  deviceId: number;
  userId: number;
  username: string;
  message: string;
  status: string;
  adminResponse: string;
  createdAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  deviceStatus: string;
  deviceReason: string;
}
export interface UserDevice {
  deviceId: number;
  status: "active" | "flagged" | "blocked" | string;
  reason: string;
  firstSeen: string;
  lastSeen: string;
  associationFirstSeen: string;
  associationLastSeen: string;
}
export async function fetchDeviceAppeals(): Promise<DeviceAppeal[]> {
  return jsonOrThrow(await fetch(`${BASE}/device-appeals`, opts));
}
export async function fetchUserDevices(username: string): Promise<UserDevice[]> {
  const j = await jsonOrThrow(await fetch(`${BASE}/users/${encodeURIComponent(username)}/devices`, opts));
  return j.devices || [];
}
export async function resolveDeviceAppeal(id: number, decision: "approved" | "denied", response: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/device-appeals/${id}/resolve`, {
    ...opts,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision, response }),
  }));
}
export async function setDeviceStatus(deviceId: number, status: "active" | "flagged" | "blocked", reason = ""): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/devices/${deviceId}/status`, {
    ...opts,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status, reason }),
  }));
}
export async function voteDrawing(id: number, vote: -1 | 0 | 1): Promise<{ ok: true; score: number; myVote: number }> {
  return jsonOrThrow(await fetch(`${BASE}/drawings/${id}/vote`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ vote }),
  }));
}

// ----- Chat -----
export async function fetchChatPage(room: ChatRoom = "lobby", before?: number, limit = 60): Promise<{ messages: ChatMessage[]; hasMore: boolean }> {
  const params = new URLSearchParams({ room, limit: String(limit) });
  if (before) params.set("before", String(before));
  const response = await fetch(`${BASE}/chat?${params.toString()}`, opts);
  return {
    messages: await jsonOrThrow(response),
    hasMore: response.headers.get("X-Chat-Has-More") === "1",
  };
}
export async function fetchChat(room: ChatRoom = "lobby"): Promise<ChatMessage[]> {
  return (await fetchChatPage(room)).messages;
}
export async function fetchChatRoomStatuses(): Promise<ChatRoomStatus[]> {
  return jsonOrThrow(await fetch(`${BASE}/chat/rooms`, opts));
}
export async function postChat(body: string, imageUrl?: string | null, videoUrl?: string | null, replyTo?: number | null, room: ChatRoom = "lobby"): Promise<ChatMessage> {
  return jsonOrThrow(await fetch(`${BASE}/chat`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body, imageUrl: imageUrl || null, videoUrl: videoUrl || null, replyTo: replyTo ?? null, room }),
  }));
}
export async function pingTyping(room: ChatRoom = "lobby"): Promise<void> {
  try { await fetch(`${BASE}/chat/typing`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ room }) }); } catch {}
}
export async function fetchTyping(room: ChatRoom = "lobby"): Promise<string[]> {
  try { const j = await jsonOrThrow(await fetch(`${BASE}/chat/typing?room=${encodeURIComponent(room)}`, opts)); return j.typing || []; } catch { return []; }
}
export async function clearChat(): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/chat`, { ...opts, method: "DELETE" }));
}

export async function deleteChatMessage(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/chat/${id}`, { ...opts, method: "DELETE" }));
}

export interface ChatAuditEntry {
  id: number;
  action: string;
  actor: string;
  target: string;
  body: string;
  createdAt: string;
}
export async function fetchChatAudit(): Promise<ChatAuditEntry[]> {
  return jsonOrThrow(await fetch(`${BASE}/chat/audit`, opts));
}

export interface BannedUser {
  id: number;
  username: string;
  bannedBy: string;
  reason: string;
  createdAt: string;
}
export async function fetchBans(): Promise<BannedUser[]> {
  return jsonOrThrow(await fetch(`${BASE}/bans`, opts));
}
export async function addBan(username: string, reason: string): Promise<BannedUser> {
  return jsonOrThrow(await fetch(`${BASE}/bans`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, reason }),
  }));
}
export async function removeBan(username: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/bans/${encodeURIComponent(username)}`, {
    ...opts, method: "DELETE",
  }));
}

export interface ChatMute {
  id: number;
  username: string;
  mutedBy: string;
  reason: string;
  createdAt: string;
}
export async function fetchChatMutes(): Promise<ChatMute[]> {
  return jsonOrThrow(await fetch(`${BASE}/chat-mutes`, opts));
}
export async function addChatMute(username: string, reason: string): Promise<ChatMute> {
  return jsonOrThrow(await fetch(`${BASE}/chat-mutes`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, reason }),
  }));
}
export async function removeChatMute(username: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/chat-mutes/${encodeURIComponent(username)}`, {
    ...opts, method: "DELETE",
  }));
}
export async function updateChatCooldown(chatCooldownEnabled: boolean): Promise<{ chatCooldownEnabled: boolean }> {
  return jsonOrThrow(await fetch(`${BASE}/chat-settings`, {
    ...opts, method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chatCooldownEnabled }),
  }));
}

// ----- Guestbook -----
export async function fetchGuestbook(): Promise<GuestbookEntry[]> {
  return jsonOrThrow(await fetch(`${BASE}/guestbook`, opts));
}
export async function postGuestbook(body: string, author: string): Promise<GuestbookEntry> {
  return jsonOrThrow(await fetch(`${BASE}/guestbook`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body, author }),
  }));
}
export async function deleteGuestbookEntry(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/guestbook/${id}`, { ...opts, method: "DELETE" }));
}

// ----- Photos -----
export async function fetchPhotos(): Promise<SharedPhoto[]> {
  return jsonOrThrow(await fetch(`${BASE}/photos`, opts));
}
export async function uploadPhoto(dataUrl: string, caption: string): Promise<SharedPhoto> {
  return jsonOrThrow(await fetch(`${BASE}/photos`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dataUrl, caption }),
  }));
}
export async function deletePhoto(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/photos/${id}`, { ...opts, method: "DELETE" }));
}

// ----- Visits -----
export async function getVisits(): Promise<number> {
  const j = await jsonOrThrow(await fetch(`${BASE}/visits`, opts));
  return j.count ?? 0;
}
export async function pingVisit(): Promise<number> {
  const j = await jsonOrThrow(await fetch(`${BASE}/visits`, { ...opts, method: "POST" }));
  return j.count ?? 0;
}

// ----- Forum -----
export interface ForumThread { id: number; title: string; author: string; createdAt: string; lastActivityAt?: string; pinned?: boolean; postCount: number; hasPassword?: boolean; }
export interface ForumPost { id: number; threadId: number; author: string; body: string; imageUrl?: string | null; createdAt: string; }
export async function fetchThreads(): Promise<ForumThread[]> {
  return jsonOrThrow(await fetch(`${BASE}/forum/threads`, opts));
}
export async function fetchThread(id: number): Promise<{ thread: ForumThread; posts: ForumPost[] }> {
  return jsonOrThrow(await fetch(`${BASE}/forum/threads/${id}`, opts));
}
export async function fetchThreadOrLock(id: number): Promise<{ ok: true; thread: ForumThread; posts: ForumPost[] } | { ok: false; needsPassword: true; thread: ForumThread }> {
  const r = await fetch(`${BASE}/forum/threads/${id}`, opts);
  const j = await r.json();
  if (r.ok) return { ok: true, ...j };
  if (j?.needsPassword) return { ok: false, needsPassword: true, thread: j.thread };
  throw new Error(j?.error || `HTTP ${r.status}`);
}
export async function createThread(title: string, body: string): Promise<ForumThread> {
  return jsonOrThrow(await fetch(`${BASE}/forum/threads`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, body }),
  }));
}
export async function postReply(threadId: number, body: string, imageUrl?: string | null): Promise<ForumPost> {
  return jsonOrThrow(await fetch(`${BASE}/forum/threads/${threadId}/posts`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body, imageUrl: imageUrl || null }),
  }));
}
export async function deleteForumPost(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/forum/posts/${id}`, { ...opts, method: "DELETE" }));
}
export async function deleteForumThread(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/forum/threads/${id}`, { ...opts, method: "DELETE" }));
}
export async function pinForumThread(id: number, pinned: boolean): Promise<ForumThread> {
  return jsonOrThrow(await fetch(`${BASE}/forum/threads/${id}/pin`, {
    ...opts, method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pinned }),
  }));
}

// ----- Synced YouTube -----
export interface YouTubeQueueItem {
  id: string;
  videoId: string;
  addedBy: string;
  addedAt: string;
}
export interface YouTubeSync {
  videoId: string;
  startedAt: string;
  setBy: string;
  serverNow: string;
  queue: YouTubeQueueItem[];
  skipCount: number;
  totalVotes: number;
  myVote: "skip" | "keep" | null;
  canManage: boolean;
}
export async function getYouTubeSync(): Promise<YouTubeSync> {
  return jsonOrThrow(await fetch(`${BASE}/youtube/sync`, opts));
}
export async function setYouTubeSync(videoId: string): Promise<YouTubeSync> {
  return jsonOrThrow(await fetch(`${BASE}/youtube/sync`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ videoId }),
  }));
}
export async function addYouTubeQueue(videoId: string): Promise<YouTubeSync> {
  return jsonOrThrow(await fetch(`${BASE}/youtube/queue`, {
    ...opts, method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ videoId }),
  }));
}
export async function reorderYouTubeQueue(queue: string[]): Promise<YouTubeSync> {
  return jsonOrThrow(await fetch(`${BASE}/youtube/queue`, {
    ...opts, method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ queue }),
  }));
}
export async function removeYouTubeQueueItem(itemId: string): Promise<YouTubeSync> {
  return jsonOrThrow(await fetch(`${BASE}/youtube/queue/${encodeURIComponent(itemId)}`, {
    ...opts, method: "DELETE",
  }));
}
export async function voteYouTubeSkip(vote: "skip" | "keep"): Promise<YouTubeSync> {
  return jsonOrThrow(await fetch(`${BASE}/youtube/skip-vote`, {
    ...opts, method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ vote }),
  }));
}

// ----- Blackjack -----
export interface BJState {
  tableId?: number;
  phase: "waiting" | "playing" | "dealer" | "done";
  dealerHand: { r: string; s: string }[];
  dealerValue: number;
  players: { username: string; hand: { r: string; s: string }[]; value: number; status: string; bet: number }[];
  currentTurn: number;
  log: string[];
  deckRemaining: number;
  turnStartedAt?: number;
  serverNow?: number;
}
export async function bjState(): Promise<BJState> { return jsonOrThrow(await fetch(`${BASE}/blackjack`, opts)); }
export async function bjJoin(): Promise<BJState> { return jsonOrThrow(await fetch(`${BASE}/blackjack/join`, { ...opts, method: "POST" })); }
export async function bjLeave(): Promise<BJState> { return jsonOrThrow(await fetch(`${BASE}/blackjack/leave`, { ...opts, method: "POST" })); }
export async function bjDeal(): Promise<BJState> { return jsonOrThrow(await fetch(`${BASE}/blackjack/deal`, { ...opts, method: "POST" })); }
export async function bjHit(): Promise<BJState> { return jsonOrThrow(await fetch(`${BASE}/blackjack/hit`, { ...opts, method: "POST" })); }
export async function bjStand(): Promise<BJState> { return jsonOrThrow(await fetch(`${BASE}/blackjack/stand`, { ...opts, method: "POST" })); }
export async function bjSkip(): Promise<BJState> { return jsonOrThrow(await fetch(`${BASE}/blackjack/skip`, { ...opts, method: "POST" })); }
export async function bjReset(): Promise<BJState> { return jsonOrThrow(await fetch(`${BASE}/blackjack/reset`, { ...opts, method: "POST" })); }

// ----- Flappy -----
export interface FlappyPlayer { username: string; y: number; score: number; alive: boolean; updatedAt: string; }
export interface FlappyScore { id: number; username: string; score: number; createdAt: string; }
export async function flappyState(): Promise<{ players: FlappyPlayer[]; top: FlappyScore[] }> {
  return jsonOrThrow(await fetch(`${BASE}/flappy/state`, opts));
}
export async function flappyTick(y: number, score: number, alive: boolean): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/flappy/tick`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ y, score, alive }),
  }));
}
export async function flappyScore(score: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/flappy/score`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ score }),
  }));
}

// ----- Ranks -----
export interface Rank { id: number; name: string; color: string; permissions: string[]; tier: number; siteStorageLimitBytes: number; }
export async function fetchRanks(): Promise<Rank[]> { return jsonOrThrow(await fetch(`${BASE}/ranks`, opts)); }
export async function createRank(name: string, color: string, permissions: string[], tier: number, siteStorageLimitBytes = 1024 ** 3): Promise<Rank> {
  return jsonOrThrow(await fetch(`${BASE}/ranks`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, color, permissions, tier, siteStorageLimitBytes }) }));
}
export async function updateRank(currentName: string, data: { name?: string; color: string; permissions: string[]; tier: number; siteStorageLimitBytes: number }): Promise<Rank> {
  return jsonOrThrow(await fetch(`${BASE}/ranks/${encodeURIComponent(currentName)}`, {
    ...opts,
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }));
}
export async function deleteRank(name: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/ranks/${encodeURIComponent(name)}`, { ...opts, method: "DELETE" }));
}
export async function assignRank(username: string, rank: string | null): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/ranks/assign`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, rank }) }));
}

// ----- Forum (passwords) -----
export async function createThreadWithOpts(title: string, body: string, password?: string): Promise<ForumThread> {
  return jsonOrThrow(await fetch(`${BASE}/forum/threads`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, body, password: password || undefined }) }));
}
export async function unlockThread(id: number, password: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/forum/threads/${id}/unlock`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) }));
}

// ----- DMs -----
/** How the message that brings an invitation to a Social room begins (api-server/src/lib/room-invites.ts). */
export const isRoomInvite = (body?: string) => !!body?.startsWith("You're invited to the room ");
export interface DMContact { username: string; avatarUrl: string | null; rank: string | null; isAdmin: boolean; }
export interface DMMessage { id: number; fromUser: string; toUser: string; groupId?: number | null; body: string; createdAt: string; roomInvite?: { roomName: string; state: "waiting" | "joined" | "over" }; }
export interface DMConversation { partner: string; lastBody: string; lastAt: string; unread: number; }
export async function fetchDMContacts(): Promise<DMContact[]> { return jsonOrThrow(await fetch(`${BASE}/dms/contacts`, opts)); }
export async function fetchDMConversations(): Promise<DMConversation[]> { return jsonOrThrow(await fetch(`${BASE}/dms`, opts)); }
export async function fetchDMs(other: string): Promise<DMMessage[]> { return jsonOrThrow(await fetch(`${BASE}/dms/${encodeURIComponent(other)}`, opts)); }
export async function markDMsRead(other: string): Promise<void> {
  await fetch(`${BASE}/dms/${encodeURIComponent(other)}/read`, { ...opts, method: "POST" });
}
export async function sendDM(other: string, body: string): Promise<DMMessage> {
  return jsonOrThrow(await fetch(`${BASE}/dms/${encodeURIComponent(other)}`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) }));
}
export interface DMGroup { id: number; name: string; createdBy: string; members: string[]; lastBody: string; lastAt: string; unread: number; }
export async function fetchDMGroups(): Promise<DMGroup[]> { return jsonOrThrow(await fetch(`${BASE}/dms/groups`, opts)); }
export async function createDMGroup(name: string, members: string[]): Promise<DMGroup> {
  return jsonOrThrow(await fetch(`${BASE}/dms/groups`, {
    ...opts, method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, members }),
  }));
}
export async function fetchDMGroupMessages(id: number): Promise<DMMessage[]> {
  return jsonOrThrow(await fetch(`${BASE}/dms/groups/${id}`, opts));
}
export async function sendDMGroup(id: number, body: string): Promise<DMMessage> {
  return jsonOrThrow(await fetch(`${BASE}/dms/groups/${id}`, {
    ...opts, method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body }),
  }));
}
export async function markDMGroupRead(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/dms/groups/${id}/read`, { ...opts, method: "POST" }));
}
export interface DMReport { id: number; messageId: number; reporter: string; reason: string; status: string; createdAt: string; reviewedAt: string | null; message: DMMessage | null; }
export async function reportDM(messageId: number, reason: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/dms/report`, {
    ...opts, method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messageId, reason }),
  }));
}
export async function fetchDMReports(): Promise<DMReport[]> { return jsonOrThrow(await fetch(`${BASE}/dms/moderation/reports`, opts)); }
export async function fetchAllDMs(): Promise<DMMessage[]> { return jsonOrThrow(await fetch(`${BASE}/dms/moderation/messages`, opts)); }
export async function resolveDMReport(id: number, status: "resolved" | "dismissed"): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/dms/moderation/reports/${id}`, {
    ...opts, method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  }));
}
export async function deleteDMMessage(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/dms/moderation/messages/${id}`, { ...opts, method: "DELETE" }));
}

// ----- Polls -----
export interface Poll { id: number; question: string; creator: string; options: { id: number; label: string }[]; votes: Record<string, number>; createdAt: string; }
export async function fetchPolls(): Promise<Poll[]> { return jsonOrThrow(await fetch(`${BASE}/polls`, opts)); }
export async function createPoll(question: string, options: string[]): Promise<Poll> {
  return jsonOrThrow(await fetch(`${BASE}/polls`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, options }) }));
}
export async function votePoll(id: number, optionId: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/polls/${id}/vote`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ optionId }) }));
}
export async function deletePoll(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/polls/${id}`, { ...opts, method: "DELETE" }));
}

// ----- Music -----
export interface Track { id: number; uploader: string; title: string; createdAt: string; }
export async function fetchTracks(): Promise<Track[]> { return jsonOrThrow(await fetch(`${BASE}/music`, opts)); }
export async function fetchTrackAudio(id: number): Promise<string> {
  const j = await jsonOrThrow(await fetch(`${BASE}/music/${id}/audio`, opts));
  return j.dataUrl;
}
export async function uploadTrack(title: string, dataUrl: string): Promise<Track> {
  return jsonOrThrow(await fetch(`${BASE}/music`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, dataUrl }) }));
}
export async function deleteTrack(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/music/${id}`, { ...opts, method: "DELETE" }));
}
export interface MusicPlaylist {
  id: number;
  name: string;
  createdBy: string;
  trackIds: number[];
  createdAt: string;
  tracks: Track[];
}
export async function fetchPlaylists(): Promise<MusicPlaylist[]> {
  return jsonOrThrow(await fetch(`${BASE}/music/playlists`, opts));
}
export async function createPlaylist(name: string): Promise<MusicPlaylist> {
  return jsonOrThrow(await fetch(`${BASE}/music/playlists`, {
    ...opts, method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  }));
}
export async function updatePlaylistTracks(id: number, trackIds: number[]): Promise<MusicPlaylist> {
  return jsonOrThrow(await fetch(`${BASE}/music/playlists/${id}`, {
    ...opts, method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trackIds }),
  }));
}
export async function deletePlaylist(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/music/playlists/${id}`, { ...opts, method: "DELETE" }));
}

// ----- User pages -----
export type UserPageElement =
  | { type: "text"; x: number; y: number; w: number; h: number; content: string; color: string; size: number }
  | { type: "image"; x: number; y: number; w: number; h: number; url: string }
  | { type: "embed"; x: number; y: number; w: number; h: number; url: string };
export interface UserPage { dataUrl: string; elements?: UserPageElement[]; updatedAt: string; }
export async function fetchUserPage(username: string): Promise<UserPage | null> {
  const j = await jsonOrThrow(await fetch(`${BASE}/userpages/${encodeURIComponent(username)}`, opts));
  return j.page;
}
export async function saveUserPage(dataUrl: string, elements: UserPageElement[] = []): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/userpages`, { ...opts, method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dataUrl, elements }) }));
}
export async function clearUserPage(username: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/userpages/${encodeURIComponent(username)}`, { ...opts, method: "DELETE" }));
}
export async function voteUserPage(username: string, vote: boolean): Promise<{ upvotes: number; myVote: boolean }> {
  return jsonOrThrow(await fetch(`${BASE}/userpages/${encodeURIComponent(username)}/vote`, {
    ...opts, method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ vote }),
  }));
}

export interface SocialPost {
  id: number;
  author: string;
  body: string;
  mediaUrl: string | null;
  mediaType: string | null;
  likes: number;
  myLike: boolean;
  comments: number;
  reposts: number;
  myRepost: boolean;
  authorFollowed: boolean;
  repostedBy?: string | null;
  createdAt: string;
}
export interface SocialComment {
  id: number;
  postId: number;
  parentCommentId: number | null;
  author: string;
  body: string;
  createdAt: string;
  likes: number;
  myLike: boolean;
  reposts: number;
  myRepost: boolean;
}
export interface SocialNotification { id: number; username: string; actor: string; postId: number | null; kind: string; createdAt: string; readAt: string | null; }
export interface NetworkNewsItem { id: number; author: string; title: string; body: string; createdAt: string; }
export async function fetchNetworkNews(): Promise<NetworkNewsItem[]> {
  return jsonOrThrow(await fetch(`${BASE}/social/network-news`, opts));
}
export async function createNetworkNews(title: string, body: string): Promise<NetworkNewsItem> {
  return jsonOrThrow(await fetch(`${BASE}/social/network-news`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, body }) }));
}
export async function deleteNetworkNews(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/social/network-news/${id}`, { ...opts, method: "DELETE" }));
}
export interface TrendingTag { tag: string; count: number; }
export interface SocialProfile {
  username: string;
  avatarUrl: string | null;
  bio: string;
  rank: string | null;
  followers: number;
  following: number;
  isFollowing: boolean;
  posts: SocialPost[];
}
export async function fetchSocialFeed(mode: "for-you" | "following"): Promise<SocialPost[]> {
  return jsonOrThrow(await fetch(`${BASE}/social/feed?mode=${mode}`, opts));
}
export async function fetchSocialSearch(q: string): Promise<SocialPost[]> {
  return jsonOrThrow(await fetch(`${BASE}/social/search?q=${encodeURIComponent(q)}`, opts));
}
export async function fetchSocialHashtag(tag: string): Promise<SocialPost[]> {
  return jsonOrThrow(await fetch(`${BASE}/social/hashtag/${encodeURIComponent(tag)}`, opts));
}
export async function fetchLikedSocialPosts(): Promise<SocialPost[]> {
  return jsonOrThrow(await fetch(`${BASE}/social/liked`, opts));
}
export async function fetchSocialNotifications(): Promise<SocialNotification[]> {
  return jsonOrThrow(await fetch(`${BASE}/social/notifications`, opts));
}
export async function fetchSocialTrending(): Promise<TrendingTag[]> {
  return jsonOrThrow(await fetch(`${BASE}/social/trending`, opts));
}
export async function fetchSocialComments(id: number): Promise<SocialComment[]> {
  return jsonOrThrow(await fetch(`${BASE}/social/posts/${id}/comments`, opts));
}
export async function createSocialComment(id: number, body: string, parentCommentId?: number): Promise<SocialComment> {
  return jsonOrThrow(await fetch(`${BASE}/social/posts/${id}/comments`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body, parentCommentId }) }));
}
export async function toggleSocialCommentLike(id: number): Promise<{ liked: boolean }> {
  return jsonOrThrow(await fetch(`${BASE}/social/comments/${id}/like`, { ...opts, method: "POST" }));
}
export async function toggleSocialCommentRepost(id: number): Promise<{ reposted: boolean }> {
  return jsonOrThrow(await fetch(`${BASE}/social/comments/${id}/repost`, { ...opts, method: "POST" }));
}
export async function toggleSocialRepost(id: number): Promise<{ reposted: boolean }> {
  return jsonOrThrow(await fetch(`${BASE}/social/posts/${id}/repost`, { ...opts, method: "POST" }));
}
export async function fetchSocialProfile(username: string): Promise<SocialProfile> {
  return jsonOrThrow(await fetch(`${BASE}/social/profile/${encodeURIComponent(username)}`, opts));
}
export async function createSocialPost(body: string, mediaDataUrl?: string): Promise<SocialPost> {
  return jsonOrThrow(await fetch(`${BASE}/social/posts`, {
    ...opts, method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body, mediaDataUrl }),
  }));
}
export async function createSladenatorBotTestPost(): Promise<SocialPost> {
  return jsonOrThrow(await fetch(`${BASE}/social/bot/test-post`, { ...opts, method: "POST" }));
}
export interface NetworkBotRuntimeStatus {
  schedulerActive: boolean;
  checking: boolean;
  startedAt: string | null;
  lastCheckAt: string | null;
  lastSuccessfulCheckAt: string | null;
  lastError: string | null;
}
export async function fetchNetworkBotRuntimeStatus(): Promise<NetworkBotRuntimeStatus> {
  return jsonOrThrow(await fetch(`${BASE}/social/bot/status`, opts));
}
export async function deleteSocialPost(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/social/posts/${id}`, { ...opts, method: "DELETE" }));
}
export async function toggleSocialPostLike(id: number): Promise<{ ok: boolean; liked: boolean }> {
  return jsonOrThrow(await fetch(`${BASE}/social/posts/${id}/like`, { ...opts, method: "POST" }));
}
export async function toggleSocialFollow(username: string, follow: boolean): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/social/follow/${encodeURIComponent(username)}`, {
    ...opts, method: follow ? "POST" : "DELETE",
  }));
}
export async function migrateLegacyMyPage(): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/social/migrate-page`, { ...opts, method: "POST" }));
}

// ----- Wiki -----
export interface WikiPageSummary {
  slug: string;
  title: string;
  updatedBy: string;
  updatedAt: string;
  excerpt: string;
}
export interface WikiAsset {
  id: number;
  fileName: string;
  contentType: string;
  size: number;
  uploadedBy: string;
  createdAt: string;
  url: string;
}
export interface WikiPageRecord {
  slug: string;
  title: string;
  content: string;
  createdBy: string;
  updatedBy: string;
  updatedAt: string;
}
export async function fetchWikiPages(): Promise<WikiPageSummary[]> {
  return jsonOrThrow(await fetch(`${BASE}/wiki/pages`, opts));
}
export async function fetchWikiPage(slug: string): Promise<{ page: WikiPageRecord; assets: WikiAsset[] }> {
  return jsonOrThrow(await fetch(`${BASE}/wiki/pages/${encodeURIComponent(slug)}`, opts));
}
export async function createWikiPage(title: string, content: string): Promise<{ page: WikiPageRecord; assets: WikiAsset[] }> {
  return jsonOrThrow(await fetch(`${BASE}/wiki/pages`, {
    ...opts, method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, content }),
  }));
}
export async function updateWikiPage(slug: string, title: string, content: string): Promise<{ page: WikiPageRecord; assets: WikiAsset[] }> {
  return jsonOrThrow(await fetch(`${BASE}/wiki/pages/${encodeURIComponent(slug)}`, {
    ...opts, method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, content }),
  }));
}
export async function deleteWikiPage(slug: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/wiki/pages/${encodeURIComponent(slug)}`, { ...opts, method: "DELETE" }));
}
export async function uploadWikiAsset(slug: string, fileName: string, dataUrl: string): Promise<WikiAsset> {
  return jsonOrThrow(await fetch(`${BASE}/wiki/pages/${encodeURIComponent(slug)}/assets`, {
    ...opts, method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName, dataUrl }),
  }));
}
export async function deleteWikiAsset(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/wiki/assets/${id}`, { ...opts, method: "DELETE" }));
}

// ----- Hosted user sites -----
export interface HostedSiteFile {
  path: string;
  contentType: string;
  size: number;
  updatedAt: string;
}
export interface HostedSiteInfo {
  exists: boolean;
  active: boolean;
  entryPath?: string;
  updatedAt?: string;
  files?: HostedSiteFile[];
  totalBytes?: number;
  quotaBytes?: number;
  canCreate?: boolean;
  canRunJs?: boolean;
}
export async function fetchHostedSite(username: string): Promise<HostedSiteInfo> {
  return jsonOrThrow(await fetch(`${BASE}/custom-sites/${encodeURIComponent(username)}`, opts));
}
export async function createHostedSite(username: string): Promise<HostedSiteInfo> {
  return jsonOrThrow(await fetch(`${BASE}/custom-sites/${encodeURIComponent(username)}`, {
    ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  }));
}
export async function updateHostedSite(username: string, settings: { active?: boolean; entryPath?: string }): Promise<HostedSiteInfo> {
  return jsonOrThrow(await fetch(`${BASE}/custom-sites/${encodeURIComponent(username)}`, {
    ...opts, method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings),
  }));
}
export async function uploadHostedSiteFile(username: string, filePath: string, dataBase64: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/custom-sites/${encodeURIComponent(username)}/file`, {
    ...opts, method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: filePath, dataBase64 }),
  }));
}
export async function deleteHostedSiteFile(username: string, filePath: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/custom-sites/${encodeURIComponent(username)}/file`, {
    ...opts, method: "DELETE", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: filePath }),
  }));
}
export async function deleteHostedSite(username: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/custom-sites/${encodeURIComponent(username)}`, { ...opts, method: "DELETE" }));
}

// ----- Cafe -----
export interface CafePresence { username: string; x: number; y: number; avatar: any; lastSeen: string; afk?: boolean; }
export interface CafeChatMsg { id: number; author: string; body: string; createdAt: string; }
export interface CafeReaction { from: string; to: string; emoji: string; expiresAt: number; }
export interface CafePoke { from: string; to: string; expiresAt: number; }
export interface CafeState { presence: CafePresence[]; chat: CafeChatMsg[]; theme: string; reactions: CafeReaction[]; pokes: CafePoke[]; }
export async function fetchCafeState(): Promise<CafeState> { return jsonOrThrow(await fetch(`${BASE}/cafe/state`, opts)); }
export async function moveCafe(x: number, y: number, avatar: any): Promise<void> {
  await fetch(`${BASE}/cafe/move`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ x, y, avatar }) });
}
export async function sayCafe(body: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/cafe/say`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) }));
}
export async function reactCafe(target: string, emoji: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/cafe/react`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target, emoji }) }));
}
export async function pokeCafe(target: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/cafe/poke`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target }) }));
}
export async function setCafeTheme(theme: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/cafe/theme`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ theme }) }));
}
export async function leaveCafe(): Promise<void> {
  try { await fetch(`${BASE}/cafe/leave`, { ...opts, method: "POST" }); } catch {}
}

export interface CafeAvatar { color: string; hat: string; accessory: string | null; }
export async function fetchCafeAvatar(): Promise<Partial<CafeAvatar>> {
  const j = await jsonOrThrow(await fetch(`${BASE}/cafe/avatar`, opts)) as { avatar: Partial<CafeAvatar> };
  return j.avatar || {};
}
export async function saveCafeAvatar(avatar: CafeAvatar): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/cafe/avatar`, {
    ...opts, method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ avatar }),
  }));
}

export interface CafeRoom { id: number; slug: string; name: string; backgroundDataUrl: string; floorColor: string; createdBy: string; createdAt: string; }
export async function fetchCafeRooms(): Promise<CafeRoom[]> {
  return jsonOrThrow(await fetch(`${BASE}/cafe-rooms`, opts));
}
export async function createCafeRoom(data: { slug: string; name: string; backgroundDataUrl: string; floorColor?: string }): Promise<CafeRoom> {
  return jsonOrThrow(await fetch(`${BASE}/cafe-rooms`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }));
}
export async function deleteCafeRoom(slug: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/cafe-rooms/${encodeURIComponent(slug)}`, { ...opts, method: "DELETE" }));
}

export type CafeObjectAction = "teleport" | "message" | "url";
export interface CafeObject {
  id: number;
  room: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  emoji: string | null;
  drawingDataUrl: string | null;
  actionType: CafeObjectAction;
  actionValue: string;
  createdBy: string;
  createdAt: string;
}
export async function fetchCafeObjects(room: string): Promise<CafeObject[]> {
  return jsonOrThrow(await fetch(`${BASE}/cafe-objects?room=${encodeURIComponent(room)}`, opts));
}
export async function createCafeObject(data: Omit<CafeObject, "id" | "createdBy" | "createdAt">): Promise<CafeObject> {
  return jsonOrThrow(await fetch(`${BASE}/cafe-objects`, {
    ...opts, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }));
}
export async function updateCafeObject(id: number, patch: Partial<Omit<CafeObject, "id" | "createdBy" | "createdAt">>): Promise<CafeObject> {
  return jsonOrThrow(await fetch(`${BASE}/cafe-objects/${id}`, {
    ...opts, method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  }));
}
export async function deleteCafeObject(id: number): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/cafe-objects/${id}`, { ...opts, method: "DELETE" }));
}

// ----- Chess -----
export interface ChessLobby { id: number; name: string; hostUser: string; whiteUser: string | null; blackUser: string | null; fen: string; moves: string[]; status: string; winner: string | null; chat: { author: string; body: string; at: number }[]; updatedAt: string; createdAt: string; }
export async function fetchChessLobbies(): Promise<ChessLobby[]> { return jsonOrThrow(await fetch(`${BASE}/chess/lobbies`, opts)); }
export async function createChessLobby(name: string): Promise<ChessLobby> {
  return jsonOrThrow(await fetch(`${BASE}/chess/lobbies`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) }));
}
export async function fetchChessLobby(id: number): Promise<ChessLobby> { return jsonOrThrow(await fetch(`${BASE}/chess/lobbies/${id}`, opts)); }
export async function joinChessLobby(id: number): Promise<void> { await jsonOrThrow(await fetch(`${BASE}/chess/lobbies/${id}/join`, { ...opts, method: "POST" })); }
export async function moveChess(id: number, uci: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/chess/lobbies/${id}/move`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ uci }) }));
}
export async function resignChess(id: number): Promise<void> { await jsonOrThrow(await fetch(`${BASE}/chess/lobbies/${id}/resign`, { ...opts, method: "POST" })); }
export async function chatChess(id: number, body: string): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/chess/lobbies/${id}/chat`, { ...opts, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) }));
}
export async function fetchChessMoves(id: number): Promise<string[]> {
  const j = await jsonOrThrow(await fetch(`${BASE}/chess/lobbies/${id}/moves`, opts));
  return j.moves || [];
}

export interface DiagnosticsError {
  id: number;
  timestamp: string;
  method: string;
  url: string;
  message: string;
  stack: string | null;
  user: string | null;
}

export async function fetchDiagnosticsErrors(): Promise<DiagnosticsError[]> {
  const j = await jsonOrThrow(await fetch(`${BASE}/diagnostics/errors`, opts));
  return j.errors || [];
}

export async function clearDiagnosticsErrors(): Promise<void> {
  await jsonOrThrow(await fetch(`${BASE}/diagnostics/errors`, { ...opts, method: "DELETE" }));
}

export interface DiagnosticsTableCheck {
  label: string;
  table: string;
  ok: boolean;
  count: number | null;
  error: string | null;
}

export interface DiagnosticsHealth {
  ok: boolean;
  ranAt: string;
  durationMs: number;
  dbConnected: boolean;
  dbError: string | null;
  serverTime: string | null;
  postgresVersion: string | null;
  tables: DiagnosticsTableCheck[];
  sessions: { total: number | null; active: number | null; expired: number | null; error: string | null };
  adminCount: number | null;
  adminError: string | null;
}

export async function runDiagnosticsHealthcheck(): Promise<DiagnosticsHealth> {
  return jsonOrThrow(await fetch(`${BASE}/diagnostics/healthcheck`, opts));
}

export interface DiagnosticsTestStep {
  name: string;
  ok: boolean;
  skipped: boolean;
  durationMs: number;
  detail: string | null;
  error: string | null;
}

export interface DiagnosticsTestResult {
  ok: boolean;
  ranAt: string;
  author: string;
  steps: DiagnosticsTestStep[];
}

export async function runDiagnosticsDrawingTest(): Promise<DiagnosticsTestResult> {
  return jsonOrThrow(await fetch(`${BASE}/diagnostics/test-drawing`, { ...opts, method: "POST" }));
}

export interface DiagnosticsSchemaColumnDrift {
  name: string;
  expectedType: string;
  actualType: string | null;
}

export interface DiagnosticsSchemaTableDrift {
  table: string;
  exists: boolean;
  missingColumns: DiagnosticsSchemaColumnDrift[];
  extraColumns: string[];
}

export interface DiagnosticsSchemaDrift {
  ok: boolean;
  ranAt: string;
  durationMs: number;
  totalTables: number;
  driftedTables: number;
  tables: DiagnosticsSchemaTableDrift[];
  error: string | null;
}

export async function runDiagnosticsSchemaDrift(): Promise<DiagnosticsSchemaDrift> {
  return jsonOrThrow(await fetch(`${BASE}/diagnostics/schema-drift`, opts));
}

export interface DiagnosticsHealResult {
  ok: boolean;
  ranAt: string;
  durationMs: number;
}

export async function runDiagnosticsHealSchema(): Promise<DiagnosticsHealResult> {
  return jsonOrThrow(await fetch(`${BASE}/diagnostics/heal-schema`, { ...opts, method: "POST" }));
}
