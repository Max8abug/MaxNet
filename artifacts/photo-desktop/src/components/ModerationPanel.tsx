import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { addBan, addChatMute, banAccountAndAllIps, fetchUserIps, removeBan, removeChatMute, updateSiteSettings, type UserIpReport } from "@/lib/api";
import { watchAccount } from "@/lib/account-sync";
import { useAuth } from "@/lib/auth-store";
import { formatLocalDate } from "@/lib/dates";
import "./AccountTerminal.css";
import "./ModerationPanel.css";

type Reason = { rule: string; label: string; match: string };
type Flag = {
  id: number; source: string; itemId: number; label: string; author: string; place: string; body: string; reasons: Reason[]; severity: number;
  status: "open" | "dismissed" | "handled" | "removed"; createdAt: string; reviewedAt: string | null; reviewedBy: string | null;
  unverified: boolean; private: boolean; banned: boolean; muted: boolean; hasChat: boolean; remove: string | null;
};
type Line = { id: number; source: string; author: string; body: string; at: string; picture: string | null; unverified: boolean; flagged: boolean; remove: string | null };
type Chat = { older: boolean; newer: boolean; items: Line[] };
type Post = { id: number; source: string; label: string; author: string; body: string; at: string; place: string; picture: string | null; unverified: boolean; remove: string | null };
type Person = { id: number; username: string; isAdmin: boolean; rank: string | null; bio: string; createdAt: string; lastSeen: string; banReason: string | null; banned: boolean; muted: boolean; flags: number };
type Summary = { open: number; urgent: number; online: number; joined: number; posts: number; checkedAt: string | null; failed: string[]; addresses: string | null };
type Run = (action: () => Promise<unknown>, done: string) => Promise<boolean>;
type Page = { busy: boolean; run: Run; tick: number; openPerson: (name: string) => void; openChat: (flag: Flag) => void };

const TABS = ["Flagged", "Recent posts", "People", "Bans", "Blocked words", "History"] as const;
type Tab = (typeof TABS)[number];
const LEVELS = ["", "Look", "Serious", "Urgent"];

class Refused extends Error { constructor(message: string, readonly status: number) { super(message); } }
async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method, credentials: "include", ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result === null) throw new Refused(result?.error || "The server did not answer. Try again.", response.status);
  return result;
}

/** Loads `path`, again whenever `tick` changes, and keeps the last answer if a later try fails. */
function useLoad<T>(path: string | null, tick: number) {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string }>({ path: null, data: null, error: "" });
  useEffect(() => {
    if (path === null) return;
    let alive = true;
    call<T>(path).then((data) => { if (alive) setState({ path, data, error: "" }); })
      .catch((error) => { if (alive) setState((old) => ({ path, data: old.path === path ? old.data : null, error: error.message })); });
    return () => { alive = false; };
  }, [path, tick]);
  return state.path === path ? state : { data: null, error: "" };
}

/** Takes a post down and closes its flags. A post that is already gone counts as taken down. */
async function takeDown(item: { source: string; itemId: number; remove: string | null }) {
  try { await call(item.remove!, "DELETE"); } catch (error) { if (!(error instanceof Refused && error.status === 404)) throw error; }
  await call("/moderation/panel/review", "POST", { source: item.source, itemId: item.itemId, status: "removed" });
}

function Loading({ error }: { error: string }) { return <p role="status">{error || "READING..."}</p>; }

function PersonButtons({ name, banned, muted, busy, run }: { name: string; banned: boolean; muted: boolean; busy: boolean; run: Run }) {
  const reason = (what: string) => window.prompt(`${what}\n\nReason (they may see this, can be empty):`, "");
  return (
    <>
      <button className="at-key" disabled={busy} onClick={() => {
        if (muted) { void run(() => removeChatMute(name), `${name} can use the chatroom again.`); return; }
        const why = reason(`Stop ${name} from writing in the chatroom?`);
        if (why !== null) void run(() => addChatMute(name, why), `${name} is muted in the chatroom.`);
      }}>{muted ? "Unmute" : "Mute"}</button>
      <button className="at-key" disabled={busy} onClick={() => {
        if (banned) { if (window.confirm(`Lift the ban on ${name}?`)) void run(() => removeBan(name), `${name} is no longer banned.`); return; }
        const why = reason(`Ban ${name} from the site?`);
        if (why !== null) void run(() => addBan(name, why), `${name} is banned.`);
      }}>{banned ? "Unban" : "Ban"}</button>
    </>
  );
}

/** The text with the words that set off a rule marked, when they can be found in it as written. */
function Marked({ text, words }: { text: string; words: string[] }) {
  const lower = text.toLowerCase();
  const spans = lower.length !== text.length ? [] : words.filter(Boolean).map((word) => [lower.indexOf(word.toLowerCase()), word.length] as const)
    .filter(([start]) => start >= 0).sort((a, b) => a[0] - b[0]);
  const parts = [];
  let end = 0;
  for (const [start, length] of spans) {
    if (start < end) continue;
    parts.push(text.slice(end, start), <mark key={start}>{text.slice(start, start + length)}</mark>);
    end = start + length;
  }
  return <>{parts}{text.slice(end)}</>;
}

function FlagCard({ flag, busy, run, openPerson, openChat }: { flag: Flag } & Omit<Page, "tick">) {
  const account = flag.source === "account";
  const close = (status: Flag["status"], done: string) => run(() => call("/moderation/panel/review", "POST", { flag: flag.id, status }), done);
  return (
    <article className={`mp-card mp-level-${flag.status === "open" ? flag.severity : 0}`} data-testid={`flag-${flag.source}`}>
      <header>
        <strong>{LEVELS[flag.severity]}</strong>
        <span>{flag.label}{flag.place && `: ${flag.place}`}{flag.private && " (private)"}</span>
        <time dateTime={flag.createdAt}>{formatLocalDate(flag.createdAt, { dateStyle: "short", timeStyle: "short" })}</time>
      </header>
      <ul>{flag.reasons.map((reason) => <li key={reason.rule}>{reason.label}{reason.rule === "reported" && ` (${reason.match})`}</li>)}</ul>
      <p className="mp-said">
        {flag.unverified ? <b>{flag.author} <span className="at-dim">(name not checked)</span></b> : <button onClick={() => openPerson(flag.author)}>{flag.author}</button>}
        {flag.banned && !flag.unverified && <em> banned</em>}{flag.muted && !flag.unverified && <em> muted</em>}
        {account || !flag.body ? " " : ": "}
        {flag.body ? <Marked text={flag.body} words={flag.reasons.filter((r) => r.rule !== "reported").map((r) => r.match)} /> : <span className="at-dim">(text wiped a month after review)</span>}
      </p>
      {flag.hasChat && <div className="at-row"><button className="at-key" onClick={() => openChat(flag)}>Open chat</button></div>}
      {flag.status === "open" ? (
        <div className="at-row">
          {flag.remove && <button className="at-key at-main" disabled={busy} onClick={() => {
            const topic = flag.source === "thread" ? "Delete this whole topic, with every reply?" : flag.source === "page" ? `Delete all of ${flag.author}'s personal page?` : flag.source === "bio" ? `Clear ${flag.author}'s bio?` : "Delete this for everyone?";
            if (window.confirm(topic)) void run(() => takeDown(flag), "Deleted.");
          }}>Delete it</button>}
          {!flag.unverified && <PersonButtons name={flag.author} banned={flag.banned} muted={flag.muted} busy={busy} run={run} />}
          <span className="mp-gap" />
          <button className="at-key" disabled={busy} onClick={() => void close("handled", "Marked as dealt with.")}>Dealt with</button>
          <button className="at-key" disabled={busy} onClick={() => void close("dismissed", "Dismissed. The same text will not be flagged again.")}>It's fine</button>
        </div>
      ) : (
        <p className="at-dim">{{ dismissed: "Dismissed", handled: "Dealt with", removed: "Deleted" }[flag.status]}{flag.reviewedBy && ` by ${flag.reviewedBy}`}{flag.reviewedAt && `, ${formatLocalDate(flag.reviewedAt, { dateStyle: "short", timeStyle: "short" })}`}
          {flag.status !== "removed" && <> <button className="mp-link" disabled={busy} onClick={() => void close("open", "Opened again.")}>Open again</button></>}</p>
      )}
    </article>
  );
}

/** The whole conversation around a flagged message, opened at that message. */
function ChatHistory({ flag, onClose, openPerson, changed }: { flag: Flag; onClose: () => void; openPerson: (name: string) => void; changed: () => void }) {
  const boxRef = useRef<HTMLDialogElement>(null);
  const linesRef = useRef<HTMLDivElement>(null);
  const keepFrom = useRef<number | null>(null); // distance from the bottom to hold while older lines are added above
  const [chat, setChat] = useState<Chat | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const path = `/moderation/panel/flags/${flag.id}/chat`;
  const work = async (action: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await action(); } catch (reason) { setError((reason as Error).message); }
    setBusy(false);
  };
  useEffect(() => { boxRef.current?.showModal(); void work(async () => setChat(await call<Chat>(path))); }, []);
  const ready = !!chat;
  useLayoutEffect(() => { linesRef.current?.querySelector(".mp-flagged")?.scrollIntoView({ block: "center" }); }, [ready]);
  useLayoutEffect(() => {
    const lines = linesRef.current;
    if (lines && keepFrom.current !== null) lines.scrollTop = lines.scrollHeight - keepFrom.current;
    keepFrom.current = null;
  }, [chat]);
  const more = (way: "older" | "newer") => work(async () => {
    const next = await call<Chat>(`${path}?${way === "older" ? `before=${chat!.items[0]!.id}` : `after=${chat!.items.at(-1)!.id}`}`);
    const lines = linesRef.current!;
    if (way === "older") keepFrom.current = lines.scrollHeight - lines.scrollTop;
    setChat(way === "older" ? { ...chat!, older: next.older, items: [...next.items, ...chat!.items] } : { ...chat!, newer: next.newer, items: [...chat!.items, ...next.items] });
  });
  return (
    <dialog ref={boxRef} className="mp-chat" onClose={onClose} aria-label="Chat history">
      <header>
        <h2>{flag.label}{flag.place && `: ${flag.source === "dm" && flag.place.startsWith("to ") ? `${flag.author} and ${flag.place.slice(3)}` : flag.place}`}</h2>
        <button className="at-key" onClick={() => boxRef.current?.close()}>Close</button>
      </header>
      {flag.private && <p className="at-dim">This chat is private. Opening it is noted in History.</p>}
      <div ref={linesRef} className="mp-lines" tabIndex={0} role="log" aria-label="Messages">
        {chat?.older && <button className="at-key" disabled={busy} onClick={() => void more("older")}>Show older</button>}
        {chat?.items.map((line) => (
          <div key={line.id} className={line.flagged ? "mp-flagged" : undefined}>
            <time className="at-dim" dateTime={line.at}>{formatLocalDate(line.at, { dateStyle: "short", timeStyle: "short" })}</time>{" "}
            {line.unverified ? <b>{line.author}</b> : <button className="mp-link" onClick={() => openPerson(line.author)}>{line.author}</button>}: {line.body}
            {line.remove && <> <button className="mp-link mp-delete" disabled={busy} aria-label={`Delete message from ${line.author}`} onClick={() => {
              if (window.confirm("Delete this for everyone?")) void work(async () => {
                await takeDown({ ...line, itemId: line.id });
                setChat((now) => now && { ...now, items: now.items.filter((item) => item.id !== line.id) });
                changed();
              });
            }}>delete</button></>}
            {line.picture && <img src={line.picture} alt={`Posted by ${line.author}`} loading="lazy" referrerPolicy="no-referrer" />}
          </div>
        ))}
        {chat && !chat.items.length && <p>{chat.older || chat.newer ? "" : "Nothing is left of this chat."}</p>}
        {!chat && !error && <p role="status">READING...</p>}
        {chat?.newer && <button className="at-key" disabled={busy} onClick={() => void more("newer")}>Show newer</button>}
      </div>
      {error && <p role="alert"><strong>ERROR</strong> {error}</p>}
    </dialog>
  );
}

function FlaggedPage({ tick, ...page }: Page) {
  const [reviewed, setReviewed] = useState(false);
  const { data, error } = useLoad<Flag[]>(`/moderation/panel/flags?status=${reviewed ? "reviewed" : "open"}`, tick);
  return (
    <>
      <h2>{reviewed ? "ALREADY REVIEWED" : "NEEDS A LOOK"}</h2>
      <p className="at-dim">New posts are checked every 15 seconds. The checks only spot words and patterns: they can be wrong, and they miss pictures, sound and video. Nothing is deleted and nobody is punished until you choose to.</p>
      <div className="at-row"><button className="at-key" onClick={() => setReviewed(!reviewed)}>{reviewed ? "Back to open flags" : "Show reviewed"}</button></div>
      {!data ? <Loading error={error} /> : data.length ? data.map((flag) => <FlagCard key={flag.id} flag={flag} {...page} />)
        : <p>{reviewed ? "Nothing has been reviewed yet." : "Nothing to review. All quiet."}</p>}
    </>
  );
}

function PostCard({ post, busy, run, openPerson }: { post: Post } & Omit<Page, "tick">) {
  return (
    <article className="mp-card" data-testid={`post-${post.source}`}>
      <header><span>{post.label}{post.place && `: ${post.place}`}</span><time dateTime={post.at}>{formatLocalDate(post.at, { dateStyle: "short", timeStyle: "short" })}</time></header>
      <p className="mp-said">
        {post.unverified ? <b>{post.author} <span className="at-dim">(name not checked)</span></b> : <button onClick={() => openPerson(post.author)}>{post.author}</button>}
        {post.body.trim() && <>: {post.body}</>}
      </p>
      {post.picture && <img src={post.picture} alt={`Posted by ${post.author}`} loading="lazy" referrerPolicy="no-referrer" />}
      {post.remove && <div className="at-row"><button className="at-key" disabled={busy} onClick={() => {
        if (window.confirm(post.source === "thread" ? "Delete this whole topic, with every reply?" : post.source === "page" ? `Delete all of ${post.author}'s personal page?` : "Delete this for everyone?"))
          void run(() => takeDown({ ...post, itemId: post.id }), "Deleted.");
      }}>Delete</button></div>}
    </article>
  );
}

function Feed({ author, tick, ...page }: Page & { author?: string }) {
  const [source, setSource] = useState("");
  const [older, setOlder] = useState<{ items: Post[]; more: boolean } | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState("");
  const path = `/moderation/panel/feed?${new URLSearchParams({ ...(source && { source }), ...(author && { author }) })}`;
  const { data, error } = useLoad<{ items: Post[]; more: boolean; sources: { key: string; label: string }[] }>(path, tick);
  const [sources, setSources] = useState<{ key: string; label: string }[]>([]);
  useEffect(() => { if (data) setSources(data.sources); }, [data]);
  // Older pages were loaded before the change that caused a refresh, so start over.
  const latest = useRef(path);
  latest.current = `${path} ${tick}`;
  useEffect(() => { setOlder(null); setOlderError(""); }, [path, tick]);
  const items = [...(data?.items ?? []), ...(older?.items ?? [])];
  const showOlder = async () => {
    const asked = latest.current;
    setLoadingOlder(true); setOlderError("");
    try {
      const next = await call<{ items: Post[]; more: boolean }>(`${path}&before=${encodeURIComponent(items.at(-1)!.at)}`);
      if (latest.current === asked) setOlder({ items: [...(older?.items ?? []), ...next.items], more: next.more });
    } catch (reason) { setOlderError((reason as Error).message); }
    setLoadingOlder(false);
  };
  return (
    <>
      {!author && (
        <div className="mp-chips" role="group" aria-label="Show only">
          {[{ key: "", label: "Everything" }, ...sources].map(({ key, label }) => <button key={key} aria-pressed={source === key} onClick={() => setSource(key)}>{label}</button>)}
        </div>
      )}
      {!data ? <Loading error={error} /> : items.length ? items.map((post) => <PostCard key={`${post.source}:${post.id}`} post={post} {...page} />) : <p>Nothing here yet.</p>}
      {(older ?? data)?.more && items.length > 0 && <button className="at-key" disabled={loadingOlder} onClick={() => void showOlder()}>{loadingOlder ? "Reading..." : "Show older"}</button>}
      {olderError && <p role="alert">{olderError}</p>}
    </>
  );
}

function Addresses({ name }: { name: string }) {
  const [report, setReport] = useState<UserIpReport | null>(null);
  const [error, setError] = useState("");
  const [asked, setAsked] = useState(false);
  if (!asked) return <button className="at-key" onClick={() => { setAsked(true); fetchUserIps(name).then(setReport, (reason) => setError(reason.message)); }}>Check for other accounts</button>;
  if (!report) return <Loading error={error} />;
  if (!report.ips.length) return <p>No internet addresses are saved for {name}.</p>;
  return (
    <ul className="mp-list">
      {report.ips.map((row) => <li key={row.ip}>{row.ip}{row.banned && <em> banned</em>} <span className="at-dim">last used {formatLocalDate(row.lastSeen, { dateStyle: "short" })}</span>
        <br />{row.alts.length ? `Also used by ${[...new Set(row.alts.map((alt) => alt.username))].join(", ")}` : "Nobody else"}</li>)}
    </ul>
  );
}

function PeoplePage({ tick, person, setPerson, ...page }: Page & { person: string | null; setPerson: (name: string | null) => void }) {
  const [text, setText] = useState("");
  const [find, setFind] = useState("");
  useEffect(() => { const timer = window.setTimeout(() => setFind(text.trim()), 250); return () => window.clearTimeout(timer); }, [text]);
  const { data, error } = useLoad<Person[]>(`/moderation/panel/people?find=${encodeURIComponent(person ?? find)}`, tick);
  const flags = useLoad<Flag[]>(person ? `/moderation/panel/flags?author=${encodeURIComponent(person)}` : null, tick);
  const user = person && data?.find((row) => row.username === person);
  const { busy, run } = page;

  if (person) return (
    <>
      <h2>{person}</h2>
      <div className="at-row"><button className="at-key" onClick={() => setPerson(null)}>Back to everyone</button></div>
      {!data ? <Loading error={error} /> : !user ? <p>There is no account with this name now. It may have been deleted or renamed.</p> : (
        <>
          <dl className="at-list">
            <dt>Joined</dt><dd>{formatLocalDate(user.createdAt, { dateStyle: "medium" })}</dd>
            <dt>Last seen</dt><dd>{formatLocalDate(user.lastSeen, { dateStyle: "medium", timeStyle: "short" })}</dd>
            <dt>Rank</dt><dd>{user.isAdmin ? "Administrator" : user.rank || "None"}</dd>
            <dt>Bio</dt><dd>{user.bio || "Empty"}</dd>
            <dt>Status</dt><dd>{[user.banned && `Banned${user.banReason ? ` (${user.banReason})` : ""}`, user.muted && "Muted in the chatroom"].filter(Boolean).join(", ") || "Good standing"}</dd>
          </dl>
          {!user.isAdmin && (
            <div className="at-row">
              <PersonButtons name={person} banned={user.banned} muted={user.muted} busy={busy} run={run} />
              {user.bio && <button className="at-key" disabled={busy} onClick={() => { if (window.confirm(`Clear ${person}'s bio?`)) void run(() => takeDown({ source: "bio", itemId: user.id, remove: `/moderation/content/bio/${user.id}` }), "Bio cleared."); }}>Clear bio</button>}
              <button className="at-key" disabled={busy} onClick={() => {
                if (window.confirm(`Ban ${person} and every internet address they have used? Anyone who shares an address with them, such as family, will be locked out too.`))
                  void run(() => banAccountAndAllIps(person), `${person} and their addresses are banned.`);
              }}>Ban with addresses</button>
            </div>
          )}
          <section><h3>Other accounts</h3><Addresses key={person} name={person} /></section>
        </>
      )}
      <h3>Flags</h3>
      {!flags.data ? <Loading error={flags.error} /> : flags.data.filter((flag) => !flag.unverified).map((flag) => <FlagCard key={flag.id} flag={flag} {...page} />)}
      {flags.data && !flags.data.some((flag) => !flag.unverified) && <p>None.</p>}
      <h3>Recent posts</h3>
      <Feed key={person} author={person} tick={tick} {...page} />
    </>
  );

  return (
    <>
      <h2>PEOPLE</h2>
      <label className="at-field"><span>Find by name</span><input value={text} maxLength={64} autoComplete="off" onChange={(event) => setText(event.target.value)} /></label>
      {!data ? <Loading error={error} /> : (
        <ul className="mp-people">
          {data.map((row) => (
            <li key={row.id}><button onClick={() => setPerson(row.username)}>
              <b>{row.username}</b>
              <span>{[row.isAdmin && "admin", row.banned && "banned", row.muted && "muted", row.flags > 0 && `${row.flags} flagged`].filter(Boolean).join(", ")}</span>
              <time className="at-dim">{formatLocalDate(row.lastSeen, { dateStyle: "short", timeStyle: "short" })}</time>
            </button></li>
          ))}
        </ul>
      )}
      {data && !data.length && <p>Nobody by that name.</p>}
    </>
  );
}

function BansPage({ tick, busy, run, openPerson }: Page) {
  const bans = useLoad<{ id: number; username: string; bannedBy: string; reason: string; createdAt: string }[]>("/bans", tick);
  const mutes = useLoad<{ id: number; username: string; mutedBy: string; reason: string; createdAt: string }[]>("/chat-mutes", tick);
  const addresses = useLoad<{ id: number; ip: string; bannedBy: string; reason: string }[]>("/ip-bans", tick);
  const appeals = useLoad<{ id: number; username: string; message: string; status: string; createdAt: string }[]>("/device-appeals", tick);
  const waiting = appeals.data?.filter((appeal) => appeal.status === "open");
  const undo = (question: string, action: () => Promise<unknown>, done: string) => { if (window.confirm(question)) void run(action, done); };
  const section = (title: string, load: { data: unknown[] | null; error: string }, rows: React.ReactNode) => (
    <section><h3>{title}{load.data && ` (${load.data.length})`}</h3>{!load.data ? <Loading error={load.error} /> : load.data.length ? <ul className="mp-list">{rows}</ul> : <p>None.</p>}</section>
  );
  return (
    <>
      <h2>BANS AND MUTES</h2>
      {section("Appeals waiting", { data: waiting ?? null, error: appeals.error }, waiting?.map((row) => (
        <li key={row.id}><button className="mp-link" onClick={() => openPerson(row.username)}>{row.username}</button>: {row.message}
          <div className="at-row">{(["approved", "denied"] as const).map((decision) => <button key={decision} className="at-key" disabled={busy}
            onClick={() => undo(decision === "approved" ? `Let ${row.username} back in on this device?` : `Turn down ${row.username}'s appeal?`, () => call(`/device-appeals/${row.id}/resolve`, "POST", { decision }), "Appeal answered.")}>{decision === "approved" ? "Accept" : "Turn down"}</button>)}</div></li>
      )))}
      {section("Banned accounts", bans, bans.data?.map((row) => (
        <li key={row.id}><button className="mp-link" onClick={() => openPerson(row.username)}>{row.username}</button> <span className="at-dim">by {row.bannedBy}, {formatLocalDate(row.createdAt, { dateStyle: "short" })}</span>{row.reason && <> {row.reason}</>}
          {" "}<button className="mp-link" disabled={busy} onClick={() => undo(`Lift the ban on ${row.username}?`, () => removeBan(row.username), `${row.username} is no longer banned.`)}>Unban</button></li>
      )))}
      {section("Muted in the chatroom", mutes, mutes.data?.map((row) => (
        <li key={row.id}><button className="mp-link" onClick={() => openPerson(row.username)}>{row.username}</button> <span className="at-dim">by {row.mutedBy}</span>{row.reason && <> {row.reason}</>}
          {" "}<button className="mp-link" disabled={busy} onClick={() => void run(() => removeChatMute(row.username), `${row.username} can use the chatroom again.`)}>Unmute</button></li>
      )))}
      {section("Banned addresses", addresses, addresses.data?.map((row) => (
        <li key={row.id}>{row.ip} <span className="at-dim">by {row.bannedBy}</span>{row.reason && <> {row.reason}</>}
          {" "}<button className="mp-link" disabled={busy} onClick={() => undo(`Allow ${row.ip} again?`, () => call(`/ip-bans/${encodeURIComponent(row.ip)}`, "DELETE"), "Address allowed again.")}>Allow</button></li>
      )))}
    </>
  );
}

const LISTS = [
  ["chatBlockedPhrases", "Chat, comments and the hidden room"], ["forumBlockedPhrases", "Forums"], ["usernameBlockedPhrases", "Usernames"],
] as const;
function WordsPage({ busy, run }: Page) {
  const settings = useAuth((state) => state.siteSettings);
  const [ready, setReady] = useState(false);
  const [lists, setLists] = useState<Record<string, string>>({});
  // Read the saved lists first, so saving cannot undo another administrator's change from earlier.
  useEffect(() => { void useAuth.getState().refreshSiteSettings().finally(() => {
    const saved = useAuth.getState().siteSettings;
    setLists(Object.fromEntries(LISTS.map(([key]) => [key, saved[key].join("\n")])));
    setReady(true);
  }); }, []);
  if (!ready) return <Loading error="" />;
  const changed = LISTS.filter(([key]) => lists[key] !== settings[key].join("\n"));
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await updateSiteSettings(Object.fromEntries(changed.map(([key]) => [key, lists[key]!.split("\n").map((line) => line.trim()).filter(Boolean)])));
      await useAuth.getState().refreshSiteSettings();
      const saved = useAuth.getState().siteSettings;
      setLists(Object.fromEntries(LISTS.map(([key]) => [key, saved[key].join("\n")])));
    }, "Blocked words saved.");
  };
  return (
    <form onSubmit={save}>
      <h2>BLOCKED WORDS</h2>
      <p>Posts with these words are refused in the places named. Everywhere else, the chat and forum words are flagged for you instead. One word or phrase per line.</p>
      {LISTS.map(([key, label]) => (
        <label className="at-field" key={key}><span>{label}</span><textarea value={lists[key]} spellCheck={false} onChange={(event) => setLists({ ...lists, [key]: event.target.value })} /></label>
      ))}
      <button className="at-key at-main" disabled={busy || !changed.length}>Save</button>
    </form>
  );
}

function HistoryPage({ tick }: Page) {
  const { data, error } = useLoad<{ id: number; area: string; action: string; actor: string; target: string; body: string; createdAt: string }[]>("/audit", tick);
  const [find, setFind] = useState("");
  const rows = data?.filter((row) => `${row.area} ${row.action} ${row.actor} ${row.target} ${row.body}`.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <>
      <h2>HISTORY</h2>
      <p className="at-dim">The last 500 things people and administrators did.</p>
      <label className="at-field"><span>Search</span><input value={find} autoComplete="off" onChange={(event) => setFind(event.target.value)} /></label>
      {!rows ? <Loading error={error} /> : rows.length ? <ul className="mp-list">{rows.map((row) => (
        <li key={row.id}><span className="at-dim">{formatLocalDate(row.createdAt, { dateStyle: "short", timeStyle: "short" })}</span> [{row.area} {row.action}] <b>{row.actor}</b>{row.target && <> → {row.target}</>}{row.body && <>: {row.body.slice(0, 300)}</>}</li>
      ))}</ul> : <p>Nothing found.</p>}
    </>
  );
}

/**
 * The administrators' page behind the visitor counter monitor. The server
 * refuses everyone else too; this only sends them back to the room.
 */
export default function ModerationPanel({ onQuit }: { onEnter?: () => void; onQuit?: () => void }) {
  const { user, loading } = useAuth();
  const [tab, setTab] = useState<Tab>("Flagged");
  const [person, setPerson] = useState<string | null>(null);
  const [chat, setChat] = useState<Flag | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null);
  const [tick, setTick] = useState(0);
  const working = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const allowed = !!user?.isAdmin;

  useEffect(() => {
    void useAuth.getState().refresh();
    const title = document.title;
    document.title = "Moderation — MaxNet";
    const stop = watchAccount(() => { if (!working.current) void useAuth.getState().sync(); });
    return () => { stop(); document.title = title; };
  }, []);
  useEffect(() => { if (!loading && !allowed) onQuit?.(); }, [loading, allowed]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (!document.hidden && !working.current) setTick((n) => n + 1); }, 15_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => { panelRef.current?.scrollTo(0, 0); }, [tab, person]);
  const { data: summary } = useLoad<Summary>(allowed ? "/moderation/panel/summary" : null, tick);

  const run = useCallback<Run>(async (action, done) => {
    if (working.current) return false;
    working.current = true;
    setBusy(true); setStatus(null);
    try {
      await action();
      setStatus({ text: done });
      return true;
    } catch (error) {
      setStatus({ text: (error as Error)?.message || "That did not work. Please try again.", bad: true });
      return false;
    } finally {
      working.current = false;
      setBusy(false);
      setTick((n) => n + 1);
    }
  }, []);

  if (loading || !allowed) return <div className="fixed inset-0 bg-black" />;
  const page: Page = { busy, run, tick, openPerson: (name) => { setChat(null); setPerson(name); setTab("People"); setStatus(null); }, openChat: setChat };
  return (
    <main className="at mp">
      <header className="at-top">
        <h1>MAXNET MODERATION</h1>
        <p>Signed in: {user.username}</p>
        <button className="at-key" onClick={onQuit} data-testid="button-moderation-quit">QUIT</button>
      </header>
      <dl className="mp-counts">
        {([["Flagged", summary?.open], ["Urgent", summary?.urgent], ["Posts today", summary?.posts], ["Online", summary?.online], ["New today", summary?.joined]] as const)
          .map(([name, count]) => <div key={name} className={name === "Urgent" && count ? "mp-hot" : undefined}><dt>{name}</dt><dd>{count ?? "-"}</dd></div>)}
      </dl>
      <div className="at-body">
        <nav className="at-nav" aria-label="Moderation pages">
          {TABS.map((name) => (
            <button key={name} aria-current={tab === name ? "page" : undefined} onClick={() => { setTab(name); setPerson(null); setStatus(null); }}>
              {name}{name === "Flagged" && summary?.open ? ` (${summary.open})` : ""}
            </button>
          ))}
        </nav>
        <div className="at-panel" ref={panelRef}>
          {!!summary?.failed.length && <p role="alert"><strong>Some checks are not working</strong> ({summary.failed.join(", ")}). New posts there may not be flagged. The server log has the details.</p>}
          {summary?.addresses && <p role="alert" className="mp-warning"><strong>Setup problem:</strong> {summary.addresses}</p>}
          {tab === "Flagged" && <FlaggedPage {...page} />}
          {tab === "Recent posts" && <><h2>RECENT POSTS</h2><p className="at-dim">Direct messages and private Social rooms are not listed. Something in them shows up under Flagged only if it was reported or set off a check.</p><Feed {...page} /></>}
          {tab === "People" && <PeoplePage {...page} person={person} setPerson={setPerson} />}
          {tab === "Bans" && <BansPage {...page} />}
          {tab === "Blocked words" && <WordsPage {...page} />}
          {tab === "History" && <HistoryPage {...page} />}
        </div>
      </div>
      <footer className="at-status">
        <span role="status">{busy ? "WORKING..." : status && !status.bad ? status.text : ""}</span>
        <span role="alert">{!busy && status?.bad ? <><strong>ERROR</strong> {status.text}</> : null}</span>
        {!busy && !status && <span aria-hidden="true">READY </span>}
        <span className="at-caret" aria-hidden="true">█</span>
      </footer>
      {chat && <ChatHistory key={chat.id} flag={chat} onClose={() => setChat(null)} openPerson={page.openPerson} changed={() => setTick((n) => n + 1)} />}
    </main>
  );
}
