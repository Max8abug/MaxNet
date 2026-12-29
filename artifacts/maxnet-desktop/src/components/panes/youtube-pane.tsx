import { useEffect, useRef, useState } from "react";
import { useGetSiteContent, getGetSiteContentQueryKey, type DesktopState } from "@workspace/api-client-react";
import { Tv, Plus, Loader2, SkipForward, ThumbsUp, AlertTriangle, Play, ArrowUp, ArrowDown, X } from "lucide-react";
import { PaneFrame, PaneError, SignInNudge } from "./pane-frame";
import { Skeleton } from "@/components/ui/skeleton";
import { staffButton } from "@/components/staff";
import { useSite, errMsg, toMs, ago } from "@/lib/maxnet";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface QItem { id: string; videoId: string; addedBy: string; addedAt: string }
interface Sync { videoId: string; startedAt: string | null; setBy: string; serverNow: string; queue: QItem[]; skipCount: number; totalVotes: number; myVote: string | null; canManage: boolean }
const P = "/youtube/sync";

type YTPlayer = { seekTo(s: number, a: boolean): void; getCurrentTime(): number; getDuration(): number; getPlayerState(): number; getVideoData?(): { isLive?: boolean }; playVideo(): void; destroy(): void };
declare global { interface Window { YT?: { Player: new (el: HTMLElement, o: unknown) => YTPlayer }; onYouTubeIframeAPIReady?: () => void } }

let ytPromise: Promise<void> | null = null;
function loadYT() {
  if (window.YT?.Player) return Promise.resolve();
  if (!ytPromise) ytPromise = new Promise((res, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); res(); };
    const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; s.onerror = () => { ytPromise = null; s.remove(); reject(new Error("blocked")); }; document.head.appendChild(s);
  });
  return ytPromise;
}

const ENDED = 0, PLAYING = 1;
/** Seconds the player is ahead of everyone else, or null when it should be left alone. */
function driftOf(p: YTPlayer, elapsed: number): { drift: number; want: number } | null {
  const state = p.getPlayerState(), length = p.getDuration();
  // Not while it is paused, loading or showing an ad, and never on a live stream.
  if ((state !== PLAYING && state !== ENDED) || !(length > 0) || p.getVideoData?.().isLive) return null;
  // A video that has finished goes round again, still together. Without this the
  // time to seek to is past the end, and it never plays.
  const want = elapsed % length;
  const drift = p.getCurrentTime() - want;
  return { want, drift: drift - Math.round(drift / length) * length };
}

function parseId(input: string) {
  const s = input.trim();
  const m = s.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/);
  if (m) return m[1];
  return /^[\w-]{11}$/.test(s) ? s : "";
}

export function YoutubePane({ state, onLogin }: { state?: DesktopState; onLogin: () => void }) {
  const q = useGetSiteContent({ path: P }, { query: { queryKey: getGetSiteContentQueryKey({ path: P }), refetchInterval: 5000 } });
  const sync = q.data as Sync | undefined;
  const fetchedAt = useRef(Date.now());
  const offset = useRef(0);
  useEffect(() => { if (sync?.serverNow) { fetchedAt.current = Date.now(); offset.current = toMs(sync.serverNow) - Date.now(); } }, [sync?.serverNow]);
  const expected = () => sync?.startedAt ? Math.max(0, (Date.now() + offset.current - toMs(sync.startedAt)) / 1000) : 0;

  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const [ready, setReady] = useState(false);
  const [drift, setDrift] = useState<number | null>(null);
  const [ytErr, setYtErr] = useState<string | null>(null);
  const [plain, setPlain] = useState(false);
  const vid = sync?.videoId || "";
  const expRef = useRef(expected); expRef.current = expected;

  useEffect(() => {
    if (!vid || !host.current) return;
    let cancelled = false;
    const el = document.createElement("div"); host.current.innerHTML = ""; host.current.appendChild(el);
    loadYT().then(() => {
      if (cancelled || !window.YT) return;
      player.current = new window.YT.Player(el, {
        videoId: vid, width: "100%", height: "100%",
        playerVars: { autoplay: 1, start: Math.floor(expRef.current()), playsinline: 1, rel: 0 },
        events: { onReady: (e: { target: YTPlayer }) => { e.target.playVideo(); setReady(true); }, onError: () => setYtErr("YouTube refused to play this video here.") },
      });
    }).catch(() => { // Plays without staying in step, like the desktop's player.
      if (cancelled) return;
      const frame = document.createElement("iframe");
      frame.src = `https://www.youtube.com/embed/${vid}?autoplay=1&playsinline=1&rel=0&start=${Math.floor(expRef.current())}`;
      frame.allow = "autoplay; encrypted-media; fullscreen"; frame.title = "Synced YouTube player";
      el.replaceWith(frame);
      setPlain(true);
    });
    return () => { cancelled = true; setReady(false); setDrift(null); setPlain(false); setYtErr(null); try { player.current?.destroy(); } catch { /* noop */ } player.current = null; };
  }, [vid]);

  useEffect(() => {
    if (!ready) return;
    const t = setInterval(() => {
      const p = player.current; if (!p) return;
      const now = driftOf(p, expRef.current());
      setDrift(now && now.drift);
      if (now && (Math.abs(now.drift) > 3 || p.getPlayerState() === ENDED)) p.seekTo(now.want, true);
    }, 2000);
    return () => clearInterval(t);
  }, [ready]);

  const site = useSite(); const { toast } = useToast();
  const [input, setInput] = useState(""); const [err, setErr] = useState<string | null>(null);
  const me = state?.user?.username;
  const canManage = !!me && !!sync?.canManage;
  const queue = sync?.queue ?? [];
  const manage = async (work: () => Promise<unknown>, done: string) => {
    try { await work(); toast({ title: done }); }
    catch (x) { toast({ title: "That didn't work", description: errMsg(x), variant: "destructive" }); }
  };
  const playNow = (it: QItem) => manage(async () => {
    await site.run(P, "POST", { videoId: it.videoId }, []);
    await site.run("/youtube/queue/" + it.id, "DELETE", {}, [P]);
  }, "Now playing for everyone");
  const move = (from: number, to: number) => {
    const ids = queue.map((it) => it.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    return manage(() => site.run("/youtube/queue", "PATCH", { queue: ids }, [P]), "Queue reordered");
  };
  const add = async (now: boolean) => {
    setErr(null);
    const id = parseId(input);
    if (!id) { setErr("That doesn't look like a YouTube link or video ID."); return; }
    try {
      await site.run(now ? P : "/youtube/queue", "POST", { videoId: id }, [P]);
      setInput(""); toast({ title: now ? "Now playing for everyone" : "Added to queue" });
    } catch (x) { setErr(errMsg(x)); }
  };
  const vote = async (v: "skip" | "keep") => { try { await site.run("/youtube/skip-vote", "POST", { vote: v }, [P]); toast({ title: v === "skip" ? "Voted to skip" : "Voted to keep" }); } catch (x) { toast({ title: "Vote failed", description: errMsg(x), variant: "destructive" }); } };

  return (
    <PaneFrame title="Synced YouTube" kicker="everyone, same second" icon={<Tv className="h-5 w-5" />}
      actions={sync && vid ? <span className={cn("hidden items-center gap-1.5 rounded-full border-2 border-foreground px-2.5 py-0.5 font-mono text-[11px] font-bold sm:flex", ready && drift !== null && Math.abs(drift) <= 3 ? "bg-secondary text-secondary-foreground" : "bg-card")} data-testid="status-sync">
        <span className={cn("h-2 w-2 rounded-full", ready ? "bg-accent pulse-dot" : "bg-muted-foreground")} />{plain ? "playing" : !ready ? "loading player" : drift === null ? "waiting" : Math.abs(drift) <= 3 ? "in sync" : "catching up"}</span> : null}>
      <div className="mx-auto max-w-3xl space-y-4">
        {q.isLoading ? <Skeleton className="aspect-video w-full rounded-2xl" /> : q.isError ? <PaneError error={q.error} retry={() => q.refetch()} /> : !vid ? (
          <div className="grid aspect-video place-items-center rounded-2xl border-2 border-dashed border-foreground/50 bg-card text-center"><div><Tv className="mx-auto h-10 w-10 text-muted-foreground" /><p className="font-display mt-2 text-2xl">The TV is off.</p><p className="text-sm text-muted-foreground">Queue a video and it starts for everyone.</p></div></div>
        ) : (
          <>
            <div className="overflow-hidden rounded-2xl border-2 border-foreground bg-foreground"><div ref={host} className="aspect-video w-full [&>iframe]:h-full [&>iframe]:w-full" data-testid="player-youtube" /></div>
            {ytErr && <p className="flex items-center gap-2 text-sm text-destructive"><AlertTriangle className="h-4 w-4" />{ytErr}</p>}
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span>Started by <b>{sync?.setBy || "someone"}</b> {sync?.startedAt && <span className="font-mono text-xs text-muted-foreground">{ago(sync.startedAt)}</span>}</span>
              <span className="ml-auto font-mono text-xs text-muted-foreground" data-testid="text-skip-votes">{sync?.skipCount ?? 0} skip / {sync?.totalVotes ?? 0} votes</span>
              {me && <>
                {canManage && queue[0] && <button onClick={() => void playNow(queue[0])} disabled={site.pending} className="flex items-center gap-1 rounded-full border-2 border-foreground bg-accent px-3 py-0.5 font-bold text-accent-foreground" data-testid="button-play-next"><SkipForward className="h-3.5 w-3.5" />play next now</button>}
                <button onClick={() => vote("skip")} disabled={site.pending} className={cn("flex items-center gap-1 rounded-full border-2 border-foreground px-3 py-0.5 font-bold transition ", sync?.myVote === "skip" && "bg-primary text-primary-foreground")} data-testid="button-vote-skip"><SkipForward className="h-3.5 w-3.5" />skip</button>
                <button onClick={() => vote("keep")} disabled={site.pending} className={cn("flex items-center gap-1 rounded-full border-2 border-foreground px-3 py-0.5 font-bold transition ", sync?.myVote === "keep" && "bg-secondary text-secondary-foreground")} data-testid="button-vote-keep"><ThumbsUp className="h-3.5 w-3.5" />keep</button>
              </>}
            </div>
          </>
        )}
        {me ? (
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void add(false); }}>
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Paste a YouTube link" className="min-w-0 flex-1 basis-48 rounded-xl border-2 border-foreground bg-card px-3 py-2 outline-none focus:" data-testid="input-video" />
            <button disabled={site.pending} className="sticker sticker-hover flex items-center gap-1 rounded-xl bg-accent px-4 font-bold" data-testid="button-queue">{site.pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Queue</button>
            {canManage && <button type="button" disabled={site.pending} onClick={() => void add(true)} className="sticker sticker-hover flex items-center gap-1 rounded-xl bg-primary px-4 py-2 font-bold text-primary-foreground" data-testid="button-play-for-all"><Play className="h-4 w-4" />Play for all</button>}
          </form>
        ) : <SignInNudge onLogin={onLogin} what="add videos and vote" />}
        {err && <p className="text-sm text-destructive" data-testid="text-queue-error">{err}</p>}
        {sync && (
          <div>
            <h3 className="mb-2 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-muted-foreground">Up next ({sync.queue?.length ?? 0})</h3>
            {(sync.queue ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Queue's empty.</p> : (
              <ol className="space-y-2">{sync.queue.map((it, i) => (
                <li key={it.id} className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-foreground/25 bg-card p-2" data-testid={"row-queue-" + it.id}>
                  <span className="w-5 text-center font-mono text-xs font-bold">{i + 1}</span>
                  <img src={"https://i.ytimg.com/vi/" + it.videoId + "/mqdefault.jpg"} alt="" className="h-12 w-20 rounded-md border-2 border-foreground object-cover" loading="lazy" />
                  <div className="min-w-0 flex-1 basis-32 text-sm"><p className="truncate font-mono">{it.videoId}</p><p className="text-xs text-muted-foreground">added by {it.addedBy} {ago(it.addedAt)}</p></div>
                  {canManage && <div className="ml-auto flex gap-1">
                    <button type="button" className={staffButton} disabled={site.pending} onClick={() => void playNow(it)} aria-label="Play now for everyone" title="Play now for everyone" data-testid={"button-play-" + it.id}><Play className="h-3.5 w-3.5" /></button>
                    <button type="button" className={staffButton} disabled={site.pending || i === 0} onClick={() => void move(i, i - 1)} aria-label="Move up" title="Move up" data-testid={"button-up-" + it.id}><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button type="button" className={staffButton} disabled={site.pending || i === queue.length - 1} onClick={() => void move(i, i + 1)} aria-label="Move down" title="Move down" data-testid={"button-down-" + it.id}><ArrowDown className="h-3.5 w-3.5" /></button>
                    <button type="button" className={staffButton + " text-destructive"} disabled={site.pending} onClick={() => void manage(() => site.run("/youtube/queue/" + it.id, "DELETE", {}, [P]), "Removed from the queue")} aria-label="Remove from queue" title="Remove from queue" data-testid={"button-remove-" + it.id}><X className="h-3.5 w-3.5" /></button>
                  </div>}
                </li>
              ))}</ol>
            )}
          </div>
        )}
      </div>
    </PaneFrame>
  );
}
