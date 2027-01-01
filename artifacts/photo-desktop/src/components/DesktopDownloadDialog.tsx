import { useEffect, useState } from "react";

type ReleaseAsset = {
  name: string;
  size: number;
  browser_download_url: string;
};

type DesktopRelease = {
  draft: boolean;
  tag_name: string;
  html_url: string;
  assets: ReleaseAsset[];
};

type AndroidApp = { version: string; size: number };

type Props = { onClose: () => void };
type Platform = "windows" | "macos" | "linux";

const platforms: { id: Platform; label: string; detail: string }[] = [
  { id: "windows", label: "Windows", detail: "Installer (.exe)" },
  { id: "macos", label: "macOS", detail: "Disk image (.dmg) or archive (.zip)" },
  { id: "linux", label: "Linux", detail: "AppImage" },
];

function isMaxNetAsset(asset: ReleaseAsset): boolean {
  return asset.name.startsWith("MaxNet-") && isOnGitHub(asset);
}

function isOnGitHub(asset: ReleaseAsset): boolean {
  try {
    const url = new URL(asset.browser_download_url);
    return url.protocol === "https:" && url.hostname === "github.com" && url.pathname.includes("/releases/download/");
  } catch {
    return false;
  }
}

function matchesPlatform(asset: ReleaseAsset, platform: Platform): boolean {
  const name = asset.name.toLowerCase();
  if (platform === "windows") return name.endsWith(".exe");
  if (platform === "macos") return name.endsWith(".dmg") || name.endsWith(".zip");
  return name.endsWith(".appimage");
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  return Math.ceil(bytes / 1024) + " KB";
}

export function DesktopDownloadDialog({ onClose }: Props) {
  const [release, setRelease] = useState<DesktopRelease | null>(null);
  const [oldMac, setOldMac] = useState<ReleaseAsset | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "empty" | "error">("loading");

  const [android, setAndroid] = useState<AndroidApp | null | "loading">("loading");

  useEffect(() => {
    let active = true;
    fetch("/api/android").then((answer) => answer.json()).then((found) => { if (active) setAndroid(found.app ?? null); }, () => { if (active) setAndroid(null); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const loadRelease = async () => {
      try {
        const response = await fetch("https://api.github.com/repos/Max8abug/MaxNet/releases?per_page=100", {
          headers: { Accept: "application/vnd.github+json" },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Could not load releases.");
        const releases: DesktopRelease[] = await response.json();
        const latestDesktopRelease = releases.find((candidate) =>
          candidate && !candidate.draft && Array.isArray(candidate.assets) && candidate.assets.some(isMaxNetAsset),
        );
        if (!active) return;
        // Published by legacy-mac-release.yml, apart from the other computers' app.
        setOldMac(releases.find((candidate) => candidate?.tag_name === "mac-legacy")?.assets?.find((asset) => asset.name === "SnowLeopard-MaxNet.zip" && isOnGitHub(asset)) ?? null);
        if (!latestDesktopRelease) {
          setRelease(null);
          setStatus("empty");
          return;
        }
        setRelease({
          ...latestDesktopRelease,
          assets: latestDesktopRelease.assets.filter(isMaxNetAsset),
        });
        setStatus("ready");
      } catch (error) {
        if (!active || (error instanceof DOMException && error.name === "AbortError")) return;
        setStatus("error");
      }
    };
    void loadRelease();
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/30 p-4"
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="win98-window bg-[#c0c0c0] w-[440px] max-w-full max-h-full flex flex-col" role="dialog" aria-modal="true" aria-labelledby="desktop-download-title">
        <div className="bg-[#000080] text-white px-2 py-1 flex items-center justify-between text-sm">
          <span id="desktop-download-title">Download MaxNet</span>
          <button type="button" className="win98-button px-1.5 leading-none" aria-label="Close downloads" onClick={onClose}>x</button>
        </div>
        <div className="p-3 flex flex-col gap-3 text-sm overflow-y-auto">
          <p className="m-0">Choose your phone or computer.</p>
          {status === "loading" && <p role="status" className="m-0">Checking for available installers…</p>}
          {status === "empty" && <p role="status" className="m-0">No desktop installers have been published yet.</p>}
          {status === "error" && (
            <p role="alert" className="m-0 text-red-700">
              Could not check for installers. Visit the <a className="underline" href="https://github.com/Max8abug/MaxNet/releases" target="_blank" rel="noreferrer">MaxNet releases page</a> to try again.
            </p>
          )}
          {release && <div className="win98-inset bg-[#fffdf7] px-2 py-1 text-xs">Latest desktop release: <strong>{release.tag_name}</strong></div>}
          <div className="flex flex-col gap-2">
            <section className="win98-inset bg-[#fffdf7] p-2 flex flex-col gap-1.5" aria-label="Android downloads">
              <div className="flex items-baseline justify-between gap-2">
                <strong>Android</strong>
                <span className="text-xs opacity-70">Phone app (.apk), Android 8 or newer</span>
              </div>
              {android === "loading" ? <span role="status" className="text-xs opacity-60">Checking…</span>
                : android ? <>
                  <a className="win98-button px-2 py-1 text-xs flex items-center justify-between gap-3" href="/api/android/MaxNet.apk" aria-label={"Download MaxNet " + android.version + " for Android"}>
                    <span>MaxNet {android.version}</span>
                    <span className="shrink-0 opacity-70">{formatSize(android.size)}</span>
                  </a>
                  <span className="text-xs opacity-70">Open this on your phone. Allow installing apps from your browser when it asks.</span>
                </> : <span className="text-xs opacity-60">The phone app isn't ready yet. Try again in a few minutes.</span>}
            </section>
            <section className="win98-inset bg-[#fffdf7] p-2 flex flex-col gap-1.5" aria-label="iPhone and iPad">
              <div className="flex items-baseline justify-between gap-2">
                <strong>iPhone and iPad</strong>
                <span className="text-xs opacity-70">iOS 16.4 or newer for notifications</span>
              </div>
              <span className="text-xs">Nothing to download. Open <a className="underline break-all" href="/companion/">{window.location.host}/companion/</a> in Safari on it, tap Share, then "Add to Home Screen".</span>
            </section>
            {platforms.map((platform) => {
              const assets = release?.assets.filter((asset) => matchesPlatform(asset, platform.id)) ?? [];
              return (
                <section key={platform.id} className="win98-inset bg-[#fffdf7] p-2 flex flex-col gap-1.5" aria-label={platform.label + " downloads"}>
                  <div className="flex items-baseline justify-between gap-2">
                    <strong>{platform.label}</strong>
                    <span className="text-xs opacity-70">{platform.detail}</span>
                  </div>
                  {assets.length > 0 ? assets.map((asset) => (
                    <a
                      key={asset.name}
                      className="win98-button px-2 py-1 text-xs flex items-center justify-between gap-3"
                      href={asset.browser_download_url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={"Download " + asset.name}
                    >
                      <span className="break-all">{asset.name}</span>
                      {asset.size > 0 && <span className="shrink-0 opacity-70">{formatSize(asset.size)}</span>}
                    </a>
                  )) : <span className="text-xs opacity-60">No installer available in this release.</span>}
                </section>
              );
            })}
            {oldMac && <section className="win98-inset bg-[#fffdf7] p-2 flex flex-col gap-1.5" aria-label="Old Mac downloads">
              <div className="flex items-baseline justify-between gap-2">
                <strong>Old Macs</strong>
                <span className="text-xs opacity-70">Mac OS X 10.6 or newer, 64-bit Intel</span>
              </div>
              <a className="win98-button px-2 py-1 text-xs flex items-center justify-between gap-3" href={oldMac.browser_download_url} aria-label="Download MaxNet for old Macs">
                <span>MaxNet for old Macs (.zip)</span>
                <span className="shrink-0 opacity-70">{formatSize(oldMac.size)}</span>
              </a>
              <span className="text-xs opacity-70">An old Mac's own browser can't open this site, so download it here and copy it over with a USB stick.</span>
            </section>}
          </div>
          {release && <a className="text-xs underline self-start" href={release.html_url} target="_blank" rel="noreferrer">Release notes</a>}
          <p className="m-0 text-xs opacity-70">The computer installers are unsigned. Your operating system may show a security warning.</p>
        </div>
      </div>
    </div>
  );
}
