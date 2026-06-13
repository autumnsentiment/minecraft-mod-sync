import path from "node:path";
import { getCurseForgeApiKey } from "./mod-identity.js";
import { addAbortListener, throwIfAborted } from "./cancel.js";

const DEFAULT_TIMEOUT_MS = 15000;
const MODRINTH_API = "https://api.modrinth.com/v2";
const CURSEFORGE_API = "https://api.curseforge.com/v1";

export async function resolveRemoteDownload(item, source, options = {}) {
  if (source === "modrinth") {
    return resolveModrinthDownload(item, options);
  }
  if (source === "curseforge") {
    return resolveCurseForgeDownload(item, options);
  }
  throw new Error(`Unsupported remote source: ${source}`);
}

export async function downloadRemoteMod(item, source, options = {}) {
  throwIfAborted(options.signal);
  const resolved = await resolveRemoteDownload(item, source, options);
  throwIfAborted(options.signal);
  const response = await fetchWithTimeout(resolved.url, {}, options);
  if (!response.ok) {
    throw new Error(`${source} download failed: ${response.status} ${response.statusText}`);
  }
  return {
    ...resolved,
    arrayBuffer: await response.arrayBuffer()
  };
}

async function resolveModrinthDownload(item, options) {
  throwIfAborted(options.signal);
  let version = null;
  if (item?.modrinth?.versionId) {
    version = await fetchJson(`${MODRINTH_API}/version/${encodeURIComponent(item.modrinth.versionId)}`, {}, options);
  } else if (item?.sha1) {
    version = await fetchJson(`${MODRINTH_API}/version_file/${encodeURIComponent(item.sha1)}?algorithm=sha1`, {}, options);
  }

  const file = chooseFile(version?.files, item);
  if (!file?.url) {
    throw new Error(`Modrinth file URL not found for ${item.fileName}`);
  }

  return {
    source: "modrinth",
    url: String(file.url),
    fileName: String(file.filename || item.fileName),
    size: Number(file.size || item.size || 0),
    sha1: String(file.hashes?.sha1 || item.sha1 || ""),
    sha256: String(file.hashes?.sha256 || item.sha256 || "")
  };
}

async function resolveCurseForgeDownload(item, options) {
  throwIfAborted(options.signal);
  const apiKey = getCurseForgeApiKey(options);
  if (!apiKey) {
    throw new Error("CurseForge API Key is required for CurseForge downloads.");
  }
  const fileId = item?.curseforge?.fileId || item?.identifiers?.find(identifier => identifier.platform === "curseforge")?.versionId;
  if (!fileId) {
    throw new Error(`CurseForge file id not found for ${item.fileName}`);
  }

  const response = await fetchJson(`${CURSEFORGE_API}/mods/files`, {
    method: "POST",
    headers: { "x-api-key": apiKey },
    body: JSON.stringify({ fileIds: [Number(fileId)] })
  }, options);
  const file = response?.data?.[0];
  if (!file) {
    throw new Error(`CurseForge file metadata not found: ${fileId}`);
  }

  const fileName = String(file.fileName || item.fileName);
  const url = String(file.downloadUrl || makeCurseForgeCdnUrl(file.id || fileId, fileName));
  return {
    source: "curseforge",
    url,
    fileName,
    size: Number(file.fileLength || item.size || 0),
    sha1: String((file.hashes || []).find(hash => Number(hash.algo) === 1)?.value || item.sha1 || ""),
    sha256: String((file.hashes || []).find(hash => Number(hash.algo) === 2)?.value || item.sha256 || "")
  };
}

function chooseFile(files = [], item) {
  if (!Array.isArray(files) || files.length === 0) {
    return null;
  }
  return files.find(file => file.hashes?.sha256 === item.sha256)
    || files.find(file => file.hashes?.sha1 === item.sha1)
    || files.find(file => String(file.filename || "").toLowerCase() === String(item.fileName || "").toLowerCase())
    || files.find(file => file.primary)
    || files[0];
}

function makeCurseForgeCdnUrl(fileId, fileName) {
  const id = String(fileId);
  const first = Number(id.slice(0, 4));
  const second = Number(id.slice(4));
  return `https://edge.forgecdn.net/files/${first}/${second}/${encodeURIComponent(path.basename(fileName)).replaceAll("%20", "+")}`;
}

async function fetchJson(url, init = {}, options = {}) {
  throwIfAborted(options.signal);
  const response = await fetchWithTimeout(url, {
    ...init,
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json",
      "User-Agent": "minecraft-mod-sync/0.1.0",
      ...(init.headers || {})
    }
  }, options);
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`);
  }
  return response.json();
}

async function fetchWithTimeout(url, init = {}, options = {}) {
  const controller = new AbortController();
  const removeAbortListener = addAbortListener(options.signal, () => controller.abort());
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || DEFAULT_TIMEOUT_MS);
  try {
    throwIfAborted(options.signal);
    return await fetch(url, {
      ...init,
      signal: controller.signal
    });
  } finally {
    removeAbortListener();
    clearTimeout(timeout);
  }
}
