import { getGetSiteContentQueryKey, useGetSiteContent } from "@workspace/api-client-react";
import { Loader2, Phone, RotateCw } from "lucide-react";
import { useCall } from "@/lib/use-calls";
import { ProfileAvatar } from "@/components/mx-avatar";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type PublicMemberProfile = {
  username: string;
  avatarUrl?: string | null;
  bio?: string | null;
  servicePreference?: unknown;
};

const servicePreferenceLabel = (value: unknown) => {
  if (value === "website") return "Website";
  if (value === "companion_app") return "Companion app";
  if (value === "both") return "Both";
  if (value == null || value === "") return "Not set";
  return "Not available";
};

export function MemberProfileDialog({ username, open, onOpenChange }: {
  username: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const call = useCall();
  const path = username ? `/users/${encodeURIComponent(username)}` : "/users/";
  const profile = useGetSiteContent({ path }, {
    query: {
      queryKey: getGetSiteContentQueryKey({ path }),
      enabled: open && !!username,
      staleTime: 0,
    },
  });
  const member = (profile.data as { user?: PublicMemberProfile | null } | undefined)?.user ?? null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-md rounded-2xl border-2 border-foreground bg-card">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-extrabold">{username ? `${username}'s profile` : "Member profile"}</DialogTitle>
          <DialogDescription>Public MaxNet profile details and the service preference this member selected.</DialogDescription>
        </DialogHeader>
        {profile.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin" />Loading public profile…
          </div>
        ) : profile.isError ? (
          <div className="space-y-3 py-3 text-sm">
            <p className="text-destructive" role="alert">The public profile could not be loaded.</p>
            <button type="button" onClick={() => void profile.refetch()} className="flex items-center gap-2 rounded-xl border-2 border-foreground px-3 py-2 font-semibold hover:bg-accent" data-testid="button-retry-member-profile">
              <RotateCw className="h-4 w-4" />Try again
            </button>
          </div>
        ) : !member ? (
          <p className="py-5 text-sm text-muted-foreground" role="status">This MaxNet profile could not be found.</p>
        ) : (
          <div className="space-y-4 py-2" data-testid="member-profile-dialog">
            <div className="flex items-center gap-3">
              <ProfileAvatar name={member.username} url={member.avatarUrl} size={60} />
              <div className="min-w-0">
                <h3 className="truncate font-display text-xl font-extrabold">{member.username}</h3>
                <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">MaxNet member</p>
              </div>
              {call && call.me !== member.username && <button type="button" onClick={() => { onOpenChange(false); call.start(member.username); }} className="sticker sticker-hover ml-auto flex shrink-0 items-center gap-2 rounded-xl bg-primary px-3 py-2.5 text-sm font-bold text-primary-foreground" data-testid="button-call-member"><Phone className="h-4 w-4" />Call</button>}
            </div>
            <section className="rounded-xl border border-foreground/20 bg-background/60 p-3">
              <h4 className="font-mono text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Bio</h4>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm" data-testid="text-member-profile-bio">{member.bio?.trim() || "No profile bio set."}</p>
            </section>
            <dl className="flex items-center justify-between gap-3 rounded-xl border border-foreground/20 bg-background/60 p-3 text-sm" data-testid="row-member-service-preference">
              <dt className="font-semibold">Service preference</dt>
              <dd className="rounded-full bg-accent px-3 py-1 font-bold">{servicePreferenceLabel(member.servicePreference)}</dd>
            </dl>
            <p className="text-[11px] text-muted-foreground">This is a self-selected preference, not a live indicator of which app they are currently using.</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
