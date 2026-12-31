import { FullscreenImage } from "@/components/fullscreen-image";
import { useState } from "react";
import { useForm } from "react-hook-form";
import {
  getGetSiteContentQueryKey,
  useGetSiteContent,
  type DesktopState,
} from "@workspace/api-client-react";
import { ChevronDown, ChevronUp, Loader2, MessageCircle, Newspaper, Pencil, Plus, RotateCw, Send } from "lucide-react";
import { Empty, LoadingCards, PaneFrame, SignInNudge } from "./pane-frame";
import { NewsEditor, type EditableNews } from "./news-editor";
import { DeleteButton, staffButton, useStaff } from "@/components/staff";
import { MxAvatar } from "@/components/mx-avatar";
import { Form, FormControl, FormField, FormItem, FormMessage } from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";
import { ago, errMsg, str, useSite } from "@/lib/maxnet";

type NewsItem = EditableNews & { author: string; createdAt: string; partial?: boolean };

// The state only carries the text, so the pictures come from the site's own list.
function normalizeNews(raw: unknown): NewsItem[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.map((item) => {
    const images = (item as { images?: unknown }).images;
    return {
      id: str(item, "id"), title: str(item, "title"), body: str(item, "body"),
      author: str(item, "author") || "MaxNet", createdAt: str(item, "createdAt"),
      images: Array.isArray(images) ? images.filter((src): src is string => typeof src === "string" && src.startsWith("data:image/")) : [],
    };
  });
}
type NewsComment = { id: string; author: string; body: string; createdAt: string };
type CommentValues = { body: string };

function normalizeComments(raw: unknown): NewsComment[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const id = str(item, "id");
    if (!id) return [];
    return [{
      id,
      author: str(item, "author") || "Member",
      body: str(item, "body"),
      createdAt: str(item, "createdAt"),
    }];
  });
}

function NewsCard({ news, index, state, onLogin }: {
  news: NewsItem;
  index: number;
  state?: DesktopState;
  onLogin: () => void;
}) {
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const path = `/news/${encodeURIComponent(news.id)}/comments`;
  const commentsQuery = useGetSiteContent(
    { path },
    {
      query: {
        queryKey: getGetSiteContentQueryKey({ path }),
        enabled: commentsOpen,
        refetchInterval: commentsOpen ? 30_000 : false,
      },
    },
  );
  const comments = normalizeComments(commentsQuery.data);
  const site = useSite();
  const [editing, setEditing] = useState(false);
  const me = state?.user;
  const canChange = !!me && (me.isAdmin || me.username === news.author);
  const form = useForm<CommentValues>({ defaultValues: { body: "" } });

  const submitComment = async ({ body }: CommentValues) => {
    const cleanBody = body.trim();
    if (!cleanBody) {
      form.setError("body", { type: "required", message: "Write a comment first." });
      return;
    }
    setSubmitError(null);
    try {
      await site.run(path, "POST", { body: cleanBody }, [path]);
      form.reset();
    } catch (error) {
      setSubmitError(errMsg(error));
    }
  };

  if (editing) return <NewsEditor news={news} done={() => setEditing(false)} />;
  return (
    <article key={news.id} className="pop rounded-2xl border-2 border-foreground bg-card p-5" style={{ animationDelay: index * 50 + "ms" }} data-testid={"card-news-" + news.id}>
      {index === 0 && <span className="mb-2 inline-block rounded-full bg-primary px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-primary-foreground">latest</span>}
      <h2 className="font-display text-2xl font-extrabold leading-tight">{news.title || "Site news"}</h2>
      {news.body && <p className="mt-2 whitespace-pre-wrap break-words leading-relaxed">{news.body}</p>}
      {news.images.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{news.images.map((src, at) => <FullscreenImage src={src} alt={"picture " + (at + 1) + " from " + (news.title || "site news")} key={at}><img src={src} alt={"Picture " + (at + 1) + " from " + (news.title || "site news")} className="max-h-80 max-w-full rounded-xl border-2 border-foreground object-contain" /></FullscreenImage>)}</div>}
      <div className="mt-4 flex items-center gap-2 border-t-2 border-dashed border-foreground/20 pt-3 text-sm"><MxAvatar name={news.author} size={24} /><span className="font-semibold">{news.author}</span><span className="font-mono text-xs text-muted-foreground">{ago(news.createdAt)}</span>
        {canChange && <span className="ml-auto flex gap-1.5">
          {/* Saving without the pictures loaded would remove them. */}
          <button type="button" className={staffButton} disabled={news.partial} onClick={() => setEditing(true)} data-testid={"button-edit-news-" + news.id}><Pencil className="h-3.5 w-3.5" />Edit</button>
          <DeleteButton label="Delete" what={`the news post "${news.title || "Site news"}"`} onDelete={() => site.run("/news/" + news.id, "DELETE", {}, ["/news"])} testid={"button-delete-news-" + news.id} />
        </span>}</div>

      <div className="mt-4 border-t border-foreground/15 pt-3">
        <button
          type="button"
          className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-bold transition hover:bg-accent"
          onClick={() => setCommentsOpen((open) => !open)}
          aria-expanded={commentsOpen}
          aria-controls={"news-comments-" + news.id}
          data-testid={"button-toggle-comments-" + news.id}
        >
          <MessageCircle className="h-4 w-4" />
          <span>{commentsOpen ? "Hide comments" : "Comments"}</span>
          {commentsQuery.data !== undefined && <span className="font-mono text-xs text-muted-foreground">({comments.length})</span>}
          {commentsOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {commentsOpen && (
          <section id={"news-comments-" + news.id} className="mt-3 space-y-3" aria-label={"Comments on " + news.title}>
            {commentsQuery.isLoading ? (
              <div className="flex items-center gap-2 rounded-xl bg-background/60 px-3 py-3 text-sm text-muted-foreground" role="status" data-testid={"status-comments-loading-" + news.id}>
                <Loader2 className="h-4 w-4 animate-spin" />Loading comments…
              </div>
            ) : commentsQuery.isError ? (
              <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3" role="alert" data-testid={"error-comments-" + news.id}>
                <p className="text-sm text-destructive">{errMsg(commentsQuery.error)}</p>
                <button type="button" onClick={() => commentsQuery.refetch()} className="mt-2 flex items-center gap-1.5 text-sm font-bold hover:underline" data-testid={"button-retry-comments-" + news.id}>
                  <RotateCw className="h-3.5 w-3.5" />Try again
                </button>
              </div>
            ) : comments.length === 0 ? (
              <p className="rounded-xl bg-background/60 px-3 py-3 text-sm text-muted-foreground" data-testid={"text-no-comments-" + news.id}>No comments yet. Start the conversation.</p>
            ) : (
              <ol className="space-y-3" data-testid={"list-comments-" + news.id}>
                {comments.map((comment) => {
                  const author = state?.users.find((user) => user.username === comment.author);
                  return (
                    <li key={comment.id} className="flex gap-2.5 rounded-xl bg-background/60 p-3" data-testid={"comment-" + comment.id}>
                      <MxAvatar name={comment.author} url={author?.avatarUrl} size={28} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-sm font-bold" data-testid={"text-comment-author-" + comment.id}>{comment.author}</span>
                          <time className="font-mono text-[10px] text-muted-foreground" dateTime={comment.createdAt}>{ago(comment.createdAt)}</time>
                          {me && (me.isAdmin || me.username === comment.author) && <DeleteButton className="ml-auto self-center" what={me.username === comment.author ? "your comment" : "this comment from " + comment.author} onDelete={() => site.run("/news/comments/" + comment.id, "DELETE", {}, [path])} testid={"button-delete-comment-" + comment.id} />}
                        </div>
                        <p className="mt-1 whitespace-pre-wrap break-words text-sm" data-testid={"text-comment-body-" + comment.id}>{comment.body}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}

            {state?.user ? (
              <Form {...form}>
                <form onSubmit={form.handleSubmit(submitComment)} className="space-y-2" data-testid={"form-comment-" + news.id}>
                  <FormField
                    control={form.control}
                    name="body"
                    rules={{
                      required: "Write a comment first.",
                      maxLength: { value: 2000, message: "Comments can be up to 2,000 characters." },
                    }}
                    render={({ field }) => (
                      <FormItem>
                        <FormControl>
                          <Textarea
                            {...field}
                            rows={2}
                            maxLength={2000}
                            placeholder={"Comment on " + news.title}
                            className="min-h-[72px] resize-y rounded-xl border-2 border-foreground/25 bg-background text-sm"
                            data-testid={"input-comment-" + news.id}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {submitError && <p className="text-sm text-destructive" role="alert" data-testid={"error-submit-comment-" + news.id}>{submitError}</p>}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-muted-foreground">Comments are shared with the MaxNet website.</span>
                    <button
                      type="submit"
                      disabled={form.formState.isSubmitting || site.pending || !form.watch("body").trim()}
                      className="sticker sticker-hover flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-sm font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
                      data-testid={"button-submit-comment-" + news.id}
                    >
                      {form.formState.isSubmitting || site.pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      Comment
                    </button>
                  </div>
                </form>
              </Form>
            ) : (
              <SignInNudge onLogin={onLogin} what="comment" />
            )}
          </section>
        )}
      </div>
    </article>
  );
}

export function NewsPane({ state, loading, onLogin }: { state?: DesktopState; loading: boolean; onLogin: () => void }) {
  const staff = useStaff(state);
  const [writing, setWriting] = useState(false);
  const full = useGetSiteContent({ path: "/news" }, { query: { queryKey: getGetSiteContentQueryKey({ path: "/news" }), refetchInterval: 60_000 } });
  const news = [...(normalizeNews(full.data) ?? (state?.news ?? []).map((item) => ({ ...item, images: [], partial: true })))].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return (
    <PaneFrame title="Site News" kicker="from the front desk" icon={<Newspaper className="h-5 w-5" />}
      actions={staff.canPostNews && !writing ? <button type="button" onClick={() => setWriting(true)} className="sticker sticker-hover flex items-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-sm font-bold text-primary-foreground" data-testid="button-post-news"><Plus className="h-4 w-4" />Post news</button> : null}>
      {writing && staff.canPostNews && <div className="mx-auto mb-5 max-w-2xl"><NewsEditor done={() => setWriting(false)} /></div>}
      {loading || full.isLoading ? <LoadingCards /> : news.length === 0 ? <Empty title="No news is good news." sub="Announcements from MaxNet admins show up here." /> : (
        <div className="mx-auto max-w-2xl space-y-5">
          {news.map((item, index) => <NewsCard key={item.id} news={item} index={index} state={state} onLogin={onLogin} />)}
        </div>
      )}
    </PaneFrame>
  );
}
