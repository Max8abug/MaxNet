import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, Search, Send, X } from "lucide-react";
import { useAct, errMsg } from "@/lib/maxnet";
import { fitPhoto, IMAGE_LIMIT } from "@/lib/photo";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type ChatSource = "global" | "dm" | "room";
type GifResult = { id: string; title: string; previewUrl: string | null; mediaUrl: string | null };
type Attachment = { file: File; previewUrl: string; dataUrl: string | null };

const ACCEPTED_IMAGES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const ACCEPTED_VIDEOS = new Set(["video/mp4", "video/webm"]);
const VIDEO_LIMIT = 6 * 1024 * 1024;

export function ChatComposer({
  source, target, channel, placeholder, authenticated, variant = "standard", maxLength, testId = "message",
}: {
  source: ChatSource;
  target?: string;
  channel?: string;
  placeholder: string;
  authenticated: boolean;
  variant?: "standard" | "compact";
  maxLength: number;
  testId?: string;
}) {
  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [selectedGif, setSelectedGif] = useState<GifResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gifOpen, setGifOpen] = useState(false);
  const [gifQuery, setGifQuery] = useState("");
  const [gifResults, setGifResults] = useState<GifResult[]>([]);
  const [gifLoading, setGifLoading] = useState(false);
  const [gifError, setGifError] = useState<string | null>(null);
  const [gifAppKey, setGifAppKey] = useState<string | null>(null);
  const [gifConfigLoading, setGifConfigLoading] = useState(true);
  const fileInput = useRef<HTMLInputElement>(null);
  const picks = useRef(0);
  const { run, pending } = useAct();
  const compact = variant === "compact";

  useEffect(() => {
    if (!authenticated) {
      setGifAppKey(null);
      setGifConfigLoading(false);
      return;
    }
    const controller = new AbortController();
    setGifConfigLoading(true);
    const base = import.meta.env.BASE_URL.replace(/\/$/, "");
    fetch(`${base}/api/desktop/gif-config`, { credentials: "include", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Could not check GIF search setup.");
        return response.json() as Promise<{ appKey?: string | null }>;
      })
      .then(config => setGifAppKey(typeof config.appKey === "string" ? config.appKey : null))
      .catch(() => { if (!controller.signal.aborted) setGifAppKey(null); })
      .finally(() => { if (!controller.signal.aborted) setGifConfigLoading(false); });
    return () => controller.abort();
  }, [authenticated]);

  useEffect(() => () => {
    if (attachment?.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
  }, [attachment?.previewUrl]);

  useEffect(() => {
    const query = gifQuery.trim();
    if (!gifOpen || !gifAppKey || !query) {
      setGifResults([]);
      setGifError(null);
      setGifLoading(false);
      return;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    const debounce = window.setTimeout(async () => {
      setGifLoading(true);
      setGifError(null);
      try {
        const params = new URLSearchParams({
          page: "1", per_page: "24", q: query, content_filter: "medium", format_filter: "gif",
        });
        const response = await fetch(
          `https://api.klipy.com/api/v1/${encodeURIComponent(gifAppKey)}/gifs/search?${params}`,
          { headers: { Accept: "application/json" }, signal: controller.signal },
        );
        if (!response.ok) throw new Error(`KLIPY search failed (${response.status}).`);
        const payload = await response.json() as {
          result?: boolean;
          data?: { data?: Array<{ id?: string | number; slug?: string; title?: string; file?: { md?: { gif?: { url?: string } }; sm?: { gif?: { url?: string } } } }> };
        };
        if (payload.result === false) throw new Error("KLIPY could not complete that search.");
        setGifResults((payload.data?.data ?? []).map((item, index) => ({
          id: String(item.id ?? item.slug ?? index),
          title: item.title || "GIF",
          previewUrl: item.file?.sm?.gif?.url || item.file?.md?.gif?.url || null,
          mediaUrl: item.file?.md?.gif?.url || item.file?.sm?.gif?.url || null,
        })));
      } catch (requestError) {
        if (!controller.signal.aborted) {
          setGifResults([]);
          setGifError(requestError instanceof Error ? requestError.message : "KLIPY search is unavailable.");
        }
      } finally {
        if (!controller.signal.aborted) setGifLoading(false);
      }
    }, 350);
    return () => {
      window.clearTimeout(debounce);
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [gifAppKey, gifOpen, gifQuery]);

  const selectFile = async (chosen?: File) => {
    if (!chosen) return;
    const turn = ++picks.current;
    let file = chosen;
    const isImage = ACCEPTED_IMAGES.has(file.type);
    const isVideo = ACCEPTED_VIDEOS.has(file.type);
    if (!isImage && !isVideo) {
      setError("Choose a JPEG, PNG, GIF, WebP, MP4, or WebM file.");
      return;
    }
    if (isImage) {
      try { file = await fitPhoto(file); } catch (problem) { console.warn("Picture not read:", problem); setError("That picture could not be read. Choose another."); return; }
      if (turn !== picks.current) return; // another one was chosen meanwhile
    }
    if (file.size <= 0 || file.size > (isImage ? IMAGE_LIMIT : VIDEO_LIMIT)) {
      setError(isImage ? "GIFs must be 3 MiB or smaller." : "Videos must be 6 MiB or smaller.");
      return;
    }
    setError(null);
    setSelectedGif(null);
    const next: Attachment = { file, previewUrl: URL.createObjectURL(file), dataUrl: null };
    setAttachment(next);
    const reader = new FileReader();
    reader.onerror = () => setError("The attachment could not be read. Choose it again.");
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : null;
      if (!dataUrl) { setError("The attachment could not be read. Choose it again."); return; }
      setAttachment(current => current?.file === file ? { ...current, dataUrl } : current);
    };
    reader.readAsDataURL(file);
  };

  const send = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const body = draft.trim();
    if ((!body && !attachment && !selectedGif) || pending || (attachment && !attachment.dataUrl)) return;
    setError(null);
    try {
      await run({
        action: "send", source, target, channel, body,
        ...(attachment?.dataUrl ? { mediaDataUrl: attachment.dataUrl } : {}),
        ...(selectedGif?.mediaUrl ? { gifUrl: selectedGif.mediaUrl } : {}),
      });
      setDraft("");
      setAttachment(null);
      setSelectedGif(null);
    } catch (sendError) {
      setError(errMsg(sendError));
    }
  };

  const clearMedia = () => {
    picks.current++;
    if (attachment?.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
    setAttachment(null);
    setSelectedGif(null);
  };

  return (
    <>
      <form onSubmit={send} className={cn("border-t-2 border-foreground", compact ? "p-2.5" : "p-3 sm:p-4")} data-testid={`form-${testId}-composer`}>
        {error && <p className={cn("mb-2 text-destructive", compact ? "text-[11px]" : "text-sm")} role="alert" data-testid={`text-${testId}-send-error`}>{error}</p>}
        {(attachment || selectedGif) && (
          <div className={cn("mb-2 flex items-center gap-2 rounded-xl border border-foreground/25 bg-card p-2", compact && "text-xs")} data-testid={`preview-${testId}-attachment`}>
            {attachment?.file.type.startsWith("video/") ? (
              <video src={attachment.previewUrl} controls muted playsInline className={cn("max-h-24 max-w-40 rounded-lg", compact && "max-h-16 max-w-28")} />
            ) : (
              <img src={attachment?.previewUrl ?? selectedGif?.previewUrl ?? selectedGif?.mediaUrl ?? ""} alt={attachment ? `Preview of ${attachment.file.name}` : selectedGif?.title ?? "Selected GIF"} className={cn("max-h-24 max-w-40 rounded-lg object-contain", compact && "max-h-16 max-w-28")} />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{attachment?.file.name ?? selectedGif?.title}</p>
              {selectedGif && <span className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">GIF · KLIPY</span>}
            </div>
            <button type="button" onClick={clearMedia} aria-label="Remove attachment" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-background" data-testid={`button-${testId}-remove-attachment`}><X className="h-4 w-4" /></button>
          </div>
        )}
        <div className={cn("flex items-end gap-2 rounded-2xl border-2 border-foreground bg-card p-1.5", compact && "gap-1 rounded-xl border px-1 py-1")}>
          <textarea value={draft} onChange={event => setDraft(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); } }}
            maxLength={maxLength} rows={1} placeholder={placeholder} aria-label={placeholder}
            className={cn("max-h-32 min-h-[40px] min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-[15px] outline-none placeholder:text-muted-foreground", compact && "max-h-24 min-h-9 px-1.5 py-2 text-xs")}
            data-testid={`input-${testId}-message`} />
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm" className="sr-only"
            aria-label="Choose an image or video attachment" onChange={event => { void selectFile(event.target.files?.[0]); event.currentTarget.value = ""; }}
            data-testid={`input-${testId}-file`} />
          <button type="button" onClick={() => fileInput.current?.click()} aria-label="Attach image or video" title="Attach image or video"
            className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-background hover:text-foreground", compact && "h-9 w-9 rounded-lg")}
            data-testid={`button-${testId}-attach`}><ImagePlus className="h-4 w-4" /></button>
          <button type="button" onClick={() => setGifOpen(true)} aria-label="Search GIFs" title="Search GIFs"
            className={cn("h-10 shrink-0 rounded-xl px-2 text-xs font-bold text-muted-foreground hover:bg-background hover:text-foreground", compact && "h-9 rounded-lg px-1.5")}
            data-testid={`button-${testId}-gif`}>GIF</button>
          <button type="submit" disabled={pending || (!draft.trim() && !attachment && !selectedGif) || !!(attachment && !attachment.dataUrl)}
            aria-label="Send message" className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground disabled:opacity-40", compact && "h-9 w-9 rounded-lg")}
            data-testid={`button-${testId}-send`}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </div>
        {attachment && !attachment.dataUrl && <p className="mt-1 text-[10px] text-muted-foreground">Preparing attachment…</p>}
      </form>
      <Dialog open={gifOpen} onOpenChange={setGifOpen}>
        <DialogContent className="sticker max-h-[85vh] max-w-2xl overflow-y-auto rounded-2xl bg-card">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Search GIFs</DialogTitle>
            <DialogDescription>Search KLIPY and choose a GIF to attach. Search and media load directly from KLIPY.</DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <input value={gifQuery} onChange={event => setGifQuery(event.target.value)} disabled={!gifAppKey}
              placeholder={gifAppKey ? "Search GIFs…" : "KLIPY isn't configured yet"} aria-label="Search KLIPY GIFs"
              className="w-full rounded-xl border-2 border-foreground bg-background py-2.5 pl-10 pr-3 outline-none focus-visible:ring-2 focus-visible:ring-primary"
              data-testid="input-klipy-search" />
          </div>
          {gifConfigLoading && <p className="text-sm text-muted-foreground">Checking GIF search setup…</p>}
          {!gifConfigLoading && !gifAppKey && <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground" data-testid="text-klipy-disabled">GIF search is not configured. Add the KLIPY partner app key to the MaxNet companion server after it is issued; this app calls KLIPY directly.</p>}
          {gifError && <p className="text-sm text-destructive" role="alert" data-testid="text-klipy-error">{gifError}</p>}
          {gifLoading && <p className="text-sm text-muted-foreground" aria-live="polite">Searching KLIPY…</p>}
          {!gifLoading && gifAppKey && gifQuery.trim() && !gifError && gifResults.length === 0 && <p className="text-sm text-muted-foreground">No GIFs found.</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="grid-klipy-results">
            {gifResults.map(gif => (
              <button key={gif.id} type="button" disabled={!gif.mediaUrl} onClick={() => { setAttachment(null); setSelectedGif(gif); setGifOpen(false); }}
                className="group overflow-hidden rounded-xl border border-foreground/20 bg-background text-left hover:border-primary disabled:opacity-60"
                aria-label={`Use GIF: ${gif.title}`} data-testid={`button-klipy-gif-${gif.id}`}>
                {gif.previewUrl ? <img src={gif.previewUrl} alt="" loading="lazy" className="aspect-square w-full object-cover" /> : <span className="grid aspect-square place-items-center text-xs text-muted-foreground">Preview unavailable</span>}
                <span className="block truncate px-2 py-1.5 text-xs font-semibold">{gif.title}</span>
              </button>
            ))}
          </div>
          <a href="https://klipy.com" target="_blank" rel="noreferrer" className="text-right text-xs font-semibold text-muted-foreground underline underline-offset-2">GIFs by KLIPY</a>
        </DialogContent>
      </Dialog>
    </>
  );
}
