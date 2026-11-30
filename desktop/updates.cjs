const RELEASES_API = "https://api.github.com/repos/Max8abug/MaxNet/releases/latest";
const RELEASES_PAGE = "https://github.com/Max8abug/MaxNet/releases/latest";
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

function versionParts(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(String(value || ""));
  return match ? match.slice(1, 4).map(Number) : null;
}

function isNewerVersion(candidate, current) {
  const next = versionParts(candidate);
  const installed = versionParts(current);
  if (!next || !installed) return false;
  for (let index = 0; index < 3; index++) {
    if (next[index] !== installed[index]) return next[index] > installed[index];
  }
  return false;
}

async function fetchLatestRelease(fetcher) {
  const response = await fetcher(RELEASES_API, {
    headers: { Accept: "application/vnd.github+json" },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`GitHub releases returned HTTP ${response.status}.`);
  const release = await response.json();
  if (!release || release.draft || release.prerelease ||
      typeof release.tag_name !== "string" || !versionParts(release.tag_name)) {
    throw new Error("GitHub returned an invalid latest-release response.");
  }
  return { version: release.tag_name.replace(/^v/, ""), url: RELEASES_PAGE };
}

function createUpdateService({
  platform = process.platform,
  isPackaged,
  currentVersion,
  autoUpdater,
  fetcher = fetch,
  notify = () => {},
  logger = console,
  schedule = setInterval,
  unschedule = clearInterval,
} = {}) {
  if (!isPackaged) return { checkNow: async () => ({ status: "disabled" }), stop() {} };

  let checking = null;
  let timer = null;
  let notifiedVersion = null;

  async function checkNow(manual = false) {
    if (checking) return checking;
    checking = (async () => {
      try {
        if (platform === "darwin") {
          const release = await fetchLatestRelease(fetcher);
          if (isNewerVersion(release.version, currentVersion)) {
            if (notifiedVersion !== release.version) {
              notifiedVersion = release.version;
              notify({ type: "manual-update-available", ...release });
            }
            return { status: "available", ...release };
          }
          if (manual) notify({ type: "up-to-date", version: currentVersion });
          return { status: "current", version: currentVersion };
        }

        if (platform !== "win32" && platform !== "linux") {
          return { status: "unsupported" };
        }
        const result = await autoUpdater.checkForUpdates();
        if (manual && result && result.isUpdateAvailable === false) {
          notify({ type: "up-to-date", version: currentVersion });
        }
        return { status: result?.isUpdateAvailable ? "available" : "current", result };
      } catch (error) {
        logger.warn?.("MaxNet update check failed:", error);
        if (manual) {
          notify({
            type: "manual-check-failed",
            message: error instanceof Error ? error.message : "The update check failed.",
          });
        }
        return { status: "error" };
      } finally {
        checking = null;
      }
    })();
    return checking;
  }

  if (platform === "win32" || platform === "linux") {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowDowngrade = false;
    autoUpdater.allowPrerelease = false;
    autoUpdater.on("update-downloaded", (info) => {
      notify({ type: "update-downloaded", version: info?.version || "" });
    });
    autoUpdater.on("error", (error) => {
      logger.warn?.("MaxNet automatic update failed:", error);
    });
  }

  void checkNow(false);
  timer = schedule(() => void checkNow(false), CHECK_INTERVAL_MS);
  timer?.unref?.();

  return {
    checkNow,
    stop() {
      if (timer !== null) unschedule(timer);
      timer = null;
    },
  };
}

module.exports = {
  RELEASES_API,
  RELEASES_PAGE,
  CHECK_INTERVAL_MS,
  versionParts,
  isNewerVersion,
  fetchLatestRelease,
  createUpdateService,
};
