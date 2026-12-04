import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

export const repository = "AutodeskFusion360/FusionAPIReference";
export const prefix = "Fusion_API_Python_Reference/defs/adsk/";
export const modules = [
  "__init__.py",
  "cam.py",
  "core.py",
  "drawing.py",
  "electron.py",
  "fusion.py",
  "sim.py",
  "volume.py",
] as const;
export const generator = "fmcad-annotated-copy-v2";
export const overlay = "point3d-joint-document-design-contracts-v3";
export const authorization =
  "user-authorized-2026-10-24; Autodesk rights unverified; not legal clearance";
export const overlayClaims = [
  {
    id: "joint-directions-literals",
    upstreamPath: `${prefix}fusion.py`,
    documentation: [
      "https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/fusion_JointDirections.htm",
      "https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/fusion_Joint_setAsRevoluteJointMotion.htm",
    ],
    facts:
      "The pinned Python definition exposes JointDirections constants as 0, 1, 2, and 3 while motion setters annotate their arguments as JointDirections; Autodesk documents the same four enumerator values and the setter parameter as JointDirections.",
    correction:
      "Model the Python-visible constants and setter arguments as Literal[0, 1, 2, 3], with each named constant retaining its individual literal value.",
  },
  {
    id: "rigid-asbuilt-null-geometry",
    upstreamPath: `${prefix}fusion.py`,
    documentation: [
      "https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/fusion_AsBuiltJoints_createInput.htm",
    ],
    facts:
      "The pinned signature annotates AsBuiltJoints.createInput.geometry as JointGeometry, while its docstring and Autodesk's method documentation say rigid joints require null geometry.",
    correction: "Annotate the geometry parameter as JointGeometry | None.",
  },
  {
    id: "document-types-literals",
    upstreamPath: `${prefix}core.py`,
    documentation: [
      "https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/core_DocumentTypes.htm",
      "https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/core_Documents_add.htm",
    ],
    facts:
      "The pinned core.py declares only FusionDesignDocumentType = 0 and annotates Documents.add.documentType as DocumentTypes; Autodesk documents that same closed value and parameter contract.",
    correction:
      "Annotate the named constant as Literal[0] and Documents.add.documentType as the closed DocumentType = Literal[0].",
  },
  {
    id: "design-types-literals",
    upstreamPath: `${prefix}fusion.py`,
    documentation: [
      "https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/fusion_DesignTypes.htm",
      "https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/fusion_Design_designType.htm",
    ],
    facts:
      "The pinned fusion.py declares DirectDesignType = 0 and ParametricDesignType = 1; both designType property accessors annotate DesignTypes, matching Autodesk's documented closed values and read/write property.",
    correction:
      "Annotate each named constant with its exact literal and use DesignType = Literal[0, 1] consistently for the designType getter and setter.",
  },
] as const;
export const overlayCorrections = {
  version: overlay,
  rules: [
    {
      id: "point3d-create-nullable",
      sourceSignature:
        "def create(x: float = 0.0, y: float = 0.0, z: float = 0.0) -> Point3D:",
      correctedSignature:
        "def create(x: float = 0.0, y: float = 0.0, z: float = 0.0) -> Point3D | None:",
      matches: 1,
    },
    {
      id: "joint-directions-literals",
      values: [0, 1, 2, 3],
      parameterType: "Literal[0, 1, 2, 3]",
      setterSignatures: 24,
      enumArguments: 32,
    },
    {
      id: "rigid-asbuilt-null-geometry",
      sourceParameterType: "JointGeometry",
      correctedParameterType: "JointGeometry | None",
      matches: 1,
    },
    {
      id: "document-types-literals",
      values: [0],
      parameterType: "Literal[0]",
      documentsAddSignatures: 1,
    },
    {
      id: "design-types-literals",
      values: [0, 1],
      propertyType: "Literal[0, 1]",
      getterAndSetterType: "DesignType",
    },
  ],
} as const;
const licenseHash =
  "e9ca54e95f2f1d0782c1b2d54d4b3fad8fec890c05b3549f0a74452246d34f34";
const licenseSection =
  "This repository is licensed under Creative Commons Attribution-NonCommercial-ShareAlike 3.0 Unported (CC BY-NC-SA 3.0). See the `LICENSE` file for the full text.";
export const sha256 = (data: Uint8Array | string): string =>
  createHash("sha256").update(data).digest("hex");
const overlayEvidenceHash = sha256(JSON.stringify(overlayClaims));
const correctionHash = sha256(JSON.stringify(overlayCorrections));
export interface Policy {
  licenseHash: string;
  licenseSection: string;
}
export const policy: Policy = { licenseHash, licenseSection };
export interface Source {
  get(url: string, limit: number): Promise<Buffer>;
}
export interface ApiLock {
  readonly commit: string;
  readonly snapshot: string;
}
const maxFile = 8 * 1024 * 1024;
const maxTotal = 24 * 1024 * 1024;
export const network: Source = {
  get: async (url, limit) => {
    const token = process.env["GITHUB_TOKEN"];
    const authenticated =
      new URL(url).origin === "https://api.github.com" && Boolean(token);
    const response = await fetch(url, {
      signal: AbortSignal.timeout(30_000),
      redirect: "error",
      headers: {
        "User-Agent": "fmcad-adsk-refresh",
        Accept: "application/vnd.github+json",
        ...(authenticated ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (!response.ok || !response.body)
      throw new Error(`Download failed: ${response.status} ${url}`);
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of response.body) {
      size += part.length;
      if (size > limit) {
        await response.body.cancel().catch(() => undefined);
        throw new Error("Download size limit exceeded");
      }
      parts.push(part);
    }
    const declared = response.headers.get("content-length");
    if (
      !response.headers.get("content-encoding") &&
      declared !== null &&
      Number(declared) !== size
    )
      throw new Error("Truncated download");
    return Buffer.concat(parts);
  },
};
interface Entry {
  path: string;
  type: string;
  mode: string;
  sha: string;
  size?: number;
}
const object = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("Expected object");
  return value as Record<string, unknown>;
};
const json = (bytes: Buffer): Record<string, unknown> => {
  return object(JSON.parse(bytes.toString("utf8")) as unknown);
};
const text = (bytes: Buffer): string => {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
};
const gitHash = (bytes: Buffer): string => {
  return createHash("sha1")
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest("hex");
};
const safePath = (name: string): boolean => {
  return (
    !name.includes("\\") &&
    !name.includes("\0") &&
    !path.posix.isAbsolute(name) &&
    name.split("/").every((p) => p !== ".." && p !== "." && p !== "")
  );
};
export interface Manifest {
  schema: 2;
  repository: string;
  commit: string;
  apiRelease: string;
  generator: string;
  overlay: string;
  correctionHash: string;
  checker: string;
  authorization: string;
  license: Policy;
  source: Record<string, { sha256: string; gitBlob: string; bytes: number }>;
  files: Record<string, string>;
  overlayEvidence: Record<string, unknown>;
  limitations: string[];
}
const replaceOnce = (
  source: string,
  before: string,
  after: string,
  label: string
): string => {
  if (source.split(before).length !== 2)
    throw new Error(`Overlay conflict: review ${label}`);
  return source.replace(before, after);
};
const applyCoreOverlay = (source: string): string => {
  if (
    source.includes("from typing import Literal") ||
    source.includes("DocumentType = Literal")
  )
    throw new Error("Overlay conflict: DocumentTypes overlay already applied");
  const updated = replaceOnce(
    source,
    "from collections.abc import Iterator\n",
    "from collections.abc import Iterator\nfrom typing import Literal\n",
    "DocumentTypes Literal import"
  );
  const start = updated.indexOf("class Point3D(Base):");
  const end = updated.indexOf("\nclass ", start + 1);
  if (start < 0) throw new Error("Overlay conflict: missing Point3D");
  const section = updated.slice(start, end < 0 ? undefined : end);
  const signature =
    "def create(x: float = 0.0, y: float = 0.0, z: float = 0.0) -> Point3D:";
  if (
    section.split(signature).length !== 2 ||
    !section.includes(
      "Returns the new Point3D object or null if the creation failed."
    )
  )
    throw new Error("Overlay conflict: review Point3D.create");
  const pointSectionUpdated = replaceOnce(
    section,
    signature,
    signature.replace("-> Point3D:", "-> Point3D | None:"),
    "Point3D.create"
  );
  const pointUpdated =
    updated.slice(0, start) +
    pointSectionUpdated +
    (end < 0 ? "" : updated.slice(end));
  let documentUpdated = replaceOnce(
    pointUpdated,
    "class DocumentTypes():",
    "DocumentType = Literal[0]\n\nclass DocumentTypes():",
    "DocumentTypes literal alias"
  );
  const enumStart = documentUpdated.indexOf("class DocumentTypes():");
  const enumEnd = documentUpdated.indexOf("\nclass ", enumStart + 1);
  if (enumStart < 0 || enumEnd < 0)
    throw new Error("Overlay conflict: missing DocumentTypes enum");
  let enumBlock = documentUpdated.slice(enumStart, enumEnd);
  enumBlock = replaceOnce(
    enumBlock,
    "    FusionDesignDocumentType = 0",
    "    FusionDesignDocumentType: Literal[0] = 0",
    "DocumentTypes.FusionDesignDocumentType"
  );
  documentUpdated =
    documentUpdated.slice(0, enumStart) +
    enumBlock +
    documentUpdated.slice(enumEnd);
  documentUpdated = replaceOnce(
    documentUpdated,
    "def add(self, documentType: DocumentTypes, visible: bool = True, options: NamedValues = None) -> Document:",
    "def add(self, documentType: DocumentType, visible: bool = True, options: NamedValues = None) -> Document:",
    "Documents.add.documentType"
  );
  if (
    !documentUpdated.includes(
      "documentType : A value from the DocumentTypes enum that specifies the type of document to create."
    )
  )
    throw new Error("Overlay conflict: review Documents.add documentation");
  return documentUpdated;
};
const applyFusionOverlay = (source: string): string => {
  if (
    source.includes("from typing import Literal") ||
    source.includes("JointDirection = Literal")
  )
    throw new Error(
      "Overlay conflict: JointDirections overlay already applied"
    );
  let updated = replaceOnce(
    source,
    "from collections.abc import Iterator\n",
    "from collections.abc import Iterator\nfrom typing import Literal\n",
    "JointDirections Literal import"
  );
  updated = replaceOnce(
    updated,
    "class JointDirections():",
    "JointDirection = Literal[0, 1, 2, 3]\n\nclass JointDirections():",
    "JointDirections literal alias"
  );
  const enumStart = updated.indexOf("class JointDirections():");
  const enumEnd = updated.indexOf("\nclass ", enumStart + 1);
  if (enumStart < 0 || enumEnd < 0)
    throw new Error("Overlay conflict: missing JointDirections enum");
  let enumBlock = updated.slice(enumStart, enumEnd);
  for (const [name, value] of [
    ["XAxisJointDirection", 0],
    ["YAxisJointDirection", 1],
    ["ZAxisJointDirection", 2],
    ["CustomJointDirection", 3],
  ] as const)
    enumBlock = replaceOnce(
      enumBlock,
      `    ${name} = ${value}`,
      `    ${name}: Literal[${value}] = ${value}`,
      `JointDirections.${name}`
    );
  updated = updated.slice(0, enumStart) + enumBlock + updated.slice(enumEnd);
  let setterCount = 0;
  let argumentCount = 0;
  updated = updated.replace(
    /^ {4}def setAs(?:Revolute|Slider|Cylindrical|PinSlot|Planar|Ball)JointMotion\([^\n]*$/gm,
    (line) => {
      setterCount++;
      argumentCount += line.split(": JointDirections").length - 1;
      return line.replaceAll(": JointDirections", ": JointDirection");
    }
  );
  if (setterCount !== 24 || argumentCount !== 32)
    throw new Error(
      "Overlay conflict: expected 24 JointDirections setters and 32 enum arguments"
    );
  updated = replaceOnce(
    updated,
    "def createInput(self, occurrenceOne: Occurrence, occurrenceTwo: Occurrence, geometry: JointGeometry) -> AsBuiltJointInput:",
    "def createInput(self, occurrenceOne: Occurrence, occurrenceTwo: Occurrence, geometry: JointGeometry | None) -> AsBuiltJointInput:",
    "AsBuiltJoints.createInput geometry"
  );
  if (
    !updated.includes(
      "geometry : Specifies the geometry of where the joint will be positioned. If the as-built joint is\n        a rigid joint, this argument should be null because no geometry is needed."
    )
  )
    throw new Error("Overlay conflict: review AsBuiltJoints.createInput docs");
  updated = replaceOnce(
    updated,
    "class DesignTypes():",
    "DesignType = Literal[0, 1]\n\nclass DesignTypes():",
    "DesignTypes literal alias"
  );
  const designTypesStart = updated.indexOf("class DesignTypes():");
  const designTypesEnd = updated.indexOf("\nclass ", designTypesStart + 1);
  if (designTypesStart < 0 || designTypesEnd < 0)
    throw new Error("Overlay conflict: missing DesignTypes enum");
  let designTypesBlock = updated.slice(designTypesStart, designTypesEnd);
  for (const [name, value] of [
    ["DirectDesignType", 0],
    ["ParametricDesignType", 1],
  ] as const)
    designTypesBlock = replaceOnce(
      designTypesBlock,
      `    ${name} = ${value}`,
      `    ${name}: Literal[${value}] = ${value}`,
      `DesignTypes.${name}`
    );
  updated =
    updated.slice(0, designTypesStart) +
    designTypesBlock +
    updated.slice(designTypesEnd);
  updated = replaceOnce(
    updated,
    "def designType(self) -> DesignTypes:",
    "def designType(self) -> DesignType:",
    "Design.designType getter"
  );
  updated = replaceOnce(
    updated,
    "def designType(self, value: DesignTypes):",
    "def designType(self, value: DesignType):",
    "Design.designType setter"
  );
  if (
    !updated.includes(
      "Gets and sets the current design type (DirectDesignType or ParametricDesignType)"
    )
  )
    throw new Error("Overlay conflict: review Design.designType documentation");
  return updated;
};
const regular = async (file: string): Promise<Buffer> => {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > maxFile)
    throw new Error(`Invalid cache file: ${file}`);
  return fs.readFile(file);
};
const directory = async (dir: string): Promise<void> => {
  const stat = await fs.lstat(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw new Error(`Invalid resource directory: ${dir}`);
};
export const verifyCache = async (
  root: string,
  expected: Policy = policy
): Promise<{ directory: string; manifest: Manifest }> => {
  await directory(root);
  await directory(path.join(root, "snapshots"));
  const current = json(await regular(path.join(root, "current.json")));
  if (
    typeof current["snapshot"] !== "string" ||
    !/^[a-f0-9]{64}$/.test(current["snapshot"])
  )
    throw new Error("Invalid cache pointer");
  const dir = path.join(root, "snapshots", current["snapshot"]);
  await directory(dir);
  const raw = await regular(path.join(dir, "manifest.json"));
  if (sha256(raw) !== current["snapshot"])
    throw new Error("Cache manifest hash mismatch");
  const value = json(raw);
  const source = object(value["source"]);
  const coreSource = object(source[`${prefix}core.py`]);
  const fusionSource = object(source[`${prefix}fusion.py`]);
  const overlayEvidence = {
    digest: overlayEvidenceHash,
    claims: overlayClaims,
    upstreamCore: {
      path: `${prefix}core.py`,
      sha256: coreSource["sha256"],
      gitBlob: coreSource["gitBlob"],
      bytes: coreSource["bytes"],
    },
    upstreamFusion: {
      path: `${prefix}fusion.py`,
      sha256: fusionSource["sha256"],
      gitBlob: fusionSource["gitBlob"],
      bytes: fusionSource["bytes"],
    },
  };
  if (
    value["schema"] !== 2 ||
    value["repository"] !== repository ||
    value["generator"] !== generator ||
    value["overlay"] !== overlay ||
    value["correctionHash"] !== correctionHash ||
    value["authorization"] !== authorization ||
    value["checker"] !== "annotated-python; checker supplied separately" ||
    typeof value["commit"] !== "string" ||
    !/^[a-f0-9]{40}$/.test(value["commit"]) ||
    JSON.stringify(value["license"]) !== JSON.stringify(expected) ||
    typeof coreSource["sha256"] !== "string" ||
    !/^[a-f0-9]{64}$/.test(coreSource["sha256"]) ||
    typeof coreSource["gitBlob"] !== "string" ||
    !/^[a-f0-9]{40}$/.test(coreSource["gitBlob"]) ||
    !Number.isSafeInteger(coreSource["bytes"]) ||
    typeof fusionSource["sha256"] !== "string" ||
    !/^[a-f0-9]{64}$/.test(fusionSource["sha256"]) ||
    typeof fusionSource["gitBlob"] !== "string" ||
    !/^[a-f0-9]{40}$/.test(fusionSource["gitBlob"]) ||
    !Number.isSafeInteger(fusionSource["bytes"]) ||
    JSON.stringify(value["overlayEvidence"]) !== JSON.stringify(overlayEvidence)
  )
    throw new Error("Cache policy/generator/provenance mismatch");
  const files = object(value["files"]);
  const names = [
    ...modules.map((n) => `adsk/${n}`),
    "LICENSE.upstream",
    "README.upstream.md",
    "NOTICES.md",
  ].sort();
  if (JSON.stringify(Object.keys(files).sort()) !== JSON.stringify(names))
    throw new Error("Invalid cache allowlist");
  await directory(path.join(dir, "adsk"));
  if (
    JSON.stringify((await fs.readdir(path.join(dir, "adsk"))).sort()) !==
      JSON.stringify([...modules].sort()) ||
    JSON.stringify((await fs.readdir(dir)).sort()) !==
      JSON.stringify(
        [
          "adsk",
          "LICENSE.upstream",
          "README.upstream.md",
          "NOTICES.md",
          "manifest.json",
        ].sort()
      )
  )
    throw new Error("Unexpected cache files");
  for (const name of names)
    if (sha256(await regular(path.join(dir, name))) !== files[name])
      throw new Error(`Cache hash mismatch: ${name}`);
  if (files["LICENSE.upstream"] !== expected.licenseHash)
    throw new Error("Cached license does not match policy");
  return { directory: dir, manifest: value as unknown as Manifest };
};
export const refresh = async (
  root: string,
  lock: ApiLock,
  source: Source = network,
  expected: Policy = policy
): Promise<Manifest> => {
  const api = `https://api.github.com/repos/${repository}`;
  if (
    !/^[a-f0-9]{40}$/.test(lock.commit) ||
    !/^[a-f0-9]{64}$/.test(lock.snapshot)
  )
    throw new Error("Invalid pinned API lock");
  const head = lock.commit;
  const tree = json(
    await source.get(`${api}/git/trees/${head}?recursive=1`, 16 * 1024 * 1024)
  );
  if (tree["truncated"] !== false || !Array.isArray(tree["tree"]))
    throw new Error("Incomplete tree");
  const entries = new Map<string, Entry>();
  for (const raw of tree["tree"]) {
    const e = object(raw);
    if (typeof e["path"] !== "string" || !safePath(e["path"]))
      throw new Error("Unsafe tree path");
    const name = e["path"];
    if (entries.has(name)) throw new Error("Duplicate tree path");
    entries.set(name, e as unknown as Entry);
    if (
      (name.startsWith("Fusion_API_Python_Reference/") &&
        /(?:license|notice|copying)/i.test(path.posix.basename(name))) ||
      (!name.includes("/") &&
        /(?:license|notice|copying)/i.test(name) &&
        name !== "LICENSE") ||
      (name.startsWith(prefix) && !modules.some((n) => prefix + n === name)) ||
      ([
        "Fusion_API_Python_Reference",
        "Fusion_API_Python_Reference/defs",
        prefix.slice(0, -1),
      ].includes(name) &&
        (e["type"] !== "tree" || e["mode"] !== "040000"))
    )
      throw new Error(`Unreviewed upstream file/notice: ${name}`);
  }
  const wanted = ["LICENSE", "README.md", ...modules.map((n) => prefix + n)];
  const data = new Map<string, Buffer>();
  const hashes: Manifest["source"] = {};
  let total = 0;
  for (const name of wanted) {
    const e = entries.get(name);
    if (
      !e ||
      e.type !== "blob" ||
      e.mode !== "100644" ||
      !/^[a-f0-9]{40}$/.test(e.sha) ||
      !Number.isSafeInteger(e.size) ||
      e.size === undefined ||
      e.size < 0 ||
      e.size > maxFile
    )
      throw new Error(`Invalid allowlisted blob: ${name}`);
    total += e.size;
    if (total > maxTotal) throw new Error("Snapshot size limit exceeded");
  }
  for (const name of wanted) {
    const e = entries.get(name)!;
    const bytes = await source.get(
      `https://raw.githubusercontent.com/${repository}/${head}/${name}`,
      maxFile
    );
    if (bytes.length !== e.size || gitHash(bytes) !== e.sha)
      throw new Error(`Blob integrity mismatch: ${name}`);
    text(bytes);
    data.set(name, bytes);
    hashes[name] = {
      sha256: sha256(bytes),
      gitBlob: e.sha,
      bytes: bytes.length,
    };
  }
  const get = (name: string): Buffer => {
    const value = data.get(name);
    if (!value) throw new Error(`Missing ${name}`);
    return value;
  };
  const readme = text(get("README.md"));
  const terms = readme
    .split(/\nLicense\r?\n-+\r?\n/)[1]
    ?.split(/\r?\nAcknowledgements/)[0]
    ?.trim();
  if (
    sha256(get("LICENSE")) !== expected.licenseHash ||
    terms !== expected.licenseSection
  )
    throw new Error(
      "Upstream license changed: explicit user review required (not legal clearance)"
    );
  const release = /Updated as of (Fusion [^*\r\n]+ Release)/.exec(readme)?.[1];
  if (!release) throw new Error("Missing API release label");
  const outputs: Record<string, Buffer> = {};
  for (const name of modules)
    outputs[`adsk/${name}`] =
      name === "core.py"
        ? Buffer.from(applyCoreOverlay(text(get(prefix + name))))
        : name === "fusion.py"
          ? Buffer.from(applyFusionOverlay(text(get(prefix + name))))
          : get(prefix + name);
  outputs["LICENSE.upstream"] = get("LICENSE");
  outputs["README.upstream.md"] = get("README.md");
  outputs["NOTICES.md"] = Buffer.from(
    `# Autodesk Fusion API definitions\n\nSource: https://github.com/${repository}/tree/${head}\nAPI label: ${release} (not installed-version compatibility).\n\nOfficial Autodesk-origin annotated editor definitions; not SDK implementations.\nRetained upstream LICENSE and README govern third-party material; fmcad's MIT license does not relicense it. Observed terms include CC BY-NC-SA 3.0 and appended Patrick Rainsberry MIT text of unresolved scope.\n\nDistribution decision: ${authorization}.\nNo Autodesk grant or legal clearance is asserted.\n\nModification: Point3D.create return annotated nullable per its upstream documentation. JointDirections values and setter arguments use documented integer literals; rigid AsBuiltJoints.createInput geometry is nullable per Autodesk documentation. DocumentTypes and DesignTypes use closed integer Literal types matching their named constants, and Documents.add/designType accessor signatures accept those exact sets. The manifest separates upstream source hashes from the correction hash and records supporting documentation URLs. Runtime behavior is not implied by the annotated definitions. sim.py has no API declarations and is not complete simulation coverage. Never import these files for SDK execution.\n`
  );
  const manifest: Manifest = {
    schema: 2,
    repository,
    commit: head,
    apiRelease: release,
    generator,
    overlay,
    correctionHash,
    checker: "annotated-python; checker supplied separately",
    authorization,
    license: expected,
    source: hashes,
    files: Object.fromEntries(
      Object.entries(outputs)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([n, b]) => [n, sha256(b)])
    ),
    overlayEvidence: {
      digest: overlayEvidenceHash,
      claims: overlayClaims,
      upstreamCore: {
        path: `${prefix}core.py`,
        ...hashes[`${prefix}core.py`]!,
      },
      upstreamFusion: {
        path: `${prefix}fusion.py`,
        ...hashes[`${prefix}fusion.py`]!,
      },
    },
    limitations: [
      "sim.py contains no declarations",
      "API release label is not installed Fusion compatibility",
      "JointDirections Python runtime representation was not probed; integer literals are based on the pinned definition and Autodesk documentation",
      "DocumentTypes and DesignTypes runtime representations were not probed; integer literals are based on the pinned definition and Autodesk documentation",
    ],
  };
  const serialized = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
  const id = sha256(serialized);
  if (id !== lock.snapshot)
    throw new Error(
      `Pinned API snapshot differs: expected ${lock.snapshot}, got ${id}; existing cache was not replaced`
    );
  await fs.mkdir(root, { recursive: true });
  await directory(root);
  await fs.mkdir(path.join(root, "snapshots"), { recursive: true });
  await directory(path.join(root, "snapshots"));
  const stage = await fs.mkdtemp(path.join(root, ".stage-"));
  const pointer = path.join(root, `.current-${randomUUID()}`);
  try {
    await fs.mkdir(path.join(stage, "adsk"));
    for (const [name, bytes] of Object.entries(outputs))
      await fs.writeFile(path.join(stage, name), bytes, { flag: "wx" });
    await fs.writeFile(path.join(stage, "manifest.json"), serialized, {
      flag: "wx",
    });
    await verifySnapshot(stage, serialized, outputs);
    const destination = path.join(root, "snapshots", id);
    try {
      await fs.rename(stage, destination);
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code !== "ENOTEMPTY" &&
        (error as NodeJS.ErrnoException).code !== "EEXIST"
      )
        throw error;
      await verifySnapshot(destination, serialized, outputs);
    }
    await fs.writeFile(pointer, JSON.stringify({ snapshot: id }) + "\n", {
      flag: "wx",
    });
    await fs.rename(pointer, path.join(root, "current.json"));
  } finally {
    await fs.rm(stage, { recursive: true, force: true });
    await fs.rm(pointer, { force: true });
  }
  return manifest;
};
const verifySnapshot = async (
  dir: string,
  manifest: Buffer,
  outputs: Record<string, Buffer>
): Promise<void> => {
  await directory(dir);
  await directory(path.join(dir, "adsk"));
  if (
    JSON.stringify((await fs.readdir(path.join(dir, "adsk"))).sort()) !==
      JSON.stringify([...modules].sort()) ||
    JSON.stringify((await fs.readdir(dir)).sort()) !==
      JSON.stringify(
        [
          "adsk",
          "LICENSE.upstream",
          "README.upstream.md",
          "NOTICES.md",
          "manifest.json",
        ].sort()
      )
  )
    throw new Error("Unexpected existing snapshot files");
  for (const [name, bytes] of Object.entries({
    ...outputs,
    "manifest.json": manifest,
  }))
    if (!(await regular(path.join(dir, name))).equals(bytes))
      throw new Error("Existing snapshot corrupt");
};
