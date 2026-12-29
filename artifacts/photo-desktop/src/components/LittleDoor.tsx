import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import firelight from "@/assets/cellar-fire.webp";
import places from "@/assets/cellar.json";
import { at, call } from "./hidden-room";
import { doorSound, type DoorSound } from "./door-sound";

const { door } = places;
const LENGTH = 4;
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "<"];
const NAMES: Record<string, string> = { C: "Clear", "<": "Delete last digit" };

/** Shows only the door out of the whole picture, so it can swing on its hinges. */
const LEAF: CSSProperties = {
  backgroundImage: `url(${firelight})`,
  backgroundSize: `${100 / (door.right - door.left)}% ${100 / (door.bottom - door.top)}%`,
  backgroundPosition: `${(door.left / (1 - door.right + door.left)) * 100}% ${(door.top / (1 - door.bottom + door.top)) * 100}%`,
};

/** The door under the pinboard. The server knows the code, not this page. */
export default function LittleDoor({ stage, onOpen }: { stage: RefObject<HTMLDivElement | null>; onOpen: () => void }) {
  const [keypad, setKeypad] = useState(false);
  const [opening, setOpening] = useState(false);
  const [code, setCode] = useState("");
  const [state, setState] = useState<"ready" | "checking" | "wrong" | "right">("ready");
  const [message, setMessage] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const doorRef = useRef<HTMLButtonElement>(null);
  const soundRef = useRef<DoorSound | null>(null);
  const timers = useRef<number[]>([]);
  const later = (run: () => void, ms: number) => { timers.current.push(window.setTimeout(run, ms)); };

  useEffect(() => () => {
    timers.current.forEach((timer) => window.clearTimeout(timer));
    soundRef.current?.close();
  }, []);
  useEffect(() => { if (keypad) dialogRef.current?.showModal(); }, [keypad]);

  const swing = () => {
    setKeypad(false);
    setOpening(true);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const box = doorRef.current?.getBoundingClientRect();
    const room = stage.current;
    if (calm || !box || !room) { later(onOpen, 400); return; }
    soundRef.current?.creak();
    later(() => {
      // Crawl in: the doorway moves to the middle of the window and grows past its edges.
      const around = room.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const scale = Math.max(window.innerWidth / box.width, window.innerHeight / box.height) * 1.3;
      room.style.transformOrigin = `${x - around.left}px ${y - around.top}px`;
      room.style.transition = "transform 1.2s cubic-bezier(.6, 0, .7, .6)";
      room.style.transform = `translate(${window.innerWidth / 2 - x}px, ${window.innerHeight / 2 - y}px) scale(${scale})`;
    }, 850);
    later(onOpen, 2050);
  };

  const enter = async (entered: string) => {
    setState("checking");
    try {
      await call("door", "POST", { code: entered });
      setState("right"); setMessage("Open");
      soundRef.current?.unlock();
      later(swing, 750);
    } catch (reason) {
      setState("wrong"); setMessage((reason as Error).message);
      soundRef.current?.refuse();
      later(() => { setCode(""); setState("ready"); }, 900);
    }
  };

  const press = (key: string) => {
    if (state !== "ready") return;
    soundRef.current?.key(KEYS.indexOf(key));
    setMessage("");
    if (key === "C") { setCode(""); return; }
    if (key === "<") { setCode(code.slice(0, -1)); return; }
    const next = code + key;
    setCode(next);
    if (next.length === LENGTH) void enter(next);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") event.stopPropagation(); // closes the keypad, not the room
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (/^[0-9]$/.test(event.key)) press(event.key);
    else if (event.key === "Backspace") press("<");
    else if (event.key === "Delete") press("C");
  };

  return (
    <>
      <button ref={doorRef} type="button" className={`hr-door ${opening ? "hr-door-open" : ""}`} style={at(door)} aria-label="A little door with a keypad" disabled={opening}
        onClick={() => { soundRef.current ??= doorSound(); setCode(""); setMessage(""); setState("ready"); setKeypad(true); }}>
        {opening && <i style={LEAF} />}
      </button>
      {keypad && (
        <dialog ref={dialogRef} className={`hr-keypad hr-keypad-${state}`} aria-label="Keypad" onKeyDown={onKeyDown}
          onCancel={(event) => { if (state === "right") event.preventDefault(); }}
          onClose={() => { if (state !== "right") setKeypad(false); }}
          onClick={(event) => { if (event.target === event.currentTarget && state !== "right") event.currentTarget.close(); }}>
          <div className="hr-case">
            <div className="hr-readout" aria-hidden="true">{Array.from({ length: LENGTH }, (_, i) => <b key={i}>{code[i] ?? "-"}</b>)}</div>
            <p role="status">{message || `${code.length} of ${LENGTH}`}</p>
            <div className="hr-keys">
              {KEYS.map((key) => <button key={key} type="button" aria-label={NAMES[key]} onClick={() => press(key)}>{key}</button>)}
            </div>
            <button type="button" className="hr-leave" onClick={() => { if (state !== "right") dialogRef.current?.close(); }}>Step back</button>
          </div>
        </dialog>
      )}
    </>
  );
}
