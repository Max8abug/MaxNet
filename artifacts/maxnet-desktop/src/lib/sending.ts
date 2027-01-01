import { useMemo, useSyncExternalStore } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { desktopAction, getGetDesktopStateQueryKey, getGetMessagesQueryKey, type DesktopActionInput, type GetMessagesParams, type Message } from "@workspace/api-client-react";
import { errMsg } from "@/lib/maxnet";

/** A message shown before the site has it. */
export type Waiting = Message & { waiting: true; problem?: string };
type Entry = { place: string; params: GetMessagesParams; input: DesktopActionInput; shown: Waiting; known: Set<string>; preview?: string };

let entries: Entry[] = [], count = 0;
const previews = new Map<string, string>(); // pictures sent from here, which needn't be fetched again
const listeners = new Set<() => void>(), lines = new Map<string, Promise<void>>();
const put = (next: Entry[]) => { entries = next; listeners.forEach((tell) => tell()); };
const listen = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
const placeOf = (params: GetMessagesParams) => JSON.stringify([params.source, params.target ?? "", params.channel ?? ""]);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Which of these messages the site has by now: the first one from the same person that was not there before, in the order they were sent. */
function pairUp(all: Message[], waiting: Entry[]) {
  const taken = new Set<string>(), pairs = new Map<Entry, string>();
  for (const entry of waiting) {
    if (entry.shown.problem) continue;
    const found = all.find((one) => one.author === entry.shown.author && !entry.known.has(one.id) && !taken.has(one.id));
    if (found) { taken.add(found.id); pairs.set(entry, found.id); }
  }
  return pairs;
}

export function useWithWaiting(params: GetMessagesParams, all: Message[] | undefined, me: string | undefined): (Message | Waiting)[] {
  const now = useSyncExternalStore(listen, () => entries), place = placeOf(params);
  return useMemo(() => {
    const mine = now.filter((one) => one.place === place && one.shown.author === me), pairs = pairUp(all ?? [], mine);
    const pictures = new Map([...pairs].flatMap(([one, id]) => one.shown.imageUrl ? [[id, one.shown.imageUrl] as const] : []));
    return [...(all ?? []).map((one) => { const picture = one.imageUrl && (pictures.get(one.id) ?? previews.get(one.id)); return picture ? { ...one, imageUrl: picture } : one; }),
      ...mine.filter((one) => !pairs.has(one)).map((one) => one.shown)];
  }, [now, all, me, place]);
}

function remove(entry: Entry, id?: string) {
  if (id && entry.shown.imageUrl) previews.set(id, entry.shown.imageUrl);
  else if (entry.preview) URL.revokeObjectURL(entry.preview);
  const rest = entries.filter((one) => one !== entry);
  if (id) for (const one of rest) if (one.place === entry.place) one.known.add(id);
  put(rest);
}
function tell(entry: Entry, problem?: string) {
  entry.shown = { ...entry.shown, problem };
  put([...entries]);
}

async function deliver(client: QueryClient, entry: Entry) {
  for (;;) {
    if (!entries.includes(entry)) return; // signed out meanwhile
    try {
      const answer = await desktopAction(entry.input);
      if (!answer || answer.ok === false) throw new Error("The MaxNet site refused that message.");
      break;
    } catch (problem) {
      const soon = /^Please wait (\d+)s before sending/.exec(errMsg(problem)); // Global has a short pause between messages
      if (!soon) { tell(entry, errMsg(problem)); return; }
      await pause(Number(soon[1]) * 1000);
    }
  }
  void client.invalidateQueries({ queryKey: getGetDesktopStateQueryKey() });
  const queryKey = getGetMessagesQueryKey(entry.params);
  void (async () => { // the next message need not wait for this
    for (let turn = 0; turn < 5; turn++) {
      await client.invalidateQueries({ queryKey });
      const id = pairUp(client.getQueryData<Message[]>(queryKey) ?? [], entries.filter((one) => one.place === entry.place)).get(entry);
      if (id) { remove(entry, id); return; }
      await pause(1500);
    }
    remove(entry);
  })();
}
/** One at a time in each conversation, so they arrive in the order they were written. */
function queue(client: QueryClient, entry: Entry) {
  const line = (lines.get(entry.place) ?? Promise.resolve()).then(() => deliver(client, entry));
  lines.set(entry.place, line);
}

export function sendMessage(client: QueryClient, params: GetMessagesParams, author: string, input: Pick<DesktopActionInput, "body" | "mediaDataUrl" | "gifUrl">, file?: File) {
  const preview = file && URL.createObjectURL(file), video = !!file?.type.startsWith("video/");
  const entry: Entry = {
    place: placeOf(params), params, preview, input: { action: "send", ...params, ...input },
    known: new Set((client.getQueryData<Message[]>(getGetMessagesQueryKey(params)) ?? []).map((one) => one.id)),
    shown: { id: `waiting-${++count}`, author, body: input.body ?? "", createdAt: new Date().toISOString(), imageUrl: (!video && preview) || input.gifUrl || null, videoUrl: (video && preview) || null, waiting: true },
  };
  put([...entries, entry]);
  queue(client, entry);
}
const find = (id: string) => entries.find((one) => one.shown.id === id);
export function retryMessage(client: QueryClient, id: string) {
  const entry = find(id);
  if (!entry) return;
  tell(entry);
  queue(client, entry);
}
/** Nothing may go out in the name of whoever signs in next. */
export function forgetMessages() { for (const entry of [...entries]) remove(entry); previews.clear(); }
export function discardMessage(id: string) { const entry = find(id); if (entry) remove(entry); }
