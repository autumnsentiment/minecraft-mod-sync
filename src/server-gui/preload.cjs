const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("serverGui", {
  selectModsDir: () => ipcRenderer.invoke("server-gui:select-mods-dir"),
  loadConfig: () => ipcRenderer.invoke("server-gui:load-config"),
  saveConfig: config => ipcRenderer.invoke("server-gui:save-config", config),
  start: config => ipcRenderer.invoke("server-gui:start", config),
  stop: () => ipcRenderer.invoke("server-gui:stop"),
  scanMods: (modsDir, options) => ipcRenderer.invoke("server-gui:scan-mods", modsDir, options),
  status: () => ipcRenderer.invoke("server-gui:status"),
  generateToken: () => ipcRenderer.invoke("server-gui:generate-token"),
  onLog: callback => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("server-gui:log", listener);
    return () => ipcRenderer.removeListener("server-gui:log", listener);
  },
  onStatus: callback => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("server-gui:status", listener);
    return () => ipcRenderer.removeListener("server-gui:status", listener);
  }
});
