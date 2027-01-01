import type { DesktopState } from "@workspace/api-client-react";
import { Mic, MicOff, PhoneOff, Loader2, ScreenShare, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { View } from "@/lib/maxnet";
import { CALL_ROOM, type Calls } from "@/lib/use-calls";
import { MxAvatar } from "@/components/mx-avatar";
import { Clock } from "@/components/call-stage";

export interface VoiceApi {
  active: { room: string; channel: string } | null;
  participants: string[];
  /** Who can be heard right now, and who has their microphone off. */
  speaking: string[]; silenced: string[];
  /** When this call began. */
  since: number | null;
  volumeOf(name: string): number; setVolume(name: string, volume: number): void;
  localScreen: MediaStream | null;
  remoteScreens: { username: string; stream: MediaStream }[];
  muted: boolean; deafened: boolean; connecting: boolean; error: string | null;
  join(room: string, channel: string): Promise<boolean | void>;
  leave(): Promise<void>;
  toggleMute(): void; toggleDeafen(): void;
  startScreenShare(): Promise<void>; stopScreenShare(): Promise<void>;
}

/** The call in small, for everywhere but its own screen. */
export function VoiceBar({ voice, calls, state, setView }: { voice: VoiceApi; calls: Calls; state?: DesktopState; setView: (v: View) => void }) {
  const call = calls.current;
  if (!voice.active && !voice.connecting && !voice.error) return null;
  const room = state?.rooms.find((r) => r.id === voice.active?.room);
  const ch = room?.channels.find((c) => c.id === voice.active?.channel);
  const open = () => call ? setView({ kind: "chat", source: "dm", target: call.with }) : voice.active && voice.active.room !== CALL_ROOM && setView({ kind: "chat", source: "room", target: voice.active.room, channel: voice.active.channel });
  if (!voice.active) return (
    <div className="pop call-bar mx-2 mb-2 flex items-center gap-2 p-2.5 text-sm" data-testid="voice-bar">
      {voice.connecting ? <><Loader2 className="h-4 w-4 animate-spin" />Connecting…</> : <><p className="min-w-0 flex-1 text-destructive" role="alert">{voice.error}</p><button type="button" onClick={() => void voice.leave()} aria-label="Dismiss" className="grid h-9 w-9 shrink-0 place-items-center"><X className="h-4 w-4" /></button></>}
    </div>
  );
  const shown = voice.participants.slice(0, 5);
  return (
    <div className="pop call-bar mx-2 mb-2 p-2" data-testid="voice-bar">
      <div className="flex items-center gap-2">
        <button type="button" onClick={open} className="min-w-0 flex-1 text-left" title="Open the call" data-testid="button-voice-open">
          <span className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#00d050] pulse-dot" /><span className="truncate">{!call ? room?.name ?? "Voice" : call.state === "ringing" ? "Calling" : voice.participants.length > 1 ? "On a call" : "Connecting"}</span><span className="ml-auto"><Clock since={voice.since} /></span>
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 font-bold"><span className="truncate" data-testid={call ? "text-call-with" : undefined}>{call ? call.with : ch?.name ?? "voice"}</span>{(voice.localScreen || voice.remoteScreens.length > 0) && <ScreenShare className="h-3.5 w-3.5 shrink-0" aria-label="A screen is shared" />}</span>
        </button>
        <button type="button" aria-pressed={voice.muted} title={voice.muted ? "Unmute" : "Mute"} aria-label={voice.muted ? "Unmute" : "Mute"} onClick={voice.toggleMute} data-testid="button-voice-mute" className={cn("grid h-11 w-11 shrink-0 place-items-center border-2", voice.muted ? "border-destructive text-destructive" : "border-foreground/50")}>{voice.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}</button>
        <button type="button" onClick={() => void (call ? calls.hangUp() : voice.leave())} title="Leave the call" aria-label="Leave the call" className="grid h-11 w-11 shrink-0 place-items-center bg-destructive text-destructive-foreground" data-testid="button-voice-disconnect"><PhoneOff className="h-5 w-5" /></button>
      </div>
      <div className="mt-2 flex items-center gap-2.5 px-0.5 pb-0.5">
        {shown.map((name) => <span key={name} className={cn("inline-flex", voice.speaking.includes(name) && "talking")} title={name}><MxAvatar name={name} url={state?.users.find((one) => one.username === name)?.avatarUrl} size={26} className="block" /></span>)}
        {voice.participants.length > shown.length && <span className="text-xs font-bold">+{voice.participants.length - shown.length}</span>}
      </div>
    </div>
  );
}
