import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Copy, Hash, Loader2, Volume2 } from "lucide-react";
import { useAct, errMsg } from "@/lib/maxnet";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

function Shell({ open, onOpenChange, title, desc, children }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; desc: string; children: React.ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sticker rounded-2xl bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">{title}</DialogTitle>
          <DialogDescription>{desc}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
const field = "border-2 border-foreground bg-background";
function Err({ e }: { e: string | null }) { return e ? <p className="pop text-sm text-destructive" data-testid="text-dialog-error">{e}</p> : null; }

export function CreateRoomDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState(""); const [description, setD] = useState(""); const [e, setE] = useState<string | null>(null);
  const { run, pending } = useAct(); const { toast } = useToast();
  return (
    <Shell open={open} onOpenChange={onOpenChange} title="Start a room" desc="A private, app-only corner. Only people you invite can get in.">
      <form className="space-y-3" onSubmit={async (ev) => { ev.preventDefault(); setE(null);
        try { const r = await run({ action: "createRoom", name: name.trim(), description: description.trim() }); toast({ title: "Room created", description: name.trim() }); setName(""); setD(""); onOpenChange(false); if (r.id) onCreated(r.id); } catch (x) { setE(errMsg(x)); } }}>
        <Input placeholder="Room name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className={field} data-testid="input-room-name" />
        <Textarea placeholder="What is it for? (optional)" value={description} maxLength={280} onChange={(e) => setD(e.target.value)} className={field} data-testid="input-room-description" />
        <Err e={e} />
        <Button type="submit" disabled={pending || !name.trim()} className="sticker sticker-hover w-full rounded-xl font-bold" data-testid="button-create-room">{pending && <Loader2 className="h-4 w-4 animate-spin" />}Create room</Button>
      </form>
    </Shell>
  );
}

export function RenameRoomDialog({ open, onOpenChange, roomId, roomName }: { open: boolean; onOpenChange: (o: boolean) => void; roomId: string; roomName: string }) {
  return (
    <Shell open={open} onOpenChange={onOpenChange} title="Rename room" desc="Everyone in the room sees the new name.">
      <RenameForm roomId={roomId} roomName={roomName} done={() => onOpenChange(false)} />
    </Shell>
  );
}
// Mounted each time the dialog opens, so it starts from the name the room has now.
function RenameForm({ roomId, roomName, done }: { roomId: string; roomName: string; done: () => void }) {
  const [name, setName] = useState(roomName); const [e, setE] = useState<string | null>(null);
  const { run, pending } = useAct(); const { toast } = useToast();
  const next = name.trim();
  return (
    <form className="space-y-3" onSubmit={async (ev) => { ev.preventDefault(); setE(null);
      try { await run({ action: "renameRoom", target: roomId, name: next }); toast({ title: "Room renamed", description: next }); done(); } catch (x) { setE(errMsg(x)); } }}>
      <Input aria-label="Room name" value={name} maxLength={80} onFocus={(ev) => ev.target.select()} onChange={(ev) => setName(ev.target.value)} className={field} data-testid="input-rename-room" />
      <Err e={e} />
      <Button type="submit" disabled={pending || !next || next === roomName} className="sticker sticker-hover w-full rounded-xl font-bold" data-testid="button-save-room-name">{pending && <Loader2 className="h-4 w-4 animate-spin" />}Save name</Button>
    </form>
  );
}

export function JoinRoomDialog({ open, onOpenChange, initialCode = "" }: { open: boolean; onOpenChange: (o: boolean) => void; initialCode?: string }) {
  const [code, setCode] = useState(initialCode); const [e, setE] = useState<string | null>(null);
  const { run, pending } = useAct(); const { toast } = useToast();
  return (
    <Shell open={open} onOpenChange={onOpenChange} title="Got an invite code?" desc="Paste the code a friend sent you.">
      <form className="space-y-3" onSubmit={async (ev) => { ev.preventDefault(); setE(null);
        try { await run({ action: "joinRoom", code: code.trim() }); toast({ title: "You're in", description: "The room is in your list now." }); setCode(""); onOpenChange(false); } catch (x) { setE(errMsg(x)); } }}>
        <Input placeholder="invite code" value={code} onChange={(e) => setCode(e.target.value)} className={cn(field, "font-mono")} data-testid="input-invite-code" />
        <Err e={e} />
        <Button type="submit" disabled={pending || !code.trim()} className="sticker sticker-hover w-full rounded-xl font-bold" data-testid="button-join-room">{pending && <Loader2 className="h-4 w-4 animate-spin" />}Join room</Button>
      </form>
    </Shell>
  );
}

export function InviteDialog({ open, onOpenChange, roomId, roomName }: { open: boolean; onOpenChange: (o: boolean) => void; roomId: string; roomName: string }) {
  const [username, setU] = useState(""); const [code, setCode] = useState<string | null>(null); const [e, setE] = useState<string | null>(null);
  const { run, pending } = useAct(); const { toast } = useToast();
  return (
    <Shell open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) { setCode(null); setE(null); } }} title={"Invite to " + roomName} desc="Type a username to send an invite to their DMs, or leave it empty to make a code to share.">
      <form className="space-y-3" onSubmit={async (ev) => { ev.preventDefault(); setE(null);
        try { const r = await run({ action: "invite", target: roomId, username: username.trim() || undefined }); setCode(r.code ?? null); toast(username.trim() ? { title: "Invite sent to " + (r.id ?? username.trim()), description: "They can accept it in their DMs." } : { title: "Invite code ready" }); if (username.trim()) setU(""); } catch (x) { setE(errMsg(x)); } }}>
        <Input placeholder="Username (optional)" value={username} onChange={(e) => setU(e.target.value)} className={field} data-testid="input-invite-username" />
        <Err e={e} />
        <Button type="submit" disabled={pending} className="sticker sticker-hover w-full rounded-xl font-bold" data-testid="button-create-invite">{pending && <Loader2 className="h-4 w-4 animate-spin" />}{username.trim() ? "Send invite" : "Make a code"}</Button>
        {code && (
          <div className="pop flex items-center gap-2 rounded-xl border-2 border-dashed border-foreground bg-accent/40 p-3">
            <code className="flex-1 break-all font-mono text-sm font-bold" data-testid="text-invite-code">{code}</code>
            <Button type="button" size="icon" variant="ghost" onClick={() => { navigator.clipboard?.writeText(code); toast({ title: "Copied invite code" }); }} data-testid="button-copy-invite"><Copy className="h-4 w-4" /></Button>
          </div>
        )}
      </form>
    </Shell>
  );
}

export function ChannelDialog({ open, onOpenChange, roomId }: { open: boolean; onOpenChange: (o: boolean) => void; roomId: string }) {
  const [name, setName] = useState(""); const [kind, setKind] = useState<"text" | "voice">("text"); const [e, setE] = useState<string | null>(null);
  const { run, pending } = useAct(); const { toast } = useToast();
  return (
    <Shell open={open} onOpenChange={onOpenChange} title="New channel" desc="Text for chatter, voice for hanging out.">
      <form className="space-y-3" onSubmit={async (ev) => { ev.preventDefault(); setE(null);
        try { await run({ action: "createChannel", target: roomId, name: name.trim(), kind }); toast({ title: "Channel created", description: name.trim() }); setName(""); onOpenChange(false); } catch (x) { setE(errMsg(x)); } }}>
        <div className="grid grid-cols-2 gap-2">
          {(["text", "voice"] as const).map((k) => (
            <button type="button" key={k} onClick={() => setKind(k)} data-testid={"button-kind-" + k}
              className={cn("flex items-center justify-center gap-2 rounded-xl border-2 border-foreground py-3 font-bold capitalize transition", kind === k ? "bg-secondary text-secondary-foreground" : "bg-background")}>
              {k === "text" ? <Hash className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}{k}
            </button>
          ))}
        </div>
        <Input placeholder="channel-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className={field} data-testid="input-channel-name" />
        <Err e={e} />
        <Button type="submit" disabled={pending || !name.trim()} className="sticker sticker-hover w-full rounded-xl font-bold" data-testid="button-create-channel">{pending && <Loader2 className="h-4 w-4 animate-spin" />}Create channel</Button>
      </form>
    </Shell>
  );
}
