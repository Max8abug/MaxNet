import { useEffect, useState } from "react";
import { getPrefs } from "@/lib/maxnet";

export function AnalogClock({ timeZone }: { timeZone?: string }) {
  const [now, setNow] = useState(() => new Date());
  const [h24, setH24] = useState(getPrefs().h24);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    const f = () => setH24(getPrefs().h24);
    window.addEventListener("maxnet-prefs", f);
    return () => { clearInterval(t); window.removeEventListener("maxnet-prefs", f); };
  }, []);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" }).formatToParts(now);
  const value = (name: string) => Number(parts.find(p => p.type === name)?.value ?? 0);
  const s = value("second"), m = value("minute") + s / 60, h = (value("hour") % 12) + m / 60;
  return (
    <div className="flex items-center gap-4" data-testid="clock">
      <svg viewBox="0 0 100 100" className="h-24 w-24 shrink-0 drop-shadow-[3px_3px_0_hsl(var(--foreground))]">
        <circle cx="50" cy="50" r="46" fill="hsl(var(--card))" stroke="hsl(var(--foreground))" strokeWidth="3" />
        <circle cx="50" cy="50" r="38" fill="hsl(var(--accent) / .35)" />
        {Array.from({ length: 12 }).map((_, i) => (
          <line key={i} x1="50" y1={i % 3 === 0 ? 9 : 11} x2="50" y2="15" stroke="hsl(var(--foreground))" strokeWidth={i % 3 === 0 ? 3 : 1.5} strokeLinecap="round" transform={`rotate(${i * 30} 50 50)`} />
        ))}
        <line x1="50" y1="50" x2="50" y2="28" stroke="hsl(var(--foreground))" strokeWidth="5" strokeLinecap="round" transform={`rotate(${h * 30} 50 50)`} />
        <line x1="50" y1="50" x2="50" y2="17" stroke="hsl(var(--secondary))" strokeWidth="3.5" strokeLinecap="round" transform={`rotate(${m * 6} 50 50)`} />
        <g transform={`rotate(${s * 6} 50 50)`} style={{ transition: s === 0 ? "none" : "transform .25s cubic-bezier(.4,2.2,.5,1)" }}>
          <line x1="50" y1="60" x2="50" y2="13" stroke="hsl(var(--primary))" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="50" cy="13" r="2.6" fill="hsl(var(--primary))" />
        </g>
        <circle cx="50" cy="50" r="3.5" fill="hsl(var(--primary))" stroke="hsl(var(--foreground))" strokeWidth="1.5" />
      </svg>
      <div className="min-w-0">
        <div className="font-mono text-xl font-bold tabular-nums leading-none" data-testid="text-time">
          {now.toLocaleTimeString([], { timeZone, hour: "2-digit", minute: "2-digit", hour12: !h24 })}
        </div>
        <div className="font-display mt-1 text-lg italic leading-tight">{now.toLocaleDateString([], { timeZone, weekday: "long" })}</div>
        <div className="text-xs text-muted-foreground">{now.toLocaleDateString([], { timeZone, month: "long", day: "numeric", year: "numeric" })}</div>
      </div>
    </div>
  );
}
