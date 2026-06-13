import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const distServer = path.join(root, "dist", "server");
const portableGui = path.join(root, "dist", "server-gui", "Minecraft Mod Sync Server-0.1.1-x64-portable.exe");
const setupGui = path.join(root, "dist", "server-gui", "Minecraft Mod Sync Server-0.1.1-x64-setup.exe");

await mkdir(distServer, { recursive: true });
await copyFile(portableGui, path.join(distServer, "minecraft-mod-sync-server-win-x64.exe"));
await copyFile(setupGui, path.join(distServer, "minecraft-mod-sync-server-gui-setup-win-x64.exe"));
