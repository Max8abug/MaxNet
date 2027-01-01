import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { VoiceApi } from "@/components/voice-bar";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/maxnet";

/** The voice "room" of a call between two people. Its channel is the call's id. */
export const CALL_ROOM = "call";
export interface Call { id: string; with: string; state: "ringing" | "answered" }
export interface Calls {
  incoming: { id: string; from: string } | null;
  current: Call | null;
  start(name: string): Promise<void>;
  accept(): Promise<void>;
  /** Accepts the call someone answered on the phone's own screen. Gives who it is with. */
  answer(id: string): Promise<string | null>;
  decline(): Promise<void>;
  hangUp(): Promise<void>;
}

const URL_ = `${import.meta.env.BASE_URL}api/desktop/call`;
async function ask<T>(url: string, body?: object): Promise<T> {
  const response = await fetch(url, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const reply = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(reply.error || "The call didn't work. Try again.");
  return reply as T;
}

/** An old telephone: two short rings and a pause for the person called, a slow tone for the caller. */
function ring(own: boolean) {
  const context = new AudioContext();
  const play = () => {
    for (const at of own ? [0] : [0, 0.6]) for (const pitch of own ? [440, 480] : [784, 988]) {
      const tone = context.createOscillator(), volume = context.createGain(), length = own ? 1 : 0.4, begin = context.currentTime + at;
      tone.frequency.value = pitch;
      volume.gain.setValueAtTime(0, begin);
      volume.gain.linearRampToValueAtTime(own ? 0.03 : 0.12, begin + 0.02);
      volume.gain.setValueAtTime(own ? 0.03 : 0.12, begin + length - 0.05);
      volume.gain.linearRampToValueAtTime(0, begin + length);
      tone.connect(volume).connect(context.destination);
      tone.start(begin); tone.stop(begin + length);
    }
    if (!own) navigator.vibrate?.([400, 200, 400]);
  };
  play();
  const timer = setInterval(play, 3000);
  return () => { clearInterval(timer); if (!own) navigator.vibrate?.(0); void context.close(); };
}

export function useCalls(username: string | undefined, voice: VoiceApi): Calls {
  const [incoming, setIncoming] = useState<Calls["incoming"]>(null);
  const [current, setCurrent] = useState<Call | null>(null);
  const { toast } = useToast();
  const now = useRef(current); now.current = current;
  const line = useRef(voice); line.current = voice;
  const busy = useRef(false); // while a call begins, the voice line isn't there yet

  const enter = useCallback(async (call: Call) => {
    busy.current = true;
    setIncoming(null); setCurrent(call);
    const joined = await line.current.join(CALL_ROOM, call.id);
    busy.current = false;
    if (joined) return;
    setCurrent(null); // the voice bar says why, such as a microphone that isn't allowed
    void ask(URL_, { action: "end", id: call.id }).catch(() => undefined);
  }, []);
  const problem = useCallback((title: string, error: unknown) => { toast({ title, description: errMsg(error), variant: "destructive" }); }, [toast]);

  const start = useCallback(async (name: string) => {
    if (busy.current || now.current) return;
    busy.current = true;
    try {
      const call = await ask<{ id: string; with: string }>(URL_, { action: "start", to: name });
      await enter({ ...call, state: "ringing" });
    } catch (error) { problem("Couldn't call " + name, error); }
    finally { busy.current = false; }
  }, [enter, problem]);
  const accept = async (call = incoming) => {
    if (!call || busy.current) return;
    busy.current = true;
    try {
      if (now.current) await line.current.leave();
      await ask(URL_, { action: "accept", id: call.id });
      await enter({ id: call.id, with: call.from, state: "answered" });
    } catch (error) { setIncoming(null); problem("Couldn't answer", error); }
    finally { busy.current = false; }
  };
  const answer = async (id: string) => {
    if (now.current?.id === id) return now.current.with;
    try {
      const call = (await ask<{ incoming: Calls["incoming"] }>(URL_)).incoming;
      if (call?.id !== id) throw new Error("That call is already over.");
      void accept(call);
      return call.from;
    } catch (error) { problem("Couldn't answer", error); return null; }
  };
  const decline = async () => {
    if (!incoming) return;
    setIncoming(null);
    await ask(URL_, { action: "decline", id: incoming.id }).catch(() => undefined);
  };
  const hangUp = async () => {
    const call = now.current;
    setCurrent(null);
    await line.current.leave();
    if (call) await ask(URL_, { action: "end", id: call.id }).catch(() => undefined);
  };

  const over = useCallback((call: Call, state: string | null) => {
    toast({ title: state === "declined" ? call.with + " can't talk now" : state === "missed" ? call.with + " didn't answer" : "Call with " + call.with + " ended" });
  }, [toast]);

  // The other person hanging up, joining a room's voice, and a lost connection all end the call.
  const onLine = voice.active?.room === CALL_ROOM && voice.active.channel === current?.id;
  useEffect(() => {
    if (onLine && current) return () => {
      if (busy.current || now.current?.id !== current.id) return;
      const call = now.current;
      setCurrent(null);
      void ask<{ state: string | null }>(URL_ + "?id=" + call.id).then(({ state }) => over(call, state), () => over(call, null));
    };
    return undefined;
  }, [onLine, current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!username) { setIncoming(null); return; }
    let stopped = false, timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      const id = now.current?.id;
      try {
        const reply = await ask<{ incoming: Calls["incoming"]; state: string | null }>(URL_ + (id ? "?id=" + id : ""));
        if (stopped) return;
        if (!busy.current) setIncoming((before) => before?.id === reply.incoming?.id ? before : reply.incoming);
        if (id && now.current?.id === id && !busy.current) {
          if (reply.state === "answered" && now.current.state !== "answered") setCurrent({ ...now.current, state: "answered" });
          else if (reply.state !== "ringing" && reply.state !== "answered") {
            over(now.current, reply.state);
            setCurrent(null);
            void line.current.leave();
          }
        }
      } catch { /* asks again */ }
      if (!stopped) timer = setTimeout(look, now.current ? 1500 : 3000);
    };
    void look();
    return () => { stopped = true; clearTimeout(timer); };
  }, [username, over]);

  const ringing = incoming ? "in" : current?.state === "ringing" ? "out" : null;
  useEffect(() => ringing ? ring(ringing === "out") : undefined, [ringing]);

  return { incoming, current, start, accept: () => accept(), answer, decline, hangUp };
}

/** How any part of Social calls someone. Nothing when that isn't possible, such as signed out. */
export const CallContext = createContext<{ me: string; start: (name: string) => void; current: Call | null; hangUp: () => void } | null>(null);
export const useCall = () => useContext(CallContext);
