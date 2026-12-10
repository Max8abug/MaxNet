import { useEffect, useRef, useState } from "react";
import { fetchChat, postChat, type ChatMessage } from "../lib/api";
import { useAuth } from "../lib/auth-store";
import { ChatImage } from "./ChatImage";
import { showFullscreen } from "./ImageViewer";

const CHAT_ROOM = "pixelplace";

export function PixelPlaceChat({ onRequestLogin }: { onRequestLogin?: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const requestBusy = useRef(false);
  const user = useAuth((state) => state.user);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (requestBusy.current) return;
      requestBusy.current = true;
      try {
        const next = await fetchChat(CHAT_ROOM);
        if (active) {
          setMessages(next);
          setError("");
        }
      } catch {
        if (active) setError("Chat is temporarily unavailable.");
      } finally {
        requestBusy.current = false;
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 3500);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const list = scrollRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    if (!user) {
      onRequestLogin?.();
      return;
    }
    setSending(true);
    try {
      const created = await postChat(body, null, null, null, CHAT_ROOM);
      setMessages((current) => current.some((message) => message.id === created.id)
        ? current
        : [...current, created].slice(-60));
      setDraft("");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Message could not be sent.");
    } finally {
      setSending(false);
    }
  }

  return (
    <aside className="flex h-full min-h-[250px] min-w-0 flex-col border-2 border-gray-500 bg-white shadow-[inset_1px_1px_#222,inset_-1px_-1px_#fff]" data-testid="pixel-place-chat">
      <header className="flex items-center justify-between border-b border-gray-400 bg-[#d4d0c8] px-2 py-1">
        <strong>Pixel Place Chat</strong>
        <span className="text-[10px] text-gray-600">Live</span>
      </header>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-2 py-1.5 text-xs" aria-live="polite" data-testid="list-pixel-place-chat">
        {messages.length === 0 && !error && <p className="py-2 text-gray-500">No messages yet. Say hello.</p>}
        {error && <p className="py-1 text-red-700" role="status">{error}</p>}
        {messages.map((message) => (
          <article key={message.id} className="border-b border-gray-200 py-1.5" data-testid={`message-pixel-place-${message.id}`}>
            <div className="flex items-baseline justify-between gap-2">
              <strong className="truncate">{message.author}</strong>
              <time className="shrink-0 text-[10px] text-gray-500" dateTime={message.createdAt}>
                {new Date(message.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
              </time>
            </div>
            <p className="whitespace-pre-wrap break-words">{message.body}</p>
            {message.imageUrl && <ChatImage src={message.imageUrl} onOpen={showFullscreen} />}
            {message.videoUrl && (
              <video
                src={message.videoUrl}
                controls
                className="mt-1 max-h-32 max-w-full"
                onClick={(event) => event.stopPropagation()}
              />
            )}
          </article>
        ))}
      </div>
      <form className="flex gap-1 border-t border-gray-400 bg-[#d4d0c8] p-1.5" onSubmit={(event) => void sendMessage(event)}>
        <input
          className="win98-inset min-w-0 flex-1 bg-white px-1.5 py-1 text-xs"
          aria-label="Pixel Place chat message"
          data-testid="input-pixel-place-chat"
          placeholder={user ? "Message the board…" : "Sign in to chat"}
          maxLength={500}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button
          className="win98-button shrink-0 px-2 py-1 text-xs"
          type="submit"
          data-testid="button-send-pixel-place-chat"
          disabled={!draft.trim() || sending}
        >
          {sending ? "…" : "Send"}
        </button>
      </form>
    </aside>
  );
}
