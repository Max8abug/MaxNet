import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import lamplight from "@/assets/den.webp";
import tvlight from "@/assets/den-tv.webp";
import tapesLamp from "@/assets/den-tapes.webp";
import tapesTv from "@/assets/den-tapes-tv.webp";
import places from "@/assets/den.json";
import { canPlay, deleteVideo, listVideos, renameVideo, uploadVideo, videoFile, type Shelf, type Video } from "@/lib/videos";
import { recorderNoise } from "./tape-sound";
import { TubePicture } from "./TubePicture";
import "./VideoRoom.css";

// The pictures and the positions in den.json are both produced by
// scripts/monitor-room/den.py; re-render there rather than editing them.
type Place = { left: number; top: number; right: number; bottom: number };
const at = ({ left, top, right, bottom }: Place): CSSProperties => ({
  left: `${left * 100}%`, top: `${top * 100}%`, width: `${(right - left) * 100}%`, height: `${(bottom - top) * 100}%`,
});
/** The part of the picture each half shows when a tall window stacks them. */
const part = ({ left, top, right, bottom }: Place) => ({ "--l": left, "--t": top, "--w": right - left, "--h": bottom - top }) as CSSProperties;
const TV_PART = part({ left: places.tv.left - 0.008, top: places.tv.top - 0.05, right: Math.min(1, places.tv.right + 0.006), bottom: places.tv.bottom });
const SHELF_PART = part({ left: Math.max(0, places.case.left - 0.012), top: 0.03, right: places.case.right + 0.012, bottom: 1 });

// Each spot in the pile has its own picture of a cassette, cut from one sheet.
const SPOTS = places.tapes.map((spot) => {
  const width = spot.right - spot.left, height = (spot.bottom - spot.top) * 0.625; // in picture widths, like everything below
  const [x, y, ux, uy, vx, vy] = spot.text;
  const across = Math.hypot(ux, uy), down = Math.hypot(vx, vy);
  const cut = { backgroundSize: `${100 / width}% auto`, backgroundPosition: `${(spot.sheet[0] / (1 - width)) * 100}% ${(spot.sheet[1] / (1 - height / places.sheet)) * 100}%` };
  return {
    box: at(spot), above: spot.above, across, down,
    lamp: { ...cut, backgroundImage: `url(${tapesLamp})` } as CSSProperties, tv: { ...cut, backgroundImage: `url(${tapesTv})` } as CSSProperties,
    outline: spot.outline.map((point) => point.join(",")).join(" "),
    clip: `polygon(${spot.outline.map(([px, py]) => `${px * 100}% ${py * 100}%`).join(",")})`,
    // The writing lies on the label, turned the way the cassette is.
    writing: {
      left: `${((x - spot.left) / width) * 100}%`, top: `${((y - spot.top) / (spot.bottom - spot.top)) * 100}%`,
      width: `calc(var(--s) * ${across})`, height: `calc(var(--s) * ${down})`,
      transform: `matrix(${ux / across}, ${uy / across}, ${vx / down}, ${vy / down}, 0, 0)`,
    } as CSSProperties,
  };
});
const INKS = ["#1b1a2b", "#14306e", "#7a1712", "#1b1a2b", "#23402a"];
/** The largest writing that fits a name on a label, as a part of the picture's width. */
function writingSize(name: string, across: number, down: number) {
  const longest = Math.max(...name.split(/\s+/).map((word) => word.length));
  let best = 0;
  for (let lines = 1; lines <= 6; lines++) {
    const size = Math.min((down * 0.94) / (lines * 1.04), (across * lines) / (name.length * (lines > 1 ? 0.8 : 0.68)), across / (Math.min(longest, 18) * 0.68));
    best = Math.max(best, size);
  }
  return Math.min(best, down * 0.86);
}
const PER_PAGE = SPOTS.length;
const MAX_NAME = 60;
// Dust drifting through the light.
const MOTES = Array.from({ length: 22 }, (_, i): CSSProperties => ({ left: `${(i * 37) % 97}%`, top: `${20 + ((i * 53) % 78)}%`, animationDelay: `${-((i * 7) % 23)}s`, scale: String(0.6 + ((i * 3) % 5) / 5) }));

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function clock(seconds: number) {
  const s = Number.isFinite(seconds) ? Math.floor(seconds) : 0;
  const pad = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

const ICONS = {
  play: "M4 2 L14 8 L4 14 Z", pause: "M3 2 H7 V14 H3 Z M9 2 H13 V14 H9 Z", eject: "M8 2 L14 9 H2 Z M2 11 H14 V14 H2 Z",
  sound: "M1 5 H4 L8 2 V14 L4 11 H1 Z M10 5 H11.5 V11 H10 Z M13 3 H14.5 V13 H13 Z", muted: "M1 5 H4 L8 2 V14 L4 11 H1 Z M10 7 H15 V9 H10 Z",
  full: "M1 1 H7 V3 H3 V7 H1 Z M9 1 H15 V7 H13 V3 H9 Z M1 9 H3 V13 H7 V15 H1 Z M13 9 H15 V15 H9 V13 H13 Z",
};
function Button({ icon, label, onClick }: { icon: keyof typeof ICONS; label: string; onClick: () => void }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick}><svg viewBox="0 0 16 16" aria-hidden="true"><path d={ICONS[icon]} /></svg></button>;
}

/** Snow, shown while a tape is threading. */
function Snow() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const picture = ctx.createImageData(160, 120);
    const pixels = new Uint32Array(picture.data.buffer);
    const draw = () => {
      for (let i = 0; i < pixels.length; i++) pixels[i] = 0xff000000 | ((Math.random() * 210) | 0) * 0x10101;
      ctx.putImageData(picture, 0, 0);
    };
    draw();
    if (reducedMotion()) return;
    const timer = window.setInterval(draw, 50);
    return () => window.clearInterval(timer);
  }, []);
  return <canvas ref={ref} className="vr-snow" width={160} height={120} aria-hidden="true" />;
}

type Upload = { name: string; part: number };

/** Where administrators record, relabel and throw out tapes. */
function TapeDesk({ videos, upload, onUpload, onCancel, onChanged, onRemoved, onClose }: {
  videos: Video[]; upload: Upload | null; onUpload: (file: File, name: string) => Promise<void>; onCancel: () => void;
  onChanged: () => void; onRemoved: (id: number) => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [picker, setPicker] = useState(0); // a new key empties the file field
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => { ref.current?.showModal(); }, []);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!file || !name.trim() || upload || checking) return;
    setMessage(""); setChecking(true);
    const playable = await canPlay(file);
    setChecking(false);
    if (!playable) { setMessage("This browser can't play that file, so visitors couldn't either. Convert it to an MP4 (H.264) and try again."); return; }
    try {
      await onUpload(file, name);
      setMessage(`"${name.trim()}" is on the shelf.`);
      setFile(null); setName(""); setPicker((key) => key + 1);
    } catch (error) { setMessage((error as Error).message); }
  };
  const act = async (run: () => Promise<unknown>, done: string) => {
    try { await run(); setMessage(done); } catch (error) { setMessage((error as Error).message); }
    onChanged();
  };

  return (
    <dialog ref={ref} className="vr-desk" aria-labelledby="vr-desk-title" onClose={onClose}>
      <header><h2 id="vr-desk-title">Tape desk</h2><button type="button" onClick={() => ref.current?.close()}>Close</button></header>
      <form onSubmit={(event) => void add(event)}>
        <label htmlFor="vr-file">Video file (MP4 or WebM, up to 8 GB)</label>
        <input key={picker} id="vr-file" type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.m4v,.mov,.webm" disabled={!!upload} onChange={(event) => { setFile(event.target.files?.[0] ?? null); setMessage(""); }} />
        <label htmlFor="vr-name">Name on the label</label>
        <input id="vr-name" value={name} maxLength={MAX_NAME} autoComplete="off" disabled={!!upload} onChange={(event) => setName(event.target.value)} />
        {upload ? (
          <div className="vr-progress"><progress value={upload.part} aria-label={`Uploading ${upload.name}`} /><b>{Math.floor(upload.part * 100)}%</b><button type="button" onClick={onCancel}>Stop</button></div>
        ) : <button type="submit" disabled={!file || !name.trim() || checking}>{checking ? "Checking the file..." : "Add tape"}</button>}
        <p role="status">{message || (upload ? "You can close this and keep watching. Stay in this room until it finishes." : "")}</p>
      </form>
      {videos.length > 0 && <h3>On the shelf</h3>}
      <ul>
        {videos.map((video) => (
          <li key={video.id}>
            <form onSubmit={(event) => { event.preventDefault(); const next = String(new FormData(event.currentTarget).get("name")); void act(() => renameVideo(video.id, next), "Relabelled."); }}>
              <input name="name" aria-label={`Name of ${video.name}`} defaultValue={video.name} maxLength={MAX_NAME} required autoComplete="off" />
              <button type="submit">Rename</button>
              <button type="button" className="vr-bin" aria-label={`Delete ${video.name}`} onClick={() => {
                if (window.confirm(`Delete "${video.name}"? The video is erased from the server.`)) void act(async () => { await deleteVideo(video.id); onRemoved(video.id); }, "Deleted.");
              }}>Delete</button>
            </form>
          </li>
        ))}
      </ul>
    </dialog>
  );
}

export default function VideoRoom({ onQuit }: { onEnter?: () => void; onQuit?: () => void }) {
  const roomRef = useRef<HTMLElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const threading = useRef(0);
  const [shelf, setShelf] = useState<Shelf | null>(null);
  const [lost, setLost] = useState(false);
  const [page, setPage] = useState(0);
  const [pointed, setPointed] = useState<string | null>(null);
  const [tape, setTape] = useState<Video | null>(null);
  const [phase, setPhase] = useState<"idle" | "threading" | "on" | "blank">("idle");
  const [paused, setPaused] = useState(true);
  const [waiting, setWaiting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [awake, setAwake] = useState(true); // whether the controls show over a playing picture
  const sleepTimer = useRef(0);
  const [desk, setDesk] = useState(false);
  const [upload, setUpload] = useState<Upload | null>(null);
  const uploading = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    try { setShelf(await listVideos()); setLost(false); } catch { setLost(true); }
  }, []);
  useEffect(() => {
    const tick = () => { if (!document.hidden) void refresh(); };
    tick();
    const timer = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [refresh]);

  const wake = useCallback(() => {
    setAwake(true);
    window.clearTimeout(sleepTimer.current);
    sleepTimer.current = window.setTimeout(() => setAwake(false), 2600);
  }, []);

  const insert = (video: Video) => {
    const player = videoRef.current!;
    window.clearTimeout(threading.current);
    recorderNoise("insert");
    setTape(video); setPhase("threading"); setPointed(null); setTime(0); setLength(0); setWaiting(false);
    player.src = videoFile(video.id);
    // Starting (then holding) it inside the click is what lets phones play it with sound a moment later.
    player.play().catch(() => {});
    player.pause();
    threading.current = window.setTimeout(() => {
      setPhase((now) => (now === "threading" ? "on" : now));
      player.play().catch(() => {}); // refused: the play button is showing
      wake();
      screenRef.current?.focus({ preventScroll: true });
    }, 1350);
  };
  const eject = useCallback((noise = true) => {
    const player = videoRef.current!;
    window.clearTimeout(threading.current);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    player.pause(); player.removeAttribute("src"); player.load();
    if (noise) recorderNoise("eject");
    setTape(null); setPhase("idle"); setTime(0); setLength(0);
  }, []);
  const toggle = () => {
    const player = videoRef.current!;
    if (player.paused) player.play().catch(() => {}); else player.pause();
    wake();
  };
  const fullscreen = () => {
    screenRef.current?.focus({ preventScroll: true }); // so the space bar pauses instead of pressing this button again
    const player = videoRef.current as HTMLVideoElement & { webkitEnterFullscreen?: () => void };
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (screenRef.current?.requestFullscreen) void screenRef.current.requestFullscreen().catch(() => {});
    else player.webkitEnterFullscreen?.(); // iPhones only enlarge the video itself
  };
  useEffect(() => () => { window.clearTimeout(threading.current); window.clearTimeout(sleepTimer.current); }, []);

  // The picture lights the room: bright scenes more than dark ones.
  useEffect(() => {
    const light = (level: number) => roomRef.current?.style.setProperty("--lit", level.toFixed(2));
    if (phase !== "on") { light(phase === "threading" ? 0.85 : 0.45); return; }
    if (reducedMotion()) { light(0.6); return; }
    const canvas = document.createElement("canvas");
    canvas.width = 16; canvas.height = 12;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const timer = window.setInterval(() => {
      const player = videoRef.current;
      if (!ctx || !player || player.readyState < 2) return;
      ctx.drawImage(player, 0, 0, 16, 12);
      const { data } = ctx.getImageData(0, 0, 16, 12);
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
      light(0.12 + 0.88 * Math.sqrt(sum / (192 * 255)));
    }, 200);
    return () => window.clearInterval(timer);
  }, [phase]);

  const leave = useCallback(() => {
    if (uploading.current && !window.confirm("A video is still uploading. Leave and stop it?")) return;
    onQuit?.();
  }, [onQuit]);
  useEffect(() => {
    const title = document.title;
    document.title = "MaxNet Videos";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.fullscreenElement && !document.querySelector("dialog[open]")) leave();
    };
    window.addEventListener("keydown", onKey);
    return () => { document.title = title; window.removeEventListener("keydown", onKey); };
  }, [leave]);
  useEffect(() => () => uploading.current?.abort(), []);
  useEffect(() => {
    if (!upload) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [upload]);

  const send = async (file: File, name: string) => {
    const control = uploading.current = new AbortController();
    setUpload({ name, part: 0 });
    try {
      await uploadVideo(file, name, (part) => setUpload({ name, part }), control.signal);
    } catch (error) {
      throw control.signal.aborted ? new Error("Upload stopped.") : error;
    } finally {
      uploading.current = null;
      setUpload(null);
      void refresh();
    }
  };

  const videos = shelf?.videos ?? [];
  const pages = Math.max(1, Math.ceil(videos.length / PER_PAGE));
  const shown = Math.min(page, pages - 1);
  const onPage = videos.slice(shown * PER_PAGE, (shown + 1) * PER_PAGE);
  const spotOut = onPage.findIndex((video) => video.id === tape?.id);
  const showControls = phase === "on" && (paused || awake);

  return (
    <main ref={roomRef} className="vr-room">
      <h1 className="sr-only">MaxNet Videos</h1>
      <div className="vr-pane vr-tv" style={TV_PART}>
        <div className="vr-stage">
          <img src={lamplight} alt="" draggable={false} />
          <img className="vr-lit" src={tvlight} alt="" draggable={false} />
          <div ref={screenRef} className={`vr-screen ${showControls || phase !== "on" ? "" : "vr-asleep"}`} style={at(places.screen)} tabIndex={-1} role="region" aria-label="Television"
            onPointerMove={wake} onFocus={wake}
            onKeyDown={(event) => { if (event.key === " " && event.target === event.currentTarget && phase === "on") { event.preventDefault(); toggle(); } }}>
            <video ref={videoRef} playsInline muted={muted} preload="auto" hidden={phase !== "on"}
              onClick={(event) => { // a tap first brings the controls back; a mouse has already done that
                if ((event.nativeEvent as PointerEvent).pointerType === "touch" && !showControls) wake(); else toggle();
              }}
              onPlay={() => setPaused(false)} onPause={() => setPaused(true)} onWaiting={() => setWaiting(true)} onPlaying={() => setWaiting(false)}
              onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)} onDurationChange={(event) => setLength(event.currentTarget.duration)}
              onError={(event) => { if (event.currentTarget.hasAttribute("src")) { window.clearTimeout(threading.current); setPhase("blank"); } }} />
            {phase === "threading" && <Snow />}
            {phase === "idle" && (
              <div className="vr-blue"><span>VIDEO 1</span><p>{pointed ?? (lost && !shelf ? "NO SIGNAL" : !shelf ? "" : videos.length ? "PICK A TAPE" : "NO TAPES YET")}</p></div>
            )}
            {phase === "blank" && <div className="vr-blue"><span>VIDEO 1</span><p>THIS TAPE WON'T PLAY</p><button type="button" onClick={() => eject()}>Eject</button></div>}
            {phase === "on" && waiting && !paused && <p className="vr-osd">TRACKING...</p>}
            <TubePicture video={videoRef} on={phase === "on"} paused={paused} />
            <div className="vr-glass" aria-hidden="true" />
            {phase === "on" && (
              <div className="vr-controls">
                <Button icon={paused ? "play" : "pause"} label={paused ? "Play" : "Pause"} onClick={toggle} />
                <input type="range" aria-label="Position in the tape" aria-valuetext={`${clock(time)} of ${clock(length)}`} min={0} max={Number.isFinite(length) && length ? length : 1} step="any" value={time}
                  onChange={(event) => { const to = Number(event.target.value); videoRef.current!.currentTime = to; setTime(to); wake(); }} />
                <span>{clock(time)} / {clock(length)}</span>
                <Button icon={muted ? "muted" : "sound"} label={muted ? "Unmute" : "Mute"} onClick={() => setMuted(!muted)} />
                <Button icon="full" label="Full screen" onClick={fullscreen} />
                <Button icon="eject" label="Eject" onClick={() => eject()} />
              </div>
            )}
          </div>
          <div className={`vr-clock ${tape ? "" : "vr-blink"}`} style={at(places.clock)} aria-hidden="true">{tape ? clock(time) : "12:00"}</div>
          <button type="button" className="vr-eject" style={at(places.eject)} aria-label="Eject the tape" disabled={!tape} onClick={() => eject()}><svg viewBox="0 0 16 16" aria-hidden="true"><path d={ICONS.eject} /></svg>EJECT</button>
        </div>
      </div>

      <div className="vr-pane vr-shelves" style={SHELF_PART}>
        <div className="vr-stage">
          <img src={lamplight} alt="" draggable={false} />
          <img className="vr-lit" src={tvlight} alt="" draggable={false} />
          <ul className="vr-shelf" aria-label="Tapes" style={{ "--drop": places.drop } as CSSProperties}>
            {onPage.map((video, i) => {
              const spot = SPOTS[i], out = tape?.id === video.id;
              const dropped = spotOut >= 0 && SPOTS[spotOut].above.includes(i); // the tape under it is in the recorder
              return (
                <li key={video.id} className={out ? "vr-out" : dropped ? "vr-dropped" : undefined} style={spot.box}>
                  <i style={spot.lamp} /><i className="vr-lit" style={spot.tv} />
                  <span className="vr-writing" style={spot.writing} aria-hidden="true"><b style={{ fontSize: `calc(var(--s) * ${writingSize(video.name, spot.across, spot.down)})`, color: INKS[video.id % INKS.length] }}>{video.name}</b></span>
                  <button type="button" className="vr-tape" style={{ clipPath: spot.clip }} title={video.name} aria-label={`Play ${video.name}`} disabled={out}
                    onClick={() => insert(video)} onPointerEnter={() => setPointed(video.name)} onPointerLeave={() => setPointed(null)} onFocus={() => setPointed(video.name)} onBlur={() => setPointed(null)} />
                  <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><polygon points={spot.outline} vectorEffect="non-scaling-stroke" /></svg>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="vr-vignette" />
      <div className="vr-dust" aria-hidden="true">{MOTES.map((style, i) => <i key={i} style={style} />)}</div>
      <div className="vr-bar">
        <p className="vr-now" role="status">{tape && phase !== "blank" ? (videos.find((video) => video.id === tape.id) ?? tape).name : ""}</p>
        {pages > 1 && <button type="button" onClick={() => setPage((shown + 1) % pages)}>More tapes ({shown + 1}/{pages})</button>}
        {shelf?.canManage && <button type="button" onClick={() => setDesk(true)}>{upload ? `Uploading ${Math.floor(upload.part * 100)}%` : "Manage tapes"}</button>}
        <button type="button" onClick={leave}>Leave</button>
      </div>
      {desk && <TapeDesk videos={videos} upload={upload} onUpload={send} onCancel={() => uploading.current?.abort()} onChanged={() => void refresh()}
        onRemoved={(id) => { if (tape?.id === id) eject(false); }} onClose={() => setDesk(false)} />}
    </main>
  );
}
