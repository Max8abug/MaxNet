import { Phone, PhoneOff } from "lucide-react";
import { MxAvatar } from "@/components/mx-avatar";
import type { Calls } from "@/lib/use-calls";

export function IncomingCall({ calls, avatarUrl, onAccept }: { calls: Calls; avatarUrl?: string | null; onAccept: (name: string) => void }) {
  const { incoming } = calls;
  if (!incoming) return null;
  return (
    <div role="alertdialog" aria-label={incoming.from + " is calling"} className="pop fixed inset-x-3 top-3 z-[100] mx-auto max-w-sm rounded-2xl border-2 border-foreground bg-card p-4 shadow-2xl" data-testid="incoming-call">
      <div className="flex items-center gap-3">
        <MxAvatar name={incoming.from} url={avatarUrl} size={52} />
        <div className="min-w-0">
          <p className="truncate font-display text-xl font-extrabold">{incoming.from}</p>
          <p className="text-sm text-muted-foreground">is calling you</p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <button type="button" onClick={() => void calls.decline()} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-destructive font-bold text-destructive-foreground" data-testid="button-decline-call"><PhoneOff className="h-5 w-5" />Decline</button>
        <button type="button" onClick={() => { onAccept(incoming.from); void calls.accept(); }} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary font-bold text-primary-foreground" data-testid="button-accept-call"><Phone className="h-5 w-5" />Accept</button>
      </div>
    </div>
  );
}
