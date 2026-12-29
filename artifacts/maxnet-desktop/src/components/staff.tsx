import { getGetSiteContentQueryKey, useGetSiteContent, type DesktopState } from "@workspace/api-client-react";
import { Loader2, Trash2 } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/maxnet";
import { cn } from "@/lib/utils";
import type { ModerationCapabilities } from "./panes/moderation-pane";

const PATH = "/moderation/capabilities";

/** What the signed-in member may do. Only decides which buttons show: the website checks every action itself. */
export function useStaff(state?: DesktopState) {
  const user = state?.user;
  const query = useGetSiteContent({ path: PATH }, {
    query: { queryKey: getGetSiteContentQueryKey({ path: PATH }), enabled: !!user, refetchInterval: 30_000 },
  });
  const allowed = user && !query.isError ? query.data as ModerationCapabilities | undefined : undefined;
  return { isAdmin: !!user?.isAdmin, canDelete: !!allowed?.canDeleteMessages, canPostNews: !!allowed?.canPostNews };
}

export const staffButton = "inline-flex shrink-0 items-center gap-1 rounded-lg border-2 border-foreground/25 px-2 py-1 text-xs font-bold transition hover:border-foreground disabled:opacity-40";

/** A bin that asks first, then says how it went. */
export function DeleteButton({ what, onDelete, testid, label, className }: {
  what: string; onDelete: () => Promise<unknown>; testid: string; label?: string; className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  return (
    <button type="button" disabled={busy} title={"Delete " + what} aria-label={"Delete " + what} data-testid={testid}
      className={cn(staffButton, "text-destructive hover:border-destructive", className)}
      onClick={async () => {
        if (!window.confirm(`Delete ${what}? This can't be undone.`)) return;
        setBusy(true);
        try { await onDelete(); toast({ title: "Deleted" }); }
        catch (error) { toast({ title: "Couldn't delete", description: errMsg(error), variant: "destructive" }); }
        finally { setBusy(false); }
      }}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}{label}
    </button>
  );
}
