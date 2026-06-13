import electron from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseServerAddress } from "../shared/address.js";
import { hmacToken } from "../shared/crypto.js";
import { diffManifests, diffManifestsReverse, getDownloadItems, getDownloadItemsReverse, scanModsDirectory, toPublicManifest } from "../shared/manifest.js";
import { installModBuffer, readLocalModBuffer } from "../shared/file-ops.js";
import { DEFAULT_ICE_SERVERS } from "../shared/constants.js";
import { enrichModIdentities } from "../shared/mod-identity.js";
import { downloadRemoteMod } from "../shared/remote-download.js";
import { downloadModsViaScp, testScpConnection, uploadModsViaScp } from "../shared/scp-transfer.js";

const { app, BrowserWindow, dialog, ipcMain } = electron;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const transferControllers = new Map();

function createWindow() {
  const win = new BrowserWindow({
    width: 1160,
    height: 760,
    minWidth: 920,
    minHeight: 620,
    title: "Minecraft Mod Sync",
    backgroundColor: "#f5f7fb",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile(path.join(__dirname, "renderer", "index.html"));
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

ipcMain.handle("select-mods-dir", async () => {
  const focusedWindow = BrowserWindow.getFocusedWindow();
  const result = await dialog.showOpenDialog(focusedWindow ?? undefined, {
    title: "选择本地 mods 目录",
    properties: ["openDirectory"]
  });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle("scan-mods-dir", async (_event, modsDir, options = {}) => {
  const { manifest } = await enrichModIdentities(await scanModsDirectory(modsDir), {
    timeoutMs: 5000,
    suppressCurseForgeApiKeyWarning: true,
    ...options
  });
  return toPublicManifest(manifest);
});

ipcMain.handle("diff-manifests", async (_event, localManifest, serverManifest) => {
  return diffManifests(localManifest, serverManifest);
});

ipcMain.handle("diff-manifests-reverse", async (_event, localManifest, serverManifest) => {
  return diffManifestsReverse(localManifest, serverManifest);
});

ipcMain.handle("download-items", async (_event, checkResults) => {
  return getDownloadItems(checkResults);
});

ipcMain.handle("download-items-reverse", async (_event, checkResults) => {
  return getDownloadItemsReverse(checkResults);
});

ipcMain.handle("install-mod-buffer", async (_event, modsDir, serverItem, arrayBuffer) => {
  return installModBuffer(modsDir, serverItem, arrayBuffer);
});

ipcMain.handle("read-local-mod", async (_event, modsDir, item) => {
  return readLocalModBuffer(modsDir, item);
});

ipcMain.handle("download-remote-mod", async (_event, serverItem, source, options = {}) => {
  return withTransferAbort(options.transferId, signal => downloadRemoteMod(serverItem, source, {
    ...options,
    signal
  }));
});

ipcMain.handle("scp:test-connection", async (_event, config, remoteModsDir) => {
  return testScpConnection(config, remoteModsDir);
});

ipcMain.handle("scp:download-mods", async (_event, config, remoteModsDir, items, options = {}) => {
  return withTransferAbort(options.transferId, signal => downloadModsViaScp(config, remoteModsDir, items, {
    ...options,
    signal
  }));
});

ipcMain.handle("scp:upload-mods", async (_event, config, remoteModsDir, localModsDir, items, options = {}) => {
  return withTransferAbort(options.transferId, signal => uploadModsViaScp(config, remoteModsDir, localModsDir, items, {
    ...options,
    signal
  }));
});

ipcMain.handle("transfer:cancel", async (_event, transferId) => {
  if (!transferId) {
    return { cancelled: false };
  }
  const controller = transferControllers.get(transferId);
  if (!controller) {
    return { cancelled: false };
  }
  controller.abort();
  return { cancelled: true };
});

ipcMain.handle("hmac-token", async (_event, token, nonce) => {
  return hmacToken(token, nonce);
});

ipcMain.handle("parse-server-address", async (_event, input) => {
  return parseServerAddress(input);
});

ipcMain.handle("defaults", async () => {
  return {
    iceServers: DEFAULT_ICE_SERVERS
  };
});

async function withTransferAbort(transferId, action) {
  if (!transferId) {
    return action(undefined);
  }

  const controller = new AbortController();
  transferControllers.set(transferId, controller);
  try {
    return await action(controller.signal);
  } finally {
    if (transferControllers.get(transferId) === controller) {
      transferControllers.delete(transferId);
    }
  }
}
