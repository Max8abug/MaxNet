import { useEffect, useState } from "react";
import { getVisits, pingVisit } from "./api";

let counted: Promise<unknown> | undefined;

/** Counts this visit, once per browser tab. */
export function countVisit(): Promise<unknown> {
  return counted ??= (async () => {
    if (sessionStorage.getItem("pd-visited")) return;
    sessionStorage.setItem("pd-visited", "1");
    await pingVisit();
  })().catch(() => {});
}

/**
 * The visitor count as every counter on the site shows it, kept up to date.
 * Null until it has loaded.
 */
export function useVisitCount(): string | null {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        await countVisit(); // so the number includes the person looking at it
        const c = await getVisits();
        if (alive) setCount(c);
      } catch { /* keep the last number */ }
    };
    void load();
    const t = setInterval(load, 8000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  return count === null ? null : count.toString().padStart(7, "0");
}
