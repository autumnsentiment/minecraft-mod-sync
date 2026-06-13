import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadServerConfig } from "../src/server/config.js";

test("loads server config and rejects sample token", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mod-sync-"));
  try {
    const modsDir = path.join(dir, "mods");
    await mkdir(modsDir);

    const validConfig = path.join(dir, "server.json");
    await writeFile(validConfig, JSON.stringify({
      modsDir,
      listenPort: 24455,
      sharedToken: "secret"
    }));

    const loaded = await loadServerConfig(validConfig);
    assert.equal(loaded.listenPort, 24455);
    assert.equal(loaded.sharedToken, "secret");

    const invalidConfig = path.join(dir, "invalid.json");
    await writeFile(invalidConfig, JSON.stringify({
      modsDir,
      sharedToken: "replace-with-a-private-token"
    }));

    await assert.rejects(() => loadServerConfig(invalidConfig), /示例值/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects missing and placeholder server mods directories", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mod-sync-"));
  try {
    const missingConfig = path.join(dir, "missing.json");
    await writeFile(missingConfig, JSON.stringify({
      modsDir: path.join(dir, "missing-mods"),
      sharedToken: "secret"
    }));

    await assert.rejects(() => loadServerConfig(missingConfig), /modsDir does not exist/);

    const placeholderConfig = path.join(dir, "placeholder.json");
    await writeFile(placeholderConfig, JSON.stringify({
      modsDir: "/path/to/minecraft/server/mods",
      sharedToken: "secret"
    }));

    await assert.rejects(() => loadServerConfig(placeholderConfig), /example placeholder/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
