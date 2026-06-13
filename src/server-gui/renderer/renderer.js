const els = {
  statusText: document.querySelector("#statusText"),
  serverState: document.querySelector("#serverState"),
  modsDir: document.querySelector("#modsDir"),
  listenHost: document.querySelector("#listenHost"),
  listenPort: document.querySelector("#listenPort"),
  sharedToken: document.querySelector("#sharedToken"),
  curseForgeApiKey: document.querySelector("#curseForgeApiKey"),
  iceServers: document.querySelector("#iceServers"),
  selectDirBtn: document.querySelector("#selectDirBtn"),
  startBtn: document.querySelector("#startBtn"),
  stopBtn: document.querySelector("#stopBtn"),
  saveBtn: document.querySelector("#saveBtn"),
  scanBtn: document.querySelector("#scanBtn"),
  tokenBtn: document.querySelector("#tokenBtn"),
  clearLogBtn: document.querySelector("#clearLogBtn"),
  modCount: document.querySelector("#modCount"),
  portState: document.querySelector("#portState"),
  tokenState: document.querySelector("#tokenState"),
  runtimeState: document.querySelector("#runtimeState"),
  uploadState: document.querySelector("#uploadState"),
  configPath: document.querySelector("#configPath"),
  serverLog: document.querySelector("#serverLog")
};

let currentConfigPath = "";
let uploadCount = 0;

window.serverGui.onLog(entry => {
  addLog(entry.level, entry.message);
  if (entry.message && entry.message.startsWith("接收上传:")) {
    uploadCount++;
    els.uploadState.textContent = `${uploadCount} 个文件`;
  }
  if (entry.message && entry.message === "上传同步完成") {
    els.uploadState.textContent = `${uploadCount} 个完成`;
  }
});

window.serverGui.onStatus(status => {
  renderStatus(status);
});

els.selectDirBtn.addEventListener("click", async () => {
  const dir = await window.serverGui.selectModsDir();
  if (dir) {
    els.modsDir.value = dir;
    await scanMods();
  }
});

els.saveBtn.addEventListener("click", () => {
  saveConfig().catch(showError);
});

els.startBtn.addEventListener("click", () => {
  startServer().catch(showError);
});

els.stopBtn.addEventListener("click", () => {
  stopServer().catch(showError);
});

els.scanBtn.addEventListener("click", () => {
  scanMods().catch(showError);
});

els.tokenBtn.addEventListener("click", async () => {
  els.sharedToken.value = await window.serverGui.generateToken();
  updateSummaryFromForm();
});

els.clearLogBtn.addEventListener("click", () => {
  els.serverLog.innerHTML = "";
});

for (const input of [els.listenHost, els.listenPort, els.sharedToken]) {
  input.addEventListener("input", updateSummaryFromForm);
}

loadInitialState().catch(showError);

async function loadInitialState() {
  const { configPath, config } = await window.serverGui.loadConfig();
  currentConfigPath = configPath;
  populateConfig(config);
  renderStatus(await window.serverGui.status());
  await scanMods().catch(error => addLog("error", error.message));
  addLog("info", `配置文件: ${configPath}`);
}

async function saveConfig() {
  const payload = readConfigFromForm();
  const { configPath, config } = await window.serverGui.saveConfig(payload);
  currentConfigPath = configPath;
  populateConfig(config);
  addLog("info", "配置已保存");
}

async function startServer() {
  setBusy(true);
  try {
    const status = await window.serverGui.start(readConfigFromForm());
    renderStatus(status);
    addLog("info", "服务端启动完成");
  } finally {
    setBusy(false);
  }
}

async function stopServer() {
  setBusy(true);
  try {
    const status = await window.serverGui.stop();
    renderStatus(status);
  } finally {
    setBusy(false);
  }
}

async function scanMods() {
  if (!els.modsDir.value) {
    els.modCount.textContent = "0";
    return;
  }

  const result = await window.serverGui.scanMods(els.modsDir.value, {
    curseForgeApiKey: els.curseForgeApiKey.value
  });
  els.modCount.textContent = String(result.count);
  addLog("info", `扫描完成: ${result.count} 个 mod`);
}

function populateConfig(config) {
  els.modsDir.value = config.modsDir || "";
  els.listenHost.value = config.listenHost || "";
  els.listenPort.value = String(config.listenPort || 24454);
  els.sharedToken.value = config.sharedToken || "";
  els.curseForgeApiKey.value = config.curseForgeApiKey || "";
  els.iceServers.value = JSON.stringify(config.iceServers || [], null, 2);
  els.configPath.textContent = currentConfigPath ? `配置文件: ${currentConfigPath}` : "";
  updateSummaryFromForm();
}

function readConfigFromForm() {
  let iceServers;
  try {
    iceServers = JSON.parse(els.iceServers.value || "[]");
  } catch {
    throw new Error("STUN/TURN 配置不是有效 JSON");
  }

  if (!Array.isArray(iceServers)) {
    throw new Error("STUN/TURN 配置必须是数组");
  }

  return {
    modsDir: els.modsDir.value,
    listenHost: els.listenHost.value.trim(),
    listenPort: Number(els.listenPort.value || 24454),
    sharedToken: els.sharedToken.value,
    curseForgeApiKey: els.curseForgeApiKey.value,
    iceServers
  };
}

function renderStatus(status) {
  const running = Boolean(status?.running);
  els.serverState.textContent = running ? "Running" : "Stopped";
  els.serverState.classList.toggle("running", running);
  els.statusText.textContent = running
    ? `正在监听 ${status.listenHost || "IPv4+IPv6"}:${status.listenPort}`
    : "等待启动";
  els.runtimeState.textContent = running ? "运行中" : "未运行";
  els.startBtn.disabled = running;
  els.stopBtn.disabled = !running;
  if (!running) {
    uploadCount = 0;
    els.uploadState.textContent = "无";
  }
}

function updateSummaryFromForm() {
  els.portState.textContent = String(els.listenPort.value || "24454");
  els.tokenState.textContent = els.sharedToken.value ? "已设置" : "未设置";
}

function setBusy(isBusy) {
  els.startBtn.disabled = isBusy || els.serverState.textContent === "Running";
  els.stopBtn.disabled = isBusy || els.serverState.textContent !== "Running";
  els.saveBtn.disabled = isBusy;
  els.scanBtn.disabled = isBusy;
  els.selectDirBtn.disabled = isBusy;
}

function showError(error) {
  addLog("error", error.message || String(error));
  els.statusText.textContent = error.message || String(error);
}

function addLog(level, message) {
  const div = document.createElement("div");
  div.className = level;
  div.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
  els.serverLog.append(div);
  els.serverLog.scrollTop = els.serverLog.scrollHeight;
}
