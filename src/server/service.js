import http from "node:http";
import { WebSocketServer } from "ws";
import { makeNonce, hmacToken, constantTimeEqualHex, sha256Buffer } from "../shared/crypto.js";
import { DEFAULT_SIGNAL_PORT, PROTOCOL_VERSION, SIGNAL_PATH } from "../shared/constants.js";
import { scanModsDirectory, toPublicManifest } from "../shared/manifest.js";
import { makeMessage, parseSignalMessage, assertProtocolVersion } from "../shared/protocol.js";
import { enrichModIdentities } from "../shared/mod-identity.js";
import { createServerPeer } from "./webrtc-server.js";
import { sendTransferFiles } from "./file-transfer.js";
import { installModBuffer } from "../shared/file-ops.js";

export async function startServer(config, log = console) {
  const runtime = {
    manifest: [],
    manifestLoadedAt: 0,
    manifestSignature: "",
    enrichPromise: null
  };

  const httpServer = http.createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, protocolVersion: PROTOCOL_VERSION }));
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });

  const wss = new WebSocketServer({ server: httpServer, path: SIGNAL_PATH });

  wss.on("connection", ws => {
    const session = {
      authenticated: false,
      nonce: makeNonce(),
      peer: null,
      uploadFile: null,
      transferController: null
    };

    send(ws, "auth_challenge", {
      nonce: session.nonce,
      iceServers: config.iceServers
    });

    ws.on("message", async (raw, isBinary) => {
      if (isBinary) {
        receiveUploadBinary(session, raw, log);
        return;
      }

      try {
        const message = parseSignalMessage(raw);
        assertProtocolVersion(message);

        if (message.type === "auth_response") {
          const expected = hmacToken(config.sharedToken, session.nonce);
          session.authenticated = constantTimeEqualHex(message.hmac, expected);
          send(ws, session.authenticated ? "auth_ok" : "error", session.authenticated ? {} : { message: "Token 无效" });
          if (!session.authenticated) {
            ws.close(1008, "invalid token");
          }
          return;
        }

        if (!session.authenticated) {
          send(ws, "error", { message: "未鉴权" });
          return;
        }

        if (message.type === "transfer_cancel") {
          session.transferController?.abort();
          session.transferController = null;
          session.uploadFile = null;
          send(ws, "transfer_cancelled", { message: "传输已中断" });
          return;
        }

        if (message.type === "manifest_request") {
          await refreshManifest({ runtime, config, log });
          send(ws, "manifest_response", {
            manifest: toPublicManifest(runtime.manifest),
            iceServers: config.iceServers,
            loadedAt: runtime.manifestLoadedAt
          });
          scheduleManifestEnrichment({
            runtime,
            config,
            log,
            notify: (type, payload = {}) => send(ws, type, payload)
          });
          return;
        }

        if (message.type === "relay_transfer_request") {
          if (runtime.manifest.length === 0) {
            await refreshManifest({ runtime, config, log });
          }
          session.transferController?.abort();
          session.transferController = new AbortController();
          await sendTransferFiles({
            files: message.files || [],
            findFile: item => findManifestFile(runtime.manifest, item),
            sendJson: (type, payload = {}) => send(ws, type, payload),
            sendBinary: chunk => {
              if (ws.readyState === 1) {
                ws.send(chunk);
              }
            },
            getBufferedAmount: () => ws.bufferedAmount,
            signal: session.transferController.signal,
            log
          });
          session.transferController = null;
          return;
        }

        if (message.type === "webrtc_offer") {
          session.peer?.close?.();
          session.peer = await createServerPeer({
            offer: message.offer,
            iceServers: config.iceServers,
            sendSignal: payload => ws.send(JSON.stringify(payload)),
            findFile: item => findManifestFile(runtime.manifest, item),
            log
          });
          send(ws, "webrtc_answer", { answer: session.peer.answer });
          return;
        }

        if (message.type === "ice_candidate") {
          await session.peer?.addIceCandidate?.(message.candidate);
          return;
        }

        if (message.type === "upload_file_start") {
          session.uploadFile = {
            fileName: message.fileName,
            sha256: message.sha256,
            size: message.size,
            manifestItem: message.item || null,
            received: 0,
            chunks: [],
            pendingChunk: null
          };
          log.info?.(`接收上传: ${message.fileName} (${message.size} bytes)`);
          send(ws, "upload_file_ready", { fileName: message.fileName, sha256: message.sha256 });
          return;
        }

        if (message.type === "upload_file_chunk") {
          if (!session.uploadFile) {
            send(ws, "error", { message: "未开始上传文件" });
            return;
          }
          session.uploadFile.pendingChunk = message;
          return;
        }

        if (message.type === "upload_file_end") {
          if (!session.uploadFile) {
            send(ws, "error", { message: "未开始上传文件" });
            return;
          }
          const uploadFile = session.uploadFile;
          if (uploadFile.received !== message.offset) {
            session.uploadFile = null;
            send(ws, "error", { message: `上传文件 offset 不匹配: ${uploadFile.fileName}` });
            return;
          }
          const buffer = mergeChunks(uploadFile.chunks, uploadFile.received);
          const hash = sha256Buffer(buffer);
          if (hash !== uploadFile.sha256) {
            session.uploadFile = null;
            send(ws, "error", { message: `上传文件 hash 校验失败: ${uploadFile.fileName}` });
            return;
          }

          try {
            await installUploadedMod(config.modsDir, {
              fileName: uploadFile.fileName,
              sha256: uploadFile.sha256,
              size: uploadFile.size,
              manifestItem: uploadFile.manifestItem
            }, buffer);
            log.info?.(`上传写入: ${uploadFile.fileName}`);
            send(ws, "upload_file_done", { fileName: uploadFile.fileName, sha256: uploadFile.sha256 });
          } catch (installError) {
            session.uploadFile = null;
            send(ws, "error", { message: `写入失败: ${installError.message}` });
            return;
          }
          session.uploadFile = null;
          return;
        }

        if (message.type === "upload_transfer_done") {
          await refreshManifest({ runtime, config, log });
          log.info?.("上传同步完成");
          send(ws, "upload_transfer_done_ack");
          scheduleManifestEnrichment({ runtime, config, log });
          return;
        }
      } catch (error) {
        log.error?.(error);
        send(ws, "error", { message: error.message });
      }
    });

    ws.on("close", () => {
      session.transferController?.abort();
      session.peer?.close?.();
    });
  });

  const listenPort = config.listenPort ?? DEFAULT_SIGNAL_PORT;
  const listenHost = String(config.listenHost || "").trim();

  await new Promise(resolve => {
    if (listenHost) {
      httpServer.listen(listenPort, listenHost, resolve);
      return;
    }
    httpServer.listen(listenPort, resolve);
  });

  log.info?.(`Mod Sync server listening on ${listenHost || "IPv4+IPv6"}:${listenPort}`);
  log.info?.(`Mods directory: ${config.modsDir}`);

  return {
    close: () => new Promise(resolve => {
      wss.close(() => {
        httpServer.close(resolve);
      });
    }),
    address: () => httpServer.address()
  };
}

async function refreshManifest({ runtime, config, log }) {
  runtime.manifest = await scanModsDirectory(config.modsDir);
  runtime.manifestLoadedAt = Date.now();
  runtime.manifestSignature = manifestSignature(runtime.manifest);
  log.info?.(`已读取服务端 mod 列表: ${runtime.manifest.length} 个`);
}

function scheduleManifestEnrichment({ runtime, config, log, notify }) {
  if (isIdentityLookupDisabled(config) || runtime.enrichPromise || runtime.manifest.length === 0) {
    return;
  }

  const baseManifest = runtime.manifest;
  const baseSignature = runtime.manifestSignature;
  const identityTimeoutMs = Number(config.identityTimeoutMs || 5000);

  runtime.enrichPromise = enrichModIdentities(baseManifest, {
    ...config,
    timeoutMs: identityTimeoutMs,
    suppressCurseForgeApiKeyWarning: true
  })
    .then(enriched => {
      if (runtime.manifestSignature !== baseSignature) {
        return;
      }
      runtime.manifest = enriched.manifest;
      runtime.manifestLoadedAt = Date.now();
      for (const warning of enriched.warnings) {
        log.warn?.(warning);
        log.info?.(warning);
      }
      notify?.("manifest_enriched", {
        manifest: toPublicManifest(runtime.manifest),
        loadedAt: runtime.manifestLoadedAt
      });
    })
    .catch(error => {
      log.warn?.(`远程 mod 标识补全失败: ${error.message}`);
      log.info?.(`远程 mod 标识补全失败: ${error.message}`);
    })
    .finally(() => {
      runtime.enrichPromise = null;
    });
}

function isIdentityLookupDisabled(config) {
  return config.offline === true
    || config.identityLookup === false
    || String(config.identityLookup || "").toLowerCase() === "off";
}

function manifestSignature(manifest) {
  return manifest
    .map(item => `${item.fileName}:${item.size}:${item.sha256}`)
    .sort()
    .join("|");
}

function send(ws, type, payload = {}) {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(makeMessage(type, payload)));
  }
}

function findManifestFile(manifest, item) {
  return manifest.find(serverItem => {
    return serverItem.sha256 === item.sha256 || serverItem.fileName === item.fileName;
  });
}

function receiveUploadBinary(session, raw, log) {
  if (!session.uploadFile) {
    log.error?.("收到上传二进制块但没有活动上传文件");
    return;
  }
  if (!session.uploadFile.pendingChunk) {
    log.error?.("收到上传二进制块但缺少元数据");
    return;
  }

  const chunk = session.uploadFile.pendingChunk;
  const arrayBuffer = toBuffer(raw);

  if (chunk.size !== arrayBuffer.length) {
    log.error?.(`上传分块大小不匹配: ${session.uploadFile.fileName}`);
    session.uploadFile = null;
    return;
  }
  if (chunk.offset !== session.uploadFile.received) {
    log.error?.(`上传分块 offset 不匹配: ${session.uploadFile.fileName}`);
    session.uploadFile = null;
    return;
  }

  session.uploadFile.chunks.push(arrayBuffer);
  session.uploadFile.received += arrayBuffer.length;
  session.uploadFile.pendingChunk = null;
}

function toBuffer(raw) {
  if (Buffer.isBuffer(raw)) {
    return raw;
  }
  if (raw instanceof ArrayBuffer) {
    return Buffer.from(raw);
  }
  if (ArrayBuffer.isView(raw)) {
    return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  return Buffer.from(raw);
}

function mergeChunks(chunks, totalLength) {
  const buffer = Buffer.alloc(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    chunk.copy(buffer, offset);
    offset += chunk.length;
  }
  return buffer;
}

export async function installUploadedMod(modsDir, uploadItem, buffer) {
  return installModBuffer(modsDir, uploadItem.manifestItem || uploadItem, buffer);
}
