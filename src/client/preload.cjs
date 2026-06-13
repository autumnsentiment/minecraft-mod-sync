const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("modSync", {
  selectModsDir: () => ipcRenderer.invoke("select-mods-dir"),
  scanModsDir: (modsDir, options) => ipcRenderer.invoke("scan-mods-dir", modsDir, options),
  diffManifests: (localManifest, serverManifest) => ipcRenderer.invoke("diff-manifests", localManifest, serverManifest),
  diffManifestsReverse: (localManifest, serverManifest) => ipcRenderer.invoke("diff-manifests-reverse", localManifest, serverManifest),
  getDownloadItems: checkResults => ipcRenderer.invoke("download-items", checkResults),
  getDownloadItemsReverse: checkResults => ipcRenderer.invoke("download-items-reverse", checkResults),
  installModBuffer: (modsDir, serverItem, arrayBuffer) => ipcRenderer.invoke("install-mod-buffer", modsDir, serverItem, arrayBuffer),
  readLocalMod: (modsDir, item) => ipcRenderer.invoke("read-local-mod", modsDir, item),
  downloadRemoteMod: (serverItem, source, options) => ipcRenderer.invoke("download-remote-mod", serverItem, source, options),
  testScpConnection: (config, remoteModsDir) => ipcRenderer.invoke("scp:test-connection", config, remoteModsDir),
  downloadModsViaScp: (config, remoteModsDir, items, options) => ipcRenderer.invoke("scp:download-mods", config, remoteModsDir, items, options),
  uploadModsViaScp: (config, remoteModsDir, localModsDir, items, options) => ipcRenderer.invoke("scp:upload-mods", config, remoteModsDir, localModsDir, items, options),
  cancelTransfer: transferId => ipcRenderer.invoke("transfer:cancel", transferId),
  hmacToken: (token, nonce) => ipcRenderer.invoke("hmac-token", token, nonce),
  parseServerAddress: input => ipcRenderer.invoke("parse-server-address", input),
  defaults: () => ipcRenderer.invoke("defaults")
});
