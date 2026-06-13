import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";

const root = process.cwd();
const buildDir = path.join(root, "build", "server");
const distServerDir = path.join(root, "dist", "server");
const distConfigDir = path.join(root, "dist", "server", "config");

await mkdir(buildDir, { recursive: true });
await mkdir(distServerDir, { recursive: true });
await mkdir(distConfigDir, { recursive: true });
await rm(path.join(distConfigDir, "server.local.json"), { force: true });

await build({
  entryPoints: [path.join(root, "src", "server", "index.js")],
  outfile: path.join(buildDir, "server.cjs"),
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  sourcemap: false,
  logLevel: "info"
});

await copyFile(
  path.join(root, "config", "server.example.json"),
  path.join(distConfigDir, "server.example.json")
);

await copyFile(
  path.join(root, "LICENSE"),
  path.join(distServerDir, "LICENSE")
);

await copyFile(
  path.join(root, "THIRD_PARTY_NOTICES.md"),
  path.join(distServerDir, "THIRD_PARTY_NOTICES.md")
);

await copyFile(
  path.join(root, "scripts", "linux-headless-setup.sh"),
  path.join(distServerDir, "linux-headless-setup.sh")
);

await copyFile(
  path.join(root, "scripts", "linux-set-token.sh"),
  path.join(distServerDir, "linux-set-token.sh")
);

await writeFile(
  path.join(distServerDir, "README-server.txt"),
  [
    "Minecraft Mod Sync Server",
    "",
    "License:",
    "   Noncommercial use only. See LICENSE.",
    "   Third-party dependencies remain under their own licenses; see THIRD_PARTY_NOTICES.md.",
    "",
    "Linux headless quick start:",
    "1. chmod +x minecraft-mod-sync-server-linux-x64 linux-headless-setup.sh linux-set-token.sh",
    "2. ./linux-headless-setup.sh",
    "3. ./linux-set-token.sh",
    "4. ./start-server.sh",
    "",
    "Change sharedToken later:",
    "   ./linux-set-token.sh",
    "   Restart ./start-server.sh after changing it.",
    "",
    "FRP mode:",
    "   Map the server companion local port through frp, then enter frps_host:remote_port in the client's FRP communication address.",
    "   Example frpc.ini:",
    "   [mod-sync]",
    "   type = tcp",
    "   local_ip = 127.0.0.1",
    "   local_port = 24454",
    "   remote_port = 30000",
    "   In the client, set FRP communication address to frps_host:30000.",
    "   Choose FRP/port-mapped relay as sync source to transfer mod files through this WebSocket connection.",
    "",
    "Manual start:",
    "   Windows GUI: minecraft-mod-sync-server-win-x64.exe",
    "   Windows CLI: minecraft-mod-sync-server-cli-win-x64.exe",
    "   Linux:   chmod +x minecraft-mod-sync-server-linux-x64 && ./minecraft-mod-sync-server-linux-x64",
    "",
    "Optional: pass --config path/to/server.json to use another config file.",
    "Default signal port: 24454."
  ].join("\n"),
  "utf8"
);
