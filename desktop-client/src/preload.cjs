const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mrGraphar", {
  platform: process.platform,
  getState: () => ipcRenderer.invoke("monitor:get-state"),
  login: (credentials) => ipcRenderer.invoke("monitor:login", credentials),
  logout: () => ipcRenderer.invoke("monitor:logout"),
  captureNow: () => ipcRenderer.invoke("monitor:capture-now"),
  openWeb: () => ipcRenderer.invoke("monitor:open-web"),
  reloadWeb: () => ipcRenderer.invoke("monitor:reload-web"),
  openPermission: () => ipcRenderer.invoke("monitor:open-permission"),
  openInputPermission: () => ipcRenderer.invoke("monitor:open-input-permission"),
  onState: (callback) => ipcRenderer.on("monitor:state", (_event, state) => callback(state)),
});
