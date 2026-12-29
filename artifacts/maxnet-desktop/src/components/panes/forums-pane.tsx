import { useState } from "react";
import { useGetSiteContent, getGetSiteContentQueryKey, type DesktopState } from "@workspace/api-client-react";
import { MessagesSquare, ArrowLeft, Plus, Loader2, Pin, PinOff, Lock } from "lucide-react";
import { PaneFrame, LoadingCards, PaneError, Empty, SignInNudge } from "./pane-frame";
import { MxAvatar } from "@/components/mx-avatar";
import { DeleteButton, staffButton, useStaff } from "@/components/staff";
import { useSite, errMsg, ago, str, num } from "@/lib/maxnet";
import { useToast } from "@/hooks/use-toast";

const L = "/forum/threads";
interface Thread { id: string; title: string; author: string; body: string; createdAt: string; postCount: number; pinned: boolean; hasPassword: boolean }
const toThread = (t: unknown): Thread => ({ id: str(t, "id"), title: str(t, "title") || "Untitled", author: str(t, "author", "username"), body: str(t, "body", "content"), createdAt: str(t, "createdAt"), postCount: num(t, "postCount"), pinned: !!(t as { pinned?: boolean })?.pinned, hasPassword: !!(t as { hasPassword?: boolean })?.hasPassword });

export function ForumsPane({ state, onLogin }: { state?: DesktopState; onLogin: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const me = state?.user?.username;
  const q = useGetSiteContent({ path: L }, { query: { queryKey: getGetSiteContentQueryKey({ path: L }), refetchInterval: 30000 } });
  const threads = (Array.isArray(q.data) ? q.data : []).map(toThread).sort((a, b) => Number(b.pinned) - Number(a.pinned));
  if (open) return <ThreadView id={open} back={() => setOpen(null)} me={me} onLogin={onLogin} state={state} />;
  return (
    <PaneFrame title="Forums" kicker="long-form arguments welcome" icon={<MessagesSquare className="h-5 w-5" />}
      actions={me ? <button onClick={() => setComposing((c) => !c)} className="sticker sticker-hover flex items-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-sm font-bold text-primary-foreground" data-testid="button-new-thread"><Plus className="h-4 w-4" />Thread</button> : null}>
      <div className="mx-auto max-w-2xl space-y-3">
        {!me && <SignInNudge onLogin={onLogin} what="start threads and reply" />}
        {composing && <NewThread done={(id) => { setComposing(false); if (id) setOpen(id); }} />}
        {q.isLoading ? <LoadingCards /> : q.isError ? <PaneError error={q.error} retry={() => q.refetch()} /> : threads.length === 0 ? <Empty title="No threads yet." sub="Start the first conversation." /> : threads.map((t) => (
          <button key={t.id} onClick={() => setOpen(t.id)} className="flex w-full items-center gap-3 rounded-2xl border-2 border-foreground bg-card p-4 text-left transition " data-testid={"button-thread-" + t.id}>
            <MxAvatar name={t.author || "?"} size={36} />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 truncate font-bold">{t.pinned && <Pin className="h-3.5 w-3.5 text-primary" />}{t.hasPassword && <Lock className="h-3.5 w-3.5" />}{t.title}</p>
              <p className="text-xs text-muted-foreground">{t.author} {ago(t.createdAt)}</p>
            </div>
            <span className="rounded-lg border-2 border-foreground bg-accent px-2 font-mono text-sm font-bold">{t.postCount}</span>
          </button>
        ))}
      </div>
    </PaneFrame>
  );
}

function NewThread({ done }: { done: (id?: string) => void }) {
  const [title, setTitle] = useState(""); const [body, setBody] = useState(""); const [err, setErr] = useState<string | null>(null);
  const site = useSite(); const { toast } = useToast();
  return (
    <form className="pop space-y-2 rounded-2xl border-2 border-foreground bg-card p-4" onSubmit={async (e) => { e.preventDefault(); setErr(null);
      try { const r = await site.run(L, "POST", { title: title.trim(), body: body.trim() }, [L]); toast({ title: "Thread posted" }); done(str(r, "id") || undefined); } catch (x) { setErr(errMsg(x)); } }}>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Thread title" className="w-full rounded-lg border-2 border-foreground bg-background px-3 py-2 font-bold outline-none" data-testid="input-thread-title" />
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} placeholder="Say your piece" className="w-full rounded-lg border-2 border-foreground bg-background px-3 py-2 outline-none" data-testid="input-thread-body" />
      {err && <p className="text-sm text-destructive">{err}</p>}
      <div className="flex justify-end gap-2"><button type="button" onClick={() => done()} className="rounded-xl px-3 py-1.5 text-sm font-semibold hover:bg-muted">Cancel</button>
        <button disabled={!title.trim() || !body.trim() || site.pending} className="sticker sticker-hover flex items-center gap-1 rounded-xl bg-primary px-4 py-1.5 text-sm font-bold text-primary-foreground disabled:opacity-50" data-testid="button-submit-thread">{site.pending && <Loader2 className="h-4 w-4 animate-spin" />}Post thread</button></div>
    </form>
  );
}

function ThreadView({ id, back, me, onLogin, state }: { id: string; back: () => void; me?: string; onLogin: () => void; state?: DesktopState }) {
  const path = L + "/" + id;
  const q = useGetSiteContent({ path }, { query: { queryKey: getGetSiteContentQueryKey({ path }), refetchInterval: 15000 } });
  const site = useSite(); const { toast } = useToast();
  const [reply, setReply] = useState(""); const [err, setErr] = useState<string | null>(null);
  const staff = useStaff(state);
  const d = q.data as { thread?: unknown; posts?: unknown[] } | undefined;
  const t = toThread(d?.thread ?? d);
  const posts = (Array.isArray(d?.posts) ? d!.posts : []).map((p) => ({ id: str(p, "id"), author: str(p, "author", "username"), body: str(p, "body", "content"), createdAt: str(p, "createdAt") }));
  return (
    <PaneFrame title={q.data ? t.title : "Thread"} kicker="forums" icon={<MessagesSquare className="h-5 w-5" />}
      actions={<button onClick={back} className="flex items-center gap-1 rounded-xl border-2 border-foreground px-3 py-1.5 text-sm font-bold hover:bg-card" data-testid="button-back-threads"><ArrowLeft className="h-4 w-4" />All</button>}>
      <div className="mx-auto max-w-2xl space-y-3">
        {!!q.data && (staff.canDelete || staff.isAdmin) && <div className="flex flex-wrap justify-end gap-2" data-testid="staff-thread-tools">
          {staff.isAdmin && <button type="button" className={staffButton} disabled={site.pending} data-testid="button-pin-thread" onClick={async () => {
            try { await site.run(path + "/pin", "PATCH", { pinned: !t.pinned }, [path, L]); toast({ title: t.pinned ? "Thread unpinned" : "Thread pinned" }); }
            catch (x) { toast({ title: "Couldn't change the pin", description: errMsg(x), variant: "destructive" }); }
          }}>{t.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}{t.pinned ? "Unpin" : "Pin to top"}</button>}
          {staff.canDelete && <DeleteButton label="Delete thread" what={`the thread "${t.title}" and its replies`} onDelete={async () => { await site.run(path, "DELETE", {}, [L]); back(); }} testid="button-delete-thread" />}
        </div>}
        {q.isLoading ? <LoadingCards n={3} /> : q.isError ? <PaneError error={q.error} retry={() => q.refetch()} /> : <>
          {t.body && <article className="rounded-2xl border-2 border-foreground bg-card p-5"><div className="mb-2 flex items-center gap-2 text-sm"><MxAvatar name={t.author || "?"} size={28} /><b>{t.author}</b><span className="font-mono text-xs text-muted-foreground">{ago(t.createdAt)}</span></div><p className="whitespace-pre-wrap">{t.body}</p></article>}
          {posts.map((p) => (
            <div key={p.id} className="ml-4 rounded-xl border-2 border-foreground/30 bg-card p-3" data-testid={"post-" + p.id}>
              <div className="mb-1 flex items-center gap-2 text-sm"><MxAvatar name={p.author || "?"} url={state?.users.find((u) => u.username === p.author)?.avatarUrl} size={24} /><b>{p.author}</b><span className="font-mono text-xs text-muted-foreground">{ago(p.createdAt)}</span>
                {staff.canDelete && <DeleteButton className="ml-auto" what={"this post from " + p.author} onDelete={() => site.run("/forum/posts/" + p.id, "DELETE", {}, [path, L])} testid={"button-delete-forum-post-" + p.id} />}</div>
              <p className="whitespace-pre-wrap text-[15px]">{p.body}</p>
            </div>
          ))}
          {posts.length === 0 && !t.body && <Empty title="No replies yet." sub="Be the first." />}
          {me ? (
            <form className="flex gap-2 pt-2" onSubmit={async (e) => { e.preventDefault(); setErr(null);
              try { await site.run(path + "/posts", "POST", { body: reply.trim() }, [path, L]); setReply(""); toast({ title: "Reply posted" }); } catch (x) { setErr(errMsg(x)); } }}>
              <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={2} placeholder="Write a reply" className="flex-1 rounded-xl border-2 border-foreground bg-card px-3 py-2 outline-none" data-testid="input-reply" />
              <button disabled={!reply.trim() || site.pending} className="sticker sticker-hover self-end rounded-xl bg-primary px-4 py-2 font-bold text-primary-foreground disabled:opacity-50" data-testid="button-reply">{site.pending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Reply"}</button>
            </form>
          ) : <SignInNudge onLogin={onLogin} what="reply" />}
          {err && <p className="text-sm text-destructive">{err}</p>}
        </>}
      </div>
    </PaneFrame>
  );
}
