import { useEffect, useRef, useState } from "react";
import type { PcSound } from "./room-sound";

const MEMORY = 65536;

/** Hand-drawn nod to the energy-saver badge on 1990s start-up screens. */
function EnergyBadge() {
  return (
    <svg className="rm-badge" viewBox="0 0 220 150" aria-hidden="true" shapeRendering="crispEdges">
      <path d="M14,112 A98,98 0 0 1 206,112" fill="none" stroke="#f4e04d" strokeWidth="5" />
      <path d="M2,118 H218" stroke="#3fc46b" strokeWidth="5" />
      <text x="30" y="104" fontSize="44" fontStyle="italic" fontFamily="'Brush Script MT', 'Segoe Script', cursive" fill="#f4e04d">energy</text>
      <path d="M176,34 l7,20 21,1 -17,13 6,21 -17,-12 -18,12 7,-21 -17,-13 21,-1 Z" fill="#f4e04d" />
      <text x="110" y="142" textAnchor="middle" fontSize="17" fontFamily="'Courier New', monospace" fontWeight="700" fill="#3fc46b">POLLUTION PREVENTER</text>
    </svg>
  );
}

/**
 * Power-on self test. `bootable` machines finish on their own; the others stop
 * at a disk error and wait. Any key, click or tap skips ahead or goes back.
 */
export default function RoomBios({ bootable, sound, onDone }: { bootable: boolean; sound: PcSound | null; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [memory, setMemory] = useState(0);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const opened = performance.now();
    let finished = false;
    const finish = () => { if (!finished) { finished = true; doneRef.current(); } };
    const timers: number[] = [];
    const at = (ms: number, run: () => void) => timers.push(window.setTimeout(run, ms));

    at(450, () => setStep(1)); // badge and version
    at(1250, () => { setStep(2); sound?.beep(); });
    const counting = window.setInterval(() => {
      const part = Math.min(1, Math.max(0, (performance.now() - opened - 1350) / 1300));
      setMemory(Math.floor((MEMORY * part) / 1024) * 1024);
      if (part === 1) window.clearInterval(counting);
    }, 45);
    at(2900, () => { setStep(3); sound?.seek(); });
    at(3500, () => { setStep(4); sound?.seek(); });
    at(4100, () => setStep(5));
    if (bootable) at(5100, finish);

    // Ignore the very key press or click that opened this screen.
    const skip = (event: Event) => {
      if (event.timeStamp <= opened || (event instanceof KeyboardEvent && (event.repeat || ["Shift", "Control", "Alt", "Meta"].includes(event.key)))) return;
      if (event instanceof KeyboardEvent) event.preventDefault();
      finish();
    };
    window.addEventListener("keydown", skip);
    window.addEventListener("click", skip);
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      window.clearInterval(counting);
      window.removeEventListener("keydown", skip);
      window.removeEventListener("click", skip);
    };
  }, [bootable, sound]);

  return (
    <div className="rm-bios">
      <p className="sr-only" role="status">
        {step < 5 ? "Computer starting up. Press any key to skip." : bootable ? "Starting the MaxNet desktop." : "No system disk. This computer is not connected yet. Press any key to go back."}
      </p>
      <div className="rm-post" aria-hidden="true">
        {step >= 1 && (
          <header>
            <p>MaxNet Modular BIOS v4.51PG{"\n"}An Energy Saver Ally{"\n"}Copyright (C) 1984-97, MaxNet</p>
            <EnergyBadge />
          </header>
        )}
        <pre>
          {step >= 2 && `MAX-586 PCI/ISA SYSTEM (2A59IM29)\n\nPENTAMAX CPU at 133MHz\nMemory Test : ${String(memory).padStart(6)}K${memory === MEMORY ? " OK" : ""}\n`}
          {step >= 3 && `\nDetecting IDE Primary Master  ... MAXDISK 1.2GB`}
          {step >= 4 && `\nDetecting IDE Primary Slave   ... None\nDetecting IDE Secondary Master... CD-ROM 8X`}
          {step >= 5 && (bootable
            ? `\n\nStarting MaxNet OS...\n`
            : `\n\nDISK BOOT FAILURE, INSERT SYSTEM DISK\nPress any key or tap to go back\n`)}
          <span className="rm-caret">_</span>
        </pre>
        <footer>{step >= 5 && !bootable ? "" : "Press any key or tap to skip"}{"\n"}12/28/97-MAX586-2A59IM29C-00</footer>
      </div>
    </div>
  );
}
