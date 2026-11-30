const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("maxnetSetup", {
  connect: (url) => ipcRenderer.invoke("maxnet:configure", url),
});
