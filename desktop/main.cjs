const { app, BrowserWindow, Menu, Notification, desktopCapturer, dialog, net, shell, systemPreferences } = require("electron");
const path = require("node:path");
const { COMPANION_URL, isCompanionOrigin, isCompanionUrl, checkCompanion, connectionFailureReason } = require("./connection.cjs");
const { autoUpdater } = require("electron-updater");
const { createUpdateService } = require("./updates.cjs");

let win;
let updateService;
const serverUrl = COMPANION_URL;
const isAppUrl = isCompanionUrl;
let connecting = false;

async function connectCompanion() {
  if (connecting) return;
  connecting = true;
  try {
    for (;;) {
      try {
        // Use Chromium's network stack, like BrowserWindow, including system
        // proxy configuration. Node's global fetch uses a separate stack.
        await checkCompanion(net.fetch.bind(net));
        openCompanion();
        return;
      } catch (error) {
        const { response } = await dialog.showMessageBox({
          type: "error", title: "Can't reach MaxNet",
          message: "MaxNet's companion service could not be reached.",
          detail: `${connectionFailureReason(error)}\n\nCheck your internet connection or ask the website owner to check the companion service. No server address is required.`,
          buttons: ["Retry", "Quit"], defaultId: 0, cancelId: 1,
        });
        if (response === 1) { app.quit(); return; }
      }
    }
  } finally { connecting = false; }
}

function openCompanion() {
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
  win.webContents.on("did-fail-load", (_event, code, description, _url, mainFrame) => {
    if (!mainFrame || code === -3) return;
    void dialog.showMessageBox(win, {
      type: "error", title: "Can't reach the companion",
      message: "MaxNet's companion service could not be reached.",
      detail: `Page load error: ${description} (${code}).\n\nCheck your connection or ask the website owner to check the self-hosted companion service.`,
      buttons: ["Retry", "Quit"],
    }).then(({ response }) => response === 0 ? connectCompanion() : app.quit());
  });
  const ses = win.webContents.session;
  ses.setPermissionCheckHandler((contents, permission, requestingOrigin, details) => {
    if (!contents || !isAppUrl(contents.getURL()) || !isCompanionOrigin(requestingOrigin)) return false;
    return permission === "media" && details.mediaType === "audio";
  });
  ses.setPermissionRequestHandler(async (contents, permission, callback, details) => {
    const types = details.mediaTypes || [];
    if (!isAppUrl(contents.getURL()) || permission !== "media" || types.includes("video") || !types.includes("audio") || !isCompanionOrigin(details.requestingUrl || contents.getURL())) {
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
    if (!isCompanionOrigin(request.securityOrigin) || !isAppUrl(request.frame?.url) || !request.userGesture || !request.videoRequested || request.audioRequested || !win || win.isDestroyed()) {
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

function notifyUpdate(event) {
  if (event.type === "manual-update-available") {
    const options = {
      type: "info",
      title: "MaxNet update available",
      message: `MaxNet ${event.version} is available.`,
      detail: "macOS automatic installation is not available until the app is signed. Download the new disk image and replace the installed app.",
      buttons: ["Open download", "Later"],
      defaultId: 0,
      cancelId: 1,
    };
    const result = win && !win.isDestroyed()
      ? dialog.showMessageBox(win, options)
      : dialog.showMessageBox(options);
    void result.then(({ response }) => {
      if (response === 0) void shell.openExternal(event.url);
    });
    return;
  }

  if (event.type === "up-to-date" || event.type === "manual-check-failed") {
    const options = {
      type: event.type === "up-to-date" ? "info" : "warning",
      title: event.type === "up-to-date" ? "MaxNet is up to date" : "Update check failed",
      message: event.type === "up-to-date"
        ? `You're running MaxNet ${event.version}.`
        : "MaxNet could not check for updates.",
      detail: event.message,
      buttons: ["OK"],
    };
    if (!options.detail) delete options.detail;
    const result = win && !win.isDestroyed()
      ? dialog.showMessageBox(win, options)
      : dialog.showMessageBox(options);
    void result;
    return;
  }

  if (event.type === "update-downloaded") {
    try {
      const notification = new Notification({
        title: "MaxNet update ready",
        body: `Version ${event.version} will install when you quit. Click to restart and install now.`,
      });
      notification.on("click", () => autoUpdater.quitAndInstall());
      notification.show();
    } catch (error) {
      console.warn("Could not show MaxNet update notification:", error);
    }
  }
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    const menu = Menu.buildFromTemplate([
      { label: "MaxNet", submenu: [
        { label: "Reconnect to MaxNet", click: async () => {
          const result = await dialog.showMessageBox(win, { type: "question", message: "Reconnect to MaxNet?", detail: "This disconnects any active voice call. Your messages and room memberships are not deleted.", buttons: ["Cancel", "Reconnect"], defaultId: 0, cancelId: 0 });
          if (result.response === 1) void connectCompanion();
        } },
        { label: "Check for Updates…", click: () => void updateService?.checkNow(true) },
        { type: "separator" }, { role: "quit" },
      ] },
      { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" },
    ]);
    Menu.setApplicationMenu(menu);
    updateService = createUpdateService({
      platform: process.platform,
      isPackaged: app.isPackaged,
      currentVersion: app.getVersion(),
      autoUpdater,
      fetcher: net.fetch.bind(net),
      notify: notifyUpdate,
    });
    void connectCompanion();
    app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) void connectCompanion(); });
  });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
}
