import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { sha256Buffer } from "../src/shared/crypto.js";
import { createStoredZip } from "./zip-fixtures.js";
import {
  downloadModsViaScp,
  joinRemotePath,
  testScpConnection,
  uploadModsViaScp,
  validateScpConfig
} from "../src/shared/scp-transfer.js";

test("validates SCP configuration", () => {
  assert.throws(() => validateScpConfig({}), /SSH Host/);
  assert.throws(() => validateScpConfig({ host: "host", username: "u", password: "p", port: 70000 }), /端口/);
  assert.throws(() => validateScpConfig({ host: "host", username: "u", authMethod: "privateKey" }), /私钥/);
  assert.equal(validateScpConfig({ host: "host", username: "u", password: "p" }).port, 22);
});

test("joins Linux and Windows remote mod paths safely", () => {
  assert.equal(joinRemotePath("/srv/mc/mods", "a.jar"), "/srv/mc/mods/a.jar");
  assert.equal(joinRemotePath("D:/server/mods/", "nested\\b.jar"), "D:/server/mods/b.jar");
});

test("tests SCP connection and remote mods directory", async () => {
  const calls = [];
  await testScpConnection({ host: "host", username: "u", password: "p" }, "/mods", {
    createClient: () => mockSftp({ calls })
  });
  assert.deepEqual(calls.map(call => call[0]), ["connect", "stat", "end"]);
});

test("rejects SCP downloads with a mismatched sha256", async () => {
  const body = Buffer.from("wrong");
  await assert.rejects(
    () => downloadModsViaScp(
      { host: "host", username: "u", password: "p" },
      "/mods",
      [{ fileName: "a.jar", sha256: "expected", size: body.length }],
      { createClient: () => mockSftp({ files: new Map([["/mods/a.jar", body]]) }) }
    ),
    /校验失败/
  );
});

test("uploads selected mods through a temporary remote file before rename", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mod-sync-scp-"));
  try {
    const jar = createStoredZip([
      ["fabric.mod.json", JSON.stringify({ id: "client-mod", name: "Client Mod", version: "1.0.0" })]
    ]);
    await writeFile(path.join(dir, "client-mod.jar"), jar);
    const sha256 = sha256Buffer(jar);
    const calls = [];
    const files = new Map();

    const result = await uploadModsViaScp(
      { host: "host", username: "u", password: "p" },
      "/mods",
      dir,
      [{ fileName: "client-mod.jar", sha256, size: jar.length }],
      { createClient: () => mockSftp({ calls, files }) }
    );

    assert.equal(result[0].remotePath, "/mods/client-mod.jar");
    assert.equal(files.get("/mods/client-mod.jar").toString("hex"), jar.toString("hex"));
    assert.deepEqual(calls.map(call => call[0]), ["connect", "mkdir", "put", "posixRename", "end"]);
    assert.equal(calls[2][2], "/mods/.mod-sync-upload/client-mod.jar.tmp");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("aborts SCP download and closes the SFTP session", async () => {
  const calls = [];
  const controller = new AbortController();

  await assert.rejects(
    () => downloadModsViaScp(
      { host: "host", username: "u", password: "p" },
      "/mods",
      [{ fileName: "a.jar", sha256: "expected", size: 4 }],
      {
        signal: controller.signal,
        createClient: () => ({
          async connect(config) {
            calls.push(["connect", config]);
          },
          async get(remotePath) {
            calls.push(["get", remotePath]);
            controller.abort();
            await new Promise(resolve => setTimeout(resolve, 0));
            return Buffer.from("body");
          },
          async end() {
            calls.push(["end"]);
          }
        })
      }
    ),
    /传输已中断/
  );

  assert.deepEqual(calls.map(call => call[0]), ["connect", "get", "end", "end"]);
});

function mockSftp({ calls = [], files = new Map() } = {}) {
  return {
    async connect(config) {
      calls.push(["connect", config]);
    },
    async stat(remotePath) {
      calls.push(["stat", remotePath]);
      return { isDirectory: true };
    },
    async mkdir(remotePath, recursive) {
      calls.push(["mkdir", remotePath, recursive]);
    },
    async get(remotePath) {
      calls.push(["get", remotePath]);
      return files.get(remotePath);
    },
    async put(buffer, remotePath) {
      calls.push(["put", buffer, remotePath]);
      files.set(remotePath, Buffer.from(buffer));
    },
    async posixRename(from, to) {
      calls.push(["posixRename", from, to]);
      files.set(to, files.get(from));
      files.delete(from);
    },
    async end() {
      calls.push(["end"]);
    }
  };
}
