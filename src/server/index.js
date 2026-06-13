#!/usr/bin/env node
import { loadServerConfig, getConfigPathFromArgs } from "./config.js";
import { startServer } from "./service.js";

main().catch(error => {
  console.error(error.message);
  waitForInteractiveExit().finally(() => process.exit(1));
});

async function main() {
  const configPath = getConfigPathFromArgs(process.argv.slice(2));
  const config = await loadServerConfig(configPath);
  const server = await startServer(config, console);

  const shutdown = async () => {
    console.log("Stopping Mod Sync server...");
    await server.close();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

async function waitForInteractiveExit() {
  if (!isInteractiveWindowsRun()) {
    return;
  }

  console.log("");
  console.log("按 Enter 键退出...");
  await new Promise(resolve => {
    process.stdin.resume();
    process.stdin.once("data", resolve);
  });
}

function isInteractiveWindowsRun() {
  return process.platform === "win32" && process.stdin.isTTY && process.stdout.isTTY;
}
