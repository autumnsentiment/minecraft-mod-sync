import test from "node:test";
import assert from "node:assert/strict";
import { downloadRemoteMod, resolveRemoteDownload } from "../src/shared/remote-download.js";

test("resolves and downloads a Modrinth file by version id", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const body = new Uint8Array([1, 2, 3]).buffer;
  globalThis.fetch = async url => {
    const target = String(url);
    if (target.endsWith("/version/version-a")) {
      return jsonResponse({
        files: [{
          filename: "mod-a.jar",
          size: 3,
          url: "https://cdn.modrinth.com/data/mod-a.jar",
          primary: true,
          hashes: { sha1: "sha1-a", sha256: "sha256-a" }
        }]
      });
    }
    if (target === "https://cdn.modrinth.com/data/mod-a.jar") {
      return arrayBufferResponse(body);
    }
    throw new Error(`unexpected url ${target}`);
  };

  const result = await downloadRemoteMod({
    fileName: "mod-a.jar",
    size: 3,
    sha1: "sha1-a",
    sha256: "sha256-a",
    modrinth: { versionId: "version-a" }
  }, "modrinth");

  assert.equal(result.source, "modrinth");
  assert.equal(result.fileName, "mod-a.jar");
  assert.equal(result.arrayBuffer.byteLength, 3);
});

test("resolves a CurseForge file through the file metadata API", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    assert.equal(init.headers?.["x-api-key"], "key");
    if (target.endsWith("/mods/files")) {
      const body = JSON.parse(init.body);
      assert.deepEqual(body.fileIds, [456]);
      return jsonResponse({
        data: [{
          id: 456,
          fileName: "mod-a.jar",
          fileLength: 42,
          downloadUrl: "https://mediafilez.forgecdn.net/files/0/456/mod-a.jar",
          hashes: [
            { algo: 1, value: "sha1-a" },
            { algo: 2, value: "sha256-a" }
          ]
        }]
      });
    }
    throw new Error(`unexpected url ${target}`);
  };

  const result = await resolveRemoteDownload({
    fileName: "mod-a.jar",
    sha1: "sha1-a",
    sha256: "sha256-a",
    curseforge: { fileId: "456" }
  }, "curseforge", { curseForgeApiKey: "key" });

  assert.equal(result.source, "curseforge");
  assert.equal(result.url, "https://mediafilez.forgecdn.net/files/0/456/mod-a.jar");
  assert.equal(result.sha256, "sha256-a");
});

test("requires a CurseForge API key for CurseForge downloads", async () => {
  await assert.rejects(
    () => resolveRemoteDownload({ fileName: "mod-a.jar", curseforge: { fileId: "456" } }, "curseforge"),
    /API Key is required/
  );
});

function jsonResponse(value) {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    json: async () => value
  };
}

function arrayBufferResponse(value) {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    arrayBuffer: async () => value
  };
}
