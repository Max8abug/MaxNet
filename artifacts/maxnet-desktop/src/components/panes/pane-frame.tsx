import { RotateCw } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { errMsg } from "@/lib/maxnet";
import { BackOr } from "@/lib/phone";

export function PaneFrame({ title, kicker, icon, actions, children }: { title: string; kicker: string; icon: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="titlebar flex items-center gap-3 border-b-2 border-foreground px-4 py-3 max-lg:px-2.5 max-lg:py-2 lg:px-5">
        <BackOr><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border-2 border-foreground bg-accent text-accent-foreground">{icon}</span></BackOr>
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground max-lg:truncate max-lg:tracking-wider">{kicker}</p>
          <h1 className="font-display truncate text-2xl font-extrabold leading-tight">{title}</h1>
        </div>
        {actions}
      </header>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5">{children}</div>
    </div>
  );
}

export function LoadingCards({ n = 4 }: { n?: number }) {
  return <div className="space-y-3">{Array.from({ length: n }).map((_, i) => <div key={i} className="rounded-xl border-2 border-foreground/20 p-4"><Skeleton className="mb-2 h-4 w-40" /><Skeleton className="h-3 w-full" /><Skeleton className="mt-1 h-3 w-2/3" /></div>)}</div>;
}

export function PaneError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="mx-auto mt-10 max-w-sm rounded-2xl border-2 border-foreground bg-card p-6 text-center">
      <p className="font-display text-2xl font-extrabold">The site didn't answer.</p>
      <p className="mt-1 text-sm text-muted-foreground" data-testid="text-pane-error">{errMsg(error)}</p>
      <button onClick={retry} className="sticker sticker-hover mx-auto mt-4 flex items-center gap-2 rounded-xl bg-accent px-4 py-2 font-bold" data-testid="button-retry"><RotateCw className="h-4 w-4" />Try again</button>
    </div>
  );
}

export function Empty({ title, sub }: { title: string; sub: string }) {
  return <div className="mx-auto mt-10 max-w-sm rounded-2xl border-2 border-dashed border-foreground/40 p-6 text-center"><p className="font-display text-xl">{title}</p><p className="mt-1 text-sm text-muted-foreground">{sub}</p></div>;
}

export function SignInNudge({ onLogin, what }: { onLogin: () => void; what: string }) {
  return <button onClick={onLogin} className="w-full rounded-xl border-2 border-dashed border-foreground/50 bg-card/60 p-3 text-sm font-semibold transition hover:border-foreground hover:bg-card" data-testid="button-signin-nudge">Sign in to {what}.</button>;
}
