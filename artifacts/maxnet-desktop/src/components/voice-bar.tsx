import type { DesktopState } from "@workspace/api-client-react";
import { Mic, MicOff, Headphones, HeadphoneOff, PhoneOff, Loader2, ScreenShare } from "lucide-react";
import { cn } from "@/lib/utils";
import type { View } from "@/lib/maxnet";

export interface VoiceApi {
  active: { room: string; channel: string } | null;
  participants: string[];
  localScreen: MediaStream | null;
  remoteScreens: { username: string; stream: MediaStream }[];
  muted: boolean; deafened: boolean; connecting: boolean; error: string | null;
  join(room: string, channel: string): Promise<void>;
  leave(): Promise<void>;
  toggleMute(): void; toggleDeafen(): void;
  startScreenShare(): Promise<void>; stopScreenShare(): Promise<void>;
}

export function VoiceBar({ voice, state, setView }: { voice: VoiceApi; state?: DesktopState; setView: (v: View) => void }) {
  if (!voice.active && !voice.connecting && !voice.error) return null;
  const room = state?.rooms.find((r) => r.id === voice.active?.room);
  const ch = room?.channels.find((c) => c.id === voice.active?.channel);
  return (
    <div className="pop mx-2 mb-2 rounded-xl border-2 border-foreground bg-secondary p-2.5 text-secondary-foreground shadow-[3px_3px_0_hsl(var(--foreground))]" data-testid="voice-bar">
      <button className="block w-full text-left" onClick={() => voice.active && setView({ kind: "chat", source: "room", target: voice.active.room, channel: voice.active.channel })}>
        <div className="flex items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-widest">
          {voice.active ? <><span className="h-2 w-2 rounded-full bg-accent pulse-dot" />Voice connected</> : voice.connecting ? <><Loader2 className="h-3 w-3 animate-spin" />Connecting</> : "Voice error"}
        </div>
        {voice.active && <div className="truncate text-sm font-bold">{ch?.name ?? "voice"} <span className="font-normal opacity-80">/ {room?.name ?? ""}</span></div>}
        {voice.active && <div className="truncate text-xs opacity-80">{voice.participants.length} in call</div>}
        {voice.localScreen && <div className="mt-1 flex items-center gap-1 text-xs font-semibold"><ScreenShare className="h-3 w-3" />Screen sharing</div>}
        {voice.error && <div className="text-xs text-accent">{voice.error}</div>}
      </button>
      {voice.active && (
        <div className="mt-2 flex gap-1.5">
          <Ctl on={voice.muted} onClick={voice.toggleMute} label={voice.muted ? "Unmute" : "Mute"} testid="button-voice-mute">{voice.muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}</Ctl>
          <Ctl on={voice.deafened} onClick={voice.toggleDeafen} label={voice.deafened ? "Undeafen" : "Deafen"} testid="button-voice-deafen">{voice.deafened ? <HeadphoneOff className="h-4 w-4" /> : <Headphones className="h-4 w-4" />}</Ctl>
          <button onClick={() => voice.leave()} title="Disconnect" className="ml-auto grid h-8 flex-1 place-items-center rounded-lg bg-destructive text-destructive-foreground transition hover:brightness-110" data-testid="button-voice-disconnect"><PhoneOff className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );
}
function Ctl({ on, onClick, label, testid, children }: { on: boolean; onClick: () => void; label: string; testid: string; children: React.ReactNode }) {
  return <button title={label} onClick={onClick} data-testid={testid} className={cn("grid h-8 flex-1 place-items-center rounded-lg border-2 transition", on ? "border-accent bg-accent text-accent-foreground" : "border-secondary-foreground/40 hover:bg-secondary-foreground/15")}>{children}</button>;
}
