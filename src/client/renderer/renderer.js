const els = {
  serverAddress: document.querySelector("#serverAddress"),
  frpAddress: document.querySelector("#frpAddress"),
  token: document.querySelector("#token"),
  curseForgeApiKey: document.querySelector("#curseForgeApiKey"),
  modsDir: document.querySelector("#modsDir"),
  selectDirBtn: document.querySelector("#selectDirBtn"),
  checkBtn: document.querySelector("#checkBtn"),
  serverSyncModeBtn: document.querySelector("#serverSyncModeBtn"),
  clientSyncModeBtn: document.querySelector("#clientSyncModeBtn"),
  serverSyncPanel: document.querySelector("#serverSyncPanel"),
  serverSyncCheckBtn: document.querySelector("#serverSyncCheckBtn"),
  syncBtn: document.querySelector("#syncBtn"),
  transferMode: document.querySelector("#transferMode"),
  syncSource: document.querySelector("#syncSource"),
  syncDirectionBtn: document.querySelector("#syncDirectionBtn"),
  frpPanel: document.querySelector("#frpPanel"),
  scpPanel: document.querySelector("#scpPanel"),
  testScpBtn: document.querySelector("#testScpBtn"),
  scpHost: document.querySelector("#scpHost"),
  scpPort: document.querySelector("#scpPort"),
  scpUsername: document.querySelector("#scpUsername"),
  scpAuthMethod: document.querySelector("#scpAuthMethod"),
  scpPassword: document.querySelector("#scpPassword"),
  scpPrivateKeyPath: document.querySelector("#scpPrivateKeyPath"),
  scpPassphrase: document.querySelector("#scpPassphrase"),
  scpRemoteModsDir: document.querySelector("#scpRemoteModsDir"),
  selectAllBtn: document.querySelector("#selectAllBtn"),
  selectNoneBtn: document.querySelector("#selectNoneBtn"),
  cancelTransferBtn: document.querySelector("#cancelTransferBtn"),
  retryBtn: document.querySelector("#retryBtn"),
  resultsList: document.querySelector("#resultsList"),
  statusText: document.querySelector("#statusText"),
  connectionState: document.querySelector("#connectionState"),
  serverCount: document.querySelector("#serverCount"),
  localCount: document.querySelector("#localCount"),
  downloadCount: document.querySelector("#downloadCount"),
  transferState: document.querySelector("#transferState"),
  transferLog: document.querySelector("#transferLog"),
  progressFill: document.querySelector("#progressFill"),
  progressText: document.querySelector("#progressText")
};

const labels = {
  missing: "缺失",
  version_mismatch: "版本不一致",
  hash_mismatch: "文件内容不一致",
  extra_local: "本地多余"
};

const sideLabels = {
  both: "双端",
  client: "仅客户端",
  server: "仅服务端",
  optional: "可选",
  client_optional: "客户端可选",
  server_optional: "服务端可选"
};

const state = {
  socket: null,
  peer: null,
  dataChannel: null,
  localManifest: [],
  serverManifest: [],
  checkResults: [],
  downloadItems: [],
  iceServers: [],
  pendingIpv4Candidates: [],
  ipv4FallbackTimer: null,
  currentFile: null,
  pendingChunk: null,
  transferredBytes: 0,
  signalQueue: [],
  signalWaiters: [],
  lastTransferArgs: null,
  selectedDownloadKeys: new Set(),
  activeTransferItems: [],
  currentTransferId: null,
  cancelRequested: false,
  cancelHandled: false,
  isBusy: false,
  transferActive: false,
  reverseSync: false
};

els.selectDirBtn.addEventListener("click", async () => {
  try {
    const dir = await window.modSync.selectModsDir();
    if (dir) {
      els.modsDir.value = dir;
    }
  } catch (error) {
    showError(error);
  }
});

els.checkBtn.addEventListener("click", () => {
  checkServer().catch(showError);
});

els.serverSyncModeBtn.addEventListener("click", () => {
  setSyncMode(true);
});

els.clientSyncModeBtn.addEventListener("click", () => {
  setSyncMode(false);
});

els.serverSyncCheckBtn.addEventListener("click", () => {
  checkServer().catch(showError);
});

els.syncBtn.addEventListener("click", () => {
  startTransfer().catch(showError);
});

els.transferMode.addEventListener("change", () => {
  updateTransferModeView();
  updateSyncButtons();
});

els.scpAuthMethod.addEventListener("change", () => {
  updateScpAuthView();
});

els.testScpBtn.addEventListener("click", () => {
  testScpConnection().catch(showError);
});

els.selectAllBtn.addEventListener("click", () => {
  selectDownloadItems(true);
});

els.selectNoneBtn.addEventListener("click", () => {
  selectDownloadItems(false);
});

els.cancelTransferBtn.addEventListener("click", () => {
  cancelCurrentTransfer().catch(showError);
});

els.retryBtn.addEventListener("click", () => {
  if (state.lastTransferArgs) {
    startTransfer().catch(showError);
  }
});

els.syncDirectionBtn.addEventListener("click", () => {
  setSyncMode(!state.reverseSync);
});

updateScpAuthView();
updateTransferModeView();

function setSyncMode(reverseSync) {
  if (state.reverseSync === reverseSync) {
    return;
  }
  state.reverseSync = reverseSync;
  updateModeView();
  resetTransferUi();
  state.checkResults = [];
  state.downloadItems = [];
  renderResults();
  renderSummary();
  updateSyncButtons();
}

function updateModeView() {
  updateDirectionButton();
  updateTransferModeView();
  els.serverSyncPanel.classList.toggle("hidden", !state.reverseSync);
  els.serverSyncModeBtn.classList.toggle("hidden", state.reverseSync);
  els.clientSyncModeBtn.classList.toggle("hidden", !state.reverseSync);
  els.checkBtn.textContent = state.reverseSync ? "校验上传项" : "校验";
  setStatus(state.reverseSync ? "Server Sync" : "Idle", state.reverseSync ? "服务端将按所选本地 mod 同步" : "等待连接");
}

function updateDirectionButton() {
  const btn = els.syncDirectionBtn;
  const icon = btn.querySelector(".direction-icon");
  const label = btn.querySelector(".direction-label");
  if (state.reverseSync) {
    btn.classList.add("reverse");
    icon.textContent = "↑";
    label.textContent = "服务器 ← 客户端";
    els.syncSource.disabled = true;
    els.syncSource.value = "server";
  } else {
    btn.classList.remove("reverse");
    icon.textContent = "↓";
    label.textContent = "客户端 ← 服务器";
    els.syncSource.disabled = false;
  }
}

function updateTransferModeView() {
  const isScp = els.transferMode.value === "scp";
  els.scpPanel.classList.toggle("hidden", !isScp);
  if (isScp) {
    fillDefaultScpHost();
  }
}

function updateScpAuthView() {
  const isPrivateKey = els.scpAuthMethod.value === "privateKey";
  for (const element of document.querySelectorAll(".scp-private-key-field")) {
    element.classList.toggle("hidden", !isPrivateKey);
  }
  for (const element of document.querySelectorAll(".scp-password-field")) {
    element.classList.toggle("hidden", isPrivateKey);
  }
}

async function checkServer() {
  resetTransferUi();
  requireInput();
  setBusy(true);
  setStatus("Connecting", "正在连接服务端伴生程序");

  try {
    const address = await getSignalAddress();
    state.localManifest = await window.modSync.scanModsDir(els.modsDir.value, {
      curseForgeApiKey: els.curseForgeApiKey.value
    });
    state.socket = await openAuthenticatedSocket(address.signalUrl, els.token.value);

    setStatus("Checking", "正在拉取服务端 mod 清单");
    const response = await requestManifest(state.socket);
    state.iceServers = response.iceServers || (await window.modSync.defaults()).iceServers;
    await applyServerManifest(response.manifest || [], { keepSelection: false });
    setStatus("Ready", state.checkResults.length ? "校验完成，发现差异" : "校验完成，mod 已一致");
    updateSyncButtons();
  } finally {
    setBusy(false);
  }
}

async function startTransfer() {
  const selectedItems = getSelectedDownloadItems();
  if (selectedItems.length === 0) {
    setStatus("Ready", state.downloadItems.length ? "没有选择需要同步的 mod" : "没有需要同步的 mod");
    return;
  }
  requireInput();
  setBusy(true);
  state.transferActive = true;
  state.cancelRequested = false;
  state.cancelHandled = false;
  state.currentTransferId = createTransferId();
  updateSyncButtons();
  els.retryBtn.disabled = true;
  state.lastTransferArgs = true;
  resetPeer();
  resetProgress();
  state.activeTransferItems = selectedItems;

  try {
    throwIfTransferCancelled();
    if (state.reverseSync) {
      if (els.transferMode.value === "scp") {
        await startScpUploadTransfer(selectedItems);
      } else {
        await startUploadTransfer(selectedItems);
      }
      return;
    }

    let transferItems = selectedItems;
    const sourceMode = els.syncSource.value || "auto";
    const transferMode = els.transferMode.value || "p2p";
    if (sourceMode === "frp") {
      throwIfTransferCancelled();
      await startRelayTransfer(transferItems);
      return;
    }

    if (sourceMode !== "server") {
      throwIfTransferCancelled();
      const remoteResult = await downloadSelectedFromRemote(selectedItems, sourceMode);
      if (remoteResult.remaining.length === 0) {
        return;
      }
      transferItems = remoteResult.remaining;
      addLog(`远端来源仍有 ${transferItems.length} 个 mod 未完成，切换服务器 ${sourceLabel(transferMode)}`);
    }

    if (transferMode === "scp") {
      throwIfTransferCancelled();
      await startScpDownloadTransfer(transferItems);
      return;
    }

    if (!state.socket || state.socket.readyState !== WebSocket.OPEN) {
      const address = await getSignalAddress();
      state.socket = await openAuthenticatedSocket(address.signalUrl, els.token.value);
    }

    throwIfTransferCancelled();
    setStatus("WebRTC", "正在建立 WebRTC DataChannel");
    await createPeerAndOffer(transferItems);
  } finally {
    setBusy(false);
  }
}

async function openAuthenticatedSocket(signalUrl, token) {
  closeSocket();
  resetSignalState();
  const socket = new WebSocket(signalUrl);
  socket.binaryType = "arraybuffer";

  socket.addEventListener("message", event => {
    if (typeof event.data === "string") {
      handleSignalMessage(event.data).catch(showError);
      return;
    }
    receiveBinaryChunk(event.data);
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("连接超时")), 10000);
    socket.addEventListener("open", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
    socket.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("无法连接服务端伴生程序"));
    }, { once: true });
  });

  const challenge = await waitForSignal(socket, "auth_challenge");
  state.iceServers = challenge.iceServers || [];
  const hmac = await window.modSync.hmacToken(token, challenge.nonce);
  sendSignal(socket, "auth_response", { hmac });
  await waitForSignal(socket, "auth_ok");
  return socket;
}

async function requestManifest(socket) {
  sendSignal(socket, "manifest_request");
  return waitForSignal(socket, "manifest_response", 30000);
}

async function applyServerManifest(serverManifest, options = {}) {
  const previousSelection = options.keepSelection ? new Set(state.selectedDownloadKeys) : null;
  state.serverManifest = serverManifest;

  if (state.reverseSync) {
    state.checkResults = await window.modSync.diffManifestsReverse(state.localManifest, state.serverManifest);
    state.downloadItems = await window.modSync.getDownloadItemsReverse(state.checkResults);
  } else {
    state.checkResults = await window.modSync.diffManifests(state.localManifest, state.serverManifest);
    state.downloadItems = await window.modSync.getDownloadItems(state.checkResults);
  }

  if (previousSelection) {
    const availableKeys = new Set(state.downloadItems.map(item => getDownloadKey(item)));
    state.selectedDownloadKeys = new Set([...previousSelection].filter(key => availableKeys.has(key)));
  } else {
    selectDownloadItems(true, { render: false });
  }

  renderSummary();
  renderResults();
  updateSyncButtons();
}

async function createPeerAndOffer(transferItems) {
  const peer = new RTCPeerConnection({
    iceServers: state.iceServers,
    iceCandidatePoolSize: 4
  });
  state.peer = peer;
  state.pendingIpv4Candidates = [];

  peer.addEventListener("icecandidate", event => {
    if (!event.candidate) {
      flushIpv4Candidates();
      return;
    }
    const candidate = event.candidate.toJSON();
    if (isIpv4Candidate(candidate.candidate)) {
      state.pendingIpv4Candidates.push(candidate);
      scheduleIpv4Fallback();
      return;
    }
    sendSignal(state.socket, "ice_candidate", { candidate });
  });

  peer.addEventListener("iceconnectionstatechange", () => {
    addLog(`ICE: ${peer.iceConnectionState}`);
    if (peer.iceConnectionState === "connected" || peer.iceConnectionState === "completed") {
      flushIpv4Candidates();
      setStatus("Connected", "WebRTC 已连接");
    }
    if (peer.iceConnectionState === "failed") {
      flushIpv4Candidates();
      els.retryBtn.disabled = false;
      setStatus("Failed", "WebRTC 连接失败，可重试或配置 TURN");
    }
  });

  const channel = peer.createDataChannel("mods", { ordered: true });
  state.dataChannel = channel;
  bindDataChannel(channel, transferItems);

  const offer = await peer.createOffer();
  await peer.setLocalDescription(offer);
  sendSignal(state.socket, "webrtc_offer", { offer: peer.localDescription });

  const answer = await waitForSignal(state.socket, "webrtc_answer");
  throwIfTransferCancelled();
  await peer.setRemoteDescription(answer.answer);
}

function bindDataChannel(channel, transferItems) {
  channel.binaryType = "arraybuffer";
  channel.addEventListener("open", () => {
    setStatus("Transfer", "开始传输缺失/冲突 mod");
    els.transferState.textContent = "传输中";
    channel.send(JSON.stringify({
      type: "transfer_request",
      files: transferItems
    }));
  });

  channel.addEventListener("message", event => {
    if (typeof event.data === "string") {
      handleDataMessage(JSON.parse(event.data), transferItems).catch(showError);
      return;
    }
    receiveBinaryChunk(event.data);
  });

  channel.addEventListener("close", () => {
    addLog("DataChannel closed");
  });
}

async function handleDataMessage(message, transferItems = getSelectedDownloadItems()) {
  if (message.type === "file_start") {
    throwIfTransferCancelled();
    const item = transferItems.find(candidate => candidate.sha256 === message.sha256 || candidate.fileName === message.fileName);
    state.currentFile = {
      item,
      fileName: message.fileName,
      sha256: message.sha256,
      size: message.size,
      received: 0,
      chunks: []
    };
    addLog(`接收 ${message.fileName} (${formatBytes(message.size)})`);
    return;
  }

  if (message.type === "file_chunk") {
    throwIfTransferCancelled();
    if (!state.currentFile) {
      throw new Error("收到 file_chunk 时没有活动文件");
    }
    if (message.sha256 !== state.currentFile.sha256) {
      throw new Error(`分块归属校验失败: ${message.fileName}`);
    }
    if (message.offset !== state.currentFile.received) {
      throw new Error(`分块 offset 不连续: ${message.fileName}`);
    }
    state.pendingChunk = message;
    return;
  }

  if (message.type === "file_end") {
    throwIfTransferCancelled();
    if (!state.currentFile) {
      throw new Error("收到 file_end 时没有活动文件");
    }
    const buffer = mergeChunks(state.currentFile.chunks, state.currentFile.received);
    const hash = await sha256ArrayBuffer(buffer);
    throwIfTransferCancelled();
    if (hash !== state.currentFile.sha256) {
      throw new Error(`文件 hash 校验失败: ${state.currentFile.fileName}`);
    }
    const result = await window.modSync.installModBuffer(els.modsDir.value, state.currentFile.item, buffer);
    addLog(`写入 ${result.fileName}${result.backupDir ? "，旧版本已备份" : ""}`);
    state.transferredBytes += state.currentFile.received;
    state.currentFile = null;
    return;
  }

  if (message.type === "transfer_done") {
    throwIfTransferCancelled();
    setProgress(100);
    els.transferState.textContent = "完成";
    setStatus("Done", "同步完成");
    els.retryBtn.disabled = true;
    state.transferActive = false;
    await refreshAfterTransfer();
    return;
  }

  if (message.type === "error") {
    throw new Error(message.message || "服务端传输错误");
  }

  if (message.type === "transfer_cancelled") {
    throw createCancelError();
  }
}

function receiveBinaryChunk(arrayBuffer) {
  if (state.cancelRequested) {
    return;
  }
  if (!state.currentFile) {
    showError(new Error("收到未知二进制块"));
    return;
  }
  if (!state.pendingChunk) {
    showError(new Error("收到缺少元数据的二进制块"));
    return;
  }
  if (state.pendingChunk.size !== arrayBuffer.byteLength) {
    showError(new Error(`分块大小不匹配: ${state.currentFile.fileName}`));
    return;
  }
  if (state.pendingChunk.offset !== state.currentFile.received) {
    showError(new Error(`分块 offset 不匹配: ${state.currentFile.fileName}`));
    return;
  }

  state.currentFile.chunks.push(arrayBuffer);
  state.currentFile.received += arrayBuffer.byteLength;
  state.pendingChunk = null;

  const totalBytes = state.activeTransferItems.reduce((sum, item) => sum + item.size, 0);
  const currentProgress = state.transferredBytes + state.currentFile.received;
  setProgress(totalBytes > 0 ? Math.min(99, Math.round((currentProgress / totalBytes) * 100)) : 0);
}

async function handleSignalMessage(raw) {
  const message = JSON.parse(raw);
  if (message.type === "transfer_cancelled") {
    throw createCancelError();
  }
  if (isTransferMessage(message)) {
    await handleDataMessage(message, state.activeTransferItems);
    return;
  }
  if (message.type === "ice_candidate" && state.peer) {
    await state.peer.addIceCandidate(message.candidate);
    return;
  }
  if (message.type === "manifest_enriched") {
    if (!state.transferActive) {
      await applyServerManifest(message.manifest || [], { keepSelection: true });
      addLog("服务端 mod 标识已后台补全，校验结果已刷新");
    }
    return;
  }
  if (message.type === "upload_file_done") {
    addLog(`服务端已确认写入: ${message.fileName}`);
    dispatchSignal(message);
    return;
  }
  if (message.type === "upload_transfer_done_ack") {
    addLog("服务端确认上传同步完成");
    dispatchSignal(message);
    return;
  }
  if (message.type === "error") {
    rejectSignalWaiters(new Error(message.message || "服务端错误"));
    throw new Error(message.message || "服务端错误");
  }
  dispatchSignal(message);
}

function waitForSignal(socket, type, timeoutMs = 15000) {
  const queuedIndex = state.signalQueue.findIndex(message => message.type === type);
  if (queuedIndex >= 0) {
    const [message] = state.signalQueue.splice(queuedIndex, 1);
    return Promise.resolve(message);
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`等待 ${type} 超时`));
    }, timeoutMs);

    const onClose = () => {
      cleanup();
      reject(new Error("信令连接已关闭"));
    };

    const waiter = { type, resolve, reject, cleanup: null };

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeEventListener("close", onClose);
      const index = state.signalWaiters.indexOf(waiter);
      if (index >= 0) {
        state.signalWaiters.splice(index, 1);
      }
    };

    waiter.cleanup = cleanup;
    state.signalWaiters.push(waiter);
    socket.addEventListener("close", onClose, { once: true });
  });
}

function dispatchSignal(message) {
  const waiter = state.signalWaiters.find(candidate => candidate.type === message.type);
  if (!waiter) {
    state.signalQueue.push(message);
    return;
  }
  waiter.cleanup?.();
  waiter.resolve(message);
}

function rejectSignalWaiters(error) {
  for (const waiter of [...state.signalWaiters]) {
    waiter.cleanup?.();
    waiter.reject(error);
  }
}

function resetSignalState() {
  state.signalQueue = [];
  rejectSignalWaiters(new Error("信令已重置"));
}

function sendSignal(socket, type, payload = {}) {
  socket.send(JSON.stringify({
    type,
    protocolVersion: 1,
    ...payload
  }));
}

function renderSummary() {
  els.serverCount.textContent = String(state.serverManifest.length);
  els.localCount.textContent = String(state.localManifest.length);
  els.downloadCount.textContent = String(getSelectedDownloadItems().length);
}

function renderResults() {
  els.resultsList.innerHTML = "";
  if (state.checkResults.length === 0) {
    els.resultsList.classList.add("empty");
    els.resultsList.textContent = state.reverseSync ? "服务端与本地一致" : "本地与服务端一致";
    return;
  }

  els.resultsList.classList.remove("empty");
  for (const result of state.checkResults) {
    const item = result.server || result.local;
    const canDownload = isDownloadResult(result);
    const downloadKey = canDownload ? getDownloadKey(item) : "";
    const row = document.createElement("div");
    row.className = `result-row${canDownload ? " selectable" : ""}`;
    row.innerHTML = `
      <label class="row-check" title="${canDownload ? "选择同步" : "无需同步"}">
        <input type="checkbox" data-download-key="${escapeHtml(downloadKey)}"
          ${canDownload && state.selectedDownloadKeys.has(downloadKey) ? "checked" : ""}
          ${canDownload ? "" : "disabled"}>
      </label>
      <span class="badge ${result.type}">${labels[result.type] || result.type}</span>
      <strong title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</strong>
      <span class="muted" title="${escapeHtml(item.fileName)}">${escapeHtml(item.fileName)}</span>
      <span class="muted">${escapeHtml(item.version)}</span>
      <span class="identity-tags">${renderIdentityTags(item)}</span>
    `;
    const checkbox = row.querySelector("input[data-download-key]");
    checkbox?.addEventListener("change", event => {
      if (event.target.checked) {
        state.selectedDownloadKeys.add(downloadKey);
      } else {
        state.selectedDownloadKeys.delete(downloadKey);
      }
      renderSummary();
      updateSyncButtons();
    });
    els.resultsList.append(row);
  }
}

function renderIdentityTags(item) {
  const tags = [
    `<span class="side-tag side-${escapeHtml(item.requiredSide || "both")}" title="${escapeHtml(item.requiredSideSource || "jar")}">${escapeHtml(sideLabels[item.requiredSide] || item.requiredSide || "双端")}</span>`
  ];

  if (item.modrinth) {
    tags.push(`<span class="platform-tag" title="${escapeHtml(item.modrinth.url || "")}">MR:${escapeHtml(item.modrinth.slug || item.modrinth.projectId)}</span>`);
  }
  if (item.curseforge) {
    tags.push(`<span class="platform-tag" title="${escapeHtml(item.curseforge.url || "")}">CF:${escapeHtml(item.curseforge.slug || item.curseforge.projectId)}</span>`);
  }

  if (tags.length === 1) {
    tags.push(`<span class="platform-tag" title="${escapeHtml(item.id)}">${escapeHtml(item.id)}</span>`);
  }
  return tags.join("");
}

async function refreshAfterTransfer() {
  state.localManifest = await window.modSync.scanModsDir(els.modsDir.value, {
    curseForgeApiKey: els.curseForgeApiKey.value
  });
  if (state.reverseSync) {
    state.checkResults = await window.modSync.diffManifestsReverse(state.localManifest, state.serverManifest);
    state.downloadItems = await window.modSync.getDownloadItemsReverse(state.checkResults);
  } else {
    state.checkResults = await window.modSync.diffManifests(state.localManifest, state.serverManifest);
    state.downloadItems = await window.modSync.getDownloadItems(state.checkResults);
  }
  selectDownloadItems(true, { render: false });
  renderSummary();
  renderResults();
  updateSyncButtons();
}

async function downloadSelectedFromRemote(selectedItems, mode) {
  const totalBytes = selectedItems.reduce((sum, item) => sum + item.size, 0);
  const remaining = [];
  state.transferredBytes = 0;
  els.transferState.textContent = "下载中";
  setStatus("Remote", mode === "auto" ? "正在从 Modrinth/CurseForge 拉取" : `正在从 ${sourceLabel(mode)} 拉取`);

  for (const item of selectedItems) {
    throwIfTransferCancelled();
    const sources = getRemoteSources(item, mode);
    let completed = false;
    let lastError = null;

    if (sources.length === 0 && mode !== "auto") {
      throw new Error(`${item.fileName} 缺少 ${sourceLabel(mode)} 下载标识`);
    }

    for (const source of sources) {
      throwIfTransferCancelled();
      try {
        addLog(`尝试从 ${sourceLabel(source)} 下载 ${item.fileName}`);
        const downloaded = await window.modSync.downloadRemoteMod(item, source, {
          curseForgeApiKey: els.curseForgeApiKey.value,
          transferId: state.currentTransferId
        });
        throwIfTransferCancelled();
        const arrayBuffer = normalizeArrayBuffer(downloaded.arrayBuffer);
        const result = await window.modSync.installModBuffer(els.modsDir.value, item, arrayBuffer);
        state.transferredBytes += item.size;
        setProgress(totalBytes > 0 ? Math.min(99, Math.round((state.transferredBytes / totalBytes) * 100)) : 0);
        addLog(`从 ${sourceLabel(source)} 写入 ${result.fileName}${result.backupDir ? "，旧版本已备份" : ""}`);
        completed = true;
        break;
      } catch (error) {
        lastError = error;
        addLog(`${sourceLabel(source)} 下载失败: ${error.message}`);
      }
    }

    if (!completed) {
      if (mode === "auto") {
        remaining.push(item);
        continue;
      }
      throw lastError || new Error(`${item.fileName} 无法从 ${sourceLabel(mode)} 下载`);
    }
  }

  if (remaining.length === 0) {
    setProgress(100);
    els.transferState.textContent = "完成";
    setStatus("Done", "同步完成");
    els.retryBtn.disabled = true;
    state.transferActive = false;
    await refreshAfterTransfer();
  }

  return { remaining };
}

async function startRelayTransfer(transferItems) {
  if (!state.socket || state.socket.readyState !== WebSocket.OPEN) {
    const address = await getSignalAddress();
    state.socket = await openAuthenticatedSocket(address.signalUrl, els.token.value);
  }

  state.activeTransferItems = transferItems;
  state.transferredBytes = 0;
  setStatus("FRP", "正在通过 FRP/端口映射中继传输");
  els.transferState.textContent = "传输中";
  throwIfTransferCancelled();
  sendSignal(state.socket, "relay_transfer_request", { files: transferItems });
}

async function startScpDownloadTransfer(transferItems) {
  const scp = getScpSettings();
  state.activeTransferItems = transferItems;
  state.transferredBytes = 0;
  setStatus("SCP", "正在通过 SCP/SSH 下载服务器 mod");
  els.transferState.textContent = "下载中";

  const totalBytes = transferItems.reduce((sum, item) => sum + item.size, 0);
  const downloaded = await window.modSync.downloadModsViaScp(scp.config, scp.remoteModsDir, transferItems, {
    transferId: state.currentTransferId
  });
  for (const file of downloaded) {
    throwIfTransferCancelled();
    const item = file.item || transferItems.find(candidate => candidate.sha256 === file.sha256 || candidate.fileName === file.fileName);
    const arrayBuffer = normalizeArrayBuffer(file.arrayBuffer);
    const result = await window.modSync.installModBuffer(els.modsDir.value, item, arrayBuffer);
    state.transferredBytes += item.size;
    setProgress(totalBytes > 0 ? Math.min(99, Math.round((state.transferredBytes / totalBytes) * 100)) : 0);
    addLog(`SCP 写入 ${result.fileName}${result.backupDir ? "，旧版本已备份" : ""}`);
  }

  setProgress(100);
  els.transferState.textContent = "完成";
  setStatus("Done", "SCP 同步完成");
  els.retryBtn.disabled = true;
  state.transferActive = false;
  await refreshAfterTransfer();
}

async function startUploadTransfer(transferItems) {
  if (!state.socket || state.socket.readyState !== WebSocket.OPEN) {
    const address = await getSignalAddress();
    state.socket = await openAuthenticatedSocket(address.signalUrl, els.token.value);
  }

  state.activeTransferItems = transferItems;
  state.transferredBytes = 0;
  setStatus("Upload", "正在向服务器上传 mod");
  els.transferState.textContent = "上传中";

  const totalBytes = transferItems.reduce((sum, item) => sum + item.size, 0);

  for (const item of transferItems) {
    throwIfTransferCancelled();
    try {
      addLog(`读取本地 ${item.fileName} (${formatBytes(item.size)})`);
      const arrayBuffer = await window.modSync.readLocalMod(els.modsDir.value, item);
      throwIfTransferCancelled();
      const data = new Uint8Array(arrayBuffer);

      sendSignal(state.socket, "upload_file_start", {
        fileName: item.fileName,
        sha256: item.sha256,
        size: item.size,
        item
      });
      await waitForUploadAck("upload_file_ready", item);
      throwIfTransferCancelled();

      const CHUNK_SIZE = 256 * 1024;
      let offset = 0;
      while (offset < data.length) {
        throwIfTransferCancelled();
        const end = Math.min(offset + CHUNK_SIZE, data.length);
        const chunk = data.subarray(offset, end);
        sendSignal(state.socket, "upload_file_chunk", {
          fileName: item.fileName,
          sha256: item.sha256,
          offset,
          size: chunk.length
        });
        state.socket.send(chunk);
        offset = end;

        while (state.socket.bufferedAmount > CHUNK_SIZE * 8) {
          throwIfTransferCancelled();
          await new Promise(resolve => setTimeout(resolve, 25));
        }
      }

      throwIfTransferCancelled();
      sendSignal(state.socket, "upload_file_end", {
        fileName: item.fileName,
        sha256: item.sha256,
        offset
      });
      await waitForUploadAck("upload_file_done", item);
      throwIfTransferCancelled();

      state.transferredBytes += item.size;
      setProgress(totalBytes > 0 ? Math.min(99, Math.round((state.transferredBytes / totalBytes) * 100)) : 0);
      addLog(`已上传 ${item.fileName}`);
    } catch (error) {
      addLog(`上传 ${item.fileName} 失败: ${error.message}`);
      throw error;
    }
  }

  sendSignal(state.socket, "upload_transfer_done");
  await waitForSignal(state.socket, "upload_transfer_done_ack");
  throwIfTransferCancelled();
  const response = await requestManifest(state.socket);
  await applyServerManifest(response.manifest || [], { keepSelection: false });
  await assertUploadedItemsPresent(transferItems);
  setProgress(100);
  els.transferState.textContent = "完成";
  setStatus("Done", "上传同步完成");
  els.retryBtn.disabled = true;
  state.transferActive = false;
  await refreshAfterTransfer();
}

async function startScpUploadTransfer(transferItems) {
  const scp = getScpSettings();
  state.activeTransferItems = transferItems;
  state.transferredBytes = 0;
  setStatus("SCP", "正在通过 SCP/SSH 上传客户端 mod");
  els.transferState.textContent = "上传中";

  const totalBytes = transferItems.reduce((sum, item) => sum + item.size, 0);
  const uploaded = await window.modSync.uploadModsViaScp(scp.config, scp.remoteModsDir, els.modsDir.value, transferItems, {
    transferId: state.currentTransferId
  });
  for (const file of uploaded) {
    throwIfTransferCancelled();
    state.transferredBytes += file.size || 0;
    setProgress(totalBytes > 0 ? Math.min(99, Math.round((state.transferredBytes / totalBytes) * 100)) : 0);
    addLog(`SCP 上传 ${file.fileName}`);
  }

  if (!state.socket || state.socket.readyState !== WebSocket.OPEN) {
    const address = await getSignalAddress();
    state.socket = await openAuthenticatedSocket(address.signalUrl, els.token.value);
  }
  const response = await requestManifest(state.socket);
  throwIfTransferCancelled();
  await applyServerManifest(response.manifest || [], { keepSelection: false });
  await assertUploadedItemsPresent(transferItems);

  setProgress(100);
  els.transferState.textContent = "完成";
  setStatus("Done", "SCP 上传同步完成");
  els.retryBtn.disabled = true;
  state.transferActive = false;
  await refreshAfterTransfer();
}

async function assertUploadedItemsPresent(transferItems) {
  const remaining = await window.modSync.getDownloadItemsReverse(state.checkResults);
  const uploadedHashes = new Set(transferItems.map(item => item.sha256));
  const stillMissing = remaining.filter(item => uploadedHashes.has(item.sha256));
  if (stillMissing.length > 0) {
    throw new Error(`上传后服务端校验仍不一致: ${stillMissing.map(item => item.fileName).join(", ")}`);
  }
}

async function waitForUploadAck(type, item) {
  const ack = await waitForSignal(state.socket, type);
  throwIfTransferCancelled();
  if (ack.sha256 && ack.sha256 !== item.sha256) {
    throw new Error(`服务端确认文件不匹配: ${item.fileName}`);
  }
  if (ack.fileName && ack.fileName !== item.fileName) {
    throw new Error(`服务端确认文件名不匹配: ${item.fileName}`);
  }
  return ack;
}

function getRemoteSources(item, mode) {
  const sources = mode === "auto" ? ["modrinth", "curseforge"] : [mode];
  return sources.filter(source => {
    if (source === "modrinth") {
      return Boolean(item.modrinth?.versionId || item.sha1);
    }
    if (source === "curseforge") {
      return Boolean(item.curseforge?.fileId || item.identifiers?.some(identifier => identifier.platform === "curseforge" && identifier.versionId));
    }
    return false;
  });
}

async function testScpConnection() {
  fillDefaultScpHost();
  const scp = getScpSettings();
  setBusy(true);
  try {
    setStatus("SCP", "正在测试 SCP/SSH 连接");
    await window.modSync.testScpConnection(scp.config, scp.remoteModsDir);
    setStatus("Ready", "SCP/SSH 连接可用");
    addLog("SCP/SSH 连接测试成功");
  } finally {
    setBusy(false);
  }
}

function getScpSettings() {
  fillDefaultScpHost();
  const config = {
    host: els.scpHost.value.trim(),
    port: Number(els.scpPort.value || 22),
    username: els.scpUsername.value.trim(),
    authMethod: els.scpAuthMethod.value,
    password: els.scpPassword.value,
    privateKeyPath: els.scpPrivateKeyPath.value.trim(),
    passphrase: els.scpPassphrase.value
  };
  const remoteModsDir = els.scpRemoteModsDir.value.trim();
  if (!config.host) {
    throw new Error("请输入 SSH Host");
  }
  if (!config.username) {
    throw new Error("请输入 SSH 用户名");
  }
  if (!remoteModsDir) {
    throw new Error("请输入 Remote Mods Dir");
  }
  if (config.authMethod === "password" && !config.password) {
    throw new Error("请输入 SSH 密码");
  }
  if (config.authMethod === "privateKey" && !config.privateKeyPath) {
    throw new Error("请输入 SSH 私钥路径");
  }
  return { config, remoteModsDir };
}

function fillDefaultScpHost() {
  if (els.scpHost.value.trim() || !els.serverAddress.value.trim()) {
    return;
  }
  els.scpHost.value = deriveHostFromServerAddress(els.serverAddress.value);
}

async function getSignalAddress() {
  const frpAddress = els.frpAddress.value.trim();
  const addressInput = frpAddress || els.serverAddress.value;
  const address = await window.modSync.parseServerAddress(addressInput);
  if (frpAddress) {
    addLog(`使用 FRP 通信地址: ${address.host}:${address.port}`);
  }
  return address;
}

function deriveHostFromServerAddress(input) {
  const raw = String(input || "").trim();
  if (!raw) {
    return "";
  }
  try {
    const normalized = /^[a-z]+:\/\//i.test(raw) ? raw : `ws://${raw}`;
    return new URL(normalized).hostname;
  } catch {
    return raw.replace(/^\[/, "").replace(/\](:\d+)?$/, "").replace(/:\d+$/, "");
  }
}

function isDownloadResult(result) {
  return result.type === "missing" || result.type === "version_mismatch" || result.type === "hash_mismatch";
}

function isTransferMessage(message) {
  return message.type === "file_start"
    || message.type === "file_chunk"
    || message.type === "file_end"
    || message.type === "transfer_done";
}

function getDownloadKey(item) {
  return item.sha256 || `${item.loader}:${item.id}:${item.fileName}`;
}

function getSelectedDownloadItems() {
  return state.downloadItems.filter(item => state.selectedDownloadKeys.has(getDownloadKey(item)));
}

function selectDownloadItems(selected, options = {}) {
  state.selectedDownloadKeys = selected
    ? new Set(state.downloadItems.map(item => getDownloadKey(item)))
    : new Set();
  renderSummary();
  updateSyncButtons();
  if (options.render !== false) {
    renderResults();
  }
}

function updateSyncButtons() {
  const selectedCount = getSelectedDownloadItems().length;
  const hasDownloadItems = state.downloadItems.length > 0;
  els.syncBtn.disabled = state.isBusy || state.transferActive || selectedCount === 0;
  els.syncBtn.textContent = state.reverseSync ? "上传已选" : "同步已选";
  els.selectAllBtn.disabled = state.isBusy || state.transferActive || !hasDownloadItems;
  els.selectNoneBtn.disabled = state.isBusy || state.transferActive || selectedCount === 0;
  els.cancelTransferBtn.disabled = !state.transferActive || state.cancelRequested;
  els.retryBtn.disabled = state.transferActive || state.downloadItems.length === 0 || !state.lastTransferArgs;
}

function sourceLabel(source) {
  if (source === "modrinth") {
    return "Modrinth";
  }
  if (source === "curseforge") {
    return "CurseForge";
  }
  if (source === "frp") {
    return "FRP 中继";
  }
  if (source === "scp") {
    return "SCP/SSH";
  }
  if (source === "server") {
    return "服务器传输";
  }
  return "P2P";
}

function normalizeArrayBuffer(value) {
  if (value instanceof ArrayBuffer) {
    return value;
  }
  if (ArrayBuffer.isView(value)) {
    return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
  }
  if (value?.type === "Buffer" && Array.isArray(value.data)) {
    return new Uint8Array(value.data).buffer;
  }
  throw new Error("远端下载未返回有效文件内容");
}

function scheduleIpv4Fallback() {
  if (state.ipv4FallbackTimer) {
    return;
  }
  state.ipv4FallbackTimer = setTimeout(() => {
    addLog("IPv6 未连通，放行 IPv4 candidates");
    flushIpv4Candidates();
  }, 5000);
}

function flushIpv4Candidates() {
  clearTimeout(state.ipv4FallbackTimer);
  state.ipv4FallbackTimer = null;
  for (const candidate of state.pendingIpv4Candidates.splice(0)) {
    sendSignal(state.socket, "ice_candidate", { candidate });
  }
}

function isIpv4Candidate(candidateLine) {
  return /\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(candidateLine || "");
}

function requireInput() {
  if (!els.serverAddress.value.trim()) {
    throw new Error("请输入服务器地址");
  }
  if (!els.token.value) {
    throw new Error("请输入共享 Token");
  }
  if (!els.modsDir.value) {
    throw new Error("请选择或输入本地 mods 目录");
  }
}

async function cancelCurrentTransfer() {
  if (!state.transferActive) {
    return;
  }

  const transferId = state.currentTransferId;
  state.cancelRequested = true;
  setStatus("Cancelling", "正在中断当前传输");
  els.transferState.textContent = "正在中断";
  updateSyncButtons();

  try {
    if (state.socket?.readyState === WebSocket.OPEN) {
      sendSignal(state.socket, "transfer_cancel");
    }
  } catch {
    // The socket may already be closing; local cleanup below still stops this side.
  }

  resetPeer();
  closeSocket();

  if (transferId) {
    await window.modSync.cancelTransfer?.(transferId).catch(() => {});
  }

  finishCancelledTransfer();
}

function finishCancelledTransfer() {
  state.transferActive = false;
  state.currentTransferId = null;
  setBusy(false);
  setStatus("Cancelled", "当前传输已中断");
  els.transferState.textContent = "已中断";
  els.retryBtn.disabled = false;
  updateSyncButtons();
  if (!state.cancelHandled) {
    addLog("传输已中断，可调整选择后重试");
    state.cancelHandled = true;
  }
}

function createTransferId() {
  if (crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `transfer-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function throwIfTransferCancelled() {
  if (state.cancelRequested) {
    throw createCancelError();
  }
}

function createCancelError() {
  const error = new Error("传输已中断");
  error.name = "AbortError";
  return error;
}

function isCancelError(error) {
  return error?.name === "AbortError" || String(error?.message || "").includes("传输已中断");
}

function setBusy(isBusy) {
  state.isBusy = isBusy;
  els.checkBtn.disabled = isBusy;
  els.selectDirBtn.disabled = isBusy;
  els.testScpBtn.disabled = isBusy;
  updateSyncButtons();
}

function setStatus(stateText, detail) {
  els.connectionState.textContent = stateText;
  els.statusText.textContent = detail;
}

function showError(error) {
  if (isCancelError(error) || state.cancelRequested) {
    finishCancelledTransfer();
    return;
  }
  state.transferActive = false;
  state.cancelRequested = false;
  state.cancelHandled = false;
  state.currentTransferId = null;
  setStatus("Error", error.message);
  els.transferState.textContent = "失败";
  addLog(`ERROR: ${error.message}`);
  setBusy(false);
}

function addLog(line) {
  const div = document.createElement("div");
  div.textContent = `[${new Date().toLocaleTimeString()}] ${line}`;
  els.transferLog.append(div);
  els.transferLog.scrollTop = els.transferLog.scrollHeight;
}

function resetTransferUi() {
  closeSocket();
  resetPeer();
  state.checkResults = [];
  state.downloadItems = [];
  state.localManifest = [];
  state.serverManifest = [];
  state.selectedDownloadKeys = new Set();
  state.activeTransferItems = [];
  state.currentTransferId = null;
  state.cancelRequested = false;
  state.cancelHandled = false;
  state.transferActive = false;
  els.transferState.textContent = "未开始";
  els.transferLog.innerHTML = "";
  resetProgress();
  renderSummary();
  renderResults();
  updateSyncButtons();
}

function resetPeer() {
  clearTimeout(state.ipv4FallbackTimer);
  state.ipv4FallbackTimer = null;
  state.pendingIpv4Candidates = [];
  state.dataChannel?.close?.();
  state.peer?.close?.();
  state.dataChannel = null;
  state.peer = null;
  state.currentFile = null;
  state.pendingChunk = null;
  state.transferredBytes = 0;
  state.activeTransferItems = [];
}

function closeSocket() {
  if (state.socket && state.socket.readyState === WebSocket.OPEN) {
    state.socket.close();
  }
  state.socket = null;
}

function resetProgress() {
  setProgress(0);
}

function setProgress(percent) {
  const safePercent = Math.max(0, Math.min(100, percent));
  els.progressFill.style.width = `${safePercent}%`;
  els.progressText.textContent = `${safePercent}%`;
}

function mergeChunks(chunks, totalLength) {
  const target = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    const bytes = new Uint8Array(chunk);
    target.set(bytes, offset);
    offset += bytes.byteLength;
  }
  return target.buffer;
}

async function sha256ArrayBuffer(arrayBuffer) {
  const digest = await crypto.subtle.digest("SHA-256", arrayBuffer);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB`;
  }
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
