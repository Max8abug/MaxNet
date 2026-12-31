import { createContext, useContext, useSyncExternalStore } from "react";
import { ArrowLeft } from "lucide-react";

/** The phone layout shows one screen at a time. This matches the layout's lg: classes. */
const query = window.matchMedia("(max-width: 1023px)");
const watch = (changed: () => void) => { query.addEventListener("change", changed); return () => query.removeEventListener("change", changed); };
export const useNarrow = () => useSyncExternalStore(watch, () => query.matches);

export type PhoneScreen = "chats" | "explore" | "pinboard" | "view";

/** Set only around a page that has somewhere to go back to. */
export const PhoneBack = createContext<(() => void) | null>(null);

/** The arrow at the start of a page's header on a phone. On a larger screen, or without a way back, the page's own icon. */
export function BackOr({ children }: { children: React.ReactNode }) {
  const back = useContext(PhoneBack);
  if (!back) return children;
  return <button type="button" onClick={back} aria-label="Back" title="Back" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border-2 border-foreground bg-card text-foreground" data-testid="button-phone-back"><ArrowLeft className="h-5 w-5" strokeWidth={2.5} /></button>;
}
