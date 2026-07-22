const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mrGraphar", {
  getState: () => ipcRenderer.invoke("monitor:get-state"),
  login: (credentials) => ipcRenderer.invoke("monitor:login", credentials),
  logout: () => ipcRenderer.invoke("monitor:logout"),
  toggle: (enabled) => ipcRenderer.invoke("monitor:toggle", enabled),
  captureNow: () => ipcRenderer.invoke("monitor:capture-now"),
  openWeb: () => ipcRenderer.invoke("monitor:open-web"),
  reloadWeb: () => ipcRenderer.invoke("monitor:reload-web"),
  openPermission: () => ipcRenderer.invoke("monitor:open-permission"),
  onState: (callback) => ipcRenderer.on("monitor:state", (_event, state) => callback(state)),
});
