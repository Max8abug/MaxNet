const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { COMPANION_URL } = require("./connection.cjs");

async function runLauncher(fail = false) {
  const calls = { fetch: [], loaded: [], dialogs: [], quit: 0 };
  const noop = () => {};
  const app = {
    requestSingleInstanceLock: () => true,
    isPackaged: false, getVersion: () => "0.1.1",
    on: noop, quit: () => { calls.quit++; },
    whenReady: () => Promise.resolve(),
  };
  class BrowserWindow {
    static getAllWindows() { return []; }
    constructor() {
      this.webContents = {
        setWindowOpenHandler: noop, on: noop,
        session: {
          setPermissionCheckHandler: noop, setPermissionRequestHandler: noop,
          setDisplayMediaRequestHandler: noop, webRequest: { onHeadersReceived: noop },
        },
      };
    }
    loadURL(url) { calls.loaded.push(url); return Promise.resolve(); }
    destroy() {}
  }
  const net = {
    async fetch(url, options) {
      assert.equal(this, net, "the injected Electron fetch must retain its receiver");
      calls.fetch.push({ url: String(url), options });
      if (fail) throw new Error("net::ERR_PROXY_CONNECTION_FAILED");
      return new Response('{"status":"ok"}', { headers: { "x-maxnet-service": "companion" } });
    },
  };
  const electron = {
    app, BrowserWindow, Notification: class {}, net,
    Menu: { buildFromTemplate: noop, setApplicationMenu: noop },
    desktopCapturer: {}, shell: {}, systemPreferences: {},
    dialog: { async showMessageBox(options) { calls.dialogs.push(options); return { response: 1 }; } },
  };
  const autoUpdater = { on: noop, checkForUpdates: async () => null };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "main.cjs"), "utf8"), {
    require: name => name === "electron" ? electron : name === "electron-updater" ? { autoUpdater } : require(name),
    __dirname, process: { platform: process.platform },
  });
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  return calls;
}

test("the real launcher injects Electron networking and opens the companion automatically", async () => {
  const calls = await runLauncher();
  assert.equal(calls.fetch.length, 1);
  assert.equal(calls.fetch[0].url, `${COMPANION_URL}api/healthz`);
  assert.equal(calls.fetch[0].options.cache, "no-store");
  assert.deepEqual(calls.loaded, [COMPANION_URL]);
  assert.equal(calls.dialogs.length, 0);
});

test("a native network failure is visible rather than hidden by the generic popup", async () => {
  const calls = await runLauncher(true);
  assert.equal(calls.loaded.length, 0);
  assert.match(calls.dialogs[0].detail, /ERR_PROXY_CONNECTION_FAILED/);
  assert.equal(calls.quit, 1);
});
