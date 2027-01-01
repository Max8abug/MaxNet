import { HttpError } from "../lib/maxnet";

/** What people in one voice call do together. Nothing here outlives a restart of the site, like the call itself. */
export interface Now { people: string[]; time: number; /** One pile for each thing that shouldn't come back soon. */ next: <T>(pile: string, all: readonly T[]) => T }
export type Move = Record<string, unknown>;
export interface Activity<S> {
  least: number;
  start(now: Now): S;
  /** Throws an HttpError when it isn't allowed. */
  act(state: S, who: string, move: Move, now: Now): void;
  /** What this person may see. */
  view(state: S, who: string, now: Now, seen: string): object;
  /** About once a second. Says whether anything changed. */
  tick(state: S, now: Now): boolean;
}

export const no = (message: string, status = 400): never => { throw new HttpError(status, message); };
export const shuffled = <T>(all: readonly T[]): T[] => {
  const out = [...all];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
};
export const pick = <T>(all: readonly T[]): T => all[Math.floor(Math.random() * all.length)];
/** Puts people from the call where a text has {name} and {other}. */
export const withNames = (text: string, people: string[]) => {
  const [name, other] = shuffled(people);
  return text.replaceAll("{name}", name ?? "somebody").replaceAll("{other}", other ?? "a stranger");
};
/** A line from either list. About every third one is about somebody in the call. */
export const line = (now: Now, pile: string, plain: readonly string[], personal: readonly string[]) =>
  Math.random() < 0.35 ? withNames(now.next(pile + " names", personal), now.people) : now.next(pile, plain);

interface Session { id: string; kind: string; activity: Activity<unknown>; state: unknown; by: string; version: number; people: string[]; emptySince: number | null; listeners: Set<() => void>; telling?: NodeJS.Timeout; busy: boolean }
const sessions = new Map<string, Session>();
const piles = new Map<string, unknown[]>();
let beat: NodeJS.Timeout | undefined, count = 0;

const nowIn = (place: string, people: string[]): Now => ({
  people, time: Date.now(),
  next<T>(pile: string, all: readonly T[]) {
    const key = place + " " + pile;
    if (!piles.get(key)?.length) { piles.delete(key); piles.set(key, shuffled(all)); if (piles.size > 2000) piles.delete(piles.keys().next().value!); }
    return piles.get(key)!.pop() as T;
  },
});
function changed(session: Session) {
  session.version++;
  // Several changes right after each other go out as one.
  session.telling ??= setTimeout(() => { session.telling = undefined; const all = [...session.listeners]; session.listeners.clear(); all.forEach((tell) => tell()); }, 40);
}
function close(place: string) {
  const session = sessions.get(place);
  if (!session) return;
  sessions.delete(place);
  changed(session);
  if (!sessions.size) { clearInterval(beat); beat = undefined; }
}

/** Looks who is still in each call, and lets time pass in it. */
export async function pass(peopleIn: (place: string) => Promise<string[]>) {
  await Promise.all([...sessions].map(async ([place, session]) => {
    if (session.busy) return;
    session.busy = true;
    try {
      const people = await peopleIn(place);
      if (sessions.get(place) !== session) return;
      session.people = people;
      if (people.length) session.emptySince = null;
      else if (Date.now() - (session.emptySince ??= Date.now()) > 30_000) { close(place); return; }
      else return; // everybody's connection may be back in a moment
      if (session.activity.tick(session.state, nowIn(place, people))) changed(session);
    } catch { /* the next beat tries again */ }
    finally { session.busy = false; }
  }));
}

export function start(place: string, kind: string, activity: Activity<unknown>, people: string[], who: string, peopleIn: (place: string) => Promise<string[]>) {
  if (people.length < activity.least) no(`This needs at least ${activity.least} people in the call.`, 409);
  close(place);
  sessions.set(place, { id: `${Date.now().toString(36)}-${++count}`, kind, activity, state: activity.start(nowIn(place, people)), by: who, version: 1, people, emptySince: null, listeners: new Set(), busy: false });
  beat ??= setInterval(() => void pass(peopleIn), 1000);
  beat.unref();
}
export function stop(place: string, id: string) { if (sessions.get(place)?.id === id) close(place); }
export function act(place: string, id: string, who: string, people: string[], move: Move) {
  const session = sessions.get(place);
  if (!session || session.id !== id) return no("That is already over.", 409);
  session.people = people;
  const now = nowIn(place, people);
  session.activity.act(session.state, who, move, now);
  session.activity.tick(session.state, now);
  changed(session);
}

/** What is going on. Waits for something newer than `after` for up to `patience` milliseconds. */
export async function look(place: string, who: string, id: string, after: number, seen: string, patience: number, gone: AbortSignal) {
  const session = sessions.get(place);
  if (session && session.id === id && session.version <= after && patience > 0) {
    await new Promise<void>((done) => {
      const finish = () => { clearTimeout(timer); session.listeners.delete(finish); gone.removeEventListener("abort", finish); done(); };
      const timer = setTimeout(finish, patience);
      session.listeners.add(finish);
      gone.addEventListener("abort", finish);
    });
  }
  const latest = sessions.get(place);
  if (!latest) return { activity: null };
  return { activity: { id: latest.id, kind: latest.kind, by: latest.by, version: latest.version, people: latest.people, time: Date.now(), ...latest.activity.view(latest.state, who, nowIn(place, latest.people), latest.id === id ? seen : "") } };
}
