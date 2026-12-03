import assert from "node:assert/strict";
import { test } from "node:test";

import { isManifestV2, parseManifest } from "./manifest.js";
import { latestArchivePath, versionedArchivePath } from "./cloudPaths.js";

const valid = {
  version: 2,
  game: "Darksiders2",
  created: "2026-11-18T00:00:00+00:00",
  files: {
    "dssave0.dsav": { sha256: "a".repeat(64), size: 1234 },
  },
};

test("manifest v2 is valid", () => {
  assert.equal(isManifestV2(valid), true);
  assert.equal(parseManifest(valid).game, "Darksiders2");
});

test("manifest with broken hash is invalid", () => {
  const broken = { ...valid, files: { "x.sav": { sha256: "nope", size: 1 } } };
  assert.equal(isManifestV2(broken), false);
  assert.throws(() => parseManifest(broken));
});

test("cloud paths match Decky layout", () => {
  assert.equal(latestArchivePath("Rise of the Tomb Raider"), "GameSync/Rise of the Tomb Raider.tar.gz");
  assert.equal(
    versionedArchivePath("Rise of the Tomb Raider", new Date("2026-11-18T01:02:03Z")),
    "GameSync/Rise of the Tomb Raider/backup-20261118-010203.tar.gz",
  );
});
