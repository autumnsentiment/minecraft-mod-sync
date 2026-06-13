import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { scanModsDirectory } from "../src/shared/manifest.js";

test("reports a readable error when mods directory is missing", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mod-sync-"));
  try {
    await assert.rejects(
      () => scanModsDirectory(path.join(dir, "missing-mods")),
      /mods directory does not exist/
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("keeps scanning when a jar cannot be parsed as zip metadata", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mod-sync-"));
  try {
    await writeFile(path.join(dir, "broken.jar"), Buffer.from("this is not a zip archive"));

    const manifest = await scanModsDirectory(dir);
    assert.equal(manifest.length, 1);
    assert.equal(manifest[0].loader, "unknown");
    assert.equal(manifest[0].fileName, "broken.jar");
    assert.match(manifest[0].sha256, /^[a-f0-9]{64}$/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
