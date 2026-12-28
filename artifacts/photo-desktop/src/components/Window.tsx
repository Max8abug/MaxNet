import React, { useRef, useState, useCallback } from 'react';
import { useDesktopStore, WindowData } from '../store';
import { useLocation } from 'wouter';
import { ArrowLeft, X, Square, Minus } from 'lucide-react';
import { DrawingPad } from './DrawingPad';
import { MaxPaint } from './MaxPaint';
import { PixelPlace } from './PixelPlace';
import { ChatBox } from './ChatBox';
import { VisitCounter } from './VisitCounter';
import { Guestbook } from './Guestbook';
import { SharedPhotos } from './SharedPhotos';
import { LoginDialog } from './LoginDialog';
import { Forum } from './Forum';
import { Blackjack } from './Blackjack';
import { Flappy } from './Flappy';
import { GeometryDash } from './GeometryDash';
import { Poker } from './Poker';
import { SyncedYouTube } from './SyncedYouTube';
import { MusicPlayer } from './MusicPlayer';
import { Polls } from './Polls';
import { Chess } from './Chess';
import { Eaglercraft } from './Eaglercraft';
import { NewClubPenguin } from './NewClubPenguin';
import { TerrariaGame } from './TerrariaGame';
import { PortedGame } from './PortedGame';
import { GamePortReview } from './GamePortReview';
import { GamesManager } from './GamesManager';
import { DMs } from './DMs';
import { UserPage } from './UserPage';
import { RanksAdmin } from './RanksAdmin';
import { SiteSettingsDialog } from './SiteSettingsDialog';
import { FeatureArchivePanel } from './FeatureArchivePanel';
import { ThemeLab } from './ThemeLab';
import { IpLookup } from './IpLookup';
import { News } from './News';
import { Planner } from './Planner';
import { PersonalPlaylists } from './PersonalPlaylists';
import { SiteBackup } from './SiteBackup';
import { UserList } from './UserList';
import { UserBrowser } from './UserBrowser';
import { DiagnosticsPanel } from './DiagnosticsPanel';
import { AccountAdmin } from './AccountAdmin';
import { MobileSettings } from './MobileSettings';
import { useAuth } from '../lib/auth-store';
import { useThemeMode } from '../lib/theme';
import { MyComputer } from './MyComputer';
import { PixelIcon, WindowGlyph, windowIcon } from '../lib/pixel-icons';
import { isWebAddress, shortcutPath } from '../lib/desktop-path';
import { isFeatureHiddenFromLaunchers } from '@workspace/feature-registry';

function getYouTubeEmbedUrl(url: string): string | null {
  if (!url) return null;
  try {
    const trimmed = url.trim();
    if (/youtube\.com\/embed\//.test(trimmed)) return trimmed;
    let m = trimmed.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/);
    if (m) return `https://www.youtube.com/embed/${m[1]}`;
    m = trimmed.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
    if (m) return `https://www.youtube.com/embed/${m[1]}`;
    m = trimmed.match(/youtube\.com\/shorts\/([A-Za-z0-9_-]{6,})/);
    if (m) return `https://www.youtube.com/embed/${m[1]}`;
    if (/^[A-Za-z0-9_-]{6,}$/.test(trimmed)) return `https://www.youtube.com/embed/${trimmed}`;
    return null;
  } catch { return null; }
}

export function Window({
  window: w,
  page,
  boundsRef,
  mobile = false,
  appOnly = false,
  onMobileClose,
}: {
  window: WindowData;
  page: string;
  boundsRef: React.RefObject<HTMLDivElement | null>;
  mobile?: boolean;
  appOnly?: boolean;
  onMobileClose?: () => void;
}) {
  const { updateWindow, removeWindow, bringToFront, isStringMode, stringStartId, setStringStart, addString, toggleWindowState } = useDesktopStore();
  const [, setLocation] = useLocation();
  const { legacy } = useThemeMode();
  const [isEditing, setIsEditing] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const elRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const pendingPos = useRef<{ x: number; y: number } | null>(null);

  const handleWindowClick = () => {
    if (isStringMode) {
      if (!stringStartId) setStringStart(w.id);
      else addString(page, stringStartId, w.id);
    }
  };

  const openShortcut = () => {
    if (!w.linkTarget) return;
    if (isWebAddress(w.linkTarget)) window.open(w.linkTarget.trim(), '_blank', 'noopener,noreferrer');
    else setLocation(shortcutPath(w.linkTarget));
  };

  const flushPos = useCallback(() => {
    rafRef.current = null;
    if (pendingPos.current) {
      updateWindow(page, w.id, pendingPos.current);
      pendingPos.current = null;
    }
  }, [updateWindow, page, w.id]);

  const winState = w.state || 'normal';
  const isMin = winState === 'min';
  const isMax = appOnly || winState === 'max';

  const handleTitleBarPointerDown = (e: React.PointerEvent) => {
    if (isStringMode || isEditing || isMax || mobile) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    bringToFront(page, w.id);
    const startPointerX = e.clientX;
    const startPointerY = e.clientY;
    const startX = w.x;
    const startY = w.y;
    const bounds = boundsRef.current?.getBoundingClientRect();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const onMove = (moveEvent: PointerEvent) => {
      let nx = startX + (moveEvent.clientX - startPointerX);
      let ny = startY + (moveEvent.clientY - startPointerY);
      if (bounds) {
        nx = Math.max(0, Math.min(nx, bounds.width - w.width));
        ny = Math.max(0, Math.min(ny, bounds.height - w.height));
      } else { nx = Math.max(0, nx); ny = Math.max(0, ny); }
      if (elRef.current) elRef.current.style.transform = `translate3d(${nx}px, ${ny}px, 0)`;
      pendingPos.current = { x: nx, y: ny };
      if (rafRef.current === null) rafRef.current = requestAnimationFrame(flushPos);
    };
    const onUp = (upEvent: PointerEvent) => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      try { target.releasePointerCapture(upEvent.pointerId); } catch {}
      if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
      if (pendingPos.current) { updateWindow(page, w.id, pendingPos.current); pendingPos.current = null; }
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };

  const handleResize = (e: React.PointerEvent) => {
    if (isMax || isMin) return;
    e.preventDefault(); e.stopPropagation(); bringToFront(page, w.id);
    const startX = e.clientX; const startY = e.clientY;
    const startW = w.width; const startH = w.height;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    let pendingSize: { width: number; height: number } | null = null;
    let raf: number | null = null;
    const flush = () => {
      raf = null;
      if (pendingSize && elRef.current) {
        elRef.current.style.width = `${pendingSize.width}px`;
        elRef.current.style.height = `${pendingSize.height}px`;
      }
    };
    const onPointerMove = (moveEvent: PointerEvent) => {
      const newW = Math.max(200, startW + (moveEvent.clientX - startX));
      const newH = Math.max(150, startH + (moveEvent.clientY - startY));
      pendingSize = { width: newW, height: newH };
      if (raf === null) raf = requestAnimationFrame(flush);
    };
    const onPointerUp = (upEvent: PointerEvent) => {
      target.removeEventListener('pointermove', onPointerMove);
      target.removeEventListener('pointerup', onPointerUp);
      target.removeEventListener('pointercancel', onPointerUp);
      try { target.releasePointerCapture(upEvent.pointerId); } catch {}
      if (raf !== null) { cancelAnimationFrame(raf); raf = null; }
      if (pendingSize) { updateWindow(page, w.id, pendingSize); pendingSize = null; }
    };
    target.addEventListener('pointermove', onPointerMove);
    target.addEventListener('pointerup', onPointerUp);
    target.addEventListener('pointercancel', onPointerUp);
  };

  const isActive = useDesktopStore(state => state.maxZIndex === w.zIndex);
  if (isFeatureHiddenFromLaunchers(w.type)) return null;

  const bounds = boundsRef.current;
  // Mobile windows are app screens, not floating desktop windows. The mobile
  // shell gives us a stage whose size already accounts for the top app bar, so
  // never use the persisted desktop dimensions here.
  const maxStyle = appOnly
    ? { width: '100%', height: '100%', transform: 'translate3d(0,0,0)' }
    : mobile
      ? { width: '100%', height: '100%', transform: 'translate3d(0,0,0)' }
      : isMax && bounds
      ? { width: bounds.clientWidth, height: bounds.clientHeight - 40, transform: 'translate3d(0,0,0)' }
      : { width: w.width, height: w.height, transform: `translate3d(${w.x}px, ${w.y}px, 0)` };

  // Keep embedded game sessions and personal playlist playback alive while minimized.
  const shouldPreserveState = [
    'eaglercraft', 'newcp', 'terraria', 'gettingoverit', 'pvz', 'webfishing', 'undertale', 'personalplaylists', 'maxpaint',
  ].includes(w.type);
  const windowStyle: React.CSSProperties = appOnly
    ? { ...maxStyle, zIndex: w.zIndex, top: 0, left: 0, willChange: 'auto', touchAction: 'auto', visibility: 'visible' }
    : isMin && !shouldPreserveState
      ? { top: 0, left: 0, transform: `translate3d(${w.x}px, ${(boundsRef.current?.clientHeight || 600) - 64}px, 0)`, width: 160, zIndex: w.zIndex }
      : { ...maxStyle, zIndex: w.zIndex, top: 0, left: 0, willChange: 'transform', touchAction: mobile ? 'auto' : 'none', visibility: isMin && shouldPreserveState ? 'hidden' : 'visible' };

  if (isMin && !shouldPreserveState && !appOnly) {
    if (!legacy && !mobile) return null; // its taskbar button stands for it
    return (
      <div
        className="absolute win98-window flex items-center cursor-pointer"
        style={windowStyle}
        onClick={() => { toggleWindowState(page, w.id, 'min'); bringToFront(page, w.id); }}
      >
        <div className="win98-titlebar shrink-0 w-full px-1 truncate text-xs">{w.title}</div>
      </div>
    );
  }

  return (
    <div
      ref={elRef}
      onPointerDown={() => bringToFront(page, w.id)}
      onClick={handleWindowClick}
      className={`${appOnly ? 'absolute flex flex-col overflow-hidden maxnet-app-window' : 'absolute win98-window flex flex-col'} ${isStringMode ? 'cursor-crosshair' : ''} ${isStringMode && stringStartId === w.id ? 'ring-4 ring-red-500' : ''}`}
      style={windowStyle as React.CSSProperties}
    >
      {!appOnly && (
      <div
        className={`win98-titlebar ${isActive ? '' : 'inactive'} shrink-0 cursor-move select-none`}
        onPointerDown={handleTitleBarPointerDown}
        style={{ touchAction: 'none' }}
        onDoubleClick={mobile ? undefined : () => toggleWindowState(page, w.id, 'max')}
      >
        <div className="flex min-w-0 items-center gap-2 overflow-hidden px-1">
          {mobile ? (
            <button className="win98-button mobile-back flex shrink-0 items-center gap-1 pointer-events-auto" aria-label={`Close ${w.title}`} data-testid="button-mobile-close"
              onPointerDown={e => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); onMobileClose?.(); }}>
              <ArrowLeft className="h-4 w-4" strokeWidth={3} aria-hidden="true" />Back
            </button>
          ) : legacy ? <div className="w-4 h-4 bg-white/20" /> : <PixelIcon name={windowIcon(w.type)} />}
          <span className="truncate text-sm tracking-wide" data-testid={mobile ? "text-open-app" : undefined}>{w.title}</span>
        </div>
        <div className="window-controls flex items-center gap-1 shrink-0 px-1">
          {!mobile && (
            <>
              <button aria-label="Minimize" className="win98-button w-5 h-5 flex items-center justify-center pointer-events-auto" onPointerDown={e => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); toggleWindowState(page, w.id, 'min'); }}>
                {legacy ? <Minus className="w-3 h-3" strokeWidth={3} /> : <WindowGlyph name="min" />}
              </button>
              <button aria-label="Maximize" className="win98-button w-5 h-5 flex items-center justify-center pointer-events-auto" onPointerDown={e => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); toggleWindowState(page, w.id, 'max'); }}>
                {legacy ? <Square className="w-3 h-3" strokeWidth={3} /> : <WindowGlyph name={isMax ? "restore" : "max"} />}
              </button>
              <button aria-label="Close" className="win98-button window-close w-5 h-5 flex items-center justify-center pointer-events-auto"
                onPointerDown={e => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); removeWindow(page, w.id); }}>
                {legacy ? <X className="w-3 h-3" strokeWidth={3} /> : <WindowGlyph name="close" />}
              </button>
            </>
          )}
        </div>
      </div>
      )}

      <div
        className={`flex-1 overflow-auto ${appOnly ? "min-h-0 min-w-0 maxnet-app-content" : "win98-inset bg-white p-2 text-black"} pointer-events-auto flex flex-col relative group`}
        onDoubleClick={appOnly || w.type === 'flappy' || w.type === 'newcp' || w.type === 'mycomputer' ? undefined : () => setIsEditing(true)}
      >
        {isEditing && (
          <div className="absolute inset-0 bg-[#c0c0c0] z-50 p-2 flex flex-col gap-2 overflow-auto text-sm">
            <div className="font-bold mb-2">Edit Window</div>
            <label className="flex flex-col">Title
              <input type="text" className="win98-inset px-1" value={w.title} onChange={e => updateWindow(page, w.id, { title: e.target.value })} />
            </label>
            {w.type === 'photo' && (
              <>
                <label className="flex flex-col">Image URL
                  <input type="text" className="win98-inset px-1" value={w.imageUrl || ''} onChange={e => updateWindow(page, w.id, { imageUrl: e.target.value })} />
                </label>
                <label className="flex flex-col">Caption
                  <input type="text" className="win98-inset px-1" value={w.content || ''} onChange={e => updateWindow(page, w.id, { content: e.target.value })} />
                </label>
              </>
            )}
            {w.type === 'link' && (
              <>
                <label className="flex flex-col">Link Label
                  <input type="text" className="win98-inset px-1" value={w.linkLabel || ''} onChange={e => updateWindow(page, w.id, { linkLabel: e.target.value })} />
                </label>
                <label className="flex flex-col">Link Target (e.g. about opens /desktop/about)
                  <input type="text" className="win98-inset px-1" value={w.linkTarget || ''} onChange={e => updateWindow(page, w.id, { linkTarget: e.target.value })} />
                </label>
              </>
            )}
            {w.type === 'text' && (
              <label className="flex flex-col flex-1">Content
                <textarea className="win98-inset px-1 flex-1 resize-none" value={w.content || ''} onChange={e => updateWindow(page, w.id, { content: e.target.value })} />
              </label>
            )}
            {w.type === 'youtube' && (
              <label className="flex flex-col">YouTube URL or video ID
                <input type="text" className="win98-inset px-1" value={w.youtubeUrl || ''} onChange={e => updateWindow(page, w.id, { youtubeUrl: e.target.value })} />
              </label>
            )}
            <button className="win98-button mt-auto" onClick={(e) => { e.stopPropagation(); setIsEditing(false); }}>Done</button>
          </div>
        )}

        {w.type === 'text' && !isEditing && (
          <div className="w-full h-full font-mono text-sm whitespace-pre-wrap break-words overflow-auto">
            {w.content || ''}
          </div>
        )}

        {w.type === 'photo' && !isEditing && (
          <div className="w-full h-full flex flex-col">
            <div className="flex-1 bg-black overflow-hidden flex items-center justify-center pointer-events-none">
              {w.imageUrl ? <img src={w.imageUrl} alt={w.title} className="max-w-full max-h-full object-contain" draggable={false} /> :
                <div className="text-white/50 text-sm">No Image</div>}
            </div>
            {w.content && <div className="mt-2 text-sm italic shrink-0 text-center font-serif pointer-events-none">{w.content}</div>}
          </div>
        )}

        {w.type === 'gallery' && !isEditing && (
          <div className="grid grid-cols-3 gap-2 overflow-auto auto-rows-max h-full">
            {(w.images || []).map((img, i) => (
              <div key={i} className="aspect-square bg-gray-200 border border-gray-400 cursor-pointer hover:border-blue-500 overflow-hidden"
                onClick={() => {
                  const store = useDesktopStore.getState();
                  store.addWindow(page, { type: 'photo', title: `Photo ${i + 1}`, imageUrl: img, x: w.x + 50 + (i * 20), y: w.y + 50 + (i * 20), width: 400, height: 450 });
                }}>
                <img src={img} alt="" className="w-full h-full object-cover" draggable={false} />
              </div>
            ))}
          </div>
        )}

        {w.type === 'youtube' && !isEditing && <SyncedYouTube onRequestLogin={() => setShowLogin(true)} />}
        {w.type === 'link' && !isEditing && (
          <div className="w-full h-full flex flex-col items-center justify-center p-4">
            <button className="win98-button text-lg px-8 py-4 bg-gray-300 w-full"
              onClick={openShortcut}>
              {w.linkLabel || 'Open Link'}
            </button>
            <div className="mt-4 text-xs text-gray-500 truncate pointer-events-none">Target: {w.linkTarget && (isWebAddress(w.linkTarget) ? w.linkTarget : shortcutPath(w.linkTarget))}</div>
          </div>
        )}

        {w.type === 'drawing' && !isEditing && <DrawingPad onRequestLogin={() => setShowLogin(true)} />}
        {w.type === 'maxpaint' && !isEditing && <MaxPaint />}
        {w.type === 'pixelboard' && !isEditing && <PixelPlace onRequestLogin={() => setShowLogin(true)} />}
        {w.type === 'chat' && !isEditing && <ChatBox onRequestLogin={() => setShowLogin(true)} />}
        {w.type === 'visits' && !isEditing && <VisitCounter />}
        {w.type === 'guestbook' && !isEditing && <Guestbook />}
        {w.type === 'sharedphotos' && !isEditing && <SharedPhotos />}
        {w.type === 'forum' && !isEditing && <Forum onRequestLogin={() => setShowLogin(true)} />}
        {w.type === 'blackjack' && !isEditing && <Blackjack onRequestLogin={() => setShowLogin(true)} />}
        {w.type === 'flappy' && !isEditing && <Flappy onRequestLogin={() => setShowLogin(true)} />}
        {w.type === 'geometry' && !isEditing && <GeometryDash />}
        {w.type === 'poker' && !isEditing && <Poker />}
        {w.type === 'music' && !isEditing && <MusicPlayer />}
        {w.type === 'personalplaylists' && !isEditing && <PersonalPlaylists />}
        {w.type === 'polls' && !isEditing && <Polls />}
        {w.type === 'chess' && !isEditing && <Chess />}
        {w.type === 'eaglercraft' && !isEditing && <Eaglercraft />}
        {w.type === 'newcp' && !isEditing && <NewClubPenguin />}
        {w.type === 'terraria' && !isEditing && <TerrariaGame />}
        {w.type === 'gettingoverit' && !isEditing && <PortedGame game="gettingoverit" />}
        {w.type === 'pvz' && !isEditing && <PortedGame game="pvz" />}
        {w.type === 'webfishing' && !isEditing && <PortedGame game="webfishing" />}
        {w.type === 'undertale' && !isEditing && <PortedGame game="undertale" />}
        {w.type === 'portedgame' && w.gameId && !isEditing && <PortedGame game={w.gameId} adminPreview={w.gamePreview} />}
        {w.type === 'gameportreview' && !isEditing && <GamePortReview page={page} />}
        {w.type === 'gamesmanager' && !isEditing && <GamesManager page={page} />}
        {w.type === 'dms' && !isEditing && <DMs initialPeer={w.dmPeer} />}
        {w.type === 'userpage' && !isEditing && <UserPage username={w.username || ''} />}
        {w.type === 'browser' && !isEditing && <UserBrowser page={page} initialView={w.browserView} />}
        {w.type === 'mypage' && !isEditing && <MyPageRouter />}
        {w.type === 'mycomputer' && !isEditing && <MyComputer page={page} />}
        {w.type === 'settings' && !isEditing && <MobileSettings onRequestLogin={() => setShowLogin(true)} />}
        {w.type === 'ranksadmin' && !isEditing && <RanksAdmin />}
        {w.type === 'sitesettings' && !isEditing && <SiteSettingsDialog />}
        {w.type === 'featurearchive' && !isEditing && <FeatureArchivePanel />}
        {w.type === 'themelab' && !isEditing && <ThemeLab />}
        {w.type === 'iplookup' && !isEditing && <IpLookup username={w.username || ''} />}
        {w.type === 'news' && !isEditing && <News />}
        {w.type === 'planner' && !isEditing && <Planner />}
        {w.type === 'sitebackup' && !isEditing && <SiteBackup />}
        {w.type === 'userlist' && !isEditing && <UserList page={page} />}
        {w.type === 'diagnostics' && !isEditing && <DiagnosticsPanel />}
        {w.type === 'accountadmin' && !isEditing && <AccountAdmin />}
        {showLogin && <LoginDialog onClose={() => setShowLogin(false)} />}

        {!isMax && !mobile && (
          <div className="absolute bottom-0 right-0 w-4 h-4 cursor-se-resize flex items-end justify-end p-0.5 opacity-50 group-hover:opacity-100"
            onPointerDown={handleResize} style={{ touchAction: 'none' }}>
            <svg width="10" height="10" viewBox="0 0 10 10">
              <path d="M 10 0 L 10 10 L 0 10 Z" fill="transparent" />
              <path d="M 8 2 L 10 0 M 6 4 L 10 0 M 4 6 L 10 0 M 2 8 L 10 0 M 0 10 L 10 0" stroke={legacy ? "black" : "currentColor"} strokeWidth="1" />
            </svg>
          </div>
        )}
      </div>
    </div>
  );
}

function MyPageRouter() {
  const u = useAuth(s => s.user);
  if (!u) return <div className="p-2 text-xs">Log in to customize your page.</div>;
  return <UserPage username={u.username} />;
}
