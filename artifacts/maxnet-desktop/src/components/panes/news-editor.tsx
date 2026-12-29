import { useRef, useState } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import { staffButton } from "@/components/staff";
import { errMsg, useSite } from "@/lib/maxnet";
import { useToast } from "@/hooks/use-toast";

const MAX_IMAGES = 8;
const MAX_LENGTH = 800_000; // The website drops anything larger without saying so.

function read(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(`${file.name} could not be read.`));
    reader.readAsDataURL(file);
  });
}

/** Shrinks a picture like the desktop's news editor does. GIFs are kept whole so they still move. */
async function toImage(file: File): Promise<string> {
  const original = await read(file);
  let result = original;
  if (file.type !== "image/gif") {
    const image = new Image();
    image.src = original;
    try { await image.decode(); } catch { throw new Error(`${file.name} is not a picture this browser can open.`); }
    const scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    result = canvas.toDataURL("image/jpeg", 0.85);
  }
  if (result.length > MAX_LENGTH) throw new Error(`${file.name} is too large. Use one under about 580 KB.`);
  return result;
}

export type EditableNews = { id: string; title: string; body: string; images: string[] };

export function NewsEditor({ news, done }: { news?: EditableNews; done: () => void }) {
  const [title, setTitle] = useState(news?.title ?? "");
  const [body, setBody] = useState(news?.body ?? "");
  const [images, setImages] = useState(news?.images ?? []);
  const [error, setError] = useState<string | null>(null);
  const files = useRef<HTMLInputElement>(null);
  const site = useSite();
  const { toast } = useToast();
  const empty = !title.trim() && !body.trim() && images.length === 0;

  const pick = async (list: File[]) => {
    setError(null);
    const added: string[] = [];
    try { for (const file of list.slice(0, MAX_IMAGES - images.length)) added.push(await toImage(file)); }
    catch (problem) { setError(errMsg(problem)); }
    if (added.length) setImages((current) => [...current, ...added].slice(0, MAX_IMAGES));
  };

  return (
    <form className="pop space-y-3 rounded-2xl border-2 border-foreground bg-card p-4" data-testid="form-news" onSubmit={async (event) => {
      event.preventDefault();
      setError(null);
      try {
        await site.run(news ? "/news/" + news.id : "/news", news ? "PATCH" : "POST", { title: title.trim(), body, images }, ["/news"]);
        toast({ title: news ? "News updated" : "News posted" });
        done();
      } catch (problem) { setError(errMsg(problem)); }
    }}>
      <h2 className="font-display text-lg font-extrabold">{news ? "Edit news" : "Post site news"}</h2>
      <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} placeholder="Headline" aria-label="Headline" className="w-full rounded-lg border-2 border-foreground bg-background px-3 py-2 font-bold outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="input-news-title" />
      <textarea value={body} onChange={(event) => setBody(event.target.value)} maxLength={20000} rows={5} placeholder="What's the news?" aria-label="News text" className="w-full resize-y rounded-lg border-2 border-foreground bg-background px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="input-news-body" />
      {images.length > 0 && <ul className="flex flex-wrap gap-2">{images.map((src, index) => (
        <li key={index} className="relative">
          <img src={src} alt={"Picture " + (index + 1)} className="h-20 w-20 rounded-lg border-2 border-foreground object-cover" />
          <button type="button" onClick={() => setImages(images.filter((_, at) => at !== index))} aria-label={"Remove picture " + (index + 1)} className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full border-2 border-foreground bg-destructive text-destructive-foreground"><X className="h-3.5 w-3.5" /></button>
        </li>
      ))}</ul>}
      {error && <p className="text-sm text-destructive" role="alert" data-testid="error-news">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <input ref={files} type="file" hidden multiple accept="image/png,image/jpeg,image/gif,image/webp" data-testid="input-news-images" onChange={(event) => { const chosen = Array.from(event.target.files ?? []); event.target.value = ""; void pick(chosen); }} />
        <button type="button" className={staffButton + " py-2"} disabled={images.length >= MAX_IMAGES} onClick={() => files.current?.click()}><ImagePlus className="h-4 w-4" />Pictures {images.length}/{MAX_IMAGES}</button>
        <button type="button" onClick={done} className="ml-auto rounded-xl px-3 py-1.5 text-sm font-semibold hover:bg-muted" data-testid="button-cancel-news">Cancel</button>
        <button disabled={empty || site.pending} className="sticker sticker-hover flex items-center gap-1 rounded-xl bg-primary px-4 py-1.5 text-sm font-bold text-primary-foreground disabled:opacity-50" data-testid="button-save-news">{site.pending && <Loader2 className="h-4 w-4 animate-spin" />}{news ? "Save changes" : "Publish"}</button>
      </div>
    </form>
  );
}
