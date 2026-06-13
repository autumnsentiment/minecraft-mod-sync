import path from "node:path";
import { readFile } from "node:fs/promises";
import { sha256Buffer } from "./crypto.js";
import { readLocalModBuffer } from "./file-ops.js";
import { addAbortListener, throwIfAborted } from "./cancel.js";

export const SCP_UPLOAD_TMP_DIR = ".mod-sync-upload";

export function validateScpConfig(config = {}) {
  const host = String(config.host || "").trim();
  const username = String(config.username || "").trim();
  const authMethod = String(config.authMethod || "password").trim();
  const port = Number(config.port || 22);

  if (!host) {
    throw new Error("请输入 SSH Host");
  }
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error("SSH 端口无效");
  }
  if (!username) {
    throw new Error("请输入 SSH 用户名");
  }
  if (authMethod !== "password" && authMethod !== "privateKey") {
    throw new Error("SCP 认证方式无效");
  }
  if (authMethod === "password" && !String(config.password || "")) {
    throw new Error("请输入 SSH 密码");
  }
  if (authMethod === "privateKey" && !String(config.privateKey || config.privateKeyPath || "").trim()) {
    throw new Error("请选择或输入 SSH 私钥");
  }

  return {
    host,
    port,
    username,
    authMethod,
    password: String(config.password || ""),
    privateKey: config.privateKey,
    privateKeyPath: String(config.privateKeyPath || "").trim(),
    passphrase: String(config.passphrase || ""),
    readyTimeout: Number(config.readyTimeout || 15000)
  };
}

export function validateRemoteModsDir(remoteModsDir) {
  const normalized = normalizeRemoteDir(remoteModsDir);
  if (!normalized) {
    throw new Error("请输入服务端远程 mods 目录");
  }
  return normalized;
}

export function joinRemotePath(remoteDir, fileName) {
  const normalizedDir = validateRemoteModsDir(remoteDir);
  const safeName = path.basename(String(fileName || "").replaceAll("\\", "/"));
  if (!safeName || !safeName.toLowerCase().endsWith(".jar")) {
    throw new Error("远端文件名必须是 jar 文件");
  }
  if (normalizedDir === "/") {
    return `/${safeName}`;
  }
  return `${normalizedDir}/${safeName}`;
}

export function joinRemoteRawPath(remoteDir, childName) {
  const normalizedDir = validateRemoteModsDir(remoteDir);
  const safeName = path.basename(String(childName || "").replaceAll("\\", "/"));
  if (!safeName) {
    throw new Error("远端路径缺少文件名");
  }
  if (normalizedDir === "/") {
    return `/${safeName}`;
  }
  return `${normalizedDir}/${safeName}`;
}

export async function testScpConnection(config, remoteModsDir, options = {}) {
  const result = await withSftp(config, async sftp => {
    if (remoteModsDir) {
      await sftp.stat(validateRemoteModsDir(remoteModsDir));
    }
    return { ok: true };
  }, options);
  return result;
}

export async function downloadModsViaScp(config, remoteModsDir, items, options = {}) {
  const requested = Array.isArray(items) ? items : [];
  const baseDir = validateRemoteModsDir(remoteModsDir);
  throwIfAborted(options.signal);

  return withSftp(config, async sftp => {
    const results = [];
    for (const item of requested) {
      throwIfAborted(options.signal);
      const remotePath = joinRemotePath(baseDir, item.fileName);
      const raw = await sftp.get(remotePath);
      throwIfAborted(options.signal);
      const buffer = toBuffer(raw);
      const actualHash = sha256Buffer(buffer);
      if (actualHash !== item.sha256) {
        throw new Error(`SCP 下载文件校验失败: ${item.fileName}`);
      }
      results.push({
        item,
        fileName: item.fileName,
        sha256: item.sha256,
        size: buffer.length,
        arrayBuffer: buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
      });
    }
    return results;
  }, options);
}

export async function uploadModsViaScp(config, remoteModsDir, localModsDir, items, options = {}) {
  const requested = Array.isArray(items) ? items : [];
  const baseDir = validateRemoteModsDir(remoteModsDir);
  const uploadDir = joinRemoteRawPath(baseDir, SCP_UPLOAD_TMP_DIR);
  throwIfAborted(options.signal);

  return withSftp(config, async sftp => {
    await ensureRemoteDir(sftp, uploadDir);
    const results = [];
    for (const item of requested) {
      throwIfAborted(options.signal);
      const arrayBuffer = await readLocalModBuffer(localModsDir, item);
      throwIfAborted(options.signal);
      const buffer = Buffer.from(arrayBuffer);
      const actualHash = sha256Buffer(buffer);
      if (actualHash !== item.sha256) {
        throw new Error(`本地文件校验失败: ${item.fileName}`);
      }

      const safeName = path.basename(String(item.fileName || "").replaceAll("\\", "/"));
      const tempPath = joinRemoteRawPath(uploadDir, `${safeName}.tmp`);
      const targetPath = joinRemotePath(baseDir, safeName);
      await sftp.put(buffer, tempPath);
      throwIfAborted(options.signal);
      await replaceRemoteFile(sftp, tempPath, targetPath);
      results.push({
        item,
        fileName: item.fileName,
        sha256: item.sha256,
        size: buffer.length,
        remotePath: targetPath
      });
    }
    return results;
  }, options);
}

export async function withSftp(config, action, options = {}) {
  const connection = await buildConnectionOptions(config);
  const sftp = await createSftpClient(options);
  const removeAbortListener = addAbortListener(options.signal, () => {
    sftp.end?.().catch?.(() => {});
  });
  try {
    throwIfAborted(options.signal);
    await sftp.connect(connection);
    throwIfAborted(options.signal);
    return await action(sftp);
  } finally {
    removeAbortListener();
    await sftp.end?.().catch?.(() => {});
  }
}

async function buildConnectionOptions(config) {
  const normalized = validateScpConfig(config);
  const connection = {
    host: normalized.host,
    port: normalized.port,
    username: normalized.username,
    readyTimeout: normalized.readyTimeout
  };

  if (normalized.authMethod === "password") {
    connection.password = normalized.password;
    return connection;
  }

  connection.privateKey = normalized.privateKey || await readFile(normalized.privateKeyPath, "utf8");
  if (normalized.passphrase) {
    connection.passphrase = normalized.passphrase;
  }
  return connection;
}

async function createSftpClient(options) {
  if (options.createClient) {
    return options.createClient();
  }
  const imported = await import("ssh2-sftp-client");
  const SftpClient = imported.default || imported;
  return new SftpClient();
}

async function ensureRemoteDir(sftp, remoteDir) {
  try {
    await sftp.mkdir(remoteDir, true);
  } catch (error) {
    throw new Error(`无法创建远端临时目录: ${remoteDir}. ${error.message}`);
  }
}

async function replaceRemoteFile(sftp, tempPath, targetPath) {
  if (typeof sftp.posixRename === "function") {
    try {
      await sftp.posixRename(tempPath, targetPath);
      return;
    } catch {
      // Fall through to portable rename/delete behavior.
    }
  }

  try {
    await sftp.rename(tempPath, targetPath);
    return;
  } catch (renameError) {
    try {
      await sftp.delete?.(targetPath);
    } catch {
      // The target may not exist; the follow-up rename will report real failures.
    }
    try {
      await sftp.rename(tempPath, targetPath);
    } catch (secondError) {
      throw new Error(`远端文件重命名失败: ${renameError.message}; ${secondError.message}`);
    }
  }
}

function normalizeRemoteDir(remoteDir) {
  const value = String(remoteDir || "").trim().replaceAll("\\", "/");
  if (!value) {
    return "";
  }
  if (value === "/") {
    return value;
  }
  return value.replace(/\/+$/g, "");
}

function toBuffer(value) {
  if (Buffer.isBuffer(value)) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return Buffer.from(value);
  }
  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  throw new Error("SCP 下载未返回有效文件内容");
}
