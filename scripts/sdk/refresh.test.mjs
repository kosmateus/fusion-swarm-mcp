import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  modules,
  overlay,
  prefix,
  refresh,
  repository,
  sha256,
  verifyCache,
} from "./refresh.mts";

const temporaryRoot = fs.existsSync("/tmp/opencode")
  ? "/tmp/opencode"
  : os.tmpdir();

const gitBlobHash = (bytes) =>
  createHash("sha1")
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest("hex");

const fixtureFusion = () => {
  const methods = [
    "def setAsRevoluteJointMotion(self, rotationAxis: JointDirections) -> bool:",
    "def setAsSliderJointMotion(self, sliderDirection: JointDirections) -> bool:",
    "def setAsCylindricalJointMotion(self, rotationAxis: JointDirections) -> bool:",
    "def setAsPinSlotJointMotion(self, rotationAxis: JointDirections, slideDirection: JointDirections) -> bool:",
    "def setAsPlanarJointMotion(self, normalDirection: JointDirections) -> bool:",
    "def setAsBallJointMotion(self, pitchDirection: JointDirections, yawDirection: JointDirections) -> bool:",
  ];
  const setterClasses = Array.from({ length: 4 }, (_, index) =>
    [
      `class JointSetterGroup${index}:`,
      ...methods.flatMap((signature) => [`    ${signature}`, "        pass"]),
    ].join("\n")
  ).join("\n\n");
  return [
    "from __future__ import annotations",
    "from collections.abc import Iterator",
    "",
    "from . import core",
    "",
    "class JointDirections():",
    "    XAxisJointDirection = 0",
    "    YAxisJointDirection = 1",
    "    ZAxisJointDirection = 2",
    "    CustomJointDirection = 3",
    "",
    setterClasses,
    "",
    "class AsBuiltJoints:",
    "    def createInput(self, occurrenceOne: Occurrence, occurrenceTwo: Occurrence, geometry: JointGeometry) -> AsBuiltJointInput:",
    '        """',
    "        geometry : Specifies the geometry of where the joint will be positioned. If the as-built joint is",
    "        a rigid joint, this argument should be null because no geometry is needed.",
    '        """',
    "        pass",
    "",
    "class DesignTypes():",
    '    """',
    "    Fusion design types",
    '    """',
    "    def __init__(self):",
    "        pass",
    "    DirectDesignType = 0",
    "    ParametricDesignType = 1",
    "",
    "class Design:",
    "    @property",
    "    def designType(self) -> DesignTypes:",
    '        """',
    "        Gets and sets the current design type (DirectDesignType or ParametricDesignType)",
    '        """',
    "        return DesignTypes()",
    "    @designType.setter",
    "    def designType(self, value: DesignTypes):",
    '        """',
    "        Gets and sets the current design type (DirectDesignType or ParametricDesignType)",
    '        """',
    "        pass",
    "",
  ].join("\n");
};

const fixtureCore = [
  "from __future__ import annotations",
  "from collections.abc import Iterator",
  "",
  "class DocumentTypes():",
  '    """',
  "    The types of documents that can be created.",
  '    """',
  "    def __init__(self):",
  "        pass",
  "    FusionDesignDocumentType = 0",
  "",
  "class Documents:",
  "    def add(self, documentType: DocumentTypes, visible: bool = True, options: NamedValues = None) -> Document:",
  '        """',
  "        Creates and opens a new document of the specified type.",
  "        documentType : A value from the DocumentTypes enum that specifies the type of document to create.",
  '        """',
  "        return Document()",
  "",
  "class Point3D(Base):",
  "    @staticmethod",
  "    def create(x: float = 0.0, y: float = 0.0, z: float = 0.0) -> Point3D:",
  '        """',
  "        Returns the new Point3D object or null if the creation failed.",
  '        """',
  "        return Point3D()",
  "",
  "class NextClass(Base):",
  "    pass",
  "",
].join("\n");

const makeSource = ({ commit, fusion = fixtureFusion(), license, readme }) => {
  const files = new Map([
    ["LICENSE", license],
    ["README.md", readme],
    ...modules.map((name) => [
      `${prefix}${name}`,
      Buffer.from(
        name === "core.py"
          ? fixtureCore
          : name === "fusion.py"
            ? fusion
            : `# fixture ${name}\n`
      ),
    ]),
  ]);
  const tree = [
    ...[
      "Fusion_API_Python_Reference",
      "Fusion_API_Python_Reference/defs",
      prefix.slice(0, -1),
    ].map((name) => ({ path: name, type: "tree", mode: "040000" })),
    ...[
      "LICENSE",
      "README.md",
      ...modules.map((name) => `${prefix}${name}`),
    ].map((name) => {
      const bytes = files.get(name);
      return {
        path: name,
        type: "blob",
        mode: "100644",
        sha: gitBlobHash(bytes),
        size: bytes.length,
      };
    }),
  ];
  const treeUrl = `https://api.github.com/repos/${repository}/git/trees/${commit}?recursive=1`;
  return {
    get: async (url, limit) => {
      if (url === treeUrl)
        return Buffer.from(JSON.stringify({ truncated: false, tree }));
      const name = url.slice(
        `https://raw.githubusercontent.com/${repository}/${commit}/`.length
      );
      const bytes = files.get(name);
      if (!bytes || bytes.length > limit)
        throw new Error(`Unexpected fixture request: ${url}`);
      return bytes;
    },
  };
};

const relocateManifest = (root, mutate) => {
  const pointerPath = path.join(root, "current.json");
  const oldId = JSON.parse(fs.readFileSync(pointerPath, "utf8")).snapshot;
  const oldDirectory = path.join(root, "snapshots", oldId);
  const manifestPath = path.join(oldDirectory, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  mutate(manifest);
  const bytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
  const newId = sha256(bytes);
  const newDirectory = path.join(root, "snapshots", newId);
  fs.renameSync(oldDirectory, newDirectory);
  fs.writeFileSync(path.join(newDirectory, "manifest.json"), bytes);
  fs.writeFileSync(pointerPath, JSON.stringify({ snapshot: newId }) + "\n");
};

test("SDK overlay materialization is deterministic, pinned, and tamper-evident", async (t) => {
  const base = fs.mkdtempSync(path.join(temporaryRoot, "sdk-refresh-test-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const lock = JSON.parse(
    fs.readFileSync(path.resolve("scripts/sdk/api-lock.json"), "utf8")
  );
  const current = JSON.parse(
    fs.readFileSync(path.resolve("runtime/python/typing/current.json"), "utf8")
  );
  const currentSnapshot = path.resolve(
    `runtime/python/typing/snapshots/${current.snapshot}`
  );
  const source = makeSource({
    commit: lock.commit,
    license: fs.readFileSync(path.join(currentSnapshot, "LICENSE.upstream")),
    readme: fs.readFileSync(path.join(currentSnapshot, "README.upstream.md")),
  });
  const firstRoot = path.join(base, "first");
  const wrongLock = { ...lock, snapshot: "0".repeat(64) };
  let mismatch;
  try {
    await refresh(firstRoot, wrongLock, source);
    assert.fail("A wrong snapshot pin must not materialize");
  } catch (error) {
    mismatch = error;
  }
  const message = String(mismatch);
  assert.match(message, /Pinned API snapshot differs/);
  const snapshot = /got ([a-f0-9]{64})/.exec(message)?.[1];
  assert.ok(snapshot);
  assert.equal(fs.existsSync(firstRoot), false);

  const pinnedLock = { ...lock, snapshot };
  const first = await refresh(firstRoot, pinnedLock, source);
  const secondRoot = path.join(base, "second");
  const second = await refresh(secondRoot, pinnedLock, source);
  assert.deepEqual(first, second);
  assert.equal(overlay, "point3d-joint-document-design-contracts-v3");
  assert.equal(
    (await verifyCache(firstRoot)).manifest.correctionHash,
    first.correctionHash
  );
  assert.deepEqual(
    (await verifyCache(firstRoot)).manifest.overlayEvidence.upstreamFusion,
    first.source[`${prefix}fusion.py`]
      ? {
          path: `${prefix}fusion.py`,
          ...first.source[`${prefix}fusion.py`],
        }
      : undefined
  );
  assert.deepEqual(
    (await verifyCache(firstRoot)).manifest.overlayEvidence.upstreamCore,
    {
      path: `${prefix}core.py`,
      ...first.source[`${prefix}core.py`],
    }
  );
  assert.notEqual(
    first.correctionHash,
    first.overlayEvidence.upstreamFusion.sha256
  );
  assert.notEqual(
    first.correctionHash,
    first.overlayEvidence.upstreamCore.sha256
  );
  assert.equal(
    fs
      .readFileSync(
        path.join(firstRoot, "snapshots", snapshot, "adsk", "fusion.py"),
        "utf8"
      )
      .match(
        /^ {4}def setAs(?:Revolute|Slider|Cylindrical|PinSlot|Planar|Ball)JointMotion\([^\n]*$/gm
      ).length,
    24
  );
  const fusion = fs.readFileSync(
    path.join(firstRoot, "snapshots", snapshot, "adsk", "fusion.py"),
    "utf8"
  );
  const manifest = (await verifyCache(firstRoot)).manifest;
  const core = fs.readFileSync(
    path.join(firstRoot, "snapshots", snapshot, "adsk", "core.py"),
    "utf8"
  );
  assert.deepEqual(
    manifest.overlayEvidence.claims.find(
      ({ id }) => id === "document-types-literals"
    ).documentation,
    [
      "https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/core_DocumentTypes.htm",
      "https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/core_Documents_add.htm",
    ]
  );
  assert.deepEqual(
    manifest.overlayEvidence.claims.find(
      ({ id }) => id === "design-types-literals"
    ).documentation,
    [
      "https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/fusion_DesignTypes.htm",
      "https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/fusion_Design_designType.htm",
    ]
  );
  assert.match(fusion, /JointDirection = Literal\[0, 1, 2, 3\]/);
  assert.match(fusion, /XAxisJointDirection: Literal\[0\] = 0/);
  assert.match(fusion, /YAxisJointDirection: Literal\[1\] = 1/);
  assert.match(fusion, /ZAxisJointDirection: Literal\[2\] = 2/);
  assert.match(fusion, /CustomJointDirection: Literal\[3\] = 3/);
  assert.match(
    fusion,
    /geometry: JointGeometry \| None\) -> AsBuiltJointInput/
  );
  assert.match(fusion, /DesignType = Literal\[0, 1\]/);
  assert.match(fusion, /DirectDesignType: Literal\[0\] = 0/);
  assert.match(fusion, /ParametricDesignType: Literal\[1\] = 1/);
  assert.match(fusion, /def designType\(self\) -> DesignType:/);
  assert.match(fusion, /def designType\(self, value: DesignType\):/);
  assert.match(core, /DocumentType = Literal\[0\]/);
  assert.match(core, /FusionDesignDocumentType: Literal\[0\] = 0/);
  assert.match(
    core,
    /def add\(self, documentType: DocumentType, visible: bool = True, options: NamedValues = None\) -> Document:/
  );

  const pointerBeforeFence = fs.readFileSync(
    path.join(firstRoot, "current.json")
  );
  const fusionBeforeFence = fs.readFileSync(
    path.join(firstRoot, "snapshots", snapshot, "adsk", "fusion.py")
  );
  await assert.rejects(
    refresh(firstRoot, wrongLock, source),
    /Pinned API snapshot differs/
  );
  assert.deepEqual(
    fs.readFileSync(path.join(firstRoot, "current.json")),
    pointerBeforeFence
  );
  assert.deepEqual(
    fs.readFileSync(
      path.join(firstRoot, "snapshots", snapshot, "adsk", "fusion.py")
    ),
    fusionBeforeFence
  );

  fs.appendFileSync(
    path.join(firstRoot, "snapshots", snapshot, "adsk", "fusion.py"),
    "# tampered\n"
  );
  await assert.rejects(
    verifyCache(firstRoot),
    /Cache hash mismatch: adsk\/fusion.py/
  );

  const provenanceRoot = path.join(base, "provenance");
  await refresh(provenanceRoot, pinnedLock, source);
  relocateManifest(provenanceRoot, (manifest) => {
    manifest.overlayEvidence.claims[0].documentation[0] =
      "https://invalid.example/changed-source";
  });
  await assert.rejects(
    verifyCache(provenanceRoot),
    /Cache policy\/generator\/provenance mismatch/
  );

  const coreProvenanceRoot = path.join(base, "core-provenance");
  await refresh(coreProvenanceRoot, pinnedLock, source);
  relocateManifest(coreProvenanceRoot, (manifest) => {
    manifest.overlayEvidence.upstreamCore.sha256 = "0".repeat(64);
  });
  await assert.rejects(
    verifyCache(coreProvenanceRoot),
    /Cache policy\/generator\/provenance mismatch/
  );

  const conflictRoot = path.join(base, "conflict");
  const changedFusion = fixtureFusion().replace(
    "XAxisJointDirection = 0",
    "XAxisJointDirection = 9"
  );
  const conflictingSource = makeSource({
    commit: lock.commit,
    fusion: Buffer.from(changedFusion),
    license: fs.readFileSync(path.join(currentSnapshot, "LICENSE.upstream")),
    readme: fs.readFileSync(path.join(currentSnapshot, "README.upstream.md")),
  });
  await assert.rejects(
    refresh(conflictRoot, pinnedLock, conflictingSource),
    /Overlay conflict: review JointDirections\.XAxisJointDirection/
  );
  assert.equal(fs.existsSync(conflictRoot), false);
});
