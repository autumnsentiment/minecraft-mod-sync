import { readFile } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const LOCAL_FILE_SIGNATURE = 0x04034b50;
const MAX_EOCD_SEARCH = 0xffff + 22;

export async function readZipEntryText(zipPath, entryName) {
  const buffer = await readZipEntryBuffer(zipPath, entryName);
  return buffer ? stripBom(buffer.toString("utf8")) : null;
}

export async function readZipEntryBuffer(zipPath, entryName) {
  const zip = await readFile(zipPath);
  const entries = parseCentralDirectory(zip);
  const entry = entries.find(item => item.name === entryName);
  if (!entry) {
    return null;
  }
  return extractEntry(zip, entry);
}

export async function hasZipEntry(zipPath, entryName) {
  const zip = await readFile(zipPath);
  return parseCentralDirectory(zip).some(item => item.name === entryName);
}

function parseCentralDirectory(zip) {
  const eocdOffset = findEndOfCentralDirectory(zip);
  if (eocdOffset < 0) {
    throw new Error("jar 文件不是有效 zip");
  }

  const entryCount = zip.readUInt16LE(eocdOffset + 10);
  const centralDirectorySize = zip.readUInt32LE(eocdOffset + 12);
  const centralDirectoryOffset = zip.readUInt32LE(eocdOffset + 16);

  if (centralDirectoryOffset + centralDirectorySize > zip.length) {
    throw new Error("jar central directory 越界");
  }

  const entries = [];
  let offset = centralDirectoryOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (zip.readUInt32LE(offset) !== CENTRAL_DIRECTORY_SIGNATURE) {
      throw new Error("jar central directory 损坏");
    }

    const flags = zip.readUInt16LE(offset + 8);
    const method = zip.readUInt16LE(offset + 10);
    const compressedSize = zip.readUInt32LE(offset + 20);
    const uncompressedSize = zip.readUInt32LE(offset + 24);
    const fileNameLength = zip.readUInt16LE(offset + 28);
    const extraLength = zip.readUInt16LE(offset + 30);
    const commentLength = zip.readUInt16LE(offset + 32);
    const localHeaderOffset = zip.readUInt32LE(offset + 42);
    const nameStart = offset + 46;
    const nameEnd = nameStart + fileNameLength;
    const name = zip.subarray(nameStart, nameEnd).toString("utf8");

    entries.push({
      name,
      flags,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset
    });

    offset = nameEnd + extraLength + commentLength;
  }

  return entries;
}

function extractEntry(zip, entry) {
  if ((entry.flags & 0x1) !== 0) {
    throw new Error("不支持加密 jar 条目");
  }
  if (entry.localHeaderOffset + 30 > zip.length) {
    throw new Error("jar local header 越界");
  }
  if (zip.readUInt32LE(entry.localHeaderOffset) !== LOCAL_FILE_SIGNATURE) {
    throw new Error("jar local header 损坏");
  }

  const fileNameLength = zip.readUInt16LE(entry.localHeaderOffset + 26);
  const extraLength = zip.readUInt16LE(entry.localHeaderOffset + 28);
  const dataStart = entry.localHeaderOffset + 30 + fileNameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > zip.length) {
    throw new Error("jar 条目数据越界");
  }

  const compressed = zip.subarray(dataStart, dataEnd);
  if (entry.method === 0) {
    return Buffer.from(compressed);
  }
  if (entry.method === 8) {
    return inflateRawSync(compressed);
  }
  throw new Error(`不支持的 jar 压缩方式: ${entry.method}`);
}

function findEndOfCentralDirectory(zip) {
  const start = Math.max(0, zip.length - MAX_EOCD_SEARCH);
  for (let offset = zip.length - 22; offset >= start; offset -= 1) {
    if (zip.readUInt32LE(offset) === EOCD_SIGNATURE) {
      return offset;
    }
  }
  return -1;
}

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
