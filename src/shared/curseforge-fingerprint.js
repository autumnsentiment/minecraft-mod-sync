import { readFile } from "node:fs/promises";

const IGNORED_BYTES = new Set([9, 10, 13, 32]);

export async function curseForgeFingerprintFile(filePath) {
  return curseForgeFingerprintBuffer(await readFile(filePath));
}

export function curseForgeFingerprintBuffer(buffer) {
  const source = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return murmurHash2Filtered(source, 1);
}

function murmurHash2Filtered(source, seed) {
  let length = 0;
  for (const byte of source) {
    if (!IGNORED_BYTES.has(byte)) {
      length += 1;
    }
  }

  const m = 0x5bd1e995;
  const r = 24;
  let h = (seed ^ length) >>> 0;
  let offset = 0;
  let k = 0;
  for (const byte of source) {
    if (IGNORED_BYTES.has(byte)) {
      continue;
    }

    k |= byte << ((offset % 4) * 8);
    offset += 1;

    if (offset % 4 === 0) {
      k >>>= 0;
      k = Math.imul(k, m) >>> 0;
      k ^= k >>> r;
      k = Math.imul(k, m) >>> 0;

      h = Math.imul(h, m) >>> 0;
      h ^= k;
      k = 0;
    }
  }

  if (offset % 4 !== 0) {
    h ^= k;
    h = Math.imul(h, m) >>> 0;
  }

  h ^= h >>> 13;
  h = Math.imul(h, m) >>> 0;
  h ^= h >>> 15;
  return h >>> 0;
}
