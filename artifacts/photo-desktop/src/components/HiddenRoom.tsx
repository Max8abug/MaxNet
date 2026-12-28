import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import embers from "@/assets/cellar.webp";
import firelight from "@/assets/cellar-fire.webp";
import places from "@/assets/cellar.json";
import { createFire, playFire, type FireSound } from "./hearth-fire";
import { formatLocalDate } from "@/lib/dates";
import "./HiddenRoom.css";

// The pictures and the positions in cellar.json are both produced by
// scripts/monitor-room/cellar.py; re-render there rather than editing them.
const at = ({ left, top, right, bottom }: { left: number; top: number; right: number; bottom: number }): CSSProperties => ({
  left: `${left * 100}%`, top: `${top * 100}%`, width: `${(right - left) * 100}%`, height: `${(bottom - top) * 100}%`,
});

/** Where each narrow-window button looks. The chat box is not in the picture; it floats over the left end. */
const VIEWS = { chat: { left: 0, right: 0.29 }, board: places.board, fire: places.fire };

type Kind = "chat" | "pin";
type Post = { id: number; name: string; body: string; createdAt: string };
type Feed = { alias: string; canDelete: boolean; present?: number; posts: Post[] };
const CHAT_MAX = 300;
const PIN_MAX = 240;

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api/hidden-room/${path}`, {
    method, credentials: "include",
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || "The line is dead. Try again.");
  return result;
}

/** Keeps one of the room's two lists up to date while the page is visible. */
function useFeed(kind: Kind, everyMs: number) {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [lost, setLost] = useState(false);
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const next = await call<Feed>(kind);
      if (turn === latest.current) { setFeed(next); setLost(false); }
    } catch {
      if (turn === latest.current) setLost(true);
    }
  }, [kind]);
  useEffect(() => {
    const tick = () => { if (!document.hidden) void refresh(); };
    tick();
    const timer = window.setInterval(tick, everyMs);
    document.addEventListener("visibilitychange", tick);
    return () => { latest.current = -1; window.clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [refresh, everyMs]);
  const remove = async (id: number) => {
    if (!window.confirm("Burn this for everyone?")) return;
    try { await call(String(id), "DELETE"); } catch (error) { window.alert((error as Error).message); }
    void refresh();
  };
  return { feed, lost, refresh, remove };
}

/** Sends a post, keeping what was typed if it is refused. */
function usePost(kind: Kind, done: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async (body: { body: string; name?: string }) => {
    if (busy || !body.body.trim()) return;
    setBusy(true); setError("");
    try { await call(kind, "POST", body); done(); } catch (reason) { setError((reason as Error).message); }
    setBusy(false);
  };
  return { busy, error, send };
}

function ChatBox() {
  const { feed, lost, refresh, remove } = useFeed("chat", 3000);
  const [text, setText] = useState("");
  const { busy, error, send } = usePost("chat", () => { setText(""); pinned.current = true; void refresh(); });
  const listRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true); // follow new lines unless the reader scrolled up
  const last = feed?.posts.at(-1)?.id;
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && pinned.current) list.scrollTop = list.scrollHeight;
  }, [last]);

  return (
    <section className="hr-chat" aria-label="Anonymous chat">
      <header><b>hearth://chat</b><span>{lost ? "no signal" : feed ? `${feed.present} here` : "connecting"}</span></header>
      <div ref={listRef} className="hr-lines" role="log" tabIndex={0} aria-label="Messages"
        onScroll={(event) => { const el = event.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
        <p className="hr-note">Circuit built. No names in here.<br />Old lines go in the fire.</p>
        {feed?.posts.map((post) => (
          <p key={post.id} title={formatLocalDate(post.createdAt)}>
            <b className={post.name === feed.alias ? "hr-you" : undefined}>{post.name}</b> {post.body}
            {feed.canDelete && <button type="button" className="hr-burn" aria-label={`Delete message from ${post.name}`} onClick={() => void remove(post.id)}>x</button>}
          </p>
        ))}
      </div>
      {error && <p className="hr-error" role="alert">{error}</p>}
      <form onSubmit={(event: FormEvent) => { event.preventDefault(); void send({ body: text }); }}>
        <label htmlFor="hr-say">{feed?.alias ?? "anon"}&gt;</label>
        <input id="hr-say" value={text} maxLength={CHAT_MAX} autoComplete="off" enterKeyHint="send" placeholder="say something" onChange={(event) => setText(event.target.value)} />
        <button type="submit" disabled={busy || !text.trim()}>send</button>
      </form>
    </section>
  );
}

function Corkboard() {
  const { feed, lost, refresh, remove } = useFeed("pin", 20_000);
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const { busy, error, send } = usePost("pin", () => {
    setText(""); setWriting(false); void refresh();
    if (listRef.current) listRef.current.scrollTop = 0;
  });
  const posts = feed?.posts ?? [];
  const note = (post: Post) => (
    <article key={post.id} className={`hr-paper hr-paper-${post.id % 4}`} style={{ "--tilt": `${((post.id * 37) % 7) - 3}deg` } as CSSProperties}>
      <p>{post.body}</p>
      <footer>{post.name}<time dateTime={post.createdAt}>{formatLocalDate(post.createdAt, { dateStyle: "short" })}</time></footer>
      {feed?.canDelete && <button type="button" className="hr-burn" aria-label={`Delete note from ${post.name}`} onClick={() => void remove(post.id)}>x</button>}
    </article>
  );

  return (
    <section className="hr-board" style={at(places.board)} aria-label="Pinboard">
      {writing ? (
        <form className="hr-paper hr-write" onSubmit={(event: FormEvent) => { event.preventDefault(); void send({ body: text, name }); }}
          onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setWriting(false); } }}>
          <label htmlFor="hr-note">Leave a note</label>
          <textarea id="hr-note" autoFocus value={text} maxLength={PIN_MAX} placeholder="You were here." onChange={(event) => setText(event.target.value)} />
          <small>{text.length}/{PIN_MAX}</small>
          <label htmlFor="hr-name">Signed (optional)</label>
          <input id="hr-name" value={name} maxLength={24} autoComplete="off" placeholder="anonymous" onChange={(event) => setName(event.target.value)} />
          {error && <p className="hr-error" role="alert">{error}</p>}
          <div><button type="button" onClick={() => setWriting(false)}>Tear up</button><button type="submit" disabled={busy || !text.trim()}>Pin it</button></div>
        </form>
      ) : (
        <>
          <div ref={listRef} className="hr-notes" tabIndex={0} role="group" aria-label="Notes"><div>{posts.map(note)}</div></div>
          {!posts.length && <p className="hr-empty">{lost ? "The board is out of reach." : feed ? "Nobody has left a note yet." : ""}</p>}
          <button type="button" className="hr-pin" onClick={() => setWriting(true)}>+ Pin a note</button>
        </>
      )}
    </section>
  );
}

const STOPS = [["chat", "Chat"], ["board", "Board"], ["fire", "Fire"]] as const;

export default function HiddenRoom({ onQuit }: { onEnter?: () => void; onQuit?: () => void }) {
  const roomRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const flamesRef = useRef<HTMLCanvasElement>(null);
  const lightRef = useRef<HTMLImageElement>(null);
  const shadeRef = useRef<HTMLDivElement>(null);
  const [sound, setSound] = useState(false);
  const soundRef = useRef<FireSound | null>(null);
  const pokedAt = useRef(-Infinity);

  // The room starts quiet; the fire makes its noises once someone clicks it.
  const setPlaying = (on: boolean) => {
    if (on) soundRef.current ??= playFire();
    else { soundRef.current?.stop(); soundRef.current = null; }
    setSound(on);
  };
  const poke = () => {
    setPlaying(true);
    soundRef.current?.poke();
    pokedAt.current = performance.now();
  };
  useEffect(() => () => { soundRef.current?.stop(); soundRef.current = null; }, []);

  useEffect(() => {
    const title = document.title;
    document.title = "hearth";
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onQuit?.(); };
    window.addEventListener("keydown", onKey);
    return () => { document.title = title; window.removeEventListener("keydown", onKey); };
  }, [onQuit]);

  // Flames, and the light they throw on the bricks and the board.
  useEffect(() => {
    const draw = flamesRef.current && createFire(flamesRef.current);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { draw?.(12, 0); return; }
    let frame = 0;
    let last = 0;
    const tick = (time: number) => {
      frame = requestAnimationFrame(tick);
      if (time - last < 30) return;
      last = time;
      const s = time / 1000;
      const flare = Math.min(1, Math.max(0, 1 - (time - pokedAt.current) / 1800));
      draw?.(s, flare);
      const light = 0.84 + 0.14 * flare + 0.07 * Math.sin(s * 7.3) + 0.05 * Math.sin(s * 12.7 + 1) + 0.04 * Math.sin(s * 23.1 + 2);
      if (lightRef.current) lightRef.current.style.opacity = light.toFixed(3);
      if (shadeRef.current) shadeRef.current.style.opacity = Math.max(0, 1.02 - light).toFixed(3);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  // Narrow windows see part of the room at a time and swipe or use the buttons.
  const look = (stop: keyof typeof VIEWS, smooth = true) => {
    const room = roomRef.current;
    const stage = stageRef.current;
    if (!room || !stage) return;
    const middle = ((VIEWS[stop].left + VIEWS[stop].right) / 2) * stage.clientWidth;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    room.scrollTo({ left: middle - room.clientWidth / 2, behavior: smooth && !calm ? "smooth" : "instant" });
  };
  useLayoutEffect(() => {
    let width = 0;
    const centre = () => { // not when only the height changes: that is a phone keyboard
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      look("fire", false);
    };
    centre();
    window.addEventListener("resize", centre);
    return () => window.removeEventListener("resize", centre);
  }, []);

  return (
    <main ref={roomRef} className="hr-room">
      <h1 className="sr-only">Hidden room</h1>
      <div ref={stageRef} className="hr-stage">
        <img src={embers} alt="" draggable={false} />
        <img ref={lightRef} src={firelight} alt="A fire burning in a brick cellar, with a painting of a stickman fishing above the mantel" draggable={false} style={{ opacity: 0.86 }} />
        <canvas ref={flamesRef} className="hr-flames" width={440} height={356} aria-hidden="true" style={at(places.fire)} />
        <button type="button" className="hr-poke" style={at(places.fire)} onClick={poke} aria-label="Poke the fire" title="Poke the fire" />
        {STOPS.map(([stop]) => <i key={stop} className="hr-stop" style={{ left: `${VIEWS[stop].left * 100}%`, width: `${(VIEWS[stop].right - VIEWS[stop].left) * 100}%` }} />)}
        <Corkboard />
        <div ref={shadeRef} className="hr-shade" style={{ ...at(places.board), opacity: 0.16 }} />
        <ChatBox />
      </div>
      <div className="hr-vignette" />
      <div className="hr-bar">
        <span className="hr-address" aria-hidden="true">m4xn3th34r7hq2kd…9vx.onion</span>
        <button type="button" onClick={() => setPlaying(!sound)} aria-pressed={sound}>Sound {sound ? "on" : "off"}</button>
        <button type="button" onClick={onQuit}>Climb out</button>
      </div>
      <nav className="hr-look" aria-label="Look around">
        {STOPS.map(([stop, label]) => <button key={stop} type="button" onClick={() => look(stop)}>{label}</button>)}
      </nav>
    </main>
  );
}
