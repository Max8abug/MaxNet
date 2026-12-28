import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isFeatureHiddenFromLaunchers } from '@workspace/feature-registry';
import type { NewGamePortId } from './lib/game-ports';

export type WindowType = 'photo' | 'gallery' | 'text' | 'link' | 'youtube' | 'drawing' | 'maxpaint' | 'pixelboard' | 'chat' | 'visits' | 'guestbook' | 'sharedphotos' | 'forum' | 'blackjack' | 'flappy' | 'geometry' | 'poker' | 'music' | 'polls' | 'chess' | 'eaglercraft' | 'newcp' | 'terraria' | 'gettingoverit' | 'pvz' | 'webfishing' | 'undertale' | 'portedgame' | 'gameportreview' | 'gamesmanager' | 'cafe' | 'dms' | 'browser' | 'userpage' | 'ranksadmin' | 'userlist' | 'mypage' | 'settings' | 'sitesettings' | 'iplookup' | 'news' | 'diagnostics' | 'sitebackup' | 'accountadmin' | 'planner' | 'personalplaylists' | 'featurearchive' | 'themelab' | 'mycomputer';

export type WindowState = 'normal' | 'min' | 'max';

export interface WindowData {
  id: string;
  type: WindowType;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  title: string;
  content?: string;
  imageUrl?: string;
  images?: string[];
  linkTarget?: string;
  linkLabel?: string;
  youtubeUrl?: string;
  state?: WindowState;
  prev?: { x: number; y: number; width: number; height: number };
  // for userpage
  username?: string;
  // for dms: if set, the DMs panel will open the conversation with this user
  dmPeer?: string;
  gameId?: NewGamePortId;
  gamePreview?: boolean;
  browserView?: "feed" | "people" | "wiki";
}

export interface StringConnection {
  id: string;
  fromId: string;
  toId: string;
}

/** An app shortcut on the desktop, by its key in lib/desktop-apps. */
export interface DesktopIcon {
  key: string;
  x: number;
  y: number;
}

export interface DesktopState {
  icons: DesktopIcon[];
  windows: Record<string, WindowData[]>;
  strings: Record<string, StringConnection[]>;
  activePage: string;
  maxZIndex: number;
  isStringMode: boolean;
  stringStartId: string | null;

  addWindow: (page: string, data: Partial<WindowData>) => void;
  updateWindow: (page: string, id: string, data: Partial<WindowData>) => void;
  removeWindow: (page: string, id: string) => void;
  bringToFront: (page: string, id: string) => void;
  toggleWindowState: (page: string, id: string, mode: WindowState) => void;

  addString: (page: string, fromId: string, toId: string) => void;
  removeString: (page: string, id: string) => void;

  placeIcon: (icon: DesktopIcon) => void;
  removeIcon: (key: string) => void;

  setStringMode: (active: boolean) => void;
  setStringStart: (id: string | null) => void;
  setActivePage: (page: string) => void;

  resetState: () => void;
}

const initialWindows = {
  '/': [
    { id: 'w1', type: 'text', x: 110, y: 50, width: 300, height: 200, zIndex: 1, title: 'readme.txt', content: '# Welcome to my desktop\nI am a photographer. This is my digital space.\n\nClick and drag windows. Resize them. Draw strings between them.' },
    { id: 'w2', type: 'sharedphotos', x: 440, y: 80, width: 460, height: 460, zIndex: 2, title: 'Photo Gallery' },
    { id: 'w3', type: 'link', x: 110, y: 300, width: 250, height: 150, zIndex: 3, title: 'Shortcut to Street', linkTarget: '/street', linkLabel: 'Open Street Desk' }
  ],
  '/street': [
    { id: 's1', type: 'gallery', x: 100, y: 100, width: 500, height: 400, zIndex: 1, title: 'Street Gallery', images: ['/src/assets/street-1.png', '/src/assets/street-2.png', '/src/assets/street-3.png'] },
    { id: 's2', type: 'link', x: 650, y: 150, width: 200, height: 120, zIndex: 2, title: 'Go Home', linkTarget: '/', linkLabel: 'Back to Home' }
  ],
  '/about': [
    { id: 'a1', type: 'text', x: 200, y: 100, width: 400, height: 300, zIndex: 1, title: 'bio.txt', content: 'A photographer exploring the intersection of light and memory. Currently based in neo-tokyo.' },
    { id: 'a2', type: 'link', x: 200, y: 450, width: 200, height: 120, zIndex: 2, title: 'Go Home', linkTarget: '/', linkLabel: 'Back to Home' }
  ]
} as Record<string, WindowData[]>;

const initialStrings = {
  '/': [{ id: 'str1', fromId: 'w1', toId: 'w2' }]
} as Record<string, StringConnection[]>;

/** Steps each new window down and right so it does not hide the last, kept on screen. */
function openSpot(open: WindowData[], { width = 300, height = 200 }: Partial<WindowData>) {
  const fit = (at: number, room: number) => Math.round(Math.max(0, Math.min(at, room)));
  let spot = { x: 0, y: 0 };
  for (let step = 0; step < 10; step++) {
    spot = { x: fit(100 + step * 28, window.innerWidth - width), y: fit(100 + step * 28, window.innerHeight - 48 - height) };
    if (!open.some(w => w.state !== 'min' && w.x === spot.x && w.y === spot.y)) break;
  }
  return spot;
}

export const useDesktopStore = create<DesktopState>()(
  persist(
    (set, get) => ({
      icons: [],
      windows: initialWindows,
      strings: initialStrings,
      activePage: '/',
      maxZIndex: 10,
      isStringMode: false,
      stringStartId: null,

      addWindow: (page, data) => set((state) => {
        if (isFeatureHiddenFromLaunchers(data.type)) return state;
        const id = 'win_' + Math.random().toString(36).substring(2, 9);
        const zIndex = state.maxZIndex + 1;
        const newWindow = {
          id, type: 'text', ...openSpot(state.windows[page] || [], data), width: 300, height: 200, zIndex, title: 'New Window', state: 'normal',
          ...data
        } as WindowData;
        return {
          windows: { ...state.windows, [page]: [...(state.windows[page] || []), newWindow] },
          maxZIndex: zIndex
        };
      }),

      updateWindow: (page, id, data) => set((state) => ({
        windows: {
          ...state.windows,
          [page]: (state.windows[page] || []).map(w => w.id === id ? { ...w, ...data } : w)
        }
      })),

      removeWindow: (page, id) => set((state) => ({
        windows: {
          ...state.windows,
          [page]: (state.windows[page] || []).filter(w => w.id !== id)
        },
        strings: {
          ...state.strings,
          [page]: (state.strings[page] || []).filter(s => s.fromId !== id && s.toId !== id)
        }
      })),

      bringToFront: (page, id) => set((state) => {
        const zIndex = state.maxZIndex + 1;
        return {
          windows: {
            ...state.windows,
            [page]: (state.windows[page] || []).map(w => w.id === id ? { ...w, zIndex } : w)
          },
          maxZIndex: zIndex
        };
      }),

      toggleWindowState: (page, id, mode) => set((state) => ({
        windows: {
          ...state.windows,
          [page]: (state.windows[page] || []).map(w => {
            if (w.id !== id) return w;
            const cur = w.state || 'normal';
            if (mode === 'min') {
              return { ...w, state: cur === 'min' ? 'normal' : 'min' };
            }
            if (mode === 'max') {
              if (cur === 'max') {
                const p = w.prev;
                return { ...w, state: 'normal', x: p?.x ?? w.x, y: p?.y ?? w.y, width: p?.width ?? w.width, height: p?.height ?? w.height };
              }
              return { ...w, state: 'max', prev: { x: w.x, y: w.y, width: w.width, height: w.height } };
            }
            return w;
          })
        }
      })),

      addString: (page, fromId, toId) => set((state) => {
        if (fromId === toId) return state;
        const exists = (state.strings[page] || []).some(
          s => (s.fromId === fromId && s.toId === toId) || (s.fromId === toId && s.toId === fromId)
        );
        if (exists) return state;

        const id = 'str_' + Math.random().toString(36).substring(2, 9);
        return {
          strings: { ...state.strings, [page]: [...(state.strings[page] || []), { id, fromId, toId }] },
          stringStartId: null,
          isStringMode: false
        };
      }),

      removeString: (page, id) => set((state) => ({
        strings: {
          ...state.strings,
          [page]: (state.strings[page] || []).filter(s => s.id !== id)
        }
      })),

      placeIcon: (icon) => set((state) => ({ icons: [...state.icons.filter((other) => other.key !== icon.key), icon] })),
      removeIcon: (key) => set((state) => ({ icons: state.icons.filter((icon) => icon.key !== key) })),

      setStringMode: (active) => set({ isStringMode: active, stringStartId: null }),
      setStringStart: (id) => set({ stringStartId: id }),
      setActivePage: (page) => set({ activePage: page }),

      resetState: () => set({ icons: [], windows: initialWindows, strings: initialStrings, activePage: '/', maxZIndex: 10, isStringMode: false, stringStartId: null })
    }),
    {
      name: 'photo-desktop-storage',
      version: 2,
      migrate: (persistedState: any, version: number) => {
        if (version < 2 && persistedState?.windows?.['/']) {
          // Replace default w2 photo window with sharedphotos
          persistedState.windows['/'] = persistedState.windows['/'].map((w: WindowData) =>
            (w.id === 'w2' && w.type === 'photo' && w.title === 'latest_shot.jpg')
              ? { ...w, type: 'sharedphotos', title: 'Photo Gallery', width: 460, height: 460, imageUrl: undefined, content: undefined }
              : w
          );
        }
        return persistedState;
      },
      // Keep Cafe out of existing desktop saves while its server API remains
      // available to features that depend on it.
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<DesktopState>;
        const sourceWindows = persisted.windows ?? currentState.windows;
        const windows = Object.fromEntries(
          Object.entries(sourceWindows).map(([page, pageWindows]) => [
            page,
            pageWindows.filter((window) => !isFeatureHiddenFromLaunchers(window.type)),
          ]),
        ) as Record<string, WindowData[]>;
        const strings = { ...(persisted.strings ?? currentState.strings) };
        for (const [page, pageStrings] of Object.entries(strings)) {
          const visibleWindowIds = new Set((windows[page] ?? []).map((window) => window.id));
          strings[page] = pageStrings.filter(
            (connection) => visibleWindowIds.has(connection.fromId) && visibleWindowIds.has(connection.toId),
          );
        }
        return { ...currentState, ...persisted, windows, strings };
      },
    }
  )
);
