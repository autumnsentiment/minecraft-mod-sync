import { copyFile, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";

const platform = process.argv[2];
const root = process.cwd();
const distServer = path.join(root, "dist", "server");

const mapping = {
  win: {
    dir: path.join(root, "dist", "server-sea-win"),
    extension: ".exe",
    to: path.join(distServer, "minecraft-mod-sync-server-cli-win-x64.exe")
  },
  linux: {
    dir: path.join(root, "dist", "server-sea-linux"),
    extension: "",
    to: path.join(distServer, "minecraft-mod-sync-server-linux-x64")
  }
};

if (!mapping[platform]) {
  throw new Error("Usage: node scripts/copy-sea-artifact.mjs <win|linux>");
}

await mkdir(distServer, { recursive: true });
const artifact = await findSeaArtifact(mapping[platform].dir, mapping[platform].extension);
await copyFile(artifact, mapping[platform].to);
await rm(mapping[platform].dir, { recursive: true, force: true });

async function findSeaArtifact(dir, extension) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = entries
    .filter(entry => entry.isFile())
    .map(entry => path.join(dir, entry.name));

  const match = files.find(file => {
    if (extension) {
      return path.extname(file).toLowerCase() === extension;
    }
    return path.extname(file) === "";
  });

  if (!match) {
    throw new Error(`No SEA artifact found in ${dir}`);
  }
  return match;
}
