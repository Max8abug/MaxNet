import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DesktopState } from "@workspace/api-client-react";
import { ChevronDown, Expand, Gamepad2, Headphones, HeadphoneOff, LayoutGrid, MessageSquare, Mic, MicOff, PhoneOff, ScreenShare, ScreenShareOff, Volume2 } from "lucide-react";
import { MxAvatar } from "@/components/mx-avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import type { VoiceApi } from "@/components/voice-bar";
import { IN_ANDROID_APP } from "@/lib/account";
import { useNarrow } from "@/lib/phone";
import { useActivity } from "@/lib/use-activity";
import { cn } from "@/lib/utils";

const Activities = lazy(() => import("@/components/activities"));

interface Props {
  voice: VoiceApi;
  state?: DesktopState;
  title: string;
  /** Under the title: the room, or how a call is going. */
  sub: string;
  /** Someone who is being called and hasn't answered. */
  ringing?: string;
  onLeave: () => void;
  /** Goes back to the rest of Social while the call goes on. */
  onMinimize?: () => void;
  chat: { open: boolean; unread: number; toggle: () => void };
}

/** The screen of a call, for a room's voice channel as well as for two people. */
export function CallStage({ voice, state, title, sub, ringing, onLeave, onMinimize, chat }: Props) {
  const narrow = useNarrow();
  const me = state?.user?.username;
  const screens = [...(voice.localScreen ? [{ username: me ?? "", stream: voice.localScreen, own: true }] : []), ...voice.remoteScreens.map((one) => ({ ...one, own: false }))];
  // A shared screen takes the middle until someone would rather see everybody.
  const [chosen, setChosen] = useState<string | null>(null);
  const [everybody, setEverybody] = useState(false);
  const shown = everybody ? undefined : screens.find((one) => one.username === chosen) ?? screens[0];
  const names = screens.map((one) => one.username).join();
  const { game, start, stop, act } = useActivity(voice.active?.room ?? "", voice.active?.channel ?? "");
  const [choosing, setChoosing] = useState(false);
  useEffect(() => { setEverybody(false); }, [names]);
  useEffect(() => { if (game) { setEverybody(false); setChoosing(false); setChosen(null); } }, [game?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const playing = !everybody && (choosing || (!!game && !chosen)), middle = playing || !!shown;

  const people = [...voice.participants].sort((a, b) => Number(b === me) - Number(a === me) || a.localeCompare(b));
  const slim = playing; // a game needs the height
  const tile = (name: string, small?: boolean) => (
    <Person key={name} name={name} small={small} slim={small && slim} own={name === me} url={state?.users.find((one) => one.username === name)?.avatarUrl} voice={voice} />
  );
  const waiting = ringing && !people.includes(ringing) && (
    <div key="ringing" className="call-tile flex h-full w-full flex-col items-center justify-center gap-2 border-dashed" data-testid="tile-ringing">
      <span className="pulse-dot"><MxAvatar name={ringing} url={state?.users.find((one) => one.username === ringing)?.avatarUrl} size={slim ? 24 : shown ? 40 : 84} /></span>
      <span className="max-w-full truncate px-2 text-sm font-bold">Calling {ringing}…</span>
    </div>
  );

  return (
    <section className="call-stage flex h-full min-h-0 min-w-0 flex-col" aria-label={"Call: " + title} data-testid="call-stage">
      <header className="flex shrink-0 items-center gap-2 px-3 py-2">
        {onMinimize && <button type="button" onClick={onMinimize} title="Keep talking and look around" aria-label="Minimize the call" className="grid h-11 w-11 shrink-0 place-items-center border-2 border-foreground/50" data-testid="button-call-minimize"><ChevronDown className="h-5 w-5" /></button>}
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-lg font-extrabold leading-tight" data-testid="text-call-with">{title}</h2>
          <p className="truncate text-xs text-muted-foreground" data-testid="text-call-status">{sub}</p>
        </div>
        {(screens.length > 0 || game) && everybody && <HeadButton label={game ? "The game" : "Shared screen"} onClick={() => setEverybody(false)}>{game ? <Gamepad2 className="h-4 w-4" /> : <ScreenShare className="h-4 w-4" />}</HeadButton>}
        {middle && !choosing && <HeadButton label="Everybody" onClick={() => setEverybody(true)}><LayoutGrid className="h-4 w-4" /></HeadButton>}
        <Clock since={voice.since} />
      </header>

      <div className={cn("min-h-0 flex-1", middle ? "px-3 max-lg:px-2" : "px-1")}>
        {middle ? (
          <div className="flex h-full min-h-0 flex-col gap-2">
            {playing ? <div className="min-h-0 flex-1"><Suspense fallback={null}><Activities game={game} people={voice.participants.length} me={me ?? ""} start={start} stop={stop} act={act} onClose={() => setChoosing(false)} /></Suspense></div>
              : <Screen key={shown!.username} name={shown!.own ? "Your screen" : shown!.username + "'s screen"} stream={shown!.stream} />}
            <div className={cn("scroll-none flex shrink-0 gap-2 overflow-x-auto p-1", slim ? "h-12" : "h-[5.5rem]")} data-testid="list-voice-participants">
              {game && !playing && <button type="button" onClick={() => setChosen(null)} className="call-tile grid w-28 shrink-0 place-items-center text-xs font-bold"><Gamepad2 className="h-5 w-5" />The game</button>}
              {screens.filter((one) => playing || one !== shown).map((one) => (
                <button key={"screen-" + one.username} type="button" onClick={() => setChosen(one.username)} className="call-tile grid w-28 shrink-0 place-items-center text-xs font-bold"><ScreenShare className="h-5 w-5" /><span className="max-w-full truncate px-1">{one.own ? "Your screen" : one.username}</span></button>
              ))}
              {[...people.map((name) => <div key={name} className={cn("h-full shrink-0", slim ? "max-w-44" : "w-28")}>{tile(name, true)}</div>), waiting && <div key="ringing" className="h-full w-36 shrink-0">{waiting}</div>]}
            </div>
          </div>
        ) : <Tiles>{[...people.map((name) => tile(name)), ...(waiting ? [waiting] : [])]}</Tiles>}
      </div>

      {voice.error && <p className="shrink-0 px-3 pt-2 text-sm text-destructive" role="alert" data-testid="text-voice-error">{voice.error}</p>}
      <div className="flex shrink-0 justify-center gap-1.5 p-3 lg:gap-2" role="toolbar" aria-label="Call controls">
        <Control on={voice.muted} warn label={voice.muted ? "Unmute" : "Mute"} onClick={voice.toggleMute} testid="button-voice-mute" icon={voice.muted ? MicOff : Mic} />
        <Control on={voice.deafened} warn label={voice.deafened ? "Undeafen" : "Deafen"} onClick={voice.toggleDeafen} testid="button-voice-deafen" icon={voice.deafened ? HeadphoneOff : Headphones} />
        {!IN_ANDROID_APP && (!narrow || "getDisplayMedia" in (navigator.mediaDevices ?? {})) && (
          <Control on={!!voice.localScreen} label={voice.localScreen ? "Stop" : "Share"} title={voice.localScreen ? "Stop sharing" : "Share your screen"} onClick={() => void (voice.localScreen ? voice.stopScreenShare() : voice.startScreenShare())} testid="button-voice-screen-share" icon={voice.localScreen ? ScreenShareOff : ScreenShare} />
        )}
        <Control on={choosing || (!!game && playing)} label="Play" title="Games and a whiteboard" onClick={() => { if (game) { setEverybody(false); setChosen(null); } else { setEverybody(false); setChoosing(!playing); } }} testid="button-voice-activities" icon={Gamepad2} />
        <Control on={chat.open} label="Chat" onClick={chat.toggle} testid="button-voice-chat" icon={MessageSquare} count={chat.unread} />
        <button type="button" onClick={onLeave} className="call-control border-destructive bg-destructive text-destructive-foreground" data-testid="button-voice-leave"><PhoneOff className="h-5 w-5" /><span>Leave</span></button>
      </div>
    </section>
  );
}

/** Before joining: who is there already, and the way in. */
export function CallLobby({ name, people, state, voice, elsewhere, onJoin, chat }: { name: string; people: string[]; state?: DesktopState; voice: VoiceApi; elsewhere: boolean; onJoin: () => void; chat: Props["chat"] }) {
  return (
    <section className="call-stage flex h-full min-h-0 flex-col" data-testid="call-lobby">
      <div className="scroll-thin flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto p-6 text-center">
        {people.length ? (
          <ul className="flex max-w-md flex-wrap justify-center gap-4" data-testid="list-voice-inside">
            {people.map((one) => <li key={one} className="flex w-20 flex-col items-center gap-1"><MxAvatar name={one} url={state?.users.find((user) => user.username === one)?.avatarUrl} size={64} /><span className="w-full truncate text-xs font-bold">{one}</span></li>)}
          </ul>
        ) : <Volume2 className="h-14 w-14 text-muted-foreground" strokeWidth={1.5} />}
        <div>
          <h2 className="font-display text-2xl font-extrabold">{name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{people.length > 1 ? people.length + " people are talking." : people.length ? people[0] + " is in here alone." : "Nobody is in here yet."}</p>
        </div>
        <button type="button" disabled={voice.connecting} onClick={onJoin} className="sticker sticker-hover flex min-h-12 items-center gap-2 bg-primary px-8 text-lg font-bold text-primary-foreground disabled:opacity-60" data-testid="button-voice-join">
          <Mic className="h-5 w-5" />{voice.connecting ? "Joining…" : elsewhere ? "Switch to this channel" : "Join voice"}
        </button>
        {voice.error && <p className="max-w-sm text-sm text-destructive" role="alert" data-testid="text-voice-error">{voice.error}</p>}
      </div>
      <div className="flex shrink-0 justify-center p-3"><Control on={chat.open} label="Chat" onClick={chat.toggle} testid="button-voice-chat" icon={MessageSquare} count={chat.unread} /></div>
    </section>
  );
}

/** Lays the tiles out so that they are as large as they can be, whatever shape the room for them has. */
function Tiles({ children }: { children: React.ReactNode[] }) {
  const place = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const element = place.current!;
    const measure = () => setRoom({ w: element.clientWidth - 16, h: element.clientHeight - 16 }); // the glow around a tile needs some space
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  const count = children.length, gap = 12;
  let best = { w: 0, h: 0 };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns), wide = (room.w - gap * (columns - 1)) / columns, high = (room.h - gap * (rows - 1)) / rows;
    const w = Math.min(wide, high * 1.6), h = Math.min(high, w / 0.85);
    if (w * h > best.w * best.h) best = { w, h };
  }
  return (
    <div ref={place} className="flex h-full min-h-0 flex-wrap content-center justify-center overflow-hidden p-2" style={{ gap }} data-testid="list-voice-participants">
      {best.w > 0 && children.map((child, i) => <div key={i} style={{ width: Math.floor(best.w), height: Math.floor(best.h) }}>{child}</div>)}
    </div>
  );
}

function Person({ name, own, url, voice, small, slim }: { name: string; own: boolean; url?: string | null; voice: VoiceApi; small?: boolean; slim?: boolean }) {
  const talking = voice.speaking.includes(name), silent = own ? voice.muted || voice.deafened : voice.silenced.includes(name);
  const body = slim ? (
    <div className={cn("flex h-full items-center gap-2 border-2 border-foreground/35 px-2 text-xs font-bold", talking && "talking")} data-talking={talking} data-testid={"tile-" + name}>
      <MxAvatar name={name} url={url} size={28} className={silent ? "opacity-60" : undefined} />
      <span className="min-w-0 truncate">{name}</span>
      {silent ? <MicOff className="h-3.5 w-3.5 shrink-0 text-destructive" aria-label="muted" /> : <span className="meter" aria-hidden="true"><i /><i /><i /></span>}
      {talking && <span className="sr-only">talking</span>}
    </div>
  ) : (
    <div className={cn("call-tile relative flex h-full w-full flex-col items-center justify-center overflow-hidden", talking && "talking")} data-talking={talking} data-testid={"tile-" + name}>
      <span className={cn("call-face", silent && "opacity-60")}><MxAvatar name={name} url={url} size={small ? 40 : 100} className="!h-full !w-full" /></span>
      <span className={cn("absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-background/75 px-2 font-bold", small ? "h-6 text-[11px]" : "h-8 text-sm")}>
        {silent ? <MicOff className="h-3.5 w-3.5 shrink-0 text-destructive" aria-label="muted" /> : <span className="meter" aria-hidden="true"><i /><i /><i /></span>}
        <span className="truncate">{name}</span>{own && <span className="font-normal text-muted-foreground">you</span>}
        {talking && <span className="sr-only">talking</span>}
      </span>
    </div>
  );
  if (own) return body;
  return (
    <Popover>
      <PopoverTrigger asChild><button type="button" className="h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={name + (talking ? ", talking" : "") + ". Volume"}>{body}</button></PopoverTrigger>
      <PopoverContent className="w-60 border-2 border-foreground bg-card" data-testid="popover-volume">
        <p className="mb-3 truncate text-sm font-bold">{name}'s volume</p>
        <Slider defaultValue={[Math.round(voice.volumeOf(name) * 100)]} max={100} step={5} onValueChange={([value]) => voice.setVolume(name, value / 100)} aria-label={name + "'s volume"} />
      </PopoverContent>
    </Popover>
  );
}

function Screen({ name, stream }: { name: string; stream: MediaStream }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = video.current;
    if (!element) return undefined;
    element.srcObject = stream;
    void element.play().catch(() => {});
    return () => { element.srcObject = null; };
  }, [stream]);
  return (
    <figure className="relative min-h-0 flex-1 border-2 border-foreground bg-black" data-testid="voice-screen-share-tile">
      <video ref={video} autoPlay playsInline muted className="h-full w-full object-contain" aria-label={name} />
      <figcaption className="absolute left-2 top-2 bg-black/70 px-2 py-1 text-xs font-bold text-white">{name}</figcaption>
      {document.fullscreenEnabled && <button type="button" onClick={() => void video.current?.requestFullscreen().catch(() => undefined)} title="Full screen" aria-label="Full screen" className="absolute bottom-2 right-2 grid h-10 w-10 place-items-center bg-black/70 text-white" data-testid="button-screen-fullscreen"><Expand className="h-4 w-4" /></button>}
    </figure>
  );
}

export function Clock({ since }: { since: number | null }) {
  const [, tick] = useState(0);
  useEffect(() => { const timer = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(timer); }, []);
  if (!since) return null;
  const all = Math.max(0, Math.floor((Date.now() - since) / 1000)), two = (n: number) => String(n).padStart(2, "0");
  return <time className="shrink-0 font-mono text-sm tabular-nums text-muted-foreground" data-testid="text-call-time">{all >= 3600 ? Math.floor(all / 3600) + ":" + two(Math.floor(all / 60) % 60) : Math.floor(all / 60)}:{two(all % 60)}</time>;
}

function HeadButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className="flex min-h-9 shrink-0 items-center gap-1.5 border-2 border-foreground/50 px-2.5 text-xs font-bold hover:border-foreground max-lg:min-h-11">{children}{label}</button>;
}

function Control({ on, warn, label, title, onClick, testid, icon: Icon, count = 0 }: { on: boolean; warn?: boolean; label: string; title?: string; onClick: () => void; testid: string; icon: typeof Mic; count?: number }) {
  return (
    <button type="button" aria-pressed={on} title={title ?? label} onClick={onClick} data-testid={testid}
      className={cn("call-control relative", on ? warn ? "border-destructive text-destructive" : "bg-foreground text-background" : "bg-card")}>
      <Icon className="h-5 w-5" /><span>{label}</span>
      {count > 0 && <b className="absolute right-1 top-1 min-w-[18px] rounded-full bg-primary px-1 text-center font-mono text-[10px] leading-[18px] text-primary-foreground">{count > 99 ? "99+" : count}</b>}
    </button>
  );
}
