import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  decodeCloudFileInspectInput,
  decodeCloudFileInspectResult,
} from "../src/contracts";
import { prepareCloudFileInspect } from "../src/cad/cloud-file-inspect";

const request = (input: Record<string, unknown> = {}) =>
  decodeCloudFileInspectInput({
    requestId: "cloud-inspect-1",
    fileId: "urn:adsk.wipprod:dm.lineage:file-1",
    projectId: "project-1",
    ...input,
  });

const prepare = (input: ReturnType<typeof request>) =>
  prepareCloudFileInspect({
    sourceRoot: process.cwd(),
    input,
  });

const identity = {
  fileId: "urn:adsk.wipprod:dm.lineage:file-1",
  projectId: "project-1",
  version: 2,
  versionId: "version-2",
  name: "Plate",
  isComplete: true,
  folderId: "folder-1",
  versionSelection: "observed" as const,
  observedAt: "2026-12-07T22:00:00+00:00",
  complete: true,
  errors: [],
};

type FileIdentity = Pick<
  typeof identity,
  | "fileId"
  | "projectId"
  | "version"
  | "versionId"
  | "name"
  | "isComplete"
  | "folderId"
>;

const snapshot = (fileId: string, version: number): FileIdentity => ({
  fileId,
  projectId: "project-1",
  version,
  versionId: `version-${version}`,
  name: `File ${version}`,
  isComplete: true,
  folderId: "folder-1",
});

const pythonHarness = `
import contextlib, io, json, sys, types

payload = json.load(sys.stdin)

class Collection:
    def __init__(self, values):
        self.values = list(values)
        self.reads = 0
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]

class Folder:
    def __init__(self, identity):
        self.id = identity["folderId"]
        self.parentProject = types.SimpleNamespace(id=identity["projectId"])

class DataFile:
    def __init__(self, identity, *, latest=None, versions=(), parents=(), children=(), errors=()):
        self.id = identity["fileId"]
        self.versionNumber = identity["version"]
        self.versionId = identity["versionId"]
        self.name = identity["name"]
        self.isComplete = identity["isComplete"]
        self.parentFolder = Folder(identity)
        self.isValid = True
        self._latest = latest
        self._versions = Collection(versions)
        self.version_collection_reads = 0
        self._parent_values = Collection(parents)
        self._child_values = Collection(children)
        self._errors = set(errors)
    @property
    def latestVersion(self):
        if "latest" in self._errors:
            raise RuntimeError("latest getter failed")
        return self._latest
    @property
    def versions(self):
        self.version_collection_reads += 1
        return self._versions
    @property
    def parentReferences(self):
        if "parents" in self._errors:
            raise RuntimeError("parents getter failed")
        return self._parent_values
    @property
    def childReferences(self):
        if "children" in self._errors:
            raise RuntimeError("children getter failed")
        return self._child_values

class Data:
    def __init__(self, file, missing=False):
        self.file = file
        self.missing = missing
        self.find_calls = []
    def findFileById(self, file_id):
        self.find_calls.append(file_id)
        return None if self.missing else self.file

file = DataFile(
    payload["base"],
    latest=payload.get("latest"),
    versions=payload.get("versions", []),
    parents=payload.get("parents", []),
    children=payload.get("children", []),
    errors=payload.get("errors", []),
)
data = Data(file, missing=payload.get("missing", False))
if isinstance(file._latest, dict):
    file._latest = DataFile(file._latest)
file._versions.values = [DataFile(value) for value in file._versions.values]
file._parent_values.values = [DataFile(value) for value in file._parent_values.values]
file._child_values.values = [DataFile(value) for value in file._child_values.values]
app = types.SimpleNamespace(data=data)
app.documents = property(lambda self: (_ for _ in ()).throw(AssertionError("documents must not be read")))
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
adsk.core.DataFile = DataFile
adsk.core.DataFiles = Collection
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core})
namespace = {}
try:
    with contextlib.redirect_stdout(io.StringIO()):
        exec(compile(payload["code"], "<cloud-file-inspect>", "exec"), namespace)
except Exception as error:
    receipt = {"errorType": type(error).__name__, "error": str(error)}
else:
    receipt = json.loads(namespace["_mcp_result"])
print(json.dumps({
    "receipt": receipt,
    "result": receipt.get("result"),
    "findCalls": data.find_calls,
    "versionReads": file.version_collection_reads,
}))
`;

const execute = (
  code: string,
  options: {
    base?: FileIdentity;
    latest?: FileIdentity;
    versions?: readonly FileIdentity[];
    parents?: readonly FileIdentity[];
    children?: readonly FileIdentity[];
    errors?: readonly string[];
    missing?: boolean;
  } = {}
) => {
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", pythonHarness], {
    encoding: "utf8",
    input: JSON.stringify({
      code,
      base: options.base ?? identity,
      ...(options.latest === undefined ? {} : { latest: options.latest }),
      versions: options.versions ?? [],
      parents: options.parents ?? [],
      children: options.children ?? [],
      errors: options.errors ?? [],
      missing: options.missing ?? false,
    }),
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    result: Record<string, unknown>;
    receipt: Record<string, unknown>;
    findCalls: string[];
    versionReads: number;
  };
};

test("input pins exact cloud identities and applies bounded defaults", () => {
  assert.deepEqual(request(), {
    requestId: "cloud-inspect-1",
    fileId: "urn:adsk.wipprod:dm.lineage:file-1",
    projectId: "project-1",
    fields: [],
    maxReferences: 256,
  });
  assert.deepEqual(
    request({ fields: ["children", "latest"], maxReferences: 10 }),
    {
      requestId: "cloud-inspect-1",
      fileId: "urn:adsk.wipprod:dm.lineage:file-1",
      projectId: "project-1",
      fields: ["latest", "children"],
      maxReferences: 10,
    }
  );
  for (const invalid of [
    { fileId: "", projectId: "project-1" },
    { fileId: "file-1", projectId: " " },
    { fileId: "file-1", projectId: "project-1", version: 0 },
    { fileId: "file-1", projectId: "project-1", version: 1.5 },
    { fileId: "file-1", projectId: "project-1", fields: ["latest", "latest"] },
    { fileId: "file-1", projectId: "project-1", fields: ["unknown"] },
    { fileId: "file-1", projectId: "project-1", fields: null },
    { fileId: "file-1", projectId: "project-1", maxReferences: 0 },
    { fileId: "file-1", projectId: "project-1", maxReferences: 10001 },
    { fileId: "file-1", projectId: "project-1", extra: true },
  ]) {
    assert.throws(() => request(invalid));
  }
});

test("identity-only payload emits no version or optional cloud relationship code", () => {
  const input = request();
  const prepared = prepare(input);
  assert.ok(prepared.code.includes("def _cloud_file_snapshot("));
  assert.ok(prepared.code.includes("findFileById"));
  assert.ok(prepared.code.includes("versionSelection"));
  assert.ok(prepared.code.includes("observedAt"));
  assert.doesNotMatch(prepared.code, /def _cloud_file_select_version\(/);
  assert.doesNotMatch(prepared.code, /def _cloud_file_latest\(/);
  assert.doesNotMatch(prepared.code, /def _cloud_file_parent_references\(/);
  assert.doesNotMatch(prepared.code, /def _cloud_file_child_references\(/);
  assert.doesNotMatch(prepared.code, /def _cloud_file_error\(/);
  for (const unnecessary of [
    "adsk.fusion",
    "Design.cast",
    "app.documents",
    "parentReferences",
    "childReferences",
    "latestVersion",
    ".refresh(",
    ".activate(",
    ".save(",
    "while ",
  ])
    assert.ok(!prepared.code.includes(unnecessary), unnecessary);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(prepared.sourceCode, "utf8").digest("hex")
  );
  assert.equal(
    prepared.wireHash,
    createHash("sha256").update(prepared.code, "utf8").digest("hex")
  );

  const output = execute(prepared.code);
  assert.equal(
    output.receipt["errorType"],
    undefined,
    JSON.stringify(output.receipt)
  );
  assert.deepEqual(output.result, {
    ...identity,
    observedAt: output.result["observedAt"],
  });
  assert.equal(output.findCalls.length, 1);
  assert.equal(output.versionReads, 0);
  assert.equal(output.receipt["requestId"], input.requestId);
  assert.equal(output.receipt["inputHash"], prepared.inputHash);
  assert.equal(output.receipt["sourceHash"], prepared.sourceHash);
});

test("exact version selection is isolated and does not request latest or references", () => {
  const prepared = prepare(request({ version: 1 }));
  assert.ok(prepared.code.includes("def _cloud_file_select_version("));
  assert.doesNotMatch(prepared.code, /def _cloud_file_latest\(/);
  assert.doesNotMatch(prepared.code, /def _cloud_file_parent_references\(/);
  assert.doesNotMatch(prepared.code, /def _cloud_file_child_references\(/);
  assert.match(prepared.code, /_cloud_file_select_version\(cloud_file, 1/);
});

test("exact version selects and rechecks the requested saved version", () => {
  const prepared = prepare(request({ version: 1 }));
  const output = execute(prepared.code, {
    versions: [snapshot(identity.fileId, 1)],
  });
  assert.equal(
    output.receipt["errorType"],
    undefined,
    JSON.stringify(output.receipt)
  );
  assert.equal(output.result["version"], 1);
  assert.equal(output.result["versionSelection"], "exact");
  assert.equal(output.versionReads, 1);
});

test("missing target, foreign project and unavailable exact version fail the whole read", () => {
  const identityOnly = prepare(request());
  const missing = execute(identityOnly.code, { missing: true });
  assert.deepEqual(missing.receipt, {
    errorType: "ValueError",
    error: "DATA_FILE_NOT_FOUND",
  });

  const foreignProject = execute(identityOnly.code, {
    base: { ...identity, projectId: "foreign-project" },
  });
  assert.deepEqual(foreignProject.receipt, {
    errorType: "ValueError",
    error: "DATA_FILE_PROJECT_MISMATCH",
  });

  const unavailable = execute(prepare(request({ version: 9 })).code, {
    versions: [snapshot(identity.fileId, 1)],
  });
  assert.deepEqual(unavailable.receipt, {
    errorType: "ValueError",
    error: "DATA_FILE_VERSION_UNAVAILABLE",
  });
});

test("each optional field emits only its own helper and collection traversal", () => {
  const latest = prepare(request({ fields: ["latest"] })).code;
  assert.ok(latest.includes("def _cloud_file_latest("));
  assert.ok(latest.includes("latestVersion"));
  assert.ok(latest.includes("def _cloud_file_error("));
  assert.doesNotMatch(latest, /parentReferences|childReferences|\.versions/);

  const parents = prepare(request({ fields: ["parents"] })).code;
  assert.ok(parents.includes("def _cloud_file_parent_references("));
  assert.ok(parents.includes("parentReferences"));
  assert.doesNotMatch(parents, /latestVersion|childReferences|\.versions/);
  assert.doesNotMatch(parents, /def _cloud_file_child_references\(/);

  const children = prepare(request({ fields: ["children"] })).code;
  assert.ok(children.includes("def _cloud_file_child_references("));
  assert.ok(children.includes("childReferences"));
  assert.doesNotMatch(children, /latestVersion|parentReferences|\.versions/);
  assert.doesNotMatch(children, /def _cloud_file_parent_references\(/);
});

test("latest lineage mismatch is an explicit group error, not an empty or successful latest", () => {
  const prepared = prepare(request({ fields: ["latest"] }));
  const output = execute(prepared.code, {
    latest: { ...identity, fileId: "other-file" },
  });
  assert.equal(
    output.receipt["errorType"],
    undefined,
    JSON.stringify(output.receipt)
  );
  const result = output.result;
  assert.equal(result["complete"], false);
  assert.deepEqual(result["latest"], {
    status: "error",
    error: {
      type: "ValueError",
      message: "LATEST_LINEAGE_MISMATCH",
    },
  });
});

test("incomplete latest metadata is preserved as observed rather than fabricated complete", () => {
  const prepared = prepare(request({ fields: ["latest"] }));
  const output = execute(prepared.code, {
    latest: {
      ...identity,
      version: 3,
      versionId: "version-3",
      isComplete: false,
    },
  });
  assert.equal(
    output.receipt["errorType"],
    undefined,
    JSON.stringify(output.receipt)
  );
  assert.deepEqual(output.result["latest"], {
    status: "available",
    value: {
      fileId: identity.fileId,
      projectId: identity.projectId,
      version: 3,
      versionId: "version-3",
      name: identity.name,
      isComplete: false,
      folderId: identity.folderId,
    },
  });
  assert.equal(output.result["complete"], true);
});

test("getter errors and reference truncation are surfaced without changing their meaning", () => {
  const parents = prepare(request({ fields: ["parents"], maxReferences: 1 }));
  const truncated = execute(parents.code, {
    parents: [identity, { ...identity, fileId: "file-2" }],
  });
  assert.equal(
    truncated.receipt["errorType"],
    undefined,
    JSON.stringify(truncated.receipt)
  );
  const truncatedResult = truncated.result;
  assert.equal(truncatedResult["complete"], false);
  assert.deepEqual(truncatedResult["parents"], {
    status: "available",
    value: [
      {
        fileId: identity.fileId,
        projectId: identity.projectId,
        version: identity.version,
        versionId: identity.versionId,
        name: identity.name,
        isComplete: identity.isComplete,
        folderId: identity.folderId,
      },
    ],
    truncated: true,
  });

  const failedOutput = execute(parents.code, { errors: ["parents"] });
  assert.equal(
    failedOutput.receipt["errorType"],
    undefined,
    JSON.stringify(failedOutput.receipt)
  );
  const failed = failedOutput.result;
  assert.equal(failed["complete"], false);
  assert.deepEqual(failed["parents"], {
    status: "error",
    error: { type: "RuntimeError", message: "parents getter failed" },
  });
  assert.deepEqual(failed["errors"], [
    {
      field: "parents",
      type: "RuntimeError",
      message: "parents getter failed",
    },
  ]);
});

test("result decoder requires exact target identity and explicit optional groups", () => {
  const valid = {
    ...identity,
    latest: { status: "available", value: snapshot(identity.fileId, 3) },
  };
  assert.deepEqual(
    decodeCloudFileInspectResult(valid, request({ fields: ["latest"] })),
    valid
  );
  for (const invalid of [
    { ...valid, fileId: "other-file" },
    { ...valid, projectId: "other-project" },
    { ...valid, latest: { status: "available", value: [] } },
    { ...identity, children: { status: "available", value: [] } },
    {
      ...identity,
      errors: [{ field: "children", type: "RuntimeError", message: "failed" }],
    },
    {
      ...identity,
      complete: true,
      parents: { status: "available", value: [], truncated: true },
    },
  ]) {
    assert.throws(() =>
      decodeCloudFileInspectResult(invalid, request({ fields: ["latest"] }))
    );
  }
});
