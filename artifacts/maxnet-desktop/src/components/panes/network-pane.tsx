import { useState } from "react";
import { useGetSiteContent, getGetSiteContentQueryKey, type DesktopState } from "@workspace/api-client-react";
import { Radio, Heart, Loader2, Send } from "lucide-react";
import { PaneFrame, LoadingCards, PaneError, Empty, SignInNudge } from "./pane-frame";
import { MxAvatar } from "@/components/mx-avatar";
import { DeleteButton } from "@/components/staff";
import { useSite, errMsg, ago, str, num } from "@/lib/maxnet";
import { useToast } from "@/hooks/use-toast";
import { FullscreenImage } from "@/components/fullscreen-image";
import { cn } from "@/lib/utils";

interface Post { id: string; author: string; body: string; createdAt: string; likes: number; myLike: boolean; imageUrl: string; mediaType: string }
const P = "/social/feed";
function norm(raw: unknown): Post[] {
  const arr = Array.isArray(raw) ? raw : Array.isArray((raw as { posts?: unknown[] })?.posts) ? (raw as { posts: unknown[] }).posts : [];
  return arr.map((p) => {
    const media = str(p, "mediaUrl", "imageUrl");
    return { id: str(p, "id"), author: str(p, "author", "username") || "someone", body: str(p, "body", "content"), createdAt: str(p, "createdAt"), likes: num(p, "likes", "likeCount"), myLike: !!(p as { myLike?: boolean }).myLike,
      imageUrl: media.startsWith("/") ? "https://moonbat.ddns.net" + media : media, mediaType: str(p, "mediaType") };
  });
}

export function NetworkPane({ state, onLogin }: { state?: DesktopState; onLogin: () => void }) {
  const q = useGetSiteContent({ path: P }, { query: { queryKey: getGetSiteContentQueryKey({ path: P }), refetchInterval: 20000 } });
  const site = useSite(); const { toast } = useToast();
  const [body, setBody] = useState(""); const [err, setErr] = useState<string | null>(null);
  const [liking, setLiking] = useState<string | null>(null);
  const posts = norm(q.data);
  const me = state?.user?.username;
  return (
    <PaneFrame title="The Network" kicker="the MaxNet social feed" icon={<Radio className="h-5 w-5" />}>
      <div className="mx-auto max-w-2xl space-y-4">
        {me ? (
          <form className="rounded-2xl border-2 border-foreground bg-card p-3" onSubmit={async (e) => { e.preventDefault(); setErr(null);
            try { await site.run(P.replace("feed", "posts"), "POST", { body: body.trim() }, [P]); setBody(""); toast({ title: "Posted to The Network" }); } catch (x) { setErr(errMsg(x)); } }}>
            <div className="flex gap-3"><MxAvatar name={me} url={state?.user?.avatarUrl} size={36} />
              <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} placeholder="What's going on?" className="flex-1 resize-none bg-transparent py-1.5 outline-none placeholder:text-muted-foreground" data-testid="input-post" /></div>
            {err && <p className="text-sm text-destructive">{err}</p>}
            <div className="flex justify-end"><button disabled={!body.trim() || site.pending} className="sticker sticker-hover flex items-center gap-1.5 rounded-xl bg-primary px-4 py-1.5 text-sm font-bold text-primary-foreground disabled:opacity-50" data-testid="button-post">{site.pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Post</button></div>
          </form>
        ) : <SignInNudge onLogin={onLogin} what="post and like" />}
        {q.isLoading ? <LoadingCards /> : q.isError ? <PaneError error={q.error} retry={() => q.refetch()} /> : posts.length === 0 ? <Empty title="The feed is quiet." sub="Nothing posted yet." /> : posts.map((p) => (
          <article key={p.id} className="rounded-2xl border-2 border-foreground bg-card p-4 transition " data-testid={"card-post-" + p.id}>
            <div className="flex items-center gap-2"><MxAvatar name={p.author} url={state?.users.find((u) => u.username === p.author)?.avatarUrl} size={32} /><span className="font-bold">{p.author}</span><span className="font-mono text-[11px] text-muted-foreground">{ago(p.createdAt)}</span>
              {me && (me === p.author || state?.user?.isAdmin) && <DeleteButton className="ml-auto" what={me === p.author ? "your post" : "this post from " + p.author} onDelete={() => site.run("/social/posts/" + p.id, "DELETE", {}, [P])} testid={"button-delete-post-" + p.id} />}</div>
            <p className="mt-2 whitespace-pre-wrap break-words">{p.body}</p>
            {p.imageUrl && (p.mediaType.startsWith("video") ? <video src={p.imageUrl} controls className="mt-2 max-h-80 rounded-xl border-2 border-foreground" /> : <FullscreenImage src={p.imageUrl} alt={"picture from " + p.author} className="mt-2"><img src={p.imageUrl} alt="" className="max-h-80 rounded-xl border-2 border-foreground" loading="lazy" /></FullscreenImage>)}
            <button disabled={!me || liking === p.id} onClick={async () => { setLiking(p.id); try { await site.run("/social/posts/" + p.id + "/like", "POST", {}, [P]); } catch (x) { toast({ title: "Like failed", description: errMsg(x), variant: "destructive" }); } finally { setLiking(null); } }}
              className={cn("mt-3 flex items-center gap-1.5 rounded-full border-2 px-3 py-0.5 text-sm font-bold transition active:scale-90", p.myLike ? "border-primary bg-primary text-primary-foreground" : "border-foreground/25 hover:border-primary hover:text-primary", !me && "opacity-60")} data-testid={"button-like-" + p.id}>
              <Heart className={cn("h-3.5 w-3.5", p.myLike && "fill-current")} />{p.likes}
            </button>
          </article>
        ))}
      </div>
    </PaneFrame>
  );
}
