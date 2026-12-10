import { useCallback, useEffect, useRef, useState } from "react";
import { fetchPixelBoard, placePixel, type PixelBoardPixel } from "../lib/api";
import { useAuth } from "../lib/auth-store";
import { PixelPlaceChat } from "./PixelPlaceChat";

type PixelMap = Map<string, PixelBoardPixel>;

export function PixelPlace({ onRequestLogin }: { onRequestLogin?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pixelMapRef = useRef<PixelMap>(new Map());
  const cursorRef = useRef<number | undefined>(undefined);
  const pollBusyRef = useRef(false);
  const [pixels, setPixels] = useState<PixelMap>(new Map());
  const [size, setSize] = useState(128);
  const [palette, setPalette] = useState<string[]>([]);
  const [selectedColor, setSelectedColor] = useState("#222222");
  const [selectedCell, setSelectedCell] = useState<{ x: number; y: number } | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [zoom, setZoom] = useState(4);
  const [connection, setConnection] = useState<"loading" | "live" | "error">("loading");
  const [message, setMessage] = useState("");
  const [placing, setPlacing] = useState(false);
  const [adminCooldownBypass, setAdminCooldownBypass] = useState(false);
  const user = useAuth((state) => state.user);

  useEffect(() => {
    if (!user?.isAdmin) {
      setAdminCooldownBypass(false);
      return;
    }
    try {
      setAdminCooldownBypass(localStorage.getItem(`pixel-place-admin-bypass:${user.username}`) === "true");
    } catch {
      setAdminCooldownBypass(false);
    }
  }, [user?.isAdmin, user?.username]);

  const applyPixels = useCallback((incoming: PixelBoardPixel[], full: boolean) => {
    const next = full ? new Map<string, PixelBoardPixel>() : new Map(pixelMapRef.current);
    for (const pixel of incoming) next.set(`${pixel.x},${pixel.y}`, pixel);
    pixelMapRef.current = next;
    setPixels(next);
  }, []);

  const refreshBoard = useCallback(async () => {
    if (pollBusyRef.current) return;
    pollBusyRef.current = true;
    try {
      const snapshot = await fetchPixelBoard(cursorRef.current);
      setSize(snapshot.size);
      setPalette(snapshot.palette);
      setCooldownUntil(snapshot.cooldownUntil);
      applyPixels(snapshot.pixels, cursorRef.current === undefined);
      cursorRef.current = Math.max(cursorRef.current ?? 0, snapshot.serverTime);
      setConnection("live");
    } catch (error) {
      setConnection("error");
      if (cursorRef.current === undefined) setMessage(error instanceof Error ? error.message : "Could not load the shared canvas.");
    } finally {
      pollBusyRef.current = false;
    }
  }, [applyPixels]);

  useEffect(() => {
    cursorRef.current = undefined;
    pixelMapRef.current = new Map();
    setPixels(new Map());
    setConnection("loading");
    void refreshBoard();
    const poll = window.setInterval(() => void refreshBoard(), 2500);
    return () => window.clearInterval(poll);
  }, [refreshBoard, user?.username]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.imageSmoothingEnabled = false;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, size, size);
    for (const pixel of pixels.values()) {
      context.fillStyle = pixel.color;
      context.fillRect(pixel.x, pixel.y, 1, 1);
    }
    if (selectedCell) {
      context.strokeStyle = "#111111";
      context.lineWidth = 0.2;
      context.strokeRect(selectedCell.x + 0.1, selectedCell.y + 0.1, 0.8, 0.8);
    }
  }, [pixels, selectedCell, size]);

  function chooseCell(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * size);
    const y = Math.floor(((event.clientY - rect.top) / rect.height) * size);
    if (x >= 0 && y >= 0 && x < size && y < size) setSelectedCell({ x, y });
  }

  async function submitPixel() {
    if (!user) {
      onRequestLogin?.();
      return;
    }
    const bypassCooldown = user.isAdmin && adminCooldownBypass;
    if (!selectedCell || (!bypassCooldown && cooldownUntil && cooldownUntil > Date.now()) || placing) return;
    setPlacing(true);
    setMessage("Placing pixel…");
    try {
      const result = await placePixel(selectedCell.x, selectedCell.y, selectedColor, bypassCooldown);
      applyPixels([result.pixel], false);
      setCooldownUntil(result.cooldownUntil);
      setSelectedCell(null);
      setMessage(`Pixel placed by ${user.username}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Pixel placement failed.");
      void refreshBoard();
    } finally {
      setPlacing(false);
    }
  }

  function toggleAdminCooldownBypass(enabled: boolean) {
    setAdminCooldownBypass(enabled);
    if (!user?.isAdmin) return;
    try {
      localStorage.setItem(`pixel-place-admin-bypass:${user.username}`, String(enabled));
    } catch {
      // The toggle remains active for this session if browser storage is unavailable.
    }
  }

  const bypassCooldown = user?.isAdmin === true && adminCooldownBypass;
  const remaining = bypassCooldown ? 0 : Math.max(0, (cooldownUntil ?? 0) - now);
  return (
    <section className="flex h-full min-h-0 flex-col gap-2 text-sm" data-testid="pixel-place-app">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-gray-400 pb-2">
        <div>
          <strong className="text-base">Pixel Place</strong>
          <span className="ml-2 text-xs text-gray-600">Shared {size} × {size} canvas · one pixel every 10 seconds</span>
        </div>
        <div className="flex items-center gap-2 text-xs" data-testid="status-pixel-board">
          <span className={`inline-block h-2 w-2 rounded-full ${connection === "live" ? "bg-green-600" : connection === "error" ? "bg-red-600" : "bg-yellow-500"}`} />
          {connection === "live" ? "Live updates" : connection === "error" ? "Connection issue" : "Loading board"}
        </div>
        {user?.isAdmin && (
          <label className="flex cursor-pointer items-center gap-1 text-xs" title="Admin-only: place pixels without the 10-second cooldown">
            <input
              type="checkbox"
              aria-label="Admin cooldown bypass"
              data-testid="toggle-pixel-admin-cooldown"
              checked={adminCooldownBypass}
              onChange={(event) => toggleAdminCooldownBypass(event.target.checked)}
            />
            No cooldown
          </label>
        )}
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-2 sm:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <span className="font-semibold">Color:</span>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Pixel colors">
              {palette.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`Select ${color}`}
                  aria-pressed={selectedColor === color}
                  data-testid={`button-pixel-color-${color.slice(1)}`}
                  className={`h-6 w-6 border ${selectedColor === color ? "border-black ring-2 ring-blue-500" : "border-gray-500"}`}
                  style={{ backgroundColor: color }}
                  onClick={() => setSelectedColor(color)}
                />
              ))}
            </div>
            <label className="ml-auto flex items-center gap-1 text-xs">
              Zoom
              <select aria-label="Canvas zoom" data-testid="select-pixel-zoom" className="win98-inset bg-white px-1 py-0.5" value={zoom} onChange={(event) => setZoom(Number(event.target.value))}>
                {[3, 4, 5, 6, 8].map((value) => <option key={value} value={value}>{value}×</option>)}
              </select>
            </label>
          </div>

          <div className="min-h-0 flex-1 overflow-auto border-2 border-gray-500 bg-gray-300 p-2 shadow-[inset_1px_1px_#222,inset_-1px_-1px_#fff]">
            <canvas
              ref={canvasRef}
              width={size}
              height={size}
              role="button"
              tabIndex={0}
              aria-label={`Shared pixel canvas. Click to select a pixel. ${selectedCell ? `Selected ${selectedCell.x + 1}, ${selectedCell.y + 1}.` : ""}`}
              data-testid="canvas-pixel-board"
              className="block cursor-crosshair border border-gray-700 bg-white"
              style={{ width: size * zoom, height: size * zoom, imageRendering: "pixelated", touchAction: "none" }}
              onPointerDown={(event) => { event.preventDefault(); chooseCell(event); }}
            />
          </div>

          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-gray-400 pt-2">
            <div className="min-w-0" aria-live="polite" data-testid="status-pixel-place">
              {message || (selectedCell
                ? `Selected pixel ${selectedCell.x + 1}, ${selectedCell.y + 1}.`
                : "Select a pixel on the canvas to place it.")}
              {remaining > 0 && <span className="ml-2 font-semibold">Next pixel in {(remaining / 1000).toFixed(1)}s</span>}
              {!user && <span className="ml-2 text-gray-600">Sign in to place pixels.</span>}
            </div>
            <button
              type="button"
              className="win98-button shrink-0 px-3 py-1"
              data-testid="button-place-pixel"
              disabled={!selectedCell || placing || remaining > 0}
              onClick={() => void submitPixel()}
            >
              {placing ? "Placing…" : !user ? "Sign in to place" : "Place pixel"}
            </button>
          </footer>
        </div>
        <div className="min-h-0 min-w-0 sm:w-60 sm:shrink-0">
          <PixelPlaceChat onRequestLogin={onRequestLogin} />
        </div>
      </div>
    </section>
  );
}
