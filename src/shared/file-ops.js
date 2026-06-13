import path from "node:path";
import { mkdir, rename, writeFile, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { BACKUP_DIR_NAME } from "./constants.js";
import { sha256Buffer } from "./crypto.js";
import { hasSharedModMatchKey, scanModsDirectory } from "./manifest.js";

export async function installModBuffer(modsDir, serverItem, arrayBuffer) {
  const buffer = Buffer.from(arrayBuffer);
  const actualHash = sha256Buffer(buffer);
  if (actualHash !== serverItem.sha256) {
    throw new Error(`下载文件校验失败: ${serverItem.fileName}`);
  }

  const safeName = path.basename(serverItem.fileName);
  if (!safeName.toLowerCase().endsWith(".jar")) {
    throw new Error("只能写入 jar 文件");
  }

  const backupDir = path.join(modsDir, BACKUP_DIR_NAME, timestamp());
  const targetPath = path.join(modsDir, safeName);
  const localManifest = await scanModsDirectory(modsDir);
  const conflicts = localManifest.filter(item => {
    return hasSharedModMatchKey(item, serverItem) || item.fileName.toLowerCase() === safeName.toLowerCase();
  });

  if (existsSync(targetPath) && !conflicts.some(item => item.filePath === targetPath)) {
    conflicts.push({ filePath: targetPath, fileName: safeName });
  }

  if (conflicts.length > 0) {
    await mkdir(backupDir, { recursive: true });
  }

  for (const conflict of conflicts) {
    if (!conflict.filePath || !existsSync(conflict.filePath)) {
      continue;
    }
    const backupPath = await uniqueBackupPath(backupDir, path.basename(conflict.filePath));
    await rename(conflict.filePath, backupPath);
  }

  await writeFile(targetPath, buffer, { flag: "wx" });
  return {
    fileName: safeName,
    targetPath,
    backupDir: conflicts.length > 0 ? backupDir : null,
    moved: conflicts.map(item => path.basename(item.filePath || item.fileName))
  };
}

async function uniqueBackupPath(backupDir, fileName) {
  let candidate = path.join(backupDir, fileName);
  let index = 1;
  while (existsSync(candidate)) {
    const ext = path.extname(fileName);
    const base = path.basename(fileName, ext);
    candidate = path.join(backupDir, `${base}.${index}${ext}`);
    index += 1;
  }
  return candidate;
}

function timestamp() {
  const now = new Date();
  const pad = value => String(value).padStart(2, "0");
  return [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    "-",
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds())
  ].join("");
}

export async function readLocalModBuffer(modsDir, item) {
  const safeName = path.basename(item.fileName);
  if (!safeName.toLowerCase().endsWith(".jar")) {
    throw new Error("只能读取 jar 文件");
  }

  const localManifest = await scanModsDirectory(modsDir);
  const localItem = localManifest.find(m =>
    m.sha256 === item.sha256 || m.fileName === item.fileName
  );

  if (!localItem || !localItem.filePath) {
    throw new Error(`本地找不到文件: ${item.fileName}`);
  }

  const buffer = await readFile(localItem.filePath);
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}
