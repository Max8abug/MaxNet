import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { PixelIcon, type PixelIconName } from "../lib/pixel-icons";

export interface MenuEntry {
  label: string;
  icon: PixelIconName;
  /** A folder opens its items beside it; anything else runs `act`. */
  items?: MenuList;
  act?: () => void;
  unread?: number;
  testId?: string;
}
export type MenuList = (MenuEntry | "-")[];

/** How long the pointer rests on a row before its folder opens or another closes. */
const HOVER_DELAY = 220;
const TASKBAR = 40;

/** Drops empty folders, and rules left at an edge or doubled up. */
export function tidyMenu(list: MenuList): MenuList {
  const kept = list
    .map((entry) => (entry !== "-" && entry.items ? { ...entry, items: tidyMenu(entry.items) } : entry))
    .filter((entry) => entry === "-" || !entry.items || entry.items.length > 0);
  return kept.filter((entry, at) => entry !== "-" || (at > 0 && at < kept.length - 1 && kept[at - 1] !== "-"));
}

const unreadIn = (entry: MenuEntry): number =>
  (entry.unread ?? 0) + (entry.items ?? []).reduce((sum, item) => sum + (item === "-" ? 0 : unreadIn(item)), 0);

const rowsOf = (menu: HTMLElement | null) =>
  [...(menu?.querySelectorAll<HTMLButtonElement>(":scope > .start-entry > button") ?? [])];

function MenuPanel({ list, label, root = false, onBack }: { list: MenuList; label: string; root?: boolean; onBack: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<number>(undefined);
  const [open, setOpen] = useState<string | null>(null);
  const [place, setPlace] = useState<{ top: number; left: boolean } | null>(null);
  const hasFolders = list.some((entry) => entry !== "-" && entry.items);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Beside its row, moved up or to the other side only when it would not fit.
  useLayoutEffect(() => {
    if (root) return;
    const fit = () => {
      const menu = panel.current, row = menu?.parentElement?.getBoundingClientRect();
      if (!menu || !row) return;
      const lowest = window.innerHeight - TASKBAR - menu.offsetHeight;
      setPlace({
        top: Math.max(4, Math.min(row.top - 3, lowest)) - row.top,
        left: row.right + menu.offsetWidth > window.innerWidth && row.left > menu.offsetWidth,
      });
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [root, list.length]);

  const show = (next: string | null, wait = 0) => {
    window.clearTimeout(timer.current);
    if (wait) timer.current = window.setTimeout(() => setOpen(next), wait);
    else setOpen(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const rows = rowsOf(panel.current);
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step) rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length]?.focus();
    else if (event.key === "ArrowRight" && at >= 0 && rows[at].ariaHasPopup) {
      rows[at].click();
      const entry = rows[at].parentElement!;
      window.setTimeout(() => rowsOf(entry.querySelector<HTMLElement>(":scope > .start-panel"))[0]?.focus(), 30);
    } else if (event.key === "Escape" || (event.key === "ArrowLeft" && !root)) onBack();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={panel}
      role="menu"
      aria-label={label}
      className={`start-panel win98-menu ${root ? "start-root" : ""}`}
      style={{
        ...(root ? {} : { top: place?.top ?? 0, [place?.left ? "right" : "left"]: "calc(100% - 3px)", visibility: place ? "visible" : "hidden" }),
        // A scrolling box would cut off the folders that open from it.
        ...(hasFolders ? {} : { maxHeight: `calc(100dvh - ${TASKBAR + 8}px)`, overflowY: "auto" }),
      }}
      onKeyDown={onKeyDown}
    >
      {list.map((entry, at) => {
        if (entry === "-") return <div key={at} role="separator" className="start-rule" />;
        const isOpen = open === entry.label;
        const unread = unreadIn(entry);
        return (
          <div
            key={entry.label}
            className="start-entry"
            onPointerEnter={(event) => {
              if (event.pointerType === "touch") return;
              // The pointer may cross other rows on its way into the open folder.
              if (isOpen) show(entry.label);
              else show(entry.items ? entry.label : null, HOVER_DELAY);
            }}
          >
            <button
              type="button"
              role="menuitem"
              className={isOpen ? "is-open" : ""}
              aria-haspopup={entry.items ? "menu" : undefined}
              aria-expanded={entry.items ? isOpen : undefined}
              data-testid={entry.testId}
              onClick={() => (entry.items ? show(entry.label) : entry.act?.())}
            >
              <PixelIcon name={entry.icon} size={root ? 32 : 16} />
              <span className="start-label">{entry.label}</span>
              {unread > 0 && <span className="start-unread" aria-label={`${unread} unread`}>{unread > 99 ? "99+" : unread}</span>}
              {entry.items && <span className="start-arrow" aria-hidden="true" />}
            </button>
            {isOpen && entry.items && (
              <MenuPanel
                list={entry.items}
                label={entry.label}
                onBack={() => {
                  show(null);
                  rowsOf(panel.current)[list.filter((item) => item !== "-").indexOf(entry)]?.focus();
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** The Start menu of the current themes; the legacy ones keep theirs, in Taskbar. */
export function StartMenu({ list, siteName, onClose }: { list: MenuList; siteName: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const away = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!box.current?.contains(target) && !target.closest(".start-button")) onClose();
    };
    // Clicks in an embedded game or page only show up here as lost focus.
    // The menu handles its own keys once it has focus.
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const rows = rowsOf(box.current?.querySelector<HTMLElement>(".start-root") ?? null);
        rows[event.key === "ArrowDown" ? 0 : rows.length - 1]?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  return (
    <div ref={box} className="start-menu" data-testid="start-menu">
      <div className="start-rail"><span>{siteName}</span></div>
      <MenuPanel root list={list} label="Start" onBack={onClose} />
    </div>
  );
}
