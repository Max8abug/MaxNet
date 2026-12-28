import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGetSiteContent, getGetSiteContentQueryKey, type DesktopState } from "@workspace/api-client-react";
import { Globe, Loader2, Map as MapIcon, Minus, Plus, Trash2, X } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { MxAvatar } from "@/components/mx-avatar";
import { PaneFrame, PaneError, Empty, SignInNudge } from "./pane-frame";
import { ago, errMsg, useSite } from "@/lib/maxnet";
import { clampLook, drawWorld, liftOf, viewOf, wrap, type Look, type Shape } from "@/lib/world-view";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface Place { key: string; lat: number; lon: number; city: string; country: string }
interface Dot extends Place { people: number }
interface Note { id: number; place: string; author: string; body: string; createdAt: string }
interface GlobeData { places: Dot[]; notes: Note[]; me: { visible: boolean; here: string | null; places: Place[]; canDelete: boolean } | null }

const P = "/globe";
const MAX_NOTE = 140;
const FLAT = "maxnet-globe-flat";
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const countries = new Intl.DisplayNames(undefined, { type: "region" });
function placeName({ city, country }: Place) {
  let name = country;
  try { name = countries.of(country) ?? country; } catch { /* not a country code */ }
  return city && city !== name ? `${city}, ${name}` : name;
}

export function GlobePane({ state, onLogin }: { state?: DesktopState; onLogin: () => void }) {
  const q = useGetSiteContent({ path: P }, { query: { queryKey: getGetSiteContentQueryKey({ path: P }), refetchInterval: 60_000 } });
  const data = q.data as GlobeData | undefined;
  const [shape, setShapeState] = useState<Shape>(() => { try { return localStorage.getItem(FLAT) ? "map" : "globe"; } catch { return "globe"; } });
  const setShape = (next: Shape) => {
    setShapeState(next);
    try { if (next === "map") localStorage.setItem(FLAT, "1"); else localStorage.removeItem(FLAT); } catch { /* private browsing */ }
  };
  const [selected, setSelected] = useState<string | null>(null);
  const [target, setTarget] = useState<{ lon: number; lat: number } | null>(null);
  const site = useSite(); const { toast } = useToast();
  const me = data?.me ?? null;
  const noted = useMemo(() => new Set(data?.notes.map((note) => note.place)), [data]);
  const mine = useMemo(() => new Set(me?.visible ? me.places.map((place) => place.key) : []), [me]);
  const places = useMemo(() => new Map(data?.places.map((place) => [place.key, place])), [data]);
  const picked = selected ? places.get(selected) : undefined;
  const pickedNotes = data?.notes.filter((note) => note.place === selected) ?? [];
  const stage = useRef<HTMLDivElement>(null);
  const find = (key: string) => { show(key); stage.current?.scrollIntoView({ block: "end", behavior: still() ? "auto" : "smooth" }); };
  const show = (key: string) => {
    const place = places.get(key) ?? me?.places.find((own) => own.key === key);
    if (place) { setSelected(key); setTarget({ lon: place.lon, lat: place.lat }); }
  };
  const change = async (path: string, method: "POST" | "PATCH" | "DELETE", payload: Record<string, unknown>, done: string) => {
    try { await site.run(path, method, payload, [P]); toast({ title: done }); return true; }
    catch (error) { toast({ title: "That didn't work", description: errMsg(error), variant: "destructive" }); return false; }
  };
  const remove = (note: Note) => change(`/globe/notes/${note.id}`, "DELETE", {}, "Note removed");
  const noteLine = (note: Note, where = false) => {
    const place = places.get(note.place);
    return (
      <div key={note.id} className="flex items-start gap-2 border-2 border-foreground bg-card p-2" data-testid={"note-" + note.id}>
        <MxAvatar name={note.author} url={state?.users.find((user) => user.username === note.author)?.avatarUrl} size={28} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2 text-xs"><b>{note.author}</b><span className="text-muted-foreground">{ago(note.createdAt)}</span></p>
          <p className="break-words text-sm">{note.body}</p>
          {where && place && <button onClick={() => find(note.place)} className="text-left text-xs font-bold underline" data-testid={"button-find-note-" + note.id}>{placeName(place)}</button>}
        </div>
        {me && (note.author === state?.user?.username || me.canDelete) && (
          <button onClick={() => remove(note)} disabled={site.pending} title="Remove note" aria-label={`Remove ${note.author}'s note`} className="grid h-8 w-8 shrink-0 place-items-center hover:bg-destructive hover:text-destructive-foreground" data-testid={"button-delete-note-" + note.id}><Trash2 className="h-4 w-4" /></button>
        )}
      </div>
    );
  };

  return (
    <PaneFrame title="GLOBE" kicker={data ? `${data.places.length} place${data.places.length === 1 ? "" : "s"} on the network` : "where the network is"} icon={<Globe className="h-5 w-5" />}
      actions={<div className="flex gap-1.5" role="group" aria-label="View">
        {([["globe", "Globe", Globe], ["map", "Map", MapIcon]] as const).map(([id, label, Icon]) => (
          <button key={id} onClick={() => setShape(id)} aria-pressed={shape === id} data-testid={"button-view-" + id}
            className={cn("sticker sticker-hover flex min-h-10 items-center gap-1.5 px-2.5 text-sm font-bold", shape === id ? "bg-primary text-primary-foreground" : "bg-card")}><Icon className="h-4 w-4" />{label}</button>
        ))}
      </div>}>
      {q.isError && !data ? <PaneError error={q.error} retry={() => q.refetch()} /> : (
        <div className="space-y-4">
          <div ref={stage} className="relative h-[46vh] min-h-[260px] overflow-hidden border-2 border-foreground lg:h-[56vh]">
            <World shape={shape} dots={data?.places ?? []} noted={noted} mine={mine} selected={selected} onSelect={setSelected} target={target} home={places.get(me?.here ?? "")} />
            {!data && <p className="absolute left-3 top-3 flex items-center gap-2 text-sm font-bold"><Loader2 className="h-4 w-4 animate-spin" />Finding everyone</p>}
            {picked && (
              <div className="sticker scroll-thin absolute bottom-2 left-2 max-h-[calc(100%-1rem)] w-[min(18rem,calc(100%-4.5rem))] space-y-2 overflow-y-auto bg-card p-3" data-testid="card-place">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1"><p className="font-bold leading-tight">{placeName(picked)}</p>
                    <p className="text-xs text-muted-foreground">{picked.people} {picked.people === 1 ? "person" : "people"}{mine.has(picked.key) && ", including you"}</p></div>
                  <button onClick={() => setSelected(null)} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center" data-testid="button-close-place"><X className="h-4 w-4" /></button>
                </div>
                {pickedNotes.map((note) => noteLine(note))}
              </div>
            )}
          </div>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <Key kind="dot">someone signed in here</Key><Key kind="note">has a note</Key>{mine.size > 0 && <Key kind="mine">you</Key>}
          </p>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <section className="space-y-3">
              <h2 className="font-display text-xl font-extrabold">Your note</h2>
              {!data ? null : !me ? <SignInNudge onLogin={onLogin} what="leave a note at your location" /> : (<>
                {me.visible && (me.places.length
                  ? <NoteForm key={me.places.map((place) => place.key).join()} me={me} notes={data.notes.filter((note) => note.author === state?.user?.username)} pending={site.pending} onShow={show}
                      onSave={async (place, body) => { if (await change("/globe/notes", "POST", { place, body }, "Note left")) find(place); }} />
                  : <p className="text-sm" data-testid="text-no-location">Your location can't be worked out from this connection, so there is nowhere to put a note yet.</p>)}
                <label className="flex items-center gap-3 border-t-2 border-dashed border-foreground/15 pt-3">
                  <span className="flex-1"><span className="block font-semibold">Show me on the globe</span><span className="block text-xs text-muted-foreground">Off hides your dots and your notes from everyone.</span></span>
                  <Switch checked={me.visible} disabled={site.pending} onCheckedChange={(visible) => change("/globe/visibility", "PATCH", { visible }, visible ? "You're on the globe" : "You're hidden")} data-testid="switch-globe-visible" />
                </label>
              </>)}
              <p className="text-xs text-muted-foreground">Dots sit on the main city of an area, not on anyone's address, and have no names on them. Your name only shows on notes you leave. Locations are estimates: <a href="https://db-ip.com" target="_blank" rel="noreferrer" className="underline">IP Geolocation by DB-IP</a>.</p>
            </section>
            <section className="space-y-2">
              <h2 className="font-display text-xl font-extrabold">Notes left</h2>
              {data && (data.notes.length ? data.notes.map((note) => noteLine(note, true)) : <Empty title="No notes yet." sub="The first one could be yours." />)}
            </section>
          </div>
        </div>
      )}
    </PaneFrame>
  );
}

function NoteForm({ me, notes, pending, onSave, onShow }: { me: NonNullable<GlobeData["me"]>; notes: Note[]; pending: boolean; onSave: (place: string, body: string) => void; onShow: (key: string) => void }) {
  const [place, setPlace] = useState(me.places[0]!.key);
  const existing = notes.find((note) => note.place === place)?.body ?? "";
  const [draft, setDraft] = useState<Record<string, string>>({});
  const body = draft[place] ?? existing;
  return (
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); onSave(place, body); }}>
      <label className="block"><span className="font-mono text-xs uppercase tracking-widest">Where</span>
        <select value={place} onChange={(event) => { setPlace(event.target.value); onShow(event.target.value); }} className="mt-1 w-full border-2 border-foreground bg-background px-3 py-2" data-testid="select-note-place">
          {me.places.map((own) => <option key={own.key} value={own.key}>{placeName(own)}{own.key === me.here ? " (now)" : ""}</option>)}
        </select></label>
      <textarea value={body} onChange={(event) => setDraft({ ...draft, [place]: event.target.value })} rows={2} maxLength={MAX_NOTE} placeholder="Say something to anyone who finds your dot" aria-label="Note" className="w-full border-2 border-foreground bg-background px-3 py-2 outline-none" data-testid="input-note" />
      <div className="flex items-center justify-between gap-3">
        <button disabled={pending || !body.trim() || body === existing} className="sticker sticker-hover flex min-h-10 items-center gap-2 bg-primary px-4 font-bold text-primary-foreground disabled:opacity-50" data-testid="button-save-note">{pending && <Loader2 className="h-4 w-4 animate-spin" />}{existing ? "Change note" : "Leave note"}</button>
        <span className="font-mono text-xs text-muted-foreground">{body.length}/{MAX_NOTE}</span>
      </div>
    </form>
  );
}

type Mark = "dot" | "note" | "mine";
function Key({ kind, children }: { kind: Mark; children: React.ReactNode }) {
  return <span className="flex items-center gap-1.5"><span aria-hidden="true" className={"globe-key globe-key-" + kind} />{children}</span>;
}

/** The world itself: drag, scroll, pinch, arrow keys, + and -. */
function World({ shape, dots, noted, mine, selected, onSelect, target, home }: { shape: Shape; dots: Dot[]; noted: Set<string>; mine: Set<string>; selected: string | null; onSelect: (key: string | null) => void; target: { lon: number; lat: number } | null; home?: Place }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const look = useRef<Look>({ lon: -40, lat: 20, zoom: 1 });
  const size = useRef({ width: 1, height: 1 });
  const spin = useRef({ lon: 0, lat: 0 }); // degrees a second, after letting go
  const goal = useRef<{ lon: number; lat: number } | null>(null);
  const idle = useRef(!still()); // turns slowly until someone touches it
  const frame = useRef(0);
  const last = useRef(0);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef({ moved: 0, at: 0 });
  const props = useRef({ shape, dots, noted, mine, selected }); props.current = { shape, dots, noted, mine, selected };

  const move = useCallback((next: Partial<Look>) => {
    const { width, height } = size.current;
    look.current = clampLook({ ...look.current, ...next }, props.current.shape, width, height);
  }, []);

  const draw = useCallback((now: number) => {
    frame.current = 0;
    const element = canvas.current;
    if (!element) return;
    const seconds = Math.min(0.05, (now - last.current) / 1000);
    last.current = now;
    const { shape, dots, noted, mine, selected } = props.current;
    const { width, height } = size.current;
    let moving = false;
    if (goal.current) {
      const step = still() ? 1 : 1 - Math.exp(-seconds * 7);
      const lon = wrap(goal.current.lon - look.current.lon), lat = goal.current.lat - look.current.lat;
      const before = look.current;
      move({ lon: before.lon + lon * step, lat: before.lat + lat * step });
      // The map cannot always centre on a place near the poles.
      const stuck = Math.abs(lon) < 0.05 && Math.abs(look.current.lat - before.lat) < 0.01;
      if (stuck || step === 1) goal.current = null; else moving = true;
    } else if (Math.abs(spin.current.lon) + Math.abs(spin.current.lat) > 1 && !pointers.current.size) {
      move({ lon: look.current.lon + spin.current.lon * seconds, lat: look.current.lat + spin.current.lat * seconds });
      const slow = Math.exp(-seconds * 2.5);
      spin.current = { lon: spin.current.lon * slow, lat: spin.current.lat * slow };
      moving = true;
    } else if (idle.current && shape === "globe") { move({ lon: look.current.lon + seconds * 5 }); moving = true; }

    const ratio = Math.min(2, devicePixelRatio || 1);
    if (element.width !== Math.round(width * ratio) || element.height !== Math.round(height * ratio)) {
      element.width = Math.round(width * ratio); element.height = Math.round(height * ratio);
    }
    const pen = element.getContext("2d")!;
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, width, height);
    const style = getComputedStyle(element);
    const color = (name: string) => style.getPropertyValue("--globe-" + name).trim();
    const view = drawWorld(pen, look.current, shape, width, height, { sea: color("sea"), land: color("land"), line: color("line"), grid: color("grid"), air: color("air") });
    for (const dot of [...dots].sort((a, b) => Number(noted.has(a.key)) - Number(noted.has(b.key)) || Number(a.key === selected) - Number(b.key === selected))) {
      const spot = view.project(dot.lon, dot.lat, liftOf(noted.has(dot.key)));
      if (!spot) continue;
      const foot = shape === "globe" ? view.project(dot.lon, dot.lat) : null;
      if (foot) { // a pin, with its shadow on the ground
        pen.fillStyle = "rgb(0 0 0 / .4)";
        pen.beginPath(); pen.ellipse(foot.x + 3, foot.y + 2, 5, 3, 0.6, 0, Math.PI * 2); pen.fill();
        for (const [line, stroke] of [[4, color("edge")], [2, color("dot")]] as const) {
          pen.beginPath(); pen.moveTo(foot.x, foot.y); pen.lineTo(spot.x, spot.y); pen.lineWidth = line; pen.strokeStyle = stroke; pen.stroke();
        }
      }
      const { x, y } = spot, radius = Math.min(8, 3.5 + Math.sqrt(dot.people - 1) * 1.2);
      const ring = (r: number, line: number, stroke: string) => { pen.beginPath(); pen.arc(x, y, r, 0, Math.PI * 2); pen.lineWidth = line; pen.strokeStyle = stroke; pen.stroke(); };
      pen.fillStyle = color("glow");
      pen.beginPath(); pen.arc(x, y, radius * 2.2, 0, Math.PI * 2); pen.fill();
      if (noted.has(dot.key)) { // a flag planted on the dot
        pen.fillStyle = color("edge"); pen.fillRect(x - 2, y - 21, 15, 12); pen.fillRect(x - 2, y - 21, 4, 21);
        pen.fillStyle = color("note"); pen.fillRect(x - 1, y - 20, 13, 10); pen.fillRect(x - 1, y - 20, 2, 20);
        pen.fillStyle = color("edge"); pen.fillRect(x + 3, y - 17, 7, 1.5); pen.fillRect(x + 3, y - 14, 5, 1.5);
      }
      pen.beginPath(); pen.arc(x, y, radius, 0, Math.PI * 2);
      pen.fillStyle = color("dot"); pen.fill();
      if (shape === "globe") { // round it off like a pinhead
        const ball = pen.createRadialGradient(x - radius * 0.35, y - radius * 0.4, radius * 0.1, x, y, radius);
        ball.addColorStop(0, "rgb(255 255 255 / .85)"); ball.addColorStop(0.45, "rgb(255 255 255 / 0)"); ball.addColorStop(1, "rgb(0 0 0 / .45)");
        pen.fillStyle = ball; pen.fill();
      }
      ring(radius + 0.5, 1, color("edge"));
      if (mine.has(dot.key)) ring(radius + 3.5, 1.5, color("dot"));
      if (dot.key === selected) ring(radius + 7, 2, color("note"));
    }
    if (moving) frame.current = requestAnimationFrame(draw);
  }, [move]);
  const redraw = useCallback(() => { if (!frame.current) { last.current = performance.now(); frame.current = requestAnimationFrame(draw); } }, [draw]);
  const touched = () => { idle.current = false; goal.current = null; };
  const zoomBy = useCallback((factor: number) => { idle.current = false; move({ zoom: look.current.zoom * factor }); redraw(); }, [move, redraw]);

  const started = useRef(false);
  useEffect(() => { // open facing whoever is looking
    if (started.current || !home) return;
    started.current = true;
    if (idle.current || still()) move({ lon: home.lon, lat: Math.max(-35, Math.min(35, home.lat)) });
  }, [home, move]);
  useEffect(() => { move({}); redraw(); }, [shape, dots, noted, mine, selected, move, redraw]);
  useEffect(() => { if (target) { idle.current = false; spin.current = { lon: 0, lat: 0 }; goal.current = target; redraw(); } }, [target, redraw]);
  useEffect(() => {
    const element = canvas.current!;
    const resize = new ResizeObserver(() => { size.current = { width: element.clientWidth || 1, height: element.clientHeight || 1 }; move({}); redraw(); });
    resize.observe(element);
    const themes = new MutationObserver(redraw);
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ["data-screen"] });
    // React listens passively, which cannot stop the page from scrolling too.
    const wheel = (event: WheelEvent) => { event.preventDefault(); zoomBy(Math.exp(-Math.max(-80, Math.min(80, event.deltaY * (event.deltaMode ? 30 : 1))) / 300)); };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => { resize.disconnect(); themes.disconnect(); element.removeEventListener("wheel", wheel); cancelAnimationFrame(frame.current); frame.current = 0; };
  }, [move, redraw, zoomBy]);

  const degrees = () => 180 / Math.PI / viewOf(look.current, shape, size.current.width, size.current.height).scale;
  const down = (event: React.PointerEvent) => {
    touched(); spin.current = { lon: 0, lat: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!pointers.current.size) drag.current = { moved: 0, at: event.timeStamp };
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };
  const drift = (event: React.PointerEvent) => {
    const from = pointers.current.get(event.pointerId);
    if (!from) return;
    const to = { x: event.clientX, y: event.clientY };
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const before = Math.hypot(from.x - other.x, from.y - other.y), after = Math.hypot(to.x - other.x, to.y - other.y);
      if (before > 10) move({ zoom: look.current.zoom * after / before });
      drag.current.moved = 100;
    }
    const share = other ? 0.5 : 1, turn = degrees() * share;
    const lon = -(to.x - from.x) * turn, lat = (to.y - from.y) * turn;
    move({ lon: look.current.lon + lon, lat: look.current.lat + lat });
    drag.current.moved += Math.hypot(to.x - from.x, to.y - from.y);
    const seconds = Math.max(0.008, (event.timeStamp - drag.current.at) / 1000);
    drag.current.at = event.timeStamp;
    const cap = (speed: number) => Math.max(-240, Math.min(240, speed));
    if (!still() && !other) spin.current = { lon: cap(spin.current.lon * 0.6 + lon / seconds * 0.4), lat: cap(spin.current.lat * 0.6 + lat / seconds * 0.4) };
    pointers.current.set(event.pointerId, to);
    redraw();
  };
  const up = (event: React.PointerEvent) => {
    if (!pointers.current.delete(event.pointerId) || pointers.current.size) return;
    if (event.timeStamp - drag.current.at > 80 || drag.current.moved < 6) spin.current = { lon: 0, lat: 0 };
    if (event.type === "pointerup" && drag.current.moved < 6) {
      const box = canvas.current!.getBoundingClientRect();
      const view = viewOf(look.current, shape, size.current.width, size.current.height);
      let best: { key: string; far: number } | null = null;
      for (const dot of dots) {
        const spot = view.project(dot.lon, dot.lat, liftOf(noted.has(dot.key)));
        if (!spot) continue;
        const x = event.clientX - box.left - spot.x, y = event.clientY - box.top - spot.y;
        // The flag counts as part of its dot.
        const far = Math.min(Math.hypot(x, y), noted.has(dot.key) ? Math.hypot(x - 5, y + 15) : Infinity);
        if (far < (event.pointerType === "mouse" ? 14 : 24) && (!best || far < best.far)) best = { key: dot.key, far };
      }
      onSelect(best?.key ?? null);
    }
    redraw();
  };
  const keys = (event: React.KeyboardEvent) => {
    const step = 12 / look.current.zoom;
    const turn = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] } as Record<string, number[]>)[event.key];
    if (turn) { touched(); move({ lon: look.current.lon + turn[0]!, lat: look.current.lat + turn[1]! }); redraw(); }
    else if (event.key === "+" || event.key === "=") zoomBy(1.4);
    else if (event.key === "-") zoomBy(1 / 1.4);
    else return;
    event.preventDefault();
  };
  return (<>
    <canvas ref={canvas} tabIndex={0} role="application" aria-label={`${shape === "globe" ? "Globe" : "Map"} with ${dots.length} places. Arrow keys turn it, plus and minus zoom.`}
      className="globe block h-full w-full cursor-grab touch-none outline-offset-[-4px] active:cursor-grabbing" data-testid="canvas-globe"
      onPointerDown={down} onPointerMove={drift} onPointerUp={up} onPointerCancel={up} onKeyDown={keys} />
    <div className="absolute right-2 top-2 flex flex-col gap-1.5">
      {([["Zoom in", Plus, 1.5], ["Zoom out", Minus, 1 / 1.5]] as const).map(([label, Icon, factor]) => (
        <button key={label} onClick={() => zoomBy(factor)} title={label} aria-label={label} className="sticker sticker-hover grid h-10 w-10 place-items-center bg-card" data-testid={"button-" + label.toLowerCase().replace(" ", "-")}><Icon className="h-4 w-4" /></button>
      ))}
    </div>
  </>);
}
