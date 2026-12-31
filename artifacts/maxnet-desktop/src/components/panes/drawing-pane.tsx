import { useEffect, useRef, useState } from "react";
import { useGetSiteContent, getGetSiteContentQueryKey, type DesktopState } from "@workspace/api-client-react";
import { Brush, Eraser, Download, Upload, Trash2, Loader2 } from "lucide-react";
import { PaneFrame, PaneError, SignInNudge } from "./pane-frame";
import { Skeleton } from "@/components/ui/skeleton";
import { DeleteButton, useStaff } from "@/components/staff";
import { useSite, errMsg, ago, str } from "@/lib/maxnet";
import { useToast } from "@/hooks/use-toast";
import { FullscreenImage } from "@/components/fullscreen-image";
import { cn } from "@/lib/utils";

const COLORS = ["#1c2440", "#e5533a", "#1f7a74", "#f7c948", "#7b5fc4", "#2f8fd1", "#f2a1b6", "#f8f3e6"];
const BG = "#fbf7ec";
const P = "/drawings";

export function DrawingPane({ state, onLogin }: { state?: DesktopState; onLogin: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [color, setColor] = useState(COLORS[0]); const [size, setSize] = useState(6); const [eraser, setEraser] = useState(false);
  const drawing = useRef(false); const last = useRef<{ x: number; y: number } | null>(null);
  const [dirty, setDirty] = useState(false);
  const site = useSite(); const { toast } = useToast();
  const gallery = useGetSiteContent({ path: P }, { query: { queryKey: getGetSiteContentQueryKey({ path: P }) } });
  const items = (Array.isArray(gallery.data) ? gallery.data : []).slice(0, 24).map((d) => ({ id: str(d, "id"), url: str(d, "dataUrl", "imageUrl", "url"), author: str(d, "author", "username"), createdAt: str(d, "createdAt") }));

  const clear = () => { const c = canvas.current; const ctx = c?.getContext("2d"); if (!c || !ctx) return; ctx.fillStyle = BG; ctx.fillRect(0, 0, c.width, c.height); setDirty(false); };
  useEffect(clear, []);
  const pos = (e: React.PointerEvent) => { const c = canvas.current!; const r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) * (c.width / r.width), y: (e.clientY - r.top) * (c.height / r.height) }; };
  const line = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const ctx = canvas.current?.getContext("2d"); if (!ctx) return;
    ctx.strokeStyle = eraser ? BG : color; ctx.lineWidth = size; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  };
  const me = state?.user?.username;
  const staff = useStaff(state);
  return (
    <PaneFrame title="Drawing Pad" kicker="doodle, then pin it to the wall" icon={<Brush className="h-5 w-5" />}>
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border-2 border-foreground bg-card p-2.5">
          {COLORS.map((c) => <button key={c} onClick={() => { setColor(c); setEraser(false); }} title={c} className={cn("h-7 w-7 rounded-full border-2 border-foreground transition hover:scale-110", color === c && !eraser && "scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-card")} style={{ background: c }} data-testid={"button-color-" + c.slice(1)} />)}
          <input type="color" value={color} onChange={(e) => { setColor(e.target.value); setEraser(false); }} className="h-7 w-9 cursor-pointer rounded border-2 border-foreground bg-transparent" data-testid="input-color" />
          <div className="mx-1 flex items-center gap-2"><span className="font-mono text-xs">size</span><input type="range" min={1} max={40} value={size} onChange={(e) => setSize(Number(e.target.value))} className="w-24 accent-[hsl(var(--primary))]" data-testid="input-size" /><span className="w-6 font-mono text-xs">{size}</span></div>
          <button onClick={() => setEraser((x) => !x)} className={cn("flex items-center gap-1 rounded-lg border-2 px-2 py-1 text-sm font-semibold", eraser ? "border-foreground bg-accent" : "border-foreground/25")} data-testid="button-eraser"><Eraser className="h-4 w-4" />eraser</button>
          <div className="ml-auto flex gap-1.5">
            <button onClick={clear} className="flex items-center gap-1 rounded-lg border-2 border-foreground/25 px-2 py-1 text-sm font-semibold hover:border-foreground" data-testid="button-clear"><Trash2 className="h-4 w-4" />clear</button>
            <button onClick={() => { const a = document.createElement("a"); a.href = canvas.current!.toDataURL("image/png"); a.download = "maxnet-drawing.png"; a.click(); }} className="flex items-center gap-1 rounded-lg border-2 border-foreground/25 px-2 py-1 text-sm font-semibold hover:border-foreground" data-testid="button-download"><Download className="h-4 w-4" />save</button>
          </div>
        </div>
        <canvas ref={canvas} width={960} height={600} className="w-full touch-none rounded-2xl border-2 border-foreground" style={{ cursor: "crosshair", background: BG }} data-testid="canvas-drawing"
          onPointerDown={(e) => { drawing.current = true; (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId); const p = pos(e); last.current = p; line(p, p); setDirty(true); }}
          onPointerMove={(e) => { if (!drawing.current || !last.current) return; const p = pos(e); line(last.current, p); last.current = p; }}
          onPointerUp={() => { drawing.current = false; last.current = null; }} onPointerLeave={() => { drawing.current = false; last.current = null; }} />
        {me ? (
          <button disabled={!dirty || site.pending} onClick={async () => { try { await site.run(P, "POST", { dataUrl: canvas.current!.toDataURL("image/png") }, [P]); toast({ title: "Published to the MaxNet gallery" }); clear(); } catch (x) { toast({ title: "Publish failed", description: errMsg(x), variant: "destructive" }); } }}
            className="sticker sticker-hover flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-2.5 font-bold text-primary-foreground disabled:opacity-50" data-testid="button-publish">
            {site.pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Publish to the site
          </button>
        ) : <SignInNudge onLogin={onLogin} what="publish to the gallery" />}
        <h3 className="pt-2 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-muted-foreground">The wall</h3>
        {gallery.isLoading ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="aspect-[8/5] rounded-xl" />)}</div>
          : gallery.isError ? <PaneError error={gallery.error} retry={() => gallery.refetch()} />
          : items.length === 0 ? <p className="text-sm text-muted-foreground">No drawings yet.</p> : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{items.map((d, i) => (
            <figure key={d.id || i} className="rounded-xl border-2 border-foreground bg-card p-1.5 transition hover:border-primary" data-testid={"card-drawing-" + d.id}>
              {d.url && <FullscreenImage src={d.url} alt={"drawing by " + d.author} className="w-full"><img src={d.url} alt={"Drawing by " + d.author} className="aspect-[8/5] w-full rounded-md object-cover" loading="lazy" /></FullscreenImage>}
              <figcaption className="flex items-center gap-2 px-1 pt-1 text-[11px]"><b className="min-w-0 truncate">{d.author}</b><span className="ml-auto shrink-0 font-mono text-muted-foreground">{ago(d.createdAt)}</span>
                {staff.canDelete && <DeleteButton what={"this drawing by " + d.author} onDelete={() => site.run(P + "/" + d.id, "DELETE", {}, [P])} testid={"button-delete-drawing-" + d.id} />}</figcaption>
            </figure>
          ))}</div>
        )}
      </div>
    </PaneFrame>
  );
}
