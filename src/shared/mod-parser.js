import path from "node:path";
import { stat } from "node:fs/promises";
import { sha1File, sha256File } from "./crypto.js";
import { curseForgeFingerprintFile } from "./curseforge-fingerprint.js";
import { readZipEntryText } from "./zip.js";

const UNKNOWN_LOADER = "unknown";

export async function parseModJar(filePath) {
  const fileName = path.basename(filePath);
  const [{ size }, sha1, sha256] = await Promise.all([
    stat(filePath),
    sha1File(filePath),
    sha256File(filePath)
  ]);

  const curseForgeFingerprint = await safeCurseForgeFingerprint(filePath);
  const metadata = await readModMetadata(filePath, fileName, sha256);
  return {
    id: metadata.id,
    name: metadata.name,
    version: metadata.version,
    loader: metadata.loader,
    fileName,
    size,
    sha1,
    sha256,
    curseForgeFingerprint,
    requiredSide: inferRequiredSide(metadata),
    requiredSideSource: "jar",
    identifiers: [],
    filePath
  };
}

export async function parseUnknownModFile(filePath, error = null) {
  const fileName = path.basename(filePath);
  const [{ size }, sha1, sha256] = await Promise.all([
    stat(filePath),
    sha1File(filePath),
    sha256File(filePath)
  ]);
  const baseName = path.basename(fileName, path.extname(fileName));
  return {
    id: `unknown:${sha256.slice(0, 12)}`,
    name: baseName,
    version: "unknown",
    loader: UNKNOWN_LOADER,
    fileName,
    size,
    sha1,
    sha256,
    curseForgeFingerprint: null,
    requiredSide: "both",
    requiredSideSource: error ? `parse-error:${String(error.message || error)}` : "unknown",
    identifiers: [],
    filePath
  };
}

async function safeCurseForgeFingerprint(filePath) {
  try {
    return await curseForgeFingerprintFile(filePath);
  } catch {
    return null;
  }
}

function inferRequiredSide(metadata) {
  if (metadata.loader !== "fabric") {
    return "both";
  }
  const client = normalizeFabricEnvironment(metadata.environment);
  if (client === "client") {
    return "client";
  }
  if (client === "server") {
    return "server";
  }
  return "both";
}

async function readModMetadata(filePath, fileName, sha256) {
  const fabric = await safeReadText(filePath, "fabric.mod.json");
  if (fabric) {
    const parsed = parseFabricMetadata(fabric);
    if (parsed) {
      return parsed;
    }
  }

  const neoForge = await safeReadText(filePath, "META-INF/neoforge.mods.toml");
  if (neoForge) {
    return parseForgeLikeToml(neoForge, "neoforge", await readManifestVersion(filePath));
  }

  const forge = await safeReadText(filePath, "META-INF/mods.toml");
  if (forge) {
    return parseForgeLikeToml(forge, "forge", await readManifestVersion(filePath));
  }

  const baseName = path.basename(fileName, path.extname(fileName));
  return {
    id: `unknown:${sha256.slice(0, 12)}`,
    name: baseName,
    version: "unknown",
    loader: UNKNOWN_LOADER
  };
}

async function safeReadText(filePath, entryName) {
  try {
    return await readZipEntryText(filePath, entryName);
  } catch {
    return null;
  }
}

function parseFabricMetadata(text) {
  try {
    const json = JSON.parse(text);
    if (!json.id) {
      return null;
    }
    return {
      id: String(json.id),
      name: String(json.name || json.id),
      version: String(json.version || "unknown"),
      loader: "fabric",
      environment: String(json.environment || "*")
    };
  } catch {
    return null;
  }
}

function parseForgeLikeToml(text, loader, manifestVersion) {
  const firstModsBlock = extractFirstModsBlock(text);
  const modId = readTomlString(firstModsBlock, "modId") || readTomlString(text, "modId");
  const displayName = readTomlString(firstModsBlock, "displayName") || modId || "unknown";
  const rawVersion = readTomlString(firstModsBlock, "version") || readTomlString(text, "version") || "unknown";
  const version = rawVersion.includes("${file.jarVersion}") && manifestVersion ? manifestVersion : rawVersion;

  return {
    id: String(modId || displayName),
    name: String(displayName),
    version: String(version),
    loader,
    environment: "*"
  };
}

function normalizeFabricEnvironment(value) {
  const environment = String(value || "*").trim().toLowerCase();
  if (environment === "client") {
    return "client";
  }
  if (environment === "server" || environment === "dedicated_server") {
    return "server";
  }
  return "both";
}

function extractFirstModsBlock(text) {
  const start = text.search(/\[\[mods\]\]/);
  if (start < 0) {
    return text;
  }
  const rest = text.slice(start);
  const next = rest.slice(1).search(/\[\[[^\]]+\]\]/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

function readTomlString(text, key) {
  const pattern = new RegExp(`(?:^|\\n)\\s*${escapeRegex(key)}\\s*=\\s*("([^"\\\\]*(?:\\\\.[^"\\\\]*)*)"|'([^']*)'|([^\\r\\n#]+))`, "m");
  const match = pattern.exec(text);
  if (!match) {
    return null;
  }
  const raw = match[2] ?? match[3] ?? match[4] ?? "";
  return raw.trim();
}

async function readManifestVersion(filePath) {
  const manifest = await safeReadText(filePath, "META-INF/MANIFEST.MF");
  if (!manifest) {
    return null;
  }
  const implementationVersion = /^Implementation-Version:\s*(.+)$/im.exec(manifest);
  const specificationVersion = /^Specification-Version:\s*(.+)$/im.exec(manifest);
  return (implementationVersion?.[1] || specificationVersion?.[1] || "").trim() || null;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
