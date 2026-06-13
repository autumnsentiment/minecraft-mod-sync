import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { installUploadedMod } from "../src/server/service.js";
import { sha256Buffer } from "../src/shared/crypto.js";
import { createStoredZip } from "./zip-fixtures.js";

test("server upload install backs up matching old mod by manifest identity", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mod-sync-upload-"));
  try {
    const oldJar = createStoredZip([
      ["fabric.mod.json", JSON.stringify({ id: "shared-lib", name: "Shared Lib", version: "1.0.0" })]
    ]);
    const newJar = createStoredZip([
      ["fabric.mod.json", JSON.stringify({ id: "shared-lib", name: "Shared Lib", version: "2.0.0" })]
    ]);

    await writeFile(path.join(dir, "shared-lib-old.jar"), oldJar);
    await installUploadedMod(dir, {
      fileName: "shared-lib-new.jar",
      sha256: sha256Buffer(newJar),
      size: newJar.length,
      manifestItem: {
        loader: "fabric",
        id: "shared-lib",
        name: "Shared Lib",
        version: "2.0.0",
        fileName: "shared-lib-new.jar",
        size: newJar.length,
        sha256: sha256Buffer(newJar)
      }
    }, newJar);

    const files = await readdir(dir);
    assert.ok(files.includes("shared-lib-new.jar"));
    assert.ok(files.includes(".mod-sync-backup"));
    assert.ok(!files.includes("shared-lib-old.jar"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
