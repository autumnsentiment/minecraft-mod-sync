import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";

export function makeNonce(bytes = 24) {
  return randomBytes(bytes).toString("hex");
}

export function hmacToken(token, nonce) {
  return createHmac("sha256", String(token || "")).update(String(nonce || "")).digest("hex");
}

export function constantTimeEqualHex(a, b) {
  const left = Buffer.from(String(a || ""), "hex");
  const right = Buffer.from(String(b || ""), "hex");
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

export async function sha256File(filePath) {
  return hashFile(filePath, "sha256");
}

export async function sha1File(filePath) {
  return hashFile(filePath, "sha1");
}

async function hashFile(filePath, algorithm) {
  const hash = createHash(algorithm);
  await new Promise((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on("data", chunk => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", resolve);
  });
  return hash.digest("hex");
}

export function sha256Buffer(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}
