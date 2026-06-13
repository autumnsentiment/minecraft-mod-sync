import path from "node:path";
import { readdir } from "node:fs/promises";
import { parseModJar, parseUnknownModFile } from "./mod-parser.js";

export async function scanModsDirectory(modsDir) {
  let entries;
  try {
    entries = await readdir(modsDir, { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(`mods directory does not exist: ${modsDir}`);
    }
    if (error?.code === "ENOTDIR") {
      throw new Error(`mods path is not a directory: ${modsDir}`);
    }
    throw error;
  }

  const jarPaths = entries
    .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith(".jar"))
    .map(entry => path.join(modsDir, entry.name));

  const parsed = [];
  for (const jarPath of jarPaths) {
    try {
      parsed.push(await parseModJar(jarPath));
    } catch (error) {
      parsed.push(await parseUnknownModFile(jarPath, error));
    }
  }

  return dedupeManifest(parsed).sort(compareManifestItems);
}

export function toPublicManifest(manifest) {
  return manifest.map(({
    id,
    name,
    version,
    loader,
    fileName,
    size,
    sha1,
    sha256,
    curseForgeFingerprint,
    requiredSide,
    requiredSideSource,
    identifiers,
    modrinth,
    curseforge
  }) => ({
    id,
    name,
    version,
    loader,
    fileName,
    size,
    sha1,
    sha256,
    curseForgeFingerprint,
    requiredSide: requiredSide || "both",
    requiredSideSource: requiredSideSource || "jar",
    identifiers: identifiers || [],
    modrinth,
    curseforge
  }));
}

export function diffManifests(localManifest, serverManifest) {
  const localByKey = indexManifestByKeys(localManifest);
  const serverKeys = new Set(serverManifest.flatMap(item => getModMatchKeys(item)));
  const matchedLocal = new Set();
  const results = [];

  for (const server of serverManifest) {
    if (isClientOptionalOrUnsupported(server)) {
      continue;
    }

    const local = findByAnyKey(localByKey, getModMatchKeys(server));
    if (!local) {
      results.push({ type: "missing", server });
      continue;
    }

    matchedLocal.add(local);
    if (isKnownMod(server) && String(local.version) !== String(server.version)) {
      results.push({ type: "version_mismatch", local, server });
      continue;
    }
    if (local.sha256 !== server.sha256) {
      results.push({ type: "hash_mismatch", local, server });
    }
  }

  for (const local of localManifest) {
    if (isServerOptionalOrUnsupported(local)) {
      continue;
    }
    if (!matchedLocal.has(local) && !getModMatchKeys(local).some(key => serverKeys.has(key))) {
      results.push({ type: "extra_local", local });
    }
  }

  return results;
}

export function diffManifestsReverse(localManifest, serverManifest) {
  const serverByKey = indexManifestByKeys(serverManifest);
  const localKeys = new Set(localManifest.flatMap(item => getModMatchKeys(item)));
  const matchedServer = new Set();
  const results = [];

  for (const local of localManifest) {
    if (isServerOptionalOrUnsupported(local)) {
      continue;
    }

    const server = findByAnyKey(serverByKey, getModMatchKeys(local));
    if (!server) {
      results.push({ type: "missing", local });
      continue;
    }

    matchedServer.add(server);
    if (isKnownMod(local) && String(server.version) !== String(local.version)) {
      results.push({ type: "version_mismatch", local, server });
      continue;
    }
    if (server.sha256 !== local.sha256) {
      results.push({ type: "hash_mismatch", local, server });
    }
  }

  for (const server of serverManifest) {
    if (isClientOptionalOrUnsupported(server)) {
      continue;
    }
    if (!matchedServer.has(server) && !getModMatchKeys(server).some(key => localKeys.has(key))) {
      results.push({ type: "extra_local", server });
    }
  }

  return results;
}

export function getDownloadItemsReverse(checkResults) {
  return checkResults
    .filter(result => result.type === "missing" || result.type === "version_mismatch" || result.type === "hash_mismatch")
    .filter(result => !isServerOptionalOrUnsupported(result.local))
    .map(result => result.local);
}

export function getDownloadItems(checkResults) {
  return checkResults
    .filter(result => result.type === "missing" || result.type === "version_mismatch" || result.type === "hash_mismatch")
    .filter(result => !isClientOptionalOrUnsupported(result.server))
    .map(result => result.server);
}

export function getModMatchKey(item) {
  return getModMatchKeys(item)[0] || `unknown:${String(item?.fileName || "").toLowerCase()}`;
}

export function hasSharedModMatchKey(a, b) {
  const bKeys = new Set(getModMatchKeys(b));
  return getModMatchKeys(a).some(key => bKeys.has(key));
}

export function getModMatchKeys(item) {
  const keys = [];
  addKey(keys, item?.modrinth?.projectId && `modrinth:${String(item.modrinth.projectId).toLowerCase()}`);
  addKey(keys, item?.modrinth?.slug && `modrinth-slug:${String(item.modrinth.slug).toLowerCase()}`);
  addKey(keys, item?.curseforge?.projectId && `curseforge:${String(item.curseforge.projectId).toLowerCase()}`);
  addKey(keys, item?.curseforge?.slug && `curseforge-slug:${String(item.curseforge.slug).toLowerCase()}`);

  for (const identifier of item?.identifiers || []) {
    addKey(keys, identifier?.platform && identifier?.id && `${identifier.platform}:${String(identifier.id).toLowerCase()}`);
    addKey(keys, identifier?.platform && identifier?.slug && `${identifier.platform}-slug:${String(identifier.slug).toLowerCase()}`);
  }

  if (isKnownMod(item)) {
    addKey(keys, `${item.loader}:${String(item.id).toLowerCase()}`);
    addKey(keys, `modid:${String(item.id).toLowerCase()}`);
  }

  addKey(keys, item?.sha256 && `sha256:${String(item.sha256).toLowerCase()}`);
  addKey(keys, item?.sha1 && `sha1:${String(item.sha1).toLowerCase()}`);
  addKey(keys, item?.fileName && `filename:${String(item.fileName).toLowerCase()}`);
  return keys;
}

export function isClientOptionalOrUnsupported(item) {
  return item?.requiredSide === "server" || item?.requiredSide === "server_optional" || item?.requiredSide === "optional";
}

export function isServerOptionalOrUnsupported(item) {
  return item?.requiredSide === "client" || item?.requiredSide === "client_optional" || item?.requiredSide === "optional";
}

export function isKnownMod(item) {
  return item.loader !== "unknown" && item.id && !String(item.id).startsWith("unknown:");
}

function dedupeManifest(manifest) {
  const byKey = new Map();
  for (const item of manifest) {
    const key = getModMatchKey(item);
    const existing = byKey.get(key);
    if (!existing || item.fileName.localeCompare(existing.fileName) < 0) {
      byKey.set(key, item);
    }
  }
  return [...byKey.values()];
}

function indexManifestByKeys(manifest) {
  const byKey = new Map();
  for (const item of manifest) {
    for (const key of getModMatchKeys(item)) {
      if (!byKey.has(key)) {
        byKey.set(key, item);
      }
    }
  }
  return byKey;
}

function findByAnyKey(index, keys) {
  for (const key of keys) {
    const item = index.get(key);
    if (item) {
      return item;
    }
  }
  return null;
}

function addKey(keys, key) {
  if (key && !keys.includes(key)) {
    keys.push(key);
  }
}

function compareManifestItems(a, b) {
  return getModMatchKey(a).localeCompare(getModMatchKey(b)) || a.fileName.localeCompare(b.fileName);
}
