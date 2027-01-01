import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useGetMessages, getGetMessagesQueryKey, type DesktopState, type GetMessagesParams, type RoomInvite } from "@workspace/api-client-react";
import { Globe2, Hash, Volume2, Search, Loader2, UserPlus, LogOut, Plus, X, RotateCw, Lock, Mic, Phone, PhoneOff, ScreenShare, ScreenShareOff, Users, Pencil } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { MxAvatar } from "@/components/mx-avatar";
import { MemberProfileDialog } from "@/components/member-profile-dialog";
import { InviteDialog, ChannelDialog, RenameRoomDialog } from "@/components/room-dialogs";
import { RoomManagementDialog } from "@/components/room-management-dialog";
import { DeleteButton, useStaff } from "@/components/staff";
import { useAct, useSite, errMsg, ago, getPrefs, type View } from "@/lib/maxnet";
import { useCall } from "@/lib/use-calls";
import { useToast } from "@/hooks/use-toast";
import { FullscreenImage } from "@/components/fullscreen-image";
import { cn } from "@/lib/utils";
import type { VoiceApi } from "@/components/voice-bar";
import { VoiceChatSidebar } from "@/components/voice-chat-sidebar";
import { MessageStatus } from "@/components/message-status";
import { useWithWaiting } from "@/lib/sending";
import { ChatComposer } from "@/components/chat-composer";
import { IN_ANDROID_APP } from "@/lib/account";
import { BackOr, useNarrow } from "@/lib/phone";

export function ChatView({ view, state, setView, onLogin, voice }: { view: Extract<View, { kind: "chat" }>; state?: DesktopState; setView: (v: View) => void; onLogin: () => void; voice: VoiceApi }) {
  const narrow = useNarrow();
  const me = state?.user?.username;
  const room = view.source === "room" ? state?.rooms.find((r) => r.id === view.target) : undefined;
  const channels = room?.channels ?? [];
  const channel = view.source === "room" ? (channels.find((c) => c.id === view.channel) ?? channels.find((c) => c.kind === "text") ?? channels[0]) : undefined;
  const isVoice = channel?.kind === "voice";
  const params: GetMessagesParams = view.source === "global" ? { source: "global" } : view.source === "dm" ? { source: "dm", target: view.target } : { source: "room", target: view.target, channel: channel?.id };
  const enabled = view.source === "global" || (view.source === "dm" && !!me) || (view.source === "room" && !!channel && !isVoice);
  const msgs = useGetMessages(params, { query: { queryKey: getGetMessagesQueryKey(params), enabled, refetchInterval: 2000 } });
  const [search, setSearch] = useState(""); const [searchOpen, setSearchOpen] = useState(false);
  const [profileUsername, setProfileUsername] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false); const [chanOpen, setChanOpen] = useState(false); const [leaveOpen, setLeaveOpen] = useState(false); const [membersOpen, setMembersOpen] = useState(false); const [renameOpen, setRenameOpen] = useState(false);
  const { run } = useAct();
  const site = useSite();
  const staff = useStaff(state);
  const call = useCall();
  const canDelete = view.source === "global" ? staff.canDelete
    : view.source === "room" && !!me && !!room && (staff.isAdmin || room.owner === me || room.moderators.includes(me));
  const remove = (id: string) => view.source === "global"
    ? site.run("/chat/" + id, "DELETE", {}, [])
    : run({ action: "deleteMessage", source: "room", target: room?.id, channel: channel?.id, messageId: id });
  const { toast } = useToast();
  const scroller = useRef<HTMLDivElement>(null);
  const compact = getPrefs().compact;

  const all = useWithWaiting(params, msgs.data, me);
  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? all.filter((m) => m.body.toLowerCase().includes(q) || m.author.toLowerCase().includes(q)) : all;
  }, [all, search]);
  const lastId = list[list.length - 1]?.id;
  useEffect(() => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight; }, [lastId, view.source, "target" in view ? view.target : "", channel?.id]);

  // mark read once per conversation key when unread exists
  const unread = view.source === "room" ? room?.unread ?? 0 : view.source === "dm" ? state?.conversations.find((c) => c.username === view.target)?.unread ?? 0 : 0;
  const runRef = useRef(run); runRef.current = run;
  const marked = useRef<string>("");
  const key = view.source + ":" + ("target" in view ? view.target : "") + ":" + (channel?.id ?? "");
  useEffect(() => {
    if (!me || isVoice || unread <= 0 || view.source === "global" || marked.current === key + unread) return;
    marked.current = key + unread;
    runRef.current({ action: "markRead", source: view.source, target: "target" in view ? view.target : undefined, channel: channel?.id }).catch(() => {});
  }, [key, unread, me]); // eslint-disable-line react-hooks/exhaustive-deps

  const title = view.source === "global" ? "Global" : view.source === "dm" ? view.target : room?.name ?? "Room";
  const dmUser = view.source === "dm" ? state?.users.find((u) => u.username === view.target) : undefined;
  const inThisVoice = voice.active && room && channel && voice.active.room === room.id && voice.active.channel === channel.id;

  if (view.source === "room" && state && !room) {
    return <Center title="That room is gone." sub="You may have left it, or it was removed." action={<button className="sticker sticker-hover rounded-xl bg-card px-4 py-2 font-bold" onClick={() => setView({ kind: "chat", source: "global" })}>Back to Global</button>} />;
  }
  if (view.source === "dm" && !me) {
    return <Center title="DMs are private." sub="Sign in with your MaxNet account to read and send direct messages." action={<button className="sticker sticker-hover rounded-xl bg-primary px-4 py-2 font-bold text-primary-foreground" onClick={onLogin} data-testid="button-signin-dm">Sign in</button>} />;
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="titlebar flex flex-wrap items-center gap-3 border-b-2 border-foreground px-4 py-3 max-lg:gap-x-2 max-lg:gap-y-1.5 max-lg:px-2.5 max-lg:py-2 lg:px-5">
        <BackOr>{view.source === "global" ? <span className="grid h-10 w-10 place-items-center rounded-xl border-2 border-foreground bg-secondary text-secondary-foreground"><Globe2 className="h-5 w-5" /></span>
          : view.source === "dm" ? <MxAvatar name={view.target} url={dmUser?.avatarUrl} online={dmUser?.online} size={40} />
          : <MxAvatar name={title} url={room?.avatarUrl} size={40} />}</BackOr>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <h1 className="font-display truncate text-2xl font-extrabold leading-tight max-lg:text-xl" title={title} data-testid="text-chat-title">{title}</h1>
            {room && room.owner === me && <button type="button" onClick={() => setRenameOpen(true)} title="Rename room" aria-label="Rename room" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:text-foreground" data-testid="button-rename-room"><Pencil className="h-4 w-4" /></button>}
          </div>
          <p className="truncate text-xs text-muted-foreground">
            {view.source === "global" ? "Shared with the whole MaxNet site, live." : view.source === "dm" ? (dmUser?.online ? "online now" : "private conversation") : room?.description || ("owned by " + room?.owner)}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {!isVoice && <IconBtn onClick={() => { setSearchOpen((o) => !o); setSearch(""); }} label="Search messages" testid="button-toggle-search" active={searchOpen}><Search className="h-4 w-4" /></IconBtn>}
          {view.source === "dm" && call && view.target !== me && <IconBtn onClick={() => call.start(view.target)} label={"Call " + view.target} testid="button-call"><Phone className="h-4 w-4" /></IconBtn>}
          {room && <IconBtn onClick={() => setInviteOpen(true)} label="Invite" testid="button-invite"><UserPlus className="h-4 w-4" /></IconBtn>}
          {room && me && <IconBtn onClick={() => setMembersOpen(true)} label="Room members and moderation" testid="button-room-members"><Users className="h-4 w-4" /></IconBtn>}
          {room && <IconBtn onClick={() => setLeaveOpen(true)} label="Leave room" testid="button-leave-room"><LogOut className="h-4 w-4" /></IconBtn>}
        </div>
        {room && (
          <div className="scroll-none flex w-full items-center gap-1.5 max-lg:overflow-x-auto lg:flex-wrap">
            {channels.map((c) => (
              <button key={c.id} onClick={() => setView({ kind: "chat", source: "room", target: room.id, channel: c.id })} data-testid={"button-channel-" + c.id}
                className={cn("flex shrink-0 items-center gap-1 rounded-full border-2 px-3 py-0.5 text-sm font-semibold transition max-lg:py-1.5", channel?.id === c.id ? "border-foreground bg-foreground text-background" : "border-foreground/25 hover:border-foreground")}>
                {c.kind === "voice" ? <Volume2 className="h-3.5 w-3.5" /> : <Hash className="h-3.5 w-3.5" />}{c.name}
                {voice.active?.room === room.id && voice.active.channel === c.id && <span className="ml-1 h-2 w-2 rounded-full bg-secondary pulse-dot" />}
              </button>
            ))}
            {room.owner === me && <button onClick={() => setChanOpen(true)} className="flex shrink-0 items-center gap-1 rounded-full border-2 border-dashed border-foreground/40 px-2.5 py-0.5 max-lg:py-1.5 text-sm text-muted-foreground hover:border-foreground hover:text-foreground" data-testid="button-add-channel"><Plus className="h-3.5 w-3.5" />channel</button>}
            <span className="ml-auto hidden font-mono text-[11px] text-muted-foreground sm:inline">{room.members.length} members</span>
          </div>
        )}
        {searchOpen && (
          <div className="pop relative w-full">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search loaded messages by text or author" className="border-2 border-foreground bg-background pl-9" data-testid="input-search-messages" />
            {search && <span className="absolute right-3 top-2.5 font-mono text-xs text-muted-foreground">{list.length} hits</span>}
          </div>
        )}
      </header>

      {isVoice && room && channel ? (
        <div className="grid min-h-0 flex-1 grid-cols-1 max-lg:overflow-y-auto lg:grid-cols-[minmax(0,1fr)_290px]">
          <section className="flex min-h-[360px] min-w-0 flex-col">
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
              {(voice.localScreen || voice.remoteScreens.length > 0) ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {voice.localScreen && <ScreenShareTile name="Your screen" stream={voice.localScreen} muted />}
                  {voice.remoteScreens.map(share => (
                    <ScreenShareTile key={share.username} name={share.username + "'s screen"} stream={share.stream} />
                  ))}
                </div>
              ) : (
                <div className="flex min-h-36 flex-col items-center justify-center gap-2 text-center">
                  <div className={cn("grid h-20 w-20 place-items-center rounded-full border-2 border-foreground", inThisVoice ? "bg-secondary text-secondary-foreground" : "bg-accent")}><Volume2 className="h-8 w-8" /></div>
                  <h2 className="font-display text-2xl font-extrabold">{channel.name}</h2>
                  <p className="text-sm text-muted-foreground">{inThisVoice ? "You're connected. Talk away." : voice.connecting ? "Connecting..." : IN_ANDROID_APP ? "Join to talk." : "Join to talk or share your screen."}</p>
                </div>
              )}

              {inThisVoice && (
                <div className="mt-5">
                  <h3 className="mb-2 font-mono text-[10px] font-bold uppercase tracking-widest text-muted-foreground">In voice · {voice.participants.length}</h3>
                  <div className="flex flex-wrap gap-3" data-testid="list-voice-participants">
                    {voice.participants.length === 0 && <p className="text-sm text-muted-foreground">Just you so far.</p>}
                    {voice.participants.map(p => <div key={p} className="pop flex flex-col items-center gap-1"><MxAvatar name={p} size={44} /><span className="text-xs font-semibold">{p}</span></div>)}
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-foreground/20 p-3">
              {voice.error && <p className="mb-2 text-sm text-destructive" data-testid="text-voice-error">{voice.error}</p>}
              <div className="flex flex-wrap justify-center gap-2">
                {inThisVoice && !IN_ANDROID_APP && (
                  <button
                    onClick={() => voice.localScreen ? void voice.stopScreenShare() : void voice.startScreenShare()}
                    className={cn("sticker sticker-hover flex items-center gap-2 rounded-xl px-4 py-2.5 font-bold", voice.localScreen ? "bg-accent text-accent-foreground" : "bg-card")}
                    data-testid="button-voice-screen-share"
                  >
                    {voice.localScreen ? <ScreenShareOff className="h-4 w-4" /> : <ScreenShare className="h-4 w-4" />}
                    {voice.localScreen ? "Stop sharing" : "Share screen"}
                  </button>
                )}
                {inThisVoice ? (
                  <button onClick={() => voice.leave()} className="sticker sticker-hover flex items-center gap-2 rounded-xl bg-destructive px-5 py-2.5 font-bold text-destructive-foreground" data-testid="button-voice-leave"><PhoneOff className="h-4 w-4" />Leave voice</button>
                ) : (
                  <button disabled={voice.connecting} onClick={() => voice.join(room.id, channel.id).catch(e => toast({ title: "Voice failed", description: errMsg(e), variant: "destructive" }))} className="sticker sticker-hover flex items-center gap-2 rounded-xl bg-secondary px-5 py-2.5 font-bold text-secondary-foreground" data-testid="button-voice-join">
                    {voice.connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4" />}{voice.active ? "Switch to this channel" : "Join voice"}
                  </button>
                )}
              </div>
            </div>
          </section>
          <VoiceChatSidebar room={room} state={state} onLogin={onLogin} />
        </div>
      ) : (
        <>
          <div ref={scroller} className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 max-lg:px-1.5 max-lg:py-2 lg:px-5" data-testid="list-messages">
            {msgs.isLoading ? (
              <div className="space-y-4">{Array.from({ length: 7 }).map((_, i) => <div key={i} className="flex gap-3"><Skeleton className="h-9 w-9 rounded-xl" /><div className="flex-1 space-y-2"><Skeleton className="h-3 w-24" /><Skeleton className="h-4" style={{ width: 30 + ((i * 23) % 60) + "%" }} /></div></div>)}</div>
            ) : msgs.isError ? (
              <Center title="Couldn't load messages." sub={errMsg(msgs.error)} action={<button onClick={() => msgs.refetch()} className="sticker sticker-hover flex items-center gap-2 rounded-xl bg-card px-4 py-2 font-bold" data-testid="button-retry-messages"><RotateCw className="h-4 w-4" />Retry</button>} />
            ) : list.length === 0 ? (
              <Center title={search ? "No matches." : "Blank page."} sub={search ? "Try another word." : "Nobody has said anything here yet. Be first."} />
            ) : list.map((m, i) => {
              const prev = list[i - 1];
              const grouped = prev && prev.author === m.author && Date.parse(m.createdAt) - Date.parse(prev.createdAt) < 5 * 60000;
              const mine = m.author === me;
              const u = state?.users.find((x) => x.username === m.author);
              return (
                <div key={m.id} className={cn("group flex gap-3 rounded-xl px-2 transition-colors hover:bg-card/70", grouped ? "py-0.5" : compact ? "mt-1 py-1" : "mt-3 py-1.5")} data-waiting={"waiting" in m || undefined} data-testid={"message-" + m.id}>
                   <div className="w-9 shrink-0">{!grouped && <button type="button" onClick={() => setProfileUsername(m.author)} disabled={!m.author} aria-label={`Open ${m.author || "member"} profile`} aria-haspopup="dialog" className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid={"button-member-avatar-" + m.id}><MxAvatar name={m.author} url={u?.avatarUrl} size={36} /></button>}</div>
                  <div className="min-w-0 flex-1">
                     {!grouped && <div className="flex items-baseline gap-2"><button type="button" onClick={() => setProfileUsername(m.author)} disabled={!m.author} aria-haspopup="dialog" className={cn("font-bold hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary", mine && "text-primary")} data-testid={"button-member-name-" + m.id}>{m.author}</button>{u?.isAdmin && <span className="rounded bg-accent px-1 font-mono text-[9px] font-bold uppercase">admin</span>}<span className="font-mono text-[10px] text-muted-foreground">{ago(m.createdAt)}</span></div>}
                    {m.roomInvite ? <InviteCard invite={m.roomInvite} mine={mine} other={"target" in view ? view.target : ""} setView={setView} /> : m.body && <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{m.body}</p>}
                     {m.imageUrl && <><FullscreenImage src={m.imageUrl} alt={"picture from " + m.author} className="mt-1"><img src={m.imageUrl} alt="" className="max-h-64 rounded-xl border-2 border-foreground" loading="lazy" /></FullscreenImage>{m.imageUrl.includes("static.klipy.com/") && <span className="mt-1 block font-mono text-[9px] uppercase tracking-wider text-muted-foreground">GIF · KLIPY</span>}</>}
                     {m.videoUrl && <video src={m.videoUrl} controls playsInline preload="metadata" className="mt-1 max-h-64 max-w-full rounded-xl border-2 border-foreground" />}
                    {"waiting" in m && <MessageStatus message={m} />}
                  </div>
                  {canDelete && !("waiting" in m) && <DeleteButton what={"this message from " + m.author} onDelete={() => remove(m.id)} testid={"button-delete-message-" + m.id}
                    className="self-start border-transparent opacity-50 focus-visible:opacity-100 group-hover:opacity-100" />}
                </div>
              );
            })}
          </div>
          {me ? (
            <ChatComposer source={view.source} target={"target" in view ? view.target : undefined} channel={channel?.id}
              placeholder={narrow ? "Message" : "Say something in " + (view.source === "room" ? "#" + (channel?.name ?? "") : title)}
              author={me} maxLength={view.source === "global" ? 500 : view.source === "dm" ? 1000 : 2000} testId="chat" />
          ) : (
            <form className="border-t-2 border-foreground p-3 sm:p-4">
              <button type="button" onClick={onLogin} className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-foreground/50 bg-card/60 py-3 text-sm font-semibold transition hover:border-foreground hover:bg-card" data-testid="button-signin-to-chat">
                <Lock className="h-4 w-4" />You're reading as a guest. Sign in to chat.
              </button>
            </form>
          )}
        </>
      )}

      {room && <>
        <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} roomId={room.id} roomName={room.name} />
        {room.owner === me && <RenameRoomDialog open={renameOpen} onOpenChange={setRenameOpen} roomId={room.id} roomName={room.name} />}
        <ChannelDialog open={chanOpen} onOpenChange={setChanOpen} roomId={room.id} />
        {me && <RoomManagementDialog open={membersOpen} onOpenChange={setMembersOpen} room={room} me={me} />}
        <AlertDialog open={leaveOpen} onOpenChange={setLeaveOpen}>
          <AlertDialogContent className="sticker rounded-2xl bg-card">
            <AlertDialogHeader><AlertDialogTitle className="font-display text-2xl">Leave {room.name}?</AlertDialogTitle><AlertDialogDescription>You'll need a fresh invite to come back.</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel data-testid="button-cancel-leave">Stay</AlertDialogCancel>
              <AlertDialogAction className="bg-destructive text-destructive-foreground" data-testid="button-confirm-leave" onClick={async () => {
                try { if (voice.active?.room === room.id) await voice.leave(); await run({ action: "leaveRoom", target: room.id }); toast({ title: "Left " + room.name }); setView({ kind: "chat", source: "global" }); }
                catch (e) { toast({ title: "Couldn't leave", description: errMsg(e), variant: "destructive" }); }
              }}>Leave</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>}
      <MemberProfileDialog username={profileUsername} open={profileUsername !== null} onOpenChange={(open) => { if (!open) setProfileUsername(null); }} />
    </div>
  );
}

function InviteCard({ invite, mine, other, setView }: { invite: RoomInvite; mine: boolean; other: string; setView: (v: View) => void }) {
  const { run, pending } = useAct();
  const { toast } = useToast();
  const refresh = useQueryClient();
  const enter = () => setView({ kind: "chat", source: "room", target: invite.room });
  const accept = async () => {
    try {
      await run({ action: "joinRoom", code: invite.code });
      toast({ title: "You joined " + invite.roomName });
      enter();
    } catch (problem) {
      toast({ title: "Couldn't join", description: errMsg(problem), variant: "destructive" });
      void refresh.invalidateQueries({ queryKey: getGetMessagesQueryKey({ source: "dm", target: other }) });
    }
  };
  return (
    <div className="mt-1 max-w-sm rounded-xl border-2 border-foreground bg-card p-3" data-testid="card-room-invite">
      <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Room invite</p>
      <p className="mt-0.5 break-words text-[15px]">{mine ? <>You invited {other} to <b>{invite.roomName}</b>.</> : <>You're invited to <b>{invite.roomName}</b>.</>}</p>
      {!mine && invite.state === "waiting" && <button type="button" onClick={() => void accept()} disabled={pending} className="sticker sticker-hover mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 font-bold text-primary-foreground disabled:opacity-60" data-testid="button-accept-room-invite">{pending && <Loader2 className="h-4 w-4 animate-spin" />}Accept invite</button>}
      {!mine && invite.state === "joined" && <button type="button" onClick={enter} className="sticker sticker-hover mt-2 w-full rounded-xl bg-background px-4 py-2.5 font-bold" data-testid="button-open-invited-room">Open room</button>}
      {(mine || invite.state === "over") && <p className="mt-1 text-xs text-muted-foreground">{invite.state === "joined" ? "Accepted." : invite.state === "waiting" ? "Waiting for an answer." : "This invite is no longer valid."}</p>}
    </div>
  );
}

function ScreenShareTile({ name, stream, muted = false }: { name: string; stream: MediaStream; muted?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.srcObject = stream;
    element.muted = muted;
    void element.play().catch(() => {});
    return () => { element.srcObject = null; };
  }, [stream, muted]);
  return (
    <figure className="min-w-0 overflow-hidden rounded-xl border-2 border-foreground bg-black" data-testid="voice-screen-share-tile">
      <video ref={video} autoPlay playsInline muted={muted} className="aspect-video w-full object-contain" aria-label={name} />
      <figcaption className="border-t border-white/20 px-3 py-1.5 text-xs font-semibold text-white">{name}</figcaption>
    </figure>
  );
}

function IconBtn({ children, onClick, label, testid, active }: { children: React.ReactNode; onClick: () => void; label: string; testid: string; active?: boolean }) {
  return <button title={label} onClick={onClick} data-testid={testid} className={cn("grid h-9 w-9 place-items-center rounded-xl border-2 transition", active ? "border-foreground bg-accent" : "border-transparent hover:border-foreground hover:bg-card")}>{children}</button>;
}

export function Center({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-3 p-6 text-center">
      <X className="h-8 w-8 text-primary" strokeWidth={3} />
      <h3 className="font-display text-2xl font-extrabold">{title}</h3>
      {sub && <p className="max-w-sm text-sm text-muted-foreground">{sub}</p>}
      {action}
    </div>
  );
}
