import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { WebSocket } from "ws";
import { startServer } from "../src/server/service.js";
import { hmacToken } from "../src/shared/crypto.js";
import { makeMessage } from "../src/shared/protocol.js";

test("server treats text frames as signal messages before any binary upload", async () => {
  const modsDir = await mkdtemp(path.join(os.tmpdir(), "mod-sync-signal-"));
  const logErrors = [];
  let server;
  let ws;

  try {
    server = await startServer({
      modsDir,
      listenHost: "127.0.0.1",
      listenPort: 0,
      sharedToken: "secret",
      iceServers: [],
      offline: true
    }, {
      info() {},
      warn() {},
      error(error) {
        logErrors.push(String(error?.message || error));
      }
    });

    const address = server.address();
    ws = new WebSocket(`ws://127.0.0.1:${address.port}/signal`);
    const challengePromise = waitForMessage(ws, "auth_challenge");
    await waitForOpen(ws);

    const challenge = await challengePromise;
    const hmac = hmacToken("secret", challenge.nonce);
    sendTextBuffer(ws, "auth_response", { hmac });

    const auth = await waitForMessage(ws, "auth_ok");
    assert.equal(auth.type, "auth_ok");

    sendTextBuffer(ws, "manifest_request");
    const manifest = await waitForMessage(ws, "manifest_response");
    assert.deepEqual(manifest.manifest, []);
    assert.deepEqual(logErrors, []);
  } finally {
    ws?.close();
    await server?.close?.();
    await rm(modsDir, { recursive: true, force: true });
  }
});

test("server returns the local manifest before remote identity lookup finishes", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = () => new Promise(() => {});

  const modsDir = await mkdtemp(path.join(os.tmpdir(), "mod-sync-fast-manifest-"));
  let server;
  let ws;

  try {
    await writeFile(path.join(modsDir, "plain.jar"), Buffer.from("not-a-real-zip"));
    server = await startServer({
      modsDir,
      listenHost: "127.0.0.1",
      listenPort: 0,
      sharedToken: "secret",
      iceServers: [],
      identityTimeoutMs: 100
    }, {
      info() {},
      warn() {},
      error() {}
    });

    const address = server.address();
    ws = new WebSocket(`ws://127.0.0.1:${address.port}/signal`);
    const challengePromise = waitForMessage(ws, "auth_challenge");
    await waitForOpen(ws);

    const challenge = await challengePromise;
    sendTextBuffer(ws, "auth_response", { hmac: hmacToken("secret", challenge.nonce) });
    await waitForMessage(ws, "auth_ok");

    sendTextBuffer(ws, "manifest_request");
    const manifest = await waitForMessage(ws, "manifest_response", 1000);
    assert.equal(manifest.manifest.length, 1);
    assert.equal(manifest.manifest[0].fileName, "plain.jar");
  } finally {
    ws?.close();
    await server?.close?.();
    await rm(modsDir, { recursive: true, force: true });
  }
});

function waitForOpen(ws) {
  return new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
}

function waitForMessage(ws, type, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => cleanup(reject, new Error(`timed out waiting for ${type}`)), timeoutMs);

    const onMessage = data => {
      let message;
      try {
        message = JSON.parse(String(data));
      } catch (error) {
        cleanup(reject, error);
        return;
      }
      if (message.type === type) {
        cleanup(resolve, message);
      }
    };

    const onError = error => cleanup(reject, error);
    const onClose = () => cleanup(reject, new Error("socket closed"));

    function cleanup(settle, value) {
      clearTimeout(timer);
      ws.off("message", onMessage);
      ws.off("error", onError);
      ws.off("close", onClose);
      settle(value);
    }

    ws.on("message", onMessage);
    ws.once("error", onError);
    ws.once("close", onClose);
  });
}

function sendTextBuffer(ws, type, payload = {}) {
  const json = JSON.stringify(makeMessage(type, payload));
  ws.send(Buffer.from(json, "utf8"), { binary: false });
}
