const { app, BrowserWindow, Menu, desktopCapturer, dialog, ipcMain, shell, systemPreferences } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");

let win;
let serverUrl = "";
const setupPath = path.join(__dirname, "setup.html");
const setupUrl = pathToFileURL(setupPath).href;
const configPath = () => path.join(app.getPath("userData"), "companion.json");

function validateUrl(raw) {
  const u = new URL(String(raw).trim());
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) throw new Error("Use an HTTPS companion address.");
  if (u.username || u.password || u.search || u.hash) throw new Error("Use an address without credentials, query parameters, or a fragment.");
  if (u.hostname === "moonbat.ddns.net") throw new Error("Enter the companion service address, not the original MaxNet website. The companion connects to the website for you.");
  u.pathname = u.pathname.replace(/\/?$/, "/");
  return u.href;
}

function isAppUrl(url) {
  if (!serverUrl) return false;
  try { return new URL(url).origin === new URL(serverUrl).origin; } catch { return false; }
}

function showSetup() {
  serverUrl = "";
  const previous = win;
  win = new BrowserWindow({
    title: "Connect MaxNet", width: 630, height: 610, resizable: false,
    backgroundColor: "#f7f2e8", icon: path.join(__dirname, "icon.svg"),
    webPreferences: { preload: path.join(__dirname, "setup-preload.cjs"), nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  if (previous) previous.destroy();
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => { if (url !== setupUrl) event.preventDefault(); });
  void win.loadFile(setupPath);
}

function openCompanion(url) {
  serverUrl = validateUrl(url);
  const previous = win;
  win = new BrowserWindow({
    title: "MaxNet", width: 1480, height: 960, minWidth: 820, minHeight: 600,
    backgroundColor: "#f7f2e8", icon: path.join(__dirname, "icon.svg"),
    webPreferences: {
      partition: "persist:maxnet-companion",
      nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  if (previous) previous.destroy();
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) void shell.openExternal(target);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, target) => {
    if (!isAppUrl(target)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(target)) void shell.openExternal(target);
    }
  });
  win.webContents.on("will-redirect", (event, target) => { if (!isAppUrl(target)) event.preventDefault(); });
  win.webContents.on("did-fail-load", (_event, code, _description, _url, mainFrame) => {
    if (!mainFrame || code === -3) return;
    void dialog.showMessageBox(win, {
      type: "error", title: "Can't reach the companion",
      message: "MaxNet's companion service could not be reached.",
      detail: "Check your connection or choose a different companion address from the MaxNet menu.",
      buttons: ["Retry", "Change address"],
    }).then(({ response }) => response === 0 ? win.loadURL(serverUrl) : showSetup());
  });
  const ses = win.webContents.session;
  ses.setPermissionCheckHandler((contents, permission, requestingOrigin, details) => {
    if (!contents || !isAppUrl(contents.getURL()) || !isAppUrl(requestingOrigin)) return false;
    return permission === "media" && details.mediaType === "audio";
  });
  ses.setPermissionRequestHandler(async (contents, permission, callback, details) => {
    const types = details.mediaTypes || [];
    if (!isAppUrl(contents.getURL()) || permission !== "media" || types.includes("video") || !types.includes("audio") || !isAppUrl(details.requestingUrl || contents.getURL())) {
      callback(false); return;
    }
    const result = await dialog.showMessageBox(win, {
      type: "question", title: "Allow microphone?", message: "Allow MaxNet to use your microphone for voice chat?",
      detail: "Audio is sent to people in the voice channel. You can mute or disconnect at any time.",
      buttons: ["Allow microphone", "Not now"], defaultId: 1, cancelId: 1,
    });
    if (result.response !== 0) { callback(false); return; }
    if (process.platform === "darwin") { callback(await systemPreferences.askForMediaAccess("microphone")); return; }
    callback(true);
  });
  ses.setDisplayMediaRequestHandler(async (request, callback) => {
    if (!isAppUrl(request.securityOrigin) || !request.userGesture || !request.videoRequested || request.audioRequested || !win || win.isDestroyed()) {
      callback(null); return;
    }
    try {
      const sources = await desktopCapturer.getSources({ types: ["screen"] });
      if (!sources.length || !win || win.isDestroyed()) { callback(null); return; }
      const cancelId = sources.length;
      const result = await dialog.showMessageBox(win, {
        type: "question",
        title: "Choose a screen to share",
        message: "Choose which display to share",
        detail: "People in this voice channel can see everything shown on the selected display. Computer audio is not shared.",
        buttons: [...sources.map((source, index) => `${index + 1}. ${source.name}`), "Cancel"],
        defaultId: 0,
        cancelId,
      });
      if (result.response < sources.length) callback({ video: sources[result.response] });
      else callback(null);
    } catch {
      callback(null);
    }
  });
  ses.webRequest.onHeadersReceived((details, callback) => {
    if (details.resourceType !== "mainFrame" || !isAppUrl(details.url)) { callback({ responseHeaders: details.responseHeaders }); return; }
    callback({ responseHeaders: {
      ...details.responseHeaders,
      "Content-Security-Policy": [
        "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.youtube.com https://s.ytimg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' https: data: blob:; media-src 'self' https: blob:; connect-src 'self'; frame-src https://www.youtube.com https://www.youtube-nocookie.com; object-src 'none'; base-uri 'self'; form-action 'self'"
      ],
    } });
  });
  void win.loadURL(serverUrl);
}

ipcMain.handle("maxnet:configure", async (event, raw) => {
  if (event.senderFrame?.url !== setupUrl) throw new Error("Configuration is only available in the local setup window.");
  try {
    const url = validateUrl(raw);
    const response = await fetch(new URL("api/healthz", url), { signal: AbortSignal.timeout(12000), redirect: "error" });
    const body = await response.json();
    if (!response.ok || body.status !== "ok") throw new Error("This address is not serving the MaxNet companion API.");
    fs.writeFileSync(configPath(), JSON.stringify({ url }), { mode: 0o600 });
    // Let the setup IPC finish before replacing its renderer.
    setTimeout(() => openCompanion(url), 75);
    return { ok: true };
  } catch (error) { return { ok: false, error: error.message || "Could not connect." }; }
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    const menu = Menu.buildFromTemplate([
      { label: "MaxNet", submenu: [
        { label: "Change companion address…", click: async () => {
          const result = await dialog.showMessageBox(win, { type: "question", message: "Change companion address?", detail: "This disconnects any active voice call. Your messages and room memberships are not deleted.", buttons: ["Cancel", "Change address"], defaultId: 0, cancelId: 0 });
          if (result.response === 1) showSetup();
        } },
        { type: "separator" }, { role: "quit" },
      ] },
      { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" },
    ]);
    Menu.setApplicationMenu(menu);
    try { openCompanion(JSON.parse(fs.readFileSync(configPath(), "utf8")).url); } catch { showSetup(); }
    app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) { try { openCompanion(JSON.parse(fs.readFileSync(configPath(), "utf8")).url); } catch { showSetup(); } } });
  });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
}
