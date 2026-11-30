const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const {
  CHECK_INTERVAL_MS,
  RELEASES_API,
  RELEASES_PAGE,
  createUpdateService,
  fetchLatestRelease,
  isNewerVersion,
} = require("./updates.cjs");

function updaterWith(result = { isUpdateAvailable: false }) {
  const updater = new EventEmitter();
  updater.result = result;
  updater.calls = 0;
  updater.checkForUpdates = async () => {
    updater.calls++;
    return updater.result;
  };
  return updater;
}

function timerHarness() {
  const timers = [];
  return {
    timers,
    schedule(callback, delay) {
      const timer = { callback, delay, stopped: false, unref() { this.unrefed = true; } };
      timers.push(timer);
      return timer;
    },
    unschedule(timer) { timer.stopped = true; },
  };
}

test("version comparison handles tags, patch levels and malformed versions", () => {
  assert.equal(isNewerVersion("v0.1.2", "0.1.1"), true);
  assert.equal(isNewerVersion("0.2.0", "0.1.9"), true);
  assert.equal(isNewerVersion("0.1.1", "0.1.1"), false);
  assert.equal(isNewerVersion("0.1.0", "0.1.1"), false);
  assert.equal(isNewerVersion("latest", "0.1.1"), false);
});

test("Windows and Linux check at startup and periodically, download automatically, and install on quit", async () => {
  for (const platform of ["win32", "linux"]) {
    const updater = updaterWith({ isUpdateAvailable: false });
    const timers = timerHarness();
    const notices = [];
    const service = createUpdateService({
      platform, isPackaged: true, currentVersion: "0.1.1",
      autoUpdater: updater, notify: event => notices.push(event),
      schedule: timers.schedule, unschedule: timers.unschedule,
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(updater.calls, 1);
    assert.equal(updater.autoDownload, true);
    assert.equal(updater.autoInstallOnAppQuit, true);
    assert.equal(updater.allowDowngrade, false);
    assert.equal(updater.allowPrerelease, false);
    assert.equal(timers.timers[0].delay, CHECK_INTERVAL_MS);
    assert.equal(timers.timers[0].unrefed, true);
    await service.checkNow(true);
    assert.equal(notices.at(-1).type, "up-to-date");
    updater.emit("update-downloaded", { version: "0.1.2" });
    assert.deepEqual(notices.at(-1), { type: "update-downloaded", version: "0.1.2" });
    service.stop();
    assert.equal(timers.timers[0].stopped, true);
  }
});

test("macOS detects newer stable releases and offers the official release page", async () => {
  const timers = timerHarness();
  const notices = [];
  const requests = [];
  const service = createUpdateService({
    platform: "darwin", isPackaged: true, currentVersion: "0.1.1",
    notify: event => notices.push(event),
    fetcher: async (url, options) => {
      requests.push({ url: String(url), options });
      return new Response(JSON.stringify({
        tag_name: "v0.1.2", draft: false, prerelease: false,
        html_url: "https://attacker.example/fake-release",
      }), { headers: { "content-type": "application/json" } });
    },
    schedule: timers.schedule, unschedule: timers.unschedule,
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests[0].url, RELEASES_API);
  assert.equal(requests[0].options.redirect, "error");
  assert.deepEqual(notices[0], {
    type: "manual-update-available", version: "0.1.2", url: RELEASES_PAGE,
  });
  assert.equal(timers.timers[0].delay, CHECK_INTERVAL_MS);
  service.stop();
});

test("macOS ignores old, prerelease, and malformed release records", async () => {
  for (const body of [
    { tag_name: "v0.1.1", draft: false, prerelease: false },
    { tag_name: "v9.0.0-beta.1", draft: false, prerelease: true },
    { tag_name: "latest", draft: false, prerelease: false },
  ]) {
    const notices = [];
    const service = createUpdateService({
      platform: "darwin", isPackaged: true, currentVersion: "0.1.1",
      notify: event => notices.push(event),
      logger: { warn() {} },
      fetcher: async () => new Response(JSON.stringify(body)),
      schedule: () => null,
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(notices.length, 0);
    service.stop();
  }
});

test("manual checks report update lookup failures; automatic checks stay non-blocking", async () => {
  const notices = [];
  const logs = [];
  const service = createUpdateService({
    platform: "darwin", isPackaged: true, currentVersion: "0.1.1",
    notify: event => notices.push(event),
    fetcher: async () => new Response("", { status: 503 }),
    logger: { warn: (...args) => logs.push(args) },
    schedule: () => null,
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(logs.length, 1);
  assert.equal(notices.length, 0);
  await service.checkNow(true);
  assert.equal(notices[0].type, "manual-check-failed");
  service.stop();
});

test("unpackaged builds do not contact the update service", async () => {
  const updater = updaterWith();
  const service = createUpdateService({ platform: "win32", isPackaged: false, autoUpdater: updater });
  assert.deepEqual(await service.checkNow(true), { status: "disabled" });
  assert.equal(updater.calls, 0);
  assert.equal(await fetchLatestRelease(async () => new Response(JSON.stringify({
    tag_name: "v1.2.3", draft: false, prerelease: false,
  }))).then(release => release.version), "1.2.3");
});
