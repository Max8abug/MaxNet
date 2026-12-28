import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { MY_COMPUTER, type DesktopApp } from "../lib/desktop-apps";
import { PixelIcon } from "../lib/pixel-icons";
import { useDesktopStore } from "../store";

const CELL = { width: 84, height: 78 }, EDGE = 6, TASKBAR = 40;
export const ICON_CELL = CELL;

/**
 * Puts an app's icon on the desktop, in the free space of the grid nearest to
 * `at` (a point on the screen), or the first free one without it.
 */
export function placeOnDesktop(key: string, at?: { x: number; y: number }) {
  const surface = document.querySelector(".desktop-surface")?.getBoundingClientRect();
  if (!surface) return;
  const { icons, placeIcon } = useDesktopStore.getState();
  const columns = Math.max(1, Math.floor((surface.width - EDGE) / CELL.width));
  const rows = Math.max(1, Math.floor((surface.height - TASKBAR - EDGE) / CELL.height));
  const cellOf = (x: number, y: number) => ({
    column: Math.max(0, Math.min(Math.round((x - EDGE) / CELL.width), columns - 1)),
    row: Math.max(0, Math.min(Math.round((y - EDGE) / CELL.height), rows - 1)),
  });
  const placed = icons.some((icon) => icon.key === MY_COMPUTER.key) ? icons : [...icons, { key: MY_COMPUTER.key, x: EDGE, y: EDGE }];
  const taken = new Set(placed.filter((icon) => icon.key !== key).map((icon) => {
    const cell = cellOf(icon.x, icon.y);
    return `${cell.column},${cell.row}`;
  }));
  const wanted = at ? cellOf(at.x - surface.left, at.y - surface.top) : { column: 0, row: 0 };
  let best = wanted, distance = Infinity;
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      if (taken.has(`${column},${row}`)) continue;
      const away = at ? (column - wanted.column) ** 2 + (row - wanted.row) ** 2 : column * rows + row;
      if (away < distance) { distance = away; best = { column, row }; }
    }
  }
  placeIcon({ key, x: EDGE + best.column * CELL.width, y: EDGE + best.row * CELL.height });
}

/** Whether the bare desktop, not a window or the taskbar, is at this point. */
const overDesktop = (x: number, y: number) => {
  const under = document.elementFromPoint(x, y);
  return !!under?.closest(".desktop-surface") && !under.closest(".win98-window");
};

export interface IconAction { label: string; act: () => void }

function IconMenu({ x, y, actions, onClose }: { x: number; y: number; actions: IconAction[]; onClose: () => void }) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    menu.current?.querySelector("button")?.focus();
    const away = (event: Event) => { if (!menu.current?.contains(event.target as Node)) onClose(); };
    const onKey = (event: KeyboardEvent) => {
      const rows = [...(menu.current?.querySelectorAll("button") ?? [])];
      const at = rows.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === "Escape") { onClose(); before?.focus(); }
      else if (event.key === "ArrowDown") rows[(at + 1) % rows.length].focus();
      else if (event.key === "ArrowUp") rows[(at - 1 + rows.length) % rows.length].focus();
      else return;
      event.preventDefault();
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("wheel", away, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("wheel", away, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);
  return createPortal(
    <div ref={menu} role="menu" className="icon-menu win98-menu bg-[#c0c0c0]" style={{ left: Math.min(x, window.innerWidth - 170), top: Math.min(y, window.innerHeight - 12 - actions.length * 26) }}>
      {actions.map((action) => (
        <button key={action.label} type="button" role="menuitem" onClick={() => { onClose(); action.act(); }}>{action.label}</button>
      ))}
    </div>,
    document.body,
  );
}

/**
 * An app's icon: double-click, tap or Enter opens it, dragging it onto the
 * desktop leaves it there, and right-click or a long press lists its actions.
 */
export function AppIcon({ app, onOpen, actions, onDesktop = false, style }: {
  app: DesktopApp; onOpen: () => void; actions: IconAction[]; onDesktop?: boolean; style?: CSSProperties;
}) {
  const [drag, setDrag] = useState<{ x: number; y: number; ok: boolean } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const press = useRef<{ touch: boolean; moved: boolean; timer?: number }>({ touch: false, moved: false });
  const endDrag = useRef<() => void>(undefined);
  useEffect(() => () => endDrag.current?.(), []);
  const closeMenu = useRef(() => setMenu(null)).current;

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const button = event.currentTarget, touch = event.pointerType === "touch";
    const start = { x: event.clientX, y: event.clientY }, box = button.getBoundingClientRect();
    const grab = { x: start.x - box.left, y: start.y - box.top };
    const state = press.current = { touch, moved: false } as typeof press.current;
    let last: { x: number; y: number; ok: boolean } | null = null;
    button.focus({ preventScroll: true });
    if (touch) state.timer = window.setTimeout(() => { state.moved = true; stop(); setMenu(start); }, 550);
    // A finger inside the window scrolls it instead.
    const canDrag = !touch || onDesktop;

    const move = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      if (!state.moved && Math.hypot(next.clientX - start.x, next.clientY - start.y) < 6) return;
      window.clearTimeout(state.timer);
      state.moved = true;
      if (!canDrag) return;
      last = { x: next.clientX - grab.x, y: next.clientY - grab.y, ok: overDesktop(next.clientX, next.clientY) };
      setDrag(last);
    };
    const up = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      stop();
      if (last?.ok) placeOnDesktop(app.key, last);
    };
    const onKey = (key: KeyboardEvent) => { if (key.key === "Escape") stop(); };
    const stop = () => {
      window.clearTimeout(state.timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", onKey);
      setDrag(null);
    };
    endDrag.current?.();
    endDrag.current = stop;
    // Keeps the drag going over embedded games and pages.
    if (canDrag) button.setPointerCapture(event.pointerId);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", onKey);
  };

  const face = <><PixelIcon name={app.icon} size={32} /><span>{app.label}</span></>;
  return (
    <>
      <button
        type="button"
        className={`app-icon ${onDesktop ? "on-desktop" : ""} ${drag ? "is-dragging" : ""}`}
        style={style}
        title={app.label}
        data-app={app.key}
        onPointerDown={onPointerDown}
        onClick={(event) => {
          // No click count means the keyboard. A mouse needs a double-click.
          if (event.detail === 0 || (press.current.touch && !press.current.moved)) onOpen();
        }}
        onDoubleClick={() => { if (!press.current.touch) onOpen(); }}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          endDrag.current?.();
          press.current.moved = true;
          setMenu({ x: event.clientX, y: event.clientY });
        }}
        onKeyDown={(event) => {
          const remove = event.key === "Delete" && actions.find((action) => action.label.startsWith("Remove"));
          if (remove) remove.act();
        }}
      >
        {face}
      </button>
      {drag && createPortal(
        <div className={`app-icon on-desktop icon-ghost ${drag.ok ? "" : "no-drop"}`} style={{ left: drag.x, top: drag.y }}>{face}</div>,
        document.body,
      )}
      {menu && <IconMenu {...menu} actions={actions} onClose={closeMenu} />}
    </>
  );
}
