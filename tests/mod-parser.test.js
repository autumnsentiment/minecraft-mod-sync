import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseModJar } from "../src/shared/mod-parser.js";
import { createStoredZip } from "./zip-fixtures.js";

test("parses Fabric metadata", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mod-sync-"));
  try {
    const jar = path.join(dir, "fabric.jar");
    await writeFile(jar, createStoredZip([
      ["fabric.mod.json", JSON.stringify({ id: "fabric-api", name: "Fabric API", version: "0.99.0" })]
    ]));
    const item = await parseModJar(jar);
    assert.equal(item.loader, "fabric");
    assert.equal(item.id, "fabric-api");
    assert.equal(item.version, "0.99.0");
    assert.match(item.sha256, /^[a-f0-9]{64}$/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("parses Forge metadata and manifest jarVersion", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mod-sync-"));
  try {
    const jar = path.join(dir, "forge.jar");
    await writeFile(jar, createStoredZip([
      ["META-INF/mods.toml", "[[mods]]\nmodId=\"jei\"\ndisplayName=\"Just Enough Items\"\nversion=\"${file.jarVersion}\"\n"],
      ["META-INF/MANIFEST.MF", "Manifest-Version: 1.0\nImplementation-Version: 15.2.0\n"]
    ]));
    const item = await parseModJar(jar);
    assert.equal(item.loader, "forge");
    assert.equal(item.id, "jei");
    assert.equal(item.name, "Just Enough Items");
    assert.equal(item.version, "15.2.0");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("parses NeoForge metadata", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mod-sync-"));
  try {
    const jar = path.join(dir, "neo.jar");
    await writeFile(jar, createStoredZip([
      ["META-INF/neoforge.mods.toml", "[[mods]]\nmodId=\"modernfix\"\ndisplayName=\"ModernFix\"\nversion=\"5.18.0\"\n"]
    ]));
    const item = await parseModJar(jar);
    assert.equal(item.loader, "neoforge");
    assert.equal(item.id, "modernfix");
    assert.equal(item.version, "5.18.0");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
