import electron from "electron";
import path from "node:path";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { DEFAULT_ICE_SERVERS, DEFAULT_SIGNAL_PORT } from "../shared/constants.js";
import { scanModsDirectory, toPublicManifest } from "../shared/manifest.js";
import { enrichModIdentities } from "../shared/mod-identity.js";
import { startServer } from "../server/service.js";

const { app, BrowserWindow, dialog, ipcMain } = electron;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

let mainWindow;
let runningServer = null;
let activeConfig = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1160,
    height: 760,
    minWidth: 920,
    minHeight: 620,
    title: "Minecraft Mod Sync Server",
    backgroundColor: "#f5f7fb",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
}

app.whenReady().then(createWindow);

app.on("window-all-closed", async () => {
  await stopRunningServer();
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

ipcMain.handle("server-gui:select-mods-dir", async () => {
  const result = await dialog.showOpenDialog({
    title: "选择服务端 mods 目录",
    properties: ["openDirectory"]
  });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle("server-gui:load-config", async () => {
  const configPath = await ensureGuiConfig();
  const config = await readConfig(configPath);
  return { configPath, config };
});

ipcMain.handle("server-gui:save-config", async (_event, config) => {
  const configPath = await ensureGuiConfig();
  await saveConfig(configPath, normalizeConfig(config));
  return { configPath, config: await readConfig(configPath) };
});

ipcMain.handle("server-gui:start", async (_event, config) => {
  if (runningServer) {
    return getServerStatus();
  }

  const configPath = await ensureGuiConfig();
  const normalized = normalizeConfig(config);
  validateConfig(normalized);
  await saveConfig(configPath, normalized);

  const log = createRendererLog();
  activeConfig = normalized;
  runningServer = await startServer(normalized, log);
  sendStatus();
  return getServerStatus();
});

ipcMain.handle("server-gui:stop", async () => {
  await stopRunningServer();
  sendStatus();
  return getServerStatus();
});

ipcMain.handle("server-gui:scan-mods", async (_event, modsDir, options = {}) => {
  const { manifest, warnings } = await enrichModIdentities(await scanModsDirectory(modsDir), {
    timeoutMs: 5000,
    suppressCurseForgeApiKeyWarning: true,
    ...(activeConfig || {}),
    ...options
  });
  for (const warning of warnings) {
    createRendererLog().info(warning);
  }
  const publicManifest = toPublicManifest(manifest);
  return {
    count: publicManifest.length,
    manifest: publicManifest
  };
});

ipcMain.handle("server-gui:status", async () => {
  return getServerStatus();
});

ipcMain.handle("server-gui:generate-token", async () => {
  return randomBytes(24).toString("hex");
});

async function ensureGuiConfig() {
  const configPath = path.join(app.getPath("userData"), "server.local.json");
  if (existsSync(configPath)) {
    return configPath;
  }

  await mkdir(path.dirname(configPath), { recursive: true });
  const examplePath = findExampleConfig();
  if (examplePath) {
    await copyFile(examplePath, configPath);
    return configPath;
  }

  await saveConfig(configPath, defaultConfig());
  return configPath;
}

async function readConfig(configPath) {
  const raw = stripBom(await readFile(configPath, "utf8"));
  return normalizeConfig(JSON.parse(raw));
}

async function saveConfig(configPath, config) {
  await mkdir(path.dirname(configPath), { recursive: true });
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
}

function normalizeConfig(config = {}) {
  return {
    modsDir: String(config.modsDir || ""),
    listenHost: config.listenHost == null ? "" : String(config.listenHost),
    listenPort: Number(config.listenPort || DEFAULT_SIGNAL_PORT),
    sharedToken: String(config.sharedToken || ""),
    curseForgeApiKey: String(config.curseForgeApiKey || process.env.CURSEFORGE_API_KEY || process.env.PCL_CURSEFORGE_API_KEY || ""),
    iceServers: Array.isArray(config.iceServers) && config.iceServers.length > 0
      ? config.iceServers
      : DEFAULT_ICE_SERVERS
  };
}

function validateConfig(config) {
  if (!config.modsDir) {
    throw new Error("请选择服务端 mods 目录");
  }
  if (!existsSync(config.modsDir)) {
    throw new Error("服务端 mods 目录不存在");
  }
  if (!config.sharedToken || config.sharedToken === "change-me" || config.sharedToken === "replace-with-a-private-token") {
    throw new Error("请设置共享 Token，不能使用示例值");
  }
  if (!Number.isInteger(config.listenPort) || config.listenPort <= 0 || config.listenPort > 65535) {
    throw new Error("监听端口无效");
  }
}

async function stopRunningServer() {
  if (!runningServer) {
    return;
  }

  const closing = runningServer;
  runningServer = null;
  await closing.close();
  createRendererLog().info("服务端已停止");
}

function getServerStatus() {
  const address = runningServer?.address?.();
  return {
    running: Boolean(runningServer),
    listenHost: activeConfig?.listenHost || "IPv4+IPv6",
    listenPort: activeConfig?.listenPort || null,
    address
  };
}

function sendStatus() {
  mainWindow?.webContents.send("server-gui:status", getServerStatus());
}

function createRendererLog() {
  return {
    info(message) {
      sendLog("info", message);
    },
    error(error) {
      sendLog("error", error?.message || String(error));
    }
  };
}

function sendLog(level, message) {
  mainWindow?.webContents.send("server-gui:log", {
    level,
    message: String(message),
    at: new Date().toISOString()
  });
}

function findExampleConfig() {
  const candidates = [
    path.join(process.resourcesPath || "", "config", "server.example.json"),
    path.resolve("config", "server.example.json"),
    path.resolve(__dirname, "..", "..", "config", "server.example.json")
  ];
  return candidates.find(candidate => candidate && existsSync(candidate));
}

function defaultConfig() {
  return {
    modsDir: "",
    listenHost: "",
    listenPort: DEFAULT_SIGNAL_PORT,
    sharedToken: "",
    curseForgeApiKey: "",
    iceServers: DEFAULT_ICE_SERVERS
  };
}

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
