import type { DesktopState } from "@workspace/api-client-react";
import { Newspaper } from "lucide-react";
import { PaneFrame, Empty, LoadingCards } from "./pane-frame";
import { MxAvatar } from "@/components/mx-avatar";
import { ago } from "@/lib/maxnet";

export function NewsPane({ state, loading }: { state?: DesktopState; loading: boolean }) {
  const news = [...(state?.news ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return (
    <PaneFrame title="Site News" kicker="from the front desk" icon={<Newspaper className="h-5 w-5" />}>
      {loading ? <LoadingCards /> : news.length === 0 ? <Empty title="No news is good news." sub="Announcements from MaxNet admins show up here." /> : (
        <div className="mx-auto max-w-2xl space-y-5">
          {news.map((n, i) => (
            <article key={n.id} className="pop rounded-2xl border-2 border-foreground bg-card p-5 shadow-[4px_4px_0_hsl(var(--foreground))]" style={{ animationDelay: i * 50 + "ms" }} data-testid={"card-news-" + n.id}>
              {i === 0 && <span className="mb-2 inline-block rounded-full bg-primary px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-primary-foreground">latest</span>}
              <h2 className="font-display text-2xl font-extrabold leading-tight">{n.title}</h2>
              <p className="mt-2 whitespace-pre-wrap leading-relaxed">{n.body}</p>
              <div className="mt-4 flex items-center gap-2 border-t-2 border-dashed border-foreground/20 pt-3 text-sm"><MxAvatar name={n.author} size={24} /><span className="font-semibold">{n.author}</span><span className="font-mono text-xs text-muted-foreground">{ago(n.createdAt)}</span></div>
            </article>
          ))}
        </div>
      )}
    </PaneFrame>
  );
}
