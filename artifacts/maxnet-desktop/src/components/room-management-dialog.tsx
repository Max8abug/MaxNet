import { useState } from "react";
import type { DesktopState } from "@workspace/api-client-react";
import { Camera, Loader2, Shield, ShieldOff, UserMinus, Volume2, VolumeX } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MxAvatar } from "@/components/mx-avatar";
import { fitPhoto, IMAGE_LIMIT } from "@/lib/photo";
import { useAct, errMsg } from "@/lib/maxnet";
import { useToast } from "@/hooks/use-toast";

type Room = DesktopState["rooms"][number];
const sameUser = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
const imageTypes = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

export function RoomManagementDialog({ open, onOpenChange, room, me }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  room: Room;
  me: string;
}) {
  const { run, pending } = useAct();
  const { toast } = useToast();
  const [error, setError] = useState<string | null>(null);
  const [kickTarget, setKickTarget] = useState<string | null>(null);
  const isOwner = sameUser(room.owner, me);
  const isModerator = room.moderators.some((name) => sameUser(name, me));
  const canModerate = isOwner || isModerator;
  const isRoomOwner = (name: string) => sameUser(name, room.owner);
  const isRoomModerator = (name: string) => room.moderators.some((member) => sameUser(member, name));
  const isMuted = (name: string) => room.mutedMembers.some((member) => sameUser(member, name));

  const act = async (input: Parameters<typeof run>[0], success: string) => {
    setError(null);
    try {
      await run(input);
      toast({ title: success });
    } catch (cause) {
      setError(errMsg(cause));
    }
  };

  const uploadAvatar = async (chosen?: File) => {
    if (!chosen) return;
    const file = imageTypes.has(chosen.type) ? await fitPhoto(chosen).catch(() => null) : null;
    if (!file || file.size > IMAGE_LIMIT) {
      setError("Choose a JPEG, PNG, or WebP image, or a GIF up to 3 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setError("The room picture could not be read.");
    reader.onload = async () => {
      if (typeof reader.result !== "string") return setError("The room picture could not be read.");
      await act({ action: "setRoomAvatar", target: room.id, mediaDataUrl: reader.result }, "Room picture updated");
    };
    reader.readAsDataURL(file);
  };

  const handleKick = async () => {
    if (!kickTarget) return;
    const name = kickTarget;
    await act({ action: "moderateRoomMember", target: room.id, username: name, moderationAction: "kick" }, `${name} was removed from the room`);
    setKickTarget(null);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) setError(null); }}>
        <DialogContent className="sticker max-h-[86vh] overflow-hidden rounded-2xl bg-card p-0 sm:max-w-xl">
          <div className="border-b-2 border-foreground p-5 pb-4">
            <DialogHeader>
              <DialogTitle className="font-display text-2xl">Room members</DialogTitle>
              <DialogDescription>{room.name} · owner {room.owner}</DialogDescription>
            </DialogHeader>
            <div className="mt-4 flex items-center gap-3">
              <MxAvatar name={room.name} url={room.avatarUrl} size={56} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{room.name}</p>
                <p className="text-xs text-muted-foreground">{room.members.length} members</p>
              </div>
              {isOwner && (
                <div className="flex flex-wrap justify-end gap-2">
                  <label className="sticker sticker-hover inline-flex cursor-pointer items-center gap-2 rounded-xl bg-background px-3 py-2 text-sm font-bold">
                    <Camera className="h-4 w-4" />Change picture
                    <input
                      className="sr-only"
                      type="file"
                      accept="image/jpeg,image/png,image/gif,image/webp"
                      disabled={pending}
                      onChange={(event) => { void uploadAvatar(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }}
                      data-testid="input-room-avatar"
                    />
                  </label>
                  {room.avatarUrl && <Button type="button" variant="outline" disabled={pending} onClick={() => void act({ action: "setRoomAvatar", target: room.id, remove: true }, "Room picture removed")} data-testid="button-remove-room-avatar">Remove</Button>}
                </div>
              )}
            </div>
            {error && <p className="pop mt-3 text-sm text-destructive" role="alert" data-testid="text-room-management-error">{error}</p>}
          </div>

          <div className="scroll-thin min-h-0 overflow-y-auto p-4">
            {canModerate && <p className="mb-3 text-xs text-muted-foreground">{isOwner ? "You own this room and control its moderators." : "You can mute or remove regular members from this room."} A mute blocks room chat and voice until lifted; Global and DMs are unaffected.</p>}
            <ul className="space-y-2">
              {room.members.map((name) => {
                const owner = isRoomOwner(name);
                const moderator = isRoomModerator(name);
                const muted = isMuted(name);
                const canActOnMember = canModerate && !owner && !moderator;
                return (
                  <li key={name} className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-foreground/15 bg-background/70 p-2.5" data-testid={"room-member-" + name}>
                    <MxAvatar name={name} size={34} />
                    <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
                    <div className="flex flex-wrap gap-1">
                      {owner && <span className="rounded-full border border-foreground/30 bg-secondary/40 px-2 py-0.5 text-[10px] font-bold uppercase">Owner</span>}
                      {moderator && <span className="rounded-full border border-foreground/30 bg-accent/60 px-2 py-0.5 text-[10px] font-bold uppercase">Moderator</span>}
                      {muted && <span className="rounded-full border border-foreground/30 bg-muted px-2 py-0.5 text-[10px] font-bold uppercase">Muted</span>}
                    </div>
                    {isOwner && !owner && (
                      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => void act(
                        { action: "setRoomModerator", target: room.id, username: name, enabled: !moderator },
                        moderator ? `${name} is no longer a moderator` : `${name} is now a moderator`,
                      )} data-testid={"button-room-role-" + name}>
                        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : moderator ? <ShieldOff className="h-3.5 w-3.5" /> : <Shield className="h-3.5 w-3.5" />}
                        {moderator ? "Remove mod" : "Make mod"}
                      </Button>
                    )}
                    {canActOnMember && (
                      <>
                        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => void act(
                          { action: "moderateRoomMember", target: room.id, username: name, moderationAction: muted ? "unmute" : "mute" },
                          muted ? `${name} can chat in this room again` : `${name} was muted in this room`,
                        )} data-testid={"button-room-mute-" + name}>
                          {muted ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}{muted ? "Unmute" : "Mute"}
                        </Button>
                        <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={() => setKickTarget(name)} data-testid={"button-room-kick-" + name}>
                          <UserMinus className="h-3.5 w-3.5" />Kick
                        </Button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
            {room.members.length === 0 && <p className="p-4 text-center text-sm text-muted-foreground">No members to show.</p>}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!kickTarget} onOpenChange={(next) => { if (!next) setKickTarget(null); }}>
        <AlertDialogContent className="sticker rounded-2xl bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl">Remove {kickTarget}?</AlertDialogTitle>
            <AlertDialogDescription>This removes them from this room and disconnects voice. It is not a permanent ban; they can rejoin if invited again.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={pending} onClick={(event) => { event.preventDefault(); void handleKick(); }} data-testid="button-confirm-room-kick">
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}Remove member
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
