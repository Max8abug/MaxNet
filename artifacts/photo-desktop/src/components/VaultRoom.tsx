import { useEffect, useState } from "react";
import picture from "@/assets/vault.webp";
import { call } from "./hidden-room";
import "./HiddenRoom.css";

/**
 * The room behind the little door. Nothing is in it yet; the picture comes from
 * scripts/monitor-room/vault.py. Anyone without the code is sent back.
 */
export default function VaultRoom({ onQuit }: { onEnter?: () => void; onQuit?: () => void }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    call<{ open: boolean }>("door").then((door) => door.open).catch(() => false)
      .then((allowed) => { if (alive) { if (allowed) setOpen(true); else onQuit?.(); } });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    const title = document.title;
    document.title = "...";
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onQuit?.(); };
    window.addEventListener("keydown", onKey);
    return () => { document.title = title; window.removeEventListener("keydown", onKey); };
  }, [onQuit]);

  if (!open) return <div className="fixed inset-0 bg-black" />;
  return (
    <main className="hr-room hr-vault">
      <h1 className="sr-only">An empty room</h1>
      <img src={picture} alt="A bare concrete room, lit by firelight through the little door behind you" draggable={false} />
      <div className="hr-vignette" />
      <div className="hr-bar"><button type="button" onClick={onQuit}>Crawl back</button></div>
    </main>
  );
}
