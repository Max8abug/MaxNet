import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { discardMessage, retryMessage, type Waiting } from "@/lib/sending";

/** Under a message the site doesn't have yet. Most arrive before there is anything to say. */
export function MessageStatus({ message }: { message: Waiting }) {
  const client = useQueryClient();
  const [slow, setSlow] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setSlow(true), 1200); return () => clearTimeout(timer); }, []);
  const problem = useRef<HTMLDivElement>(null);
  useEffect(() => { if (message.problem) problem.current?.scrollIntoView({ block: "nearest" }); }, [message.problem]);
  if (!message.problem) return slow ? <p className="font-mono text-[10px] text-muted-foreground" data-testid="text-message-sending">sending…</p> : null;
  const button = "rounded-lg border-2 border-foreground/40 px-2 py-0.5 font-bold text-foreground hover:border-foreground max-lg:px-3 max-lg:py-1.5";
  return (
    <div ref={problem} className="mt-1 flex flex-wrap items-center gap-2 text-xs text-destructive" role="alert" data-testid="text-message-not-sent">
      <span>Not sent. {message.problem}</span>
      <button type="button" className={button} onClick={() => retryMessage(client, message.id)} data-testid="button-message-retry">Try again</button>
      <button type="button" className={button} onClick={() => discardMessage(message.id)} data-testid="button-message-discard">Discard</button>
    </div>
  );
}
