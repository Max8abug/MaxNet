import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { FullscreenImage } from "@/components/fullscreen-image";
import { cn } from "@/lib/utils";
import { initials } from "@/lib/maxnet";

export function MxAvatar({ name, url, online, size = 36, className }: { name: string; url?: string | null; online?: boolean; size?: number; className?: string }) {
  return (
    <span className={cn("relative inline-block shrink-0", className)} style={{ width: size, height: size }}>
      <Avatar className="h-full w-full rounded-xl border-2 border-foreground">
        {url ? <AvatarImage src={url} alt={name} className="object-cover" /> : null}
        <AvatarFallback className="rounded-none bg-accent font-bold text-accent-foreground" style={{ fontSize: size * 0.36 }}>
          {initials(name)}
        </AvatarFallback>
      </Avatar>
      {online !== undefined && (
        <span className={cn("absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card", online ? "bg-secondary" : "bg-muted-foreground/40")} />
      )}
    </span>
  );
}

/** The picture on a profile, which opens full screen. Without one there are only initials to see. */
export function ProfileAvatar(props: Parameters<typeof MxAvatar>[0]) {
  if (!props.url) return <MxAvatar {...props} />;
  return <FullscreenImage src={props.url} alt={props.name + "'s profile picture"} className="shrink-0"><MxAvatar {...props} className="block" /></FullscreenImage>;
}
