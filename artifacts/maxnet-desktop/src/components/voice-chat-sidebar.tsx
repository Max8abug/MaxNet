import { useEffect, useRef, useState } from "react";
import { getGetMessagesQueryKey, useGetMessages, type DesktopState, type GetMessagesParams } from "@workspace/api-client-react";
import { Hash, Loader2, Send } from "lucide-react";
import { useAct, ago, errMsg } from "@/lib/maxnet";
import { MxAvatar } from "@/components/mx-avatar";
import { MemberProfileDialog } from "@/components/member-profile-dialog";
import { cn } from "@/lib/utils";

export function VoiceChatSidebar({ room, state, onLogin }: { room: DesktopState["rooms"][number]; state?: DesktopState; onLogin: () => void }) {
  const channels = room.channels.filter(channel => channel.kind === "text");
  const [selected, setSelected] = useState(() => channels[0]?.id ?? "");
  const [profileUsername, setProfileUsername] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const { run, pending } = useAct();
  const runRef = useRef(run);
  runRef.current = run;
  const username = state?.user?.username;
  const params: GetMessagesParams = { source: "room", target: room.id, channel: selected || undefined };
  const messages = useGetMessages(params, {
    query: { queryKey: getGetMessagesQueryKey(params), enabled: !!selected, refetchInterval: 4000 },
  });
  const lastId = messages.data?.at(-1)?.id;

  useEffect(() => {
    if (!channels.some(channel => channel.id === selected)) setSelected(channels[0]?.id ?? "");
  }, [room.id, channels, selected]);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId, selected]);

  useEffect(() => {
    if (!selected || !username) return;
    runRef.current({ action: "markRead", source: "room", target: room.id, channel: selected }).catch(() => {});
  }, [room.id, selected, username]);

  const send = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const body = draft.trim();
    if (!body || !selected) return;
    setSendError(null);
    try {
      await run({ action: "send", source: "room", target: room.id, channel: selected, body });
      setDraft("");
    } catch (error) {
      setSendError(errMsg(error));
    }
  };

  return (
    <>
    <aside className="flex min-h-[270px] min-w-0 flex-col border-t-2 border-foreground bg-card/35 lg:min-h-0 lg:border-l-2 lg:border-t-0" data-testid="voice-text-sidebar">
      <header className="flex items-center gap-2 border-b border-foreground/20 px-3 py-2.5">
        <Hash className="h-4 w-4 shrink-0 text-muted-foreground" />
        {channels.length > 1 ? (
          <select value={selected} onChange={event => setSelected(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-foreground/30 bg-background px-2 py-1 text-sm font-bold" aria-label="Voice channel text chat">
            {channels.map(channel => <option key={channel.id} value={channel.id}>{channel.name}</option>)}
          </select>
        ) : (
          <h2 className="min-w-0 flex-1 truncate text-sm font-bold">{channels[0]?.name ?? "Text chat"}</h2>
        )}
        <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">chat</span>
      </header>

      {!selected ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-5 text-center text-sm text-muted-foreground">
          <Hash className="h-6 w-6" />
          <p>This room has no text channel yet. The room owner can add one with “+ channel”.</p>
        </div>
      ) : (
        <>
          <div ref={scroller} className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3" data-testid="voice-text-messages">
            {messages.isLoading ? (
              <p className="text-xs text-muted-foreground">Loading chat…</p>
            ) : messages.isError ? (
              <div className="text-xs text-destructive">
                <p>Couldn't load channel messages.</p>
                <button className="mt-1 underline" onClick={() => messages.refetch()}>Try again</button>
              </div>
            ) : !messages.data?.length ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No messages yet. Say hello.</p>
            ) : messages.data.map(message => {
              const author = state?.users.find(user => user.username === message.author);
              return (
                <article key={message.id} className="flex min-w-0 gap-2" data-testid={"voice-text-message-" + message.id}>
                  <button type="button" onClick={() => setProfileUsername(message.author)} disabled={!message.author} aria-label={`Open ${message.author || "member"} profile`} aria-haspopup="dialog" className="h-fit shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid={"button-voice-member-avatar-" + message.id}><MxAvatar name={message.author} url={author?.avatarUrl} size={28} /></button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-1.5">
                      <button type="button" onClick={() => setProfileUsername(message.author)} disabled={!message.author} aria-haspopup="dialog" className={cn("truncate text-left text-xs font-bold hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary", message.author === state?.user?.username && "text-primary")} data-testid={"button-voice-member-name-" + message.id}>{message.author}</button>
                      <time className="shrink-0 font-mono text-[9px] text-muted-foreground">{ago(message.createdAt)}</time>
                    </div>
                    {message.body && <p className="whitespace-pre-wrap break-words text-xs leading-relaxed">{message.body}</p>}
                    {message.imageUrl && <img src={message.imageUrl} alt="" className="mt-1 max-h-32 rounded-lg border border-foreground/30" loading="lazy" />}
                  </div>
                </article>
              );
            })}
          </div>

          <form onSubmit={send} className="border-t border-foreground/20 p-2.5">
            {sendError && <p className="mb-1 text-[11px] text-destructive">{sendError}</p>}
            {state?.user ? (
              <div className="flex items-end gap-1.5 rounded-xl border border-foreground/35 bg-background p-1">
                <textarea
                  value={draft}
                  onChange={event => setDraft(event.target.value)}
                  onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); } }}
                  maxLength={2000}
                  rows={1}
                  placeholder="Message the room…"
                  aria-label="Message the room"
                  className="max-h-24 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-xs outline-none placeholder:text-muted-foreground"
                  data-testid="input-voice-text-message"
                />
                <button type="submit" disabled={pending || !draft.trim()} aria-label="Send message" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground disabled:opacity-40" data-testid="button-send-voice-text">
                  {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </button>
              </div>
            ) : (
              <button type="button" onClick={onLogin} className="w-full rounded-xl border border-dashed border-foreground/40 px-2 py-2 text-xs font-semibold hover:bg-background">Sign in to chat</button>
            )}
          </form>
        </>
      )}
    </aside>
    <MemberProfileDialog username={profileUsername} open={profileUsername !== null} onOpenChange={(open) => { if (!open) setProfileUsername(null); }} />
    </>
  );
}
