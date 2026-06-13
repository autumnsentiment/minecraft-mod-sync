import test from "node:test";
import assert from "node:assert/strict";
import { diffManifests, getDownloadItems } from "../src/shared/manifest.js";
import { parseServerAddress } from "../src/shared/address.js";

const serverBase = {
  loader: "fabric",
  id: "fabric-api",
  name: "Fabric API",
  version: "1.0.0",
  fileName: "fabric-api.jar",
  size: 10,
  sha256: "server"
};

test("diffs missing, version mismatch, hash mismatch, and local extras", () => {
  const local = [
    { ...serverBase, version: "0.9.0", sha256: "old", fileName: "fabric-api-old.jar" },
    { loader: "forge", id: "jei", name: "JEI", version: "1.0.0", fileName: "jei.jar", size: 5, sha256: "same" },
    { loader: "fabric", id: "extra", name: "Extra", version: "1.0.0", fileName: "extra.jar", size: 5, sha256: "extra" }
  ];
  const server = [
    serverBase,
    { loader: "forge", id: "jei", name: "JEI", version: "1.0.0", fileName: "jei.jar", size: 5, sha256: "different" },
    { loader: "neoforge", id: "modernfix", name: "ModernFix", version: "1.0.0", fileName: "modernfix.jar", size: 5, sha256: "new" }
  ];

  const results = diffManifests(local, server);
  assert.deepEqual(results.map(result => result.type), [
    "version_mismatch",
    "hash_mismatch",
    "missing",
    "extra_local"
  ]);
  assert.equal(getDownloadItems(results).length, 3);
});

test("does not require server-only mods on the client", () => {
  const results = diffManifests([], [
    { ...serverBase, id: "server-tools", name: "Server Tools", fileName: "server-tools.jar", sha256: "server-only", requiredSide: "server" },
    { ...serverBase, id: "shared-lib", name: "Shared Lib", fileName: "shared-lib.jar", sha256: "shared", requiredSide: "both" }
  ]);

  assert.deepEqual(results.map(result => result.server.id), ["shared-lib"]);
  assert.deepEqual(getDownloadItems(results).map(item => item.id), ["shared-lib"]);
});

test("does not report client-only local mods as extras", () => {
  const results = diffManifests([
    { ...serverBase, id: "client-map", name: "Client Map", fileName: "client-map.jar", sha256: "client", requiredSide: "client" }
  ], []);

  assert.deepEqual(results, []);
});

test("matches the same mod across loader and platform identifiers", () => {
  const local = [{
    ...serverBase,
    id: "shared-mod",
    name: "Shared Mod",
    fileName: "shared-mod-local.jar",
    sha1: "local-sha1",
    sha256: "local-sha256"
  }];
  const server = [{
    ...serverBase,
    id: "shared-mod",
    name: "Shared Mod",
    fileName: "shared-mod-server.jar",
    sha1: "server-sha1",
    sha256: "server-sha256",
    modrinth: { projectId: "project-a", slug: "shared-mod", versionId: "version-a" },
    identifiers: [{ platform: "modrinth", id: "project-a", slug: "shared-mod", versionId: "version-a" }]
  }];

  const results = diffManifests(local, server);
  assert.deepEqual(results.map(result => result.type), ["hash_mismatch"]);
  assert.deepEqual(getDownloadItems(results).map(item => item.fileName), ["shared-mod-server.jar"]);
});

test("does not report local client-only mods as missing when platform ids differ", () => {
  const local = [{
    ...serverBase,
    id: "map-mod",
    name: "Map Mod",
    fileName: "map-mod-local.jar",
    requiredSide: "client",
    sha256: "local-map"
  }];
  const server = [{
    ...serverBase,
    id: "map-mod",
    name: "Map Mod",
    fileName: "map-mod-server.jar",
    requiredSide: "client",
    sha256: "server-map",
    curseforge: { projectId: "123", slug: "map-mod", fileId: "456" },
    identifiers: [{ platform: "curseforge", id: "123", slug: "map-mod", versionId: "456" }]
  }];

  const results = diffManifests(local, server);
  assert.notEqual(results[0]?.type, "missing");
  assert.deepEqual(results.map(result => result.type), ["hash_mismatch"]);
});

test("parses default and explicit signal ports", () => {
  assert.equal(parseServerAddress("example.com").signalUrl, "ws://example.com:24454/signal");
  assert.equal(parseServerAddress("example.com:25555").signalUrl, "ws://example.com:25555/signal");
  assert.equal(parseServerAddress("[2001:db8::1]:24455").signalUrl, "ws://[2001:db8::1]:24455/signal");
  assert.equal(parseServerAddress("2001:db8::1").signalUrl, "ws://[2001:db8::1]:24454/signal");
});
