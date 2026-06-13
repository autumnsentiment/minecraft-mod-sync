import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { installModBuffer } from "../src/shared/file-ops.js";
import { sha256Buffer } from "../src/shared/crypto.js";
import { createStoredZip } from "./zip-fixtures.js";

test("backs up conflicting mod before installing downloaded buffer", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mod-sync-"));
  try {
    const oldJar = createStoredZip([
      ["fabric.mod.json", JSON.stringify({ id: "fabric-api", name: "Fabric API", version: "0.9.0" })]
    ]);
    const newJar = createStoredZip([
      ["fabric.mod.json", JSON.stringify({ id: "fabric-api", name: "Fabric API", version: "1.0.0" })]
    ]);

    await writeFile(path.join(dir, "fabric-api-old.jar"), oldJar);
    const serverItem = {
      loader: "fabric",
      id: "fabric-api",
      name: "Fabric API",
      version: "1.0.0",
      fileName: "fabric-api.jar",
      size: newJar.length,
      sha256: sha256Buffer(newJar),
      modrinth: { projectId: "project-a", slug: "fabric-api", versionId: "version-a" },
      identifiers: [{ platform: "modrinth", id: "project-a", slug: "fabric-api", versionId: "version-a" }]
    };

    const result = await installModBuffer(dir, serverItem, newJar);
    const files = await readdir(dir);
    assert.ok(files.includes("fabric-api.jar"));
    assert.ok(files.includes(".mod-sync-backup"));
    assert.equal(result.moved.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
