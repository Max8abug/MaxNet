import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { hueFor, initials } from "@/lib/maxnet";

export function MxAvatar({ name, url, online, size = 36, className }: { name: string; url?: string | null; online?: boolean; size?: number; className?: string }) {
  const h = hueFor(name);
  return (
    <span className={cn("relative inline-block shrink-0", className)} style={{ width: size, height: size }}>
      <Avatar className="h-full w-full rounded-xl border-2 border-foreground" style={{ transform: `rotate(${(h % 7) - 3}deg)` }}>
        {url ? <AvatarImage src={url} alt={name} className="object-cover" /> : null}
        <AvatarFallback className="rounded-[10px] font-bold text-[0.7em]" style={{ background: `hsl(${h} 70% 80%)`, color: `hsl(${h} 60% 20%)`, fontSize: size * 0.36 }}>
          {initials(name)}
        </AvatarFallback>
      </Avatar>
      {online !== undefined && (
        <span className={cn("absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card", online ? "bg-secondary" : "bg-muted-foreground/40")} />
      )}
    </span>
  );
}
