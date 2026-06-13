import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { DEFAULT_ICE_SERVERS, DEFAULT_SIGNAL_PORT } from "../shared/constants.js";

const DEFAULT_CONFIG_RELATIVE_PATH = path.join("config", "server.local.json");
const EXAMPLE_CONFIG_RELATIVE_PATH = path.join("config", "server.example.json");

export async function loadServerConfig(configPath) {
  const resolved = resolveConfigPath(configPath);
  await ensureLocalConfigExists(resolved);
  const raw = stripBom(await readFile(resolved, "utf8"));
  const parsed = JSON.parse(raw);

  if (!parsed.modsDir) {
    throw new Error("server config 缺少 modsDir");
  }
  if (!parsed.sharedToken || parsed.sharedToken === "change-me" || parsed.sharedToken === "replace-with-a-private-token") {
    throw new Error("server config 必须设置 sharedToken，不能使用示例值");
  }

  const modsDir = path.resolve(String(parsed.modsDir));
  await assertUsableModsDir(modsDir, parsed.modsDir);

  return {
    modsDir,
    listenHost: parsed.listenHost == null ? "" : String(parsed.listenHost),
    listenPort: Number(parsed.listenPort || DEFAULT_SIGNAL_PORT),
    sharedToken: String(parsed.sharedToken),
    curseForgeApiKey: String(parsed.curseForgeApiKey || process.env.CURSEFORGE_API_KEY || process.env.PCL_CURSEFORGE_API_KEY || ""),
    iceServers: Array.isArray(parsed.iceServers) && parsed.iceServers.length > 0 ? parsed.iceServers : DEFAULT_ICE_SERVERS,
    configPath: resolved
  };
}

export function getConfigPathFromArgs(argv) {
  const index = argv.indexOf("--config");
  if (index >= 0 && argv[index + 1]) {
    return argv[index + 1];
  }
  return null;
}

export function resolveConfigPath(configPath) {
  if (configPath) {
    return path.resolve(configPath);
  }

  const exeRelativeConfig = path.join(path.dirname(process.execPath), DEFAULT_CONFIG_RELATIVE_PATH);
  if (isPackagedExecutable()) {
    return exeRelativeConfig;
  }

  return path.resolve(DEFAULT_CONFIG_RELATIVE_PATH);
}

async function ensureLocalConfigExists(resolvedConfigPath) {
  if (existsSync(resolvedConfigPath)) {
    return;
  }

  await mkdir(path.dirname(resolvedConfigPath), { recursive: true });
  const exampleConfig = findExampleConfig(resolvedConfigPath);
  if (exampleConfig) {
    await copyFile(exampleConfig, resolvedConfigPath);
    throw new Error([
      `未找到服务端配置，已自动生成: ${resolvedConfigPath}`,
      "请编辑 modsDir 和 sharedToken 后重新启动。"
    ].join("\n"));
  }

  throw new Error(`未找到服务端配置: ${resolvedConfigPath}`);
}

async function assertUsableModsDir(resolvedModsDir, rawModsDir) {
  if (isExampleModsDir(rawModsDir)) {
    throw new Error(`server config modsDir is still an example placeholder: ${rawModsDir}. Set it to the real Minecraft server mods directory.`);
  }

  let info;
  try {
    info = await stat(resolvedModsDir);
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(`server config modsDir does not exist: ${resolvedModsDir}. Run linux-headless-setup.sh or edit config/server.local.json.`);
    }
    throw new Error(`server config modsDir is not accessible: ${resolvedModsDir}. ${error.message}`);
  }

  if (!info.isDirectory()) {
    throw new Error(`server config modsDir is not a directory: ${resolvedModsDir}`);
  }
}

function isExampleModsDir(value) {
  const normalized = String(value || "").trim().replace(/\\/g, "/").toLowerCase();
  return normalized === "/path/to/minecraft/server/mods";
}

function findExampleConfig(resolvedConfigPath) {
  const candidates = [
    path.join(path.dirname(resolvedConfigPath), "server.example.json"),
    path.join(path.dirname(process.execPath), EXAMPLE_CONFIG_RELATIVE_PATH),
    path.resolve(EXAMPLE_CONFIG_RELATIVE_PATH)
  ];
  return candidates.find(candidate => existsSync(candidate));
}

function isPackagedExecutable() {
  const execName = path.basename(process.execPath).toLowerCase();
  return Boolean(process.pkg || process.env.NODE_SEA || execName.startsWith("minecraft-mod-sync-server"));
}

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
