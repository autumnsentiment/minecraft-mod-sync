import { app, Menu, Tray, nativeImage, Notification } from "electron";
import { loadServerConfig, getConfigPathFromArgs } from "./config.js";
import { startServer } from "./service.js";

let tray;
let server;

app.whenReady().then(async () => {
  const configPath = getConfigPathFromArgs(process.argv.slice(2));
  const config = await loadServerConfig(configPath);
  server = await startServer(config, console);

  tray = new Tray(nativeImage.createEmpty());
  tray.setToolTip("Minecraft Mod Sync Server");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `监听 ${config.listenHost || "IPv4+IPv6"}:${config.listenPort}`, enabled: false },
    { label: `Mods: ${config.modsDir}`, enabled: false },
    { type: "separator" },
    {
      label: "退出",
      click: async () => {
        await server?.close();
        app.quit();
      }
    }
  ]));

  new Notification({
    title: "Minecraft Mod Sync",
    body: `服务端伴生程序已启动：${config.listenPort}`
  }).show();
});

app.on("before-quit", async event => {
  if (server) {
    event.preventDefault();
    const closing = server;
    server = null;
    await closing.close();
    app.quit();
  }
});
