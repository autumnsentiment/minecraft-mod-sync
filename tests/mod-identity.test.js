import test from "node:test";
import assert from "node:assert/strict";
import { curseForgeFingerprintBuffer } from "../src/shared/curseforge-fingerprint.js";
import { enrichModIdentities, requiredSideFromModrinth } from "../src/shared/mod-identity.js";

test("maps Modrinth side metadata to required install sides", () => {
  assert.equal(requiredSideFromModrinth("required", "required"), "both");
  assert.equal(requiredSideFromModrinth("required", "unsupported"), "client");
  assert.equal(requiredSideFromModrinth("unsupported", "required"), "server");
  assert.equal(requiredSideFromModrinth("optional", "optional"), "optional");
});

test("computes CurseForge MurmurHash2 fingerprint", () => {
  assert.equal(curseForgeFingerprintBuffer(Buffer.from("abc")), 1621425345);
  assert.equal(curseForgeFingerprintBuffer(Buffer.from("a b\nc")), 1621425345);
});

test("enriches manifest with Modrinth and CurseForge identifiers", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async url => {
    const target = String(url);
    if (target.endsWith("/version_files")) {
      return jsonResponse({
        "sha1-a": {
          id: "version-a",
          project_id: "project-a",
          version_number: "1.2.3",
          files: [{ filename: "mod-a.jar", hashes: { sha1: "sha1-a" } }]
        }
      });
    }
    if (target.includes("/projects?ids=")) {
      return jsonResponse([{
        id: "project-a",
        slug: "mod-a",
        title: "Mod A",
        project_type: "mod",
        client_side: "required",
        server_side: "unsupported"
      }]);
    }
    if (target.endsWith("/fingerprints/432")) {
      return jsonResponse({
        data: {
          exactMatches: [{
            id: 123,
            file: { id: 456, fileName: "mod-a.jar", fileFingerprint: 111 }
          }]
        }
      });
    }
    if (target.endsWith("/mods")) {
      return jsonResponse({
        data: [{
          id: 123,
          slug: "mod-a-cf",
          name: "Mod A CF",
          links: { websiteUrl: "https://www.curseforge.com/minecraft/mc-mods/mod-a-cf" }
        }]
      });
    }
    throw new Error(`unexpected url ${target}`);
  };

  const { manifest, warnings } = await enrichModIdentities([{
    id: "mod-a",
    name: "Mod A",
    version: "1.0.0",
    loader: "fabric",
    fileName: "mod-a.jar",
    size: 1,
    sha1: "sha1-a",
    sha256: "sha256-a",
    curseForgeFingerprint: 111,
    requiredSide: "both",
    requiredSideSource: "jar",
    identifiers: []
  }], { curseForgeApiKey: "key" });

  assert.deepEqual(warnings, []);
  assert.equal(manifest[0].requiredSide, "client");
  assert.equal(manifest[0].requiredSideSource, "modrinth");
  assert.equal(manifest[0].modrinth.slug, "mod-a");
  assert.equal(manifest[0].curseforge.slug, "mod-a-cf");
  assert.deepEqual(manifest[0].identifiers.map(item => item.platform), ["modrinth", "curseforge"]);
});

function jsonResponse(value) {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    json: async () => value
  };
}
