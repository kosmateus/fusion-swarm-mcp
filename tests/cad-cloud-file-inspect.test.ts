import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import {
  decodeCloudFileInspectInput,
  type CloudFileInspectInput,
  type JsonValue,
} from "../src/contracts";
import {
  isCadApplicationMethodModule,
  loadPackagedCadRegisteredMethodModules,
  prepareCadMethod,
} from "../src/cad";
import { createPythonAdmission } from "../src/python";

const sourceRoot = process.cwd();
const registeredMethods = loadPackagedCadRegisteredMethodModules().filter(
  (method) => method.operation === "cloud.file.inspect"
);
assert.equal(registeredMethods.length, 1);
const cloudFileInspectMethod = registeredMethods[0]!;
assert.ok(isCadApplicationMethodModule(cloudFileInspectMethod));

const request = (input: Record<string, unknown> = {}) =>
  decodeCloudFileInspectInput({
    requestId: "cloud-inspect-1",
    fileId: "urn:adsk.wipprod:dm.lineage:file-1",
    projectId: "project-1",
    ...input,
  });

const methodData = (input: CloudFileInspectInput): JsonValue => ({
  fileId: input.fileId,
  projectId: input.projectId,
  ...(input.version === undefined ? {} : { version: input.version }),
  fields: input.fields,
  maxReferences: input.maxReferences,
});

const prepare = (input: CloudFileInspectInput) =>
  prepareCadMethod({
    sourceRoot,
    method: cloudFileInspectMethod,
    input: {
      data: methodData(input),
      target: { kind: "application" },
    },
  });

const identity = {
  fileId: "urn:adsk.wipprod:dm.lineage:file-1",
  projectId: "project-1",
  version: 2,
  versionId: "version-2",
  name: "Plate",
  isComplete: true,
  folderId: "folder-1",
};

const snapshot = (fileId: string, version: number) => ({
  ...identity,
  fileId,
  version,
  versionId: `version-${version}`,
  name: `File ${version}`,
});

const pythonHarness = `
import contextlib, io, json, sys, types

payload = json.load(sys.stdin)

class Collection:
    def __init__(self, values):
        self.values = list(values)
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

class Application:
    def __init__(self, data):
        self.data = data
    @property
    def documents(self):
        raise AssertionError("documents must not be read")

app = Application(data)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
adsk.core.DataFile = DataFile
adsk.core.DataFiles = Collection
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core})
output = io.StringIO()
try:
    with contextlib.redirect_stdout(output):
        exec(compile(payload["code"], "<cloud-file-inspect>", "exec"), {})
except Exception as error:
    result = {"errorType": type(error).__name__, "error": str(error)}
else:
    result = json.loads(output.getvalue())
print(json.dumps({
    "result": result,
    "findCalls": data.find_calls,
    "versionReads": file.version_collection_reads,
}))
`;

const execute = (
  code: string,
  options: {
    base?: typeof identity;
    latest?: typeof identity;
    versions?: readonly (typeof identity)[];
    parents?: readonly (typeof identity)[];
    children?: readonly (typeof identity)[];
    errors?: readonly string[];
    missing?: boolean;
  } = {}
) => {
  const execution = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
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
    }
  );
  assert.equal(execution.status, 0, execution.stderr);
  return JSON.parse(execution.stdout) as {
    result: Record<string, unknown>;
    findCalls: string[];
    versionReads: number;
  };
};

test("validates exact cloud identities and normalizes optional input defaults", () => {
  assert.deepEqual(request(), {
    requestId: "cloud-inspect-1",
    fileId: identity.fileId,
    projectId: identity.projectId,
    fields: [],
    maxReferences: 256,
  });
  assert.deepEqual(
    request({ fields: ["children", "latest"], maxReferences: 10 }).fields,
    ["latest", "children"]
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
    { fileId: "file-1", projectId: "project-1", maxReferences: 10_001 },
    { fileId: "file-1", projectId: "project-1", extra: true },
  ]) {
    assert.throws(() => request(invalid));
  }
});

test("the packaged application method uses the shared compiler and minimal identity payload", () => {
  const input = request();
  const prepared = prepare(input);
  const payload = prepared.artifact.script;
  assert.equal(prepared.operation, "cloud.file.inspect");
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(prepared.artifact.script, "utf8").digest("hex")
  );
  assert.match(payload, /def _cloud_file_snapshot\(/);
  assert.match(payload, /findFileById/);
  assert.match(payload, /versionSelection/);
  assert.match(payload, /observedAt/);
  for (const unnecessary of [
    "_cloud_file_select_version",
    "_cloud_file_latest",
    "_cloud_file_parent_references",
    "_cloud_file_child_references",
    "_cloud_file_reference_rows",
    "_cloud_file_error",
    "latestVersion",
    "parentReferences",
    "childReferences",
    "app.documents",
    "adsk.fusion",
    "Design.cast",
    ".open(",
    ".activate(",
    ".save(",
    "while ",
    "TYPE_CHECKING",
  ])
    assert.ok(!payload.includes(unnecessary), unnecessary);

  const output = execute(payload);
  assert.equal("errorType" in output.result, false);
  assert.equal(output.result["fileId"], input.fileId);
  assert.equal(output.result["projectId"], input.projectId);
  assert.equal(output.result["versionSelection"], "observed");
  assert.equal(output.findCalls.length, 1);
  assert.equal(output.versionReads, 0);
});

test("exact version and each optional field select only their registered payload branches", () => {
  const exact = prepare(request({ version: 1 })).artifact.script;
  assert.match(exact, /def _cloud_file_select_version\(/);
  assert.match(exact, /_cloud_file_select_version\(cloud_file, 1/);
  assert.doesNotMatch(exact, /def _cloud_file_latest\(/);
  assert.doesNotMatch(exact, /parentReferences|childReferences/);
  assert.doesNotMatch(exact, /def _cloud_file_error\(/);

  const latest = prepare(request({ fields: ["latest"] })).artifact.script;
  assert.match(latest, /def _cloud_file_latest\(/);
  assert.match(latest, /latestVersion/);
  assert.match(latest, /def _cloud_file_error\(/);
  assert.doesNotMatch(latest, /parentReferences|childReferences|\.versions/);

  const parents = prepare(request({ fields: ["parents"] })).artifact.script;
  assert.match(parents, /def _cloud_file_reference_rows\(/);
  assert.match(parents, /def _cloud_file_parent_references\(/);
  assert.match(parents, /parentReferences/);
  assert.doesNotMatch(parents, /latestVersion|childReferences|\.versions/);
  assert.doesNotMatch(parents, /def _cloud_file_child_references\(/);

  const children = prepare(request({ fields: ["children"] })).artifact.script;
  assert.match(children, /def _cloud_file_reference_rows\(/);
  assert.match(children, /def _cloud_file_child_references\(/);
  assert.match(children, /childReferences/);
  assert.doesNotMatch(children, /latestVersion|parentReferences|\.versions/);
  assert.doesNotMatch(children, /def _cloud_file_parent_references\(/);
});

test("prepared exact-version payload selects and returns the pinned saved version", () => {
  const prepared = prepare(request({ version: 1 }));
  const output = execute(prepared.artifact.script, {
    versions: [snapshot(identity.fileId, 1)],
  });
  assert.equal(output.result["version"], 1);
  assert.equal(output.result["versionSelection"], "exact");
  assert.equal(output.versionReads, 1);
});

test("identity mismatch and unavailable version fail instead of returning another file", () => {
  const prepared = prepare(request());
  assert.deepEqual(
    execute(prepared.artifact.script, { missing: true }).result,
    {
      errorType: "ValueError",
      error: "DATA_FILE_NOT_FOUND",
    }
  );
  assert.deepEqual(
    execute(prepared.artifact.script, {
      base: { ...identity, projectId: "foreign-project" },
    }).result,
    { errorType: "ValueError", error: "DATA_FILE_PROJECT_MISMATCH" }
  );
  assert.deepEqual(
    execute(prepare(request({ version: 9 })).artifact.script, {
      versions: [snapshot(identity.fileId, 1)],
    }).result,
    { errorType: "ValueError", error: "DATA_FILE_VERSION_UNAVAILABLE" }
  );
});

test("requested getter failures and truncation remain explicit in the prepared result", () => {
  const parents = prepare(request({ fields: ["parents"], maxReferences: 1 }))
    .artifact.script;
  const truncated = execute(parents, {
    parents: [identity, snapshot("file-2", 3)],
  }).result;
  assert.equal(truncated["complete"], false);
  assert.deepEqual(truncated["parents"], {
    status: "available",
    value: [
      {
        ...identity,
      },
    ],
    truncated: true,
  });

  const failed = execute(parents, { errors: ["parents"] }).result;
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

test("latest, children and the combined optional plan execute only requested reads", () => {
  const latestPayload = prepare(request({ fields: ["latest"] })).artifact
    .script;
  const latest = execute(latestPayload, {
    latest: snapshot(identity.fileId, 3),
  }).result;
  assert.equal(latest["complete"], true);
  assert.deepEqual(latest["latest"], {
    status: "available",
    value: snapshot(identity.fileId, 3),
  });

  const childPayload = prepare(request({ fields: ["children"] })).artifact
    .script;
  const children = execute(childPayload, {
    children: [snapshot("child-file", 1)],
  }).result;
  assert.equal(children["complete"], true);
  assert.deepEqual(children["children"], {
    status: "available",
    value: [snapshot("child-file", 1)],
  });

  const combinedPayload = prepare(
    request({ fields: ["children", "latest", "parents"] })
  ).artifact.script;
  const combined = execute(combinedPayload, {
    latest: snapshot(identity.fileId, 3),
    parents: [snapshot("parent-file", 1)],
    children: [snapshot("child-file", 1)],
  }).result;
  assert.equal(combined["complete"], true);
  assert.ok(
    "latest" in combined && "parents" in combined && "children" in combined
  );
});

test("latest getter and lineage failures are reported without fabricating a result", () => {
  const payload = prepare(request({ fields: ["latest"] })).artifact.script;
  const getterFailure = execute(payload, { errors: ["latest"] }).result;
  assert.equal(getterFailure["complete"], false);
  assert.deepEqual(getterFailure["latest"], {
    status: "error",
    error: { type: "RuntimeError", message: "latest getter failed" },
  });

  const lineageFailure = execute(payload, {
    latest: snapshot("different-file", 3),
  }).result;
  assert.equal(lineageFailure["complete"], false);
  assert.deepEqual(lineageFailure["latest"], {
    status: "error",
    error: { type: "ValueError", message: "LATEST_LINEAGE_MISMATCH" },
  });
});

test("all six prepared source plans pass strict Autodesk SDK Python admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const variants = [
    request(),
    request({ version: 1 }),
    request({ fields: ["latest"] }),
    request({ fields: ["parents"] }),
    request({ fields: ["children"] }),
    request({ fields: ["latest", "parents", "children"] }),
  ];

  for (const input of variants) {
    const prepared = prepare(input);
    const certificate = await admission.check(
      admission.prepare(prepared.artifact.script)
    );
    assert.equal(
      certificate.report.status,
      "passed",
      JSON.stringify(certificate.report, null, 2)
    );
    assert.deepEqual(
      certificate.report.diagnostics,
      [],
      JSON.stringify(certificate.report.diagnostics, null, 2)
    );
  }
});
