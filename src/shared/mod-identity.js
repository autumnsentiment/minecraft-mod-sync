const DEFAULT_TIMEOUT_MS = 12000;
const MODRINTH_API = "https://api.modrinth.com/v2";
const CURSEFORGE_API = "https://api.curseforge.com/v1";
const CURSEFORGE_MINECRAFT_GAME_ID = 432;

export function getCurseForgeApiKey(config = {}) {
  return String(config.curseForgeApiKey || process.env.CURSEFORGE_API_KEY || process.env.PCL_CURSEFORGE_API_KEY || "").trim();
}

export async function enrichModIdentities(manifest, options = {}) {
  const items = manifest.map(item => ({
    ...item,
    identifiers: Array.isArray(item.identifiers) ? [...item.identifiers] : [],
    requiredSide: item.requiredSide || "both",
    requiredSideSource: item.requiredSideSource || "jar"
  }));

  const warnings = [];
  if (!options.offline) {
    await enrichFromModrinth(items, warnings, options);
    await enrichFromCurseForge(items, warnings, options);
  }

  return { manifest: items, warnings };
}

async function enrichFromModrinth(items, warnings, options) {
  const bySha1 = new Map(items.filter(item => item.sha1).map(item => [item.sha1, item]));
  if (bySha1.size === 0) {
    return;
  }

  let versions;
  try {
    versions = await fetchJson(`${MODRINTH_API}/version_files`, {
      method: "POST",
      body: JSON.stringify({
        hashes: [...bySha1.keys()],
        algorithm: "sha1"
      })
    }, options);
  } catch (error) {
    warnings.push(`Modrinth identity lookup failed: ${error.message}`);
    return;
  }

  const projectIds = new Set();
  for (const [sha1, version] of Object.entries(versions || {})) {
    const item = bySha1.get(sha1);
    if (!item || !version?.project_id) {
      continue;
    }
    const file = Array.isArray(version.files) ? version.files.find(candidate => candidate?.hashes?.sha1 === sha1) || version.files[0] : null;
    projectIds.add(String(version.project_id));
    item.modrinth = {
      projectId: String(version.project_id),
      versionId: String(version.id || ""),
      versionNumber: String(version.version_number || item.version || ""),
      fileName: String(file?.filename || item.fileName),
      url: `https://modrinth.com/mod/${version.project_id}`
    };
    addIdentifier(item, {
      platform: "modrinth",
      id: item.modrinth.projectId,
      versionId: item.modrinth.versionId,
      fileName: item.modrinth.fileName,
      url: item.modrinth.url
    });
  }

  if (projectIds.size === 0) {
    return;
  }

  let projects;
  try {
    projects = await fetchJson(`${MODRINTH_API}/projects?ids=${encodeURIComponent(JSON.stringify([...projectIds]))}`, {}, options);
  } catch (error) {
    warnings.push(`Modrinth project lookup failed: ${error.message}`);
    return;
  }

  const byProjectId = new Map((projects || []).map(project => [String(project.id || project.project_id), project]));
  for (const item of items) {
    const project = item.modrinth ? byProjectId.get(item.modrinth.projectId) : null;
    if (!project) {
      continue;
    }

    const slug = String(project.slug || item.modrinth.projectId);
    item.modrinth = {
      ...item.modrinth,
      slug,
      title: String(project.title || item.name),
      url: `https://modrinth.com/${project.project_type || "mod"}/${slug}`,
      clientSide: normalizeModrinthSide(project.client_side),
      serverSide: normalizeModrinthSide(project.server_side)
    };
    mergeIdentifier(item, "modrinth", {
      slug,
      name: item.modrinth.title,
      url: item.modrinth.url
    });

    const side = requiredSideFromModrinth(item.modrinth.clientSide, item.modrinth.serverSide);
    if (side) {
      item.requiredSide = side;
      item.requiredSideSource = "modrinth";
    }
  }
}

async function enrichFromCurseForge(items, warnings, options) {
  const apiKey = getCurseForgeApiKey(options);
  if (!apiKey) {
    if (!options.suppressCurseForgeApiKeyWarning) {
      warnings.push("CurseForge identity lookup skipped: set CURSEFORGE_API_KEY or curseForgeApiKey to enable it.");
    }
    return;
  }

  const byFingerprint = new Map(items
    .filter(item => Number.isInteger(item.curseForgeFingerprint))
    .map(item => [item.curseForgeFingerprint, item]));
  if (byFingerprint.size === 0) {
    return;
  }

  let exactMatches;
  try {
    const response = await fetchJson(`${CURSEFORGE_API}/fingerprints/${CURSEFORGE_MINECRAFT_GAME_ID}`, {
      method: "POST",
      headers: { "x-api-key": apiKey },
      body: JSON.stringify({ fingerprints: [...byFingerprint.keys()] })
    }, options);
    exactMatches = response?.data?.exactMatches || [];
  } catch (error) {
    warnings.push(`CurseForge fingerprint lookup failed: ${error.message}`);
    return;
  }

  const projectIds = new Set();
  const itemsByProjectId = new Map();
  for (const match of exactMatches) {
    const fingerprint = Number(match?.file?.fileFingerprint);
    const item = byFingerprint.get(fingerprint);
    if (!item || !match?.id) {
      continue;
    }
    const projectId = String(match.id);
    projectIds.add(Number(projectId));
    if (!itemsByProjectId.has(projectId)) {
      itemsByProjectId.set(projectId, []);
    }
    itemsByProjectId.get(projectId).push(item);
    item.curseforge = {
      projectId,
      fileId: String(match.file?.id || ""),
      fileName: String(match.file?.fileName || item.fileName),
      fingerprint
    };
    addIdentifier(item, {
      platform: "curseforge",
      id: projectId,
      versionId: item.curseforge.fileId,
      fileName: item.curseforge.fileName
    });
  }

  if (projectIds.size === 0) {
    return;
  }

  let projects;
  try {
    const response = await fetchJson(`${CURSEFORGE_API}/mods`, {
      method: "POST",
      headers: { "x-api-key": apiKey },
      body: JSON.stringify({ modIds: [...projectIds] })
    }, options);
    projects = response?.data || [];
  } catch (error) {
    warnings.push(`CurseForge project lookup failed: ${error.message}`);
    return;
  }

  for (const project of projects) {
    const projectId = String(project.id || "");
    const matchedItems = itemsByProjectId.get(projectId) || [];
    for (const item of matchedItems) {
      const slug = String(project.slug || projectId);
      item.curseforge = {
        ...item.curseforge,
        slug,
        title: String(project.name || item.name),
        url: String(project.links?.websiteUrl || `https://www.curseforge.com/minecraft/mc-mods/${slug}`)
      };
      mergeIdentifier(item, "curseforge", {
        slug,
        name: item.curseforge.title,
        url: item.curseforge.url
      });
    }
  }
}

function addIdentifier(item, identifier) {
  item.identifiers.push(identifier);
}

function mergeIdentifier(item, platform, patch) {
  const target = item.identifiers.find(identifier => identifier.platform === platform);
  if (target) {
    Object.assign(target, patch);
  }
}

export function requiredSideFromModrinth(clientSide, serverSide) {
  const client = normalizeModrinthSide(clientSide);
  const server = normalizeModrinthSide(serverSide);

  if (client === "required" && server === "required") {
    return "both";
  }
  if (client === "required" && server !== "required") {
    return "client";
  }
  if (server === "required" && client !== "required") {
    return "server";
  }
  if (client === "unsupported" && server === "required") {
    return "server";
  }
  if (server === "unsupported" && client === "required") {
    return "client";
  }
  if (client === "optional" && server === "unsupported") {
    return "client_optional";
  }
  if (server === "optional" && client === "unsupported") {
    return "server_optional";
  }
  if (client === "optional" && server === "optional") {
    return "optional";
  }
  return null;
}

function normalizeModrinthSide(value) {
  const side = String(value || "").trim().toLowerCase();
  if (side === "required" || side === "optional" || side === "unsupported") {
    return side;
  }
  return "unknown";
}

async function fetchJson(url, init = {}, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || DEFAULT_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "User-Agent": "minecraft-mod-sync/0.1.0",
        ...(init.headers || {})
      }
    });
    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`);
    }
    return response.json();
  } finally {
    clearTimeout(timeout);
  }
}
