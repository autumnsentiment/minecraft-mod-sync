import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { sendTransferFiles } from "../src/server/file-transfer.js";

test("sends files through the relay transfer protocol", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mod-sync-relay-"));
  try {
    const filePath = path.join(dir, "mod-a.jar");
    const body = Buffer.from("relay-body");
    await writeFile(filePath, body);

    const jsonMessages = [];
    const binaryMessages = [];
    await sendTransferFiles({
      files: [{ fileName: "mod-a.jar", sha256: "sha256-a" }],
      findFile: async () => ({
        filePath,
        fileName: "mod-a.jar",
        sha256: "sha256-a",
        size: body.length
      }),
      sendJson: (type, payload = {}) => jsonMessages.push({ type, ...payload }),
      sendBinary: chunk => binaryMessages.push(Buffer.from(chunk)),
      getBufferedAmount: () => 0
    });

    assert.deepEqual(jsonMessages.map(message => message.type), [
      "file_start",
      "file_chunk",
      "file_end",
      "transfer_done"
    ]);
    assert.equal(jsonMessages[0].fileName, "mod-a.jar");
    assert.equal(jsonMessages[1].offset, 0);
    assert.equal(Buffer.concat(binaryMessages).toString("utf8"), "relay-body");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("stops relay transfer when aborted", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mod-sync-relay-abort-"));
  try {
    const filePath = path.join(dir, "mod-a.jar");
    await writeFile(filePath, Buffer.alloc(1024 * 1024, 7));

    const controller = new AbortController();
    const jsonMessages = [];
    const binaryMessages = [];
    await sendTransferFiles({
      files: [{ fileName: "mod-a.jar", sha256: "sha256-a" }],
      findFile: async () => ({
        filePath,
        fileName: "mod-a.jar",
        sha256: "sha256-a",
        size: 1024 * 1024
      }),
      sendJson: (type, payload = {}) => jsonMessages.push({ type, ...payload }),
      sendBinary: chunk => {
        binaryMessages.push(Buffer.from(chunk));
        controller.abort();
      },
      getBufferedAmount: () => 0,
      signal: controller.signal
    });

    assert.equal(jsonMessages.at(-1).type, "transfer_cancelled");
    assert.equal(binaryMessages.length, 1);
    assert.equal(jsonMessages.some(message => message.type === "transfer_done"), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
