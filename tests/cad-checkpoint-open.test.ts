import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { cadDocumentPinPlan } from "../src/cad/methods/shared/document";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Checkpoint open target",
  creationId: "checkpoint-open-target-creation",
};
const runtime = createCadRuntime({
  sourceRoot,
  methods: loadCadMethodModules(resolve(sourceRoot, "dist/cad/methods")),
});

const prepare = (
  data: JsonValue,
  pin: DocumentPin = document,
  requestId = "checkpoint-open-offline"
) =>
  runtime.prepare({
    operation: "checkpoint.open",
    data,
    document: pin,
    requestId,
  });

const pythonHarness = `
import contextlib, io, json, sys, types

payload = json.load(sys.stdin)
calls = []

class TemporaryFileRuntimeError(RuntimeError):
    pass

class Collection:
    def __init__(self, values):
        self.values = list(values)
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]

class Document:
    def __init__(self, value):
        self.name = value["name"]
        self.creationId = value["creationId"]
        self._dataFile = (
            types.SimpleNamespace(
                id=value["fileId"],
                versionNumber=value.get("versionNumber", 4),
            )
            if value.get("fileId") else None
        )
        self.dataFileError = value.get("dataFileError")
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.isModified = value.get("isModified", True)
        self.isSaved = value.get("isSaved", False)
        self.isValid = value.get("isValid", True)
        self.saveCalls = 0
        self.closeCalls = 0
    @property
    def dataFile(self):
        if self.dataFileError is not None:
            if payload.get("dataFileErrorSubclass"):
                raise TemporaryFileRuntimeError(self.dataFileError)
            raise RuntimeError(self.dataFileError)
        return self._dataFile
    def save(self, *args):
        self.saveCalls += 1
        raise AssertionError("checkpoint.open must not save the source document")
    def close(self, *args):
        self.closeCalls += 1
        raise AssertionError("checkpoint.open must not close the source document")

source = Document(payload["source"])
imported = Document({"name": "Imported checkpoint", "creationId": "imported-checkpoint"})
app = types.SimpleNamespace(documents=Collection([source]), activeDocument=source)

class ImportManager:
    def createFusionArchiveImportOptions(self, path):
        calls.append(["options", path])
        if payload.get("optionsResult") == "none":
            return None
        return {"path": path}
    def importToNewDocument(self, options):
        calls.append(["import", options["path"]])
        if payload.get("importResult") == "none":
            return None
        app.documents.values.append(imported)
        app.activeDocument = imported
        return imported

app.importManager = ImportManager()
core = types.ModuleType("adsk.core")
core.Application = types.SimpleNamespace(get=lambda: app)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = core
sys.modules.update({"adsk": adsk, "adsk.core": core})

captured = io.StringIO()
scope = {}
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(payload["code"], "<checkpoint.open>", "exec"), scope)
except Exception as error:
    result = {"errorType": type(error).__name__, "error": str(error)}
else:
    result = {"output": json.loads(captured.getvalue())}

if payload.get("includeNativeResult") and "_mcp_result" in scope:
    result["nativeResult"] = json.loads(scope["_mcp_result"])

print(json.dumps({
    **result,
    "calls": calls,
    "source": {
        "name": source.name,
        "creationId": source.creationId,
        "isModified": source.isModified,
        "saveCalls": source.saveCalls,
        "closeCalls": source.closeCalls,
    },
    "activeIsImported": app.activeDocument is imported,
    "documentCount": app.documents.count,
    "importedIsSaved": imported.isSaved,
}))
`;

const runPython = (code: string, options: Record<string, unknown> = {}) =>
  spawnSync("python3", ["-I", "-S", "-B", "-c", pythonHarness], {
    encoding: "utf8",
    timeout: 15_000,
    maxBuffer: 1024 * 1024,
    input: JSON.stringify({
      code,
      source: {
        name: document.name,
        creationId: document.creationId,
        fileId: "checkpoint-open-source-file",
        isModified: true,
      },
      ...options,
    }),
  });

const inspectPayload = (code: string) => {
  const inspected = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast, json, sys
tree = ast.parse(sys.stdin.read())
functions = sorted(
    node.name for node in tree.body if isinstance(node, ast.FunctionDef)
)
imports = sorted(
    ast.unparse(node)
    for node in ast.walk(tree)
    if isinstance(node, (ast.Import, ast.ImportFrom))
)
protocols = {
    node.name: sorted(
        item.name
        for item in node.body
        if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef))
    )
    for node in ast.walk(tree)
    if isinstance(node, ast.ClassDef)
}
handler = next(
    node for node in tree.body
    if isinstance(node, ast.FunctionDef) and node.name == "checkpoint_open"
)
print(json.dumps({
    "functions": functions,
    "imports": imports,
    "protocols": protocols,
    "handler": ast.unparse(handler),
}))
`,
    ],
    { encoding: "utf8", input: code }
  );
  assert.equal(inspected.status, 0, inspected.stderr);
  return JSON.parse(inspected.stdout) as {
    functions: string[];
    imports: string[];
    protocols: Record<string, string[]>;
    handler: string;
  };
};

const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

test("checkpoint.open validates known input shape before Python admission", async () => {
  const invalid: {
    readonly data: JsonValue;
    readonly message: string;
  }[] = [
    { data: null, message: "must be an object" },
    { data: [], message: "must be an object" },
    { data: {}, message: "Missing inputs" },
    {
      data: { path: "/tmp/checkpoint.f3d", extra: true },
      message: "unsupported inputs",
    },
    { data: { path: 42 }, message: "path must be" },
  ];

  for (const { data, message } of invalid) {
    let admissionStarted = false;
    await assert.rejects(
      async () => {
        const prepared = prepare(data);
        admissionStarted = true;
        await admission.check(admission.prepare(prepared.request.code));
      },
      (error: unknown) =>
        error instanceof Error && error.message.includes(message)
    );
    assert.equal(admissionStarted, false);
  }
});

test("checkpoint.open embeds an escaped path literal without a dynamic data bag", () => {
  const path = '/tmp/checkpoint "quoted" \\\\ name.f3d';
  const code = prepare({ path }).request.code;
  const payload = inspectPayload(code);
  const serializedData = JSON.stringify({ path });

  assert.ok(code.includes(`path = ${JSON.stringify(path)}`));
  assert.ok(
    !code.includes(
      `data = cast("object", json.loads(${JSON.stringify(serializedData)}))`
    )
  );
  assert.ok(!/\bdata\b/.test(payload.handler));
  assert.ok(!payload.handler.includes("isinstance"));
  assert.ok(!payload.handler.includes("inputs"));
});

test("checkpoint.open prepares an absolute-minimum F3D import and passes strict admission", async () => {
  const prepared = prepare({ path: "/tmp/checkpoint.f3d" });
  const code = prepared.request.code;
  const payload = inspectPayload(code);

  assert.equal(prepared.operation, "checkpoint.open");
  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.requestId, "checkpoint-open-offline");
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(code).digest("hex")
  );
  assert.deepEqual(payload.functions, [
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
    "_cad_readonly_input_file",
    "_cad_readonly_input_path",
    "_cad_readonly_input_suffix_check",
    "checkpoint_open",
  ]);
  assert.deepEqual(payload.protocols, {
    _CadPinDocumentReferences: ["count"],
    _CadPinDocument: ["allDocumentReferences", "creationId", "name"],
  });
  assert.deepEqual(payload.imports, [
    "from pathlib import Path",
    "from typing import Protocol as _CAD_PROTOCOL",
    "from typing import TYPE_CHECKING",
    "from typing import cast",
    "import adsk.core",
    "import json",
  ]);

  const handler = payload.handler;
  for (const required of [
    "_cad_readonly_input_path",
    "_cad_readonly_input_suffix_check",
    "_cad_readonly_input_file",
    "createFusionArchiveImportOptions",
    "importToNewDocument",
    "'newUnsavedDocument': True",
    "'historyReconstructed': False",
  ]) {
    assert.ok(handler.includes(required), `${required}\n${handler}`);
  }
  for (const forbidden of [
    "data: object",
    "isinstance(data",
    "inputs",
    "missing =",
    "unsupported =",
    "json.loads(",
  ]) {
    assert.ok(!handler.includes(forbidden), `${forbidden}\n${handler}`);
  }
  for (const forbidden of [
    "_cad_file_metadata",
    "_cad_readonly_input_suffix(",
    "_cad_document_design",
    "_cad_document_target(",
    "_io_",
    "createSTEPImportOptions",
    "createIGESImportOptions",
    "importToTarget2",
    "save(",
    "close(",
    ".activate(",
    "exportManager",
    "DesignProductType",
  ]) {
    assert.ok(!code.includes(forbidden), forbidden);
  }
  assert.ok(
    code.includes(
      `document_pin = cast("dict[str, object]", ${JSON.stringify(document)})`
    )
  );
  assert.ok(
    !code.includes("json.loads(" + JSON.stringify(JSON.stringify(document)))
  );
  assert.ok(code.includes(`path = ${JSON.stringify("/tmp/checkpoint.f3d")}`));
  assert.ok(!code.includes('data = cast("object"'));
  assert.ok(!payload.imports.some((value) => value.includes("adsk.fusion")));
  assert.ok(
    payload.imports.some((value) => value === "from pathlib import Path")
  );

  const checked = await admission.check(admission.prepare(code));
  assert.equal(
    checked.report.status,
    "passed",
    JSON.stringify(checked.report, null, 2)
  );
  assert.deepEqual(
    checked.report.diagnostics,
    [],
    JSON.stringify(checked.report.diagnostics, null, 2)
  );
});

test("checkpoint.open selects Native resultMode none and keeps the receipt envelope", async () => {
  const directory = mkdtempSync(join(tmpdir(), "checkpoint-open-none-"));
  const path = join(directory, "checkpoint.f3d");
  writeFileSync(path, "offline Fusion archive fixture");
  try {
    const prepared = prepare({ path });
    assert.equal(prepared.request.resultMode, "none");

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode
    );
    assert.doesNotMatch(
      native.code,
      /_swarm_scope(?:\.get\("_mcp_result"\)|\["_mcp_result"\])/
    );
    assert.doesNotMatch(native.code, /str\(_swarm_scope/);
    assert.match(native.code, /"returnValue": None/);
    assert.match(native.code, /_mcp_result = _swarm_json\.dumps/);
    assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
    assert.match(native.code, /DOCUMENT_ACTIVATION_MISMATCH/);
    assert.match(native.code, /exec\(compile\(/);

    const checked = await admission.check(admission.prepare(native.code));
    assert.equal(
      checked.report.status,
      "passed",
      JSON.stringify(checked.report, null, 2)
    );
    assert.deepEqual(checked.report.diagnostics, []);

    const execution = runPython(native.code, { includeNativeResult: true });
    assert.equal(execution.status, 0, execution.stderr);
    const captured = JSON.parse(execution.stdout) as {
      output: {
        document: { name: string; creationId: string };
        sourceDocument: {
          name: string;
          creationId: string;
          dataFileId: string | null;
        };
        newUnsavedDocument: boolean;
        pathHost: string;
        historyReconstructed: boolean;
      };
      nativeResult: {
        swarmSourceHash: string;
        pid: number;
        document: { name: string; creationId: string };
        returnValue: string | null;
      };
    };
    assert.deepEqual(captured.output, {
      document: {
        name: "Imported checkpoint",
        creationId: "imported-checkpoint",
      },
      sourceDocument: {
        name: document.name,
        creationId: document.creationId,
        dataFileId: "checkpoint-open-source-file",
      },
      newUnsavedDocument: true,
      pathHost: "machine running Fusion",
      historyReconstructed: false,
    });
    assert.equal(captured.nativeResult.swarmSourceHash, prepared.sourceHash);
    assert.ok(Number.isInteger(captured.nativeResult.pid));
    assert.deepEqual(captured.nativeResult.document, document);
    assert.equal(captured.nativeResult.returnValue, null);
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test("checkpoint.open selects only the guards required by each concrete document pin", async () => {
  const pins: {
    readonly pin: DocumentPin;
    readonly expected: readonly string[];
    readonly forbidden: readonly string[];
    readonly protocols: Record<string, string[]>;
  }[] = [
    {
      pin: document,
      expected: ["_cad_document_pin_fields", "_cad_document_target_identity"],
      forbidden: [
        "_cad_document_pin_names",
        "_cad_document_pin_identity",
        "_cad_document_pin_validate_file_id",
        "_cad_document_pin_verify_file_id",
        "_cad_document_pin_validate_version",
        "_cad_document_pin_verify_version",
      ],
      protocols: {
        _CadPinDocumentReferences: ["count"],
        _CadPinDocument: ["allDocumentReferences", "creationId", "name"],
      },
    },
    {
      pin: { ...document, fileId: "checkpoint-open-file" },
      expected: [
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
        "_cad_document_pin_validate_file_id",
        "_cad_document_pin_file_id_data_file",
        "_cad_document_pin_verify_file_id",
      ],
      forbidden: [
        "_cad_document_pin_names",
        "_cad_document_pin_identity",
        "_cad_document_pin_validate_version",
        "_cad_document_pin_version_data_file",
        "_cad_document_pin_verify_version",
      ],
      protocols: {
        _CadPinDocumentReferences: ["count"],
        _CadPinDocument: ["allDocumentReferences", "creationId", "name"],
        _CadPinFileDataFile: ["id"],
        _CadPinFileIdDocument: ["dataFile"],
      },
    },
    {
      pin: { ...document, fileId: "checkpoint-open-file", version: 4 },
      expected: [
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
        "_cad_document_pin_validate_version",
        "_cad_document_pin_version_data_file",
        "_cad_document_pin_verify_version",
      ],
      forbidden: [
        "_cad_document_pin_names",
        "_cad_document_pin_identity",
        "_cad_document_pin_validate_file_id",
        "_cad_document_pin_file_id_data_file",
        "_cad_document_pin_verify_file_id",
      ],
      protocols: {
        _CadPinDocumentReferences: ["count"],
        _CadPinDocument: ["allDocumentReferences", "creationId", "name"],
        _CadPinFileDataFile: ["id"],
        _CadPinVersionDataFile: ["versionNumber"],
        _CadPinVersionDocument: ["dataFile"],
      },
    },
  ];

  for (const { pin, expected, forbidden, protocols } of pins) {
    const code = prepare({ path: "/tmp/checkpoint.f3d" }, pin).request.code;
    const payload = inspectPayload(code);
    assert.deepEqual(payload.protocols, protocols);
    for (const symbol of expected) assert.ok(code.includes(symbol), symbol);
    for (const symbol of forbidden) assert.ok(!code.includes(symbol), symbol);
    assert.ok(
      code.includes(
        `document_pin = cast("dict[str, object]", ${JSON.stringify(pin)})`
      )
    );
    const checked = await admission.check(admission.prepare(code));
    assert.equal(
      checked.report.status,
      "passed",
      JSON.stringify(checked.report, null, 2)
    );
    assert.deepEqual(
      cadDocumentPinPlan(pin, {
        knownPinDictionary: true,
        narrowNameCID: true,
      }).conditions.documentPinNarrowNameCID,
      pin.fileId === undefined && pin.version === undefined
    );
  }
});

test("checkpoint.open imports a separate unsaved F3D document and preserves the source", () => {
  const directory = mkdtempSync(join(tmpdir(), "checkpoint-open-"));
  const path = join(directory, "checkpoint.F3D");
  writeFileSync(path, "fixture archive bytes");
  try {
    const execution = runPython(prepare({ path }).request.code);
    assert.equal(execution.error, undefined, execution.error?.message);
    assert.equal(execution.status, 0, execution.stderr);
    const observed = JSON.parse(execution.stdout) as {
      output: Record<string, unknown>;
      calls: string[][];
      source: Record<string, unknown>;
      activeIsImported: boolean;
      documentCount: number;
      importedIsSaved: boolean;
    };

    assert.deepEqual(observed.output, {
      document: {
        name: "Imported checkpoint",
        creationId: "imported-checkpoint",
      },
      sourceDocument: {
        creationId: document.creationId,
        name: document.name,
        dataFileId: "checkpoint-open-source-file",
      },
      newUnsavedDocument: true,
      pathHost: "machine running Fusion",
      historyReconstructed: false,
    });
    assert.deepEqual(observed.calls, [
      ["options", path],
      ["import", path],
    ]);
    assert.deepEqual(observed.source, {
      name: document.name,
      creationId: document.creationId,
      isModified: true,
      saveCalls: 0,
      closeCalls: 0,
    });
    assert.equal(observed.activeIsImported, true);
    assert.equal(observed.documentCount, 2);
    assert.equal(observed.importedIsSaved, false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("checkpoint.open treats only the exact full temporary-file lookup error as unavailable after import", () => {
  const directory = mkdtempSync(join(tmpdir(), "checkpoint-open-data-file-"));
  const path = join(directory, "checkpoint.f3d");
  writeFileSync(path, "fixture archive bytes");
  try {
    const code = prepare({ path }).request.code;
    const execution = runPython(code, {
      source: {
        name: document.name,
        creationId: document.creationId,
        fileId: "checkpoint-open-source-file",
        isModified: true,
        dataFileError: "3 : Failed to get temporary file",
      },
    });
    assert.equal(execution.error, undefined, execution.error?.message);
    assert.equal(execution.status, 0, execution.stderr);
    const observed = JSON.parse(execution.stdout) as {
      error?: string;
      output?: Record<string, unknown>;
      source: Record<string, unknown>;
      activeIsImported: boolean;
      documentCount: number;
      importedIsSaved: boolean;
    };

    assert.equal(observed.error, undefined, JSON.stringify(observed));
    assert.deepEqual(observed.output, {
      document: {
        name: "Imported checkpoint",
        creationId: "imported-checkpoint",
      },
      sourceDocument: {
        creationId: document.creationId,
        name: document.name,
        dataFileId: null,
      },
      newUnsavedDocument: true,
      pathHost: "machine running Fusion",
      historyReconstructed: false,
    });
    assert.equal(observed.source["saveCalls"], 0);
    assert.equal(observed.source["closeCalls"], 0);
    assert.equal(observed.activeIsImported, true);
    assert.equal(observed.documentCount, 2);
    assert.equal(observed.importedIsSaved, false);

    const propagatedErrors: {
      readonly message: string;
      readonly subclass?: boolean;
      readonly type: string;
    }[] = [
      {
        message: "Some other Fusion error",
        type: "RuntimeError",
      },
      {
        message: "Failed to get temporary file",
        type: "RuntimeError",
      },
      {
        message: "3 : Failed to get temporary file; retrying",
        type: "RuntimeError",
      },
      {
        message: "3 : Failed to get temporary file",
        subclass: true,
        type: "TemporaryFileRuntimeError",
      },
    ];
    const observedErrors: { error: string; errorType: string }[] = [];
    for (const { message, subclass } of propagatedErrors) {
      const failedExecution = runPython(code, {
        dataFileErrorSubclass: subclass,
        source: {
          name: document.name,
          creationId: document.creationId,
          fileId: "checkpoint-open-source-file",
          isModified: true,
          dataFileError: message,
        },
      });
      assert.equal(
        failedExecution.error,
        undefined,
        failedExecution.error?.message
      );
      assert.equal(failedExecution.status, 0, failedExecution.stderr);
      const failed = JSON.parse(failedExecution.stdout) as {
        errorType: string;
        error: string;
        source: Record<string, unknown>;
        activeIsImported: boolean;
        documentCount: number;
      };
      observedErrors.push({
        errorType: failed.errorType,
        error: failed.error,
      });
      assert.equal(failed.source["saveCalls"], 0);
      assert.equal(failed.source["closeCalls"], 0);
      assert.equal(failed.activeIsImported, true);
      assert.equal(failed.documentCount, 2);
    }
    assert.deepEqual(
      observedErrors,
      propagatedErrors.map(({ message, type }) => ({
        errorType: type,
        error: message,
      }))
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("checkpoint.open reuses canonical runtime file guards before Fusion import APIs", () => {
  const directory = mkdtempSync(join(tmpdir(), "checkpoint-open-"));
  const wrongSuffix = join(directory, "checkpoint.step");
  writeFileSync(wrongSuffix, "not an F3D archive");
  try {
    const invalid: {
      readonly data: JsonValue;
      readonly error: string;
    }[] = [
      { data: { path: "" }, error: "nonempty absolute" },
      { data: { path: "relative.f3d" }, error: "absolute" },
      { data: { path: wrongSuffix }, error: "Expected extension: .f3d" },
      {
        data: { path: join(directory, "missing.f3d") },
        error: "does not exist",
      },
    ];

    for (const { data, error } of invalid) {
      const execution = runPython(prepare(data).request.code);
      assert.equal(execution.error, undefined, execution.error?.message);
      assert.equal(execution.status, 0, execution.stderr);
      const observed = JSON.parse(execution.stdout) as {
        error: string;
        calls: string[][];
        source: Record<string, unknown>;
        documentCount: number;
      };
      assert.ok(observed.error.includes(error), observed.error);
      assert.deepEqual(observed.calls, []);
      assert.equal(observed.documentCount, 1);
      assert.equal(observed.source["saveCalls"], 0);
      assert.equal(observed.source["closeCalls"], 0);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("checkpoint.open refuses ambiguous or mismatched source pins before import", () => {
  const code = prepare(
    { path: "/tmp/checkpoint.f3d" },
    document,
    "checkpoint-open-wrong-document"
  ).request.code;
  const execution = runPython(code, {
    source: {
      name: document.name,
      creationId: "different-creation",
      fileId: "checkpoint-open-source-file",
      isModified: true,
    },
  });
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stderr);
  const observed = JSON.parse(execution.stdout) as {
    error: string;
    calls: string[][];
    source: Record<string, unknown>;
  };
  assert.ok(observed.error.includes("doc-id mismatch"), observed.error);
  assert.deepEqual(observed.calls, []);
  assert.equal(observed.source["saveCalls"], 0);
  assert.equal(observed.source["closeCalls"], 0);
});

test("checkpoint.open verifies file and version pins before importing", () => {
  const directory = mkdtempSync(join(tmpdir(), "checkpoint-open-"));
  const path = join(directory, "checkpoint.f3d");
  writeFileSync(path, "fixture archive bytes");
  try {
    const invalid: {
      readonly pin: DocumentPin;
      readonly source: Record<string, unknown>;
      readonly error: string;
    }[] = [
      {
        pin: { ...document, fileId: "different-file" },
        source: {
          name: document.name,
          creationId: document.creationId,
          fileId: "checkpoint-open-source-file",
          versionNumber: 4,
        },
        error: "doc-file-id mismatch",
      },
      {
        pin: {
          ...document,
          fileId: "checkpoint-open-source-file",
          version: 5,
        },
        source: {
          name: document.name,
          creationId: document.creationId,
          fileId: "checkpoint-open-source-file",
          versionNumber: 4,
        },
        error: "document.version mismatch",
      },
    ];

    for (const { pin, source, error } of invalid) {
      const execution = runPython(prepare({ path }, pin).request.code, {
        source,
      });
      assert.equal(execution.error, undefined, execution.error?.message);
      assert.equal(execution.status, 0, execution.stderr);
      const observed = JSON.parse(execution.stdout) as {
        error: string;
        calls: string[][];
        source: Record<string, unknown>;
      };
      assert.ok(observed.error.includes(error), observed.error);
      assert.deepEqual(observed.calls, []);
      assert.equal(observed.source["saveCalls"], 0);
      assert.equal(observed.source["closeCalls"], 0);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("checkpoint.open treats null SDK results as failure without claiming an import", () => {
  const directory = mkdtempSync(join(tmpdir(), "checkpoint-open-"));
  const path = join(directory, "checkpoint.f3d");
  writeFileSync(path, "fixture archive bytes");
  try {
    for (const [option, expectedCalls, message] of [
      ["optionsResult", [["options", path]], "Create import options failed"],
      [
        "importResult",
        [
          ["options", path],
          ["import", path],
        ],
        "Import to new document failed",
      ],
    ] as const) {
      const execution = runPython(prepare({ path }).request.code, {
        [option]: "none",
      });
      assert.equal(execution.error, undefined, execution.error?.message);
      assert.equal(execution.status, 0, execution.stderr);
      const observed = JSON.parse(execution.stdout) as {
        error: string;
        calls: string[][];
        source: Record<string, unknown>;
        documentCount: number;
      };
      assert.ok(observed.error.includes(message), observed.error);
      assert.deepEqual(observed.calls, expectedCalls);
      assert.equal(observed.documentCount, 1);
      assert.equal(observed.source["saveCalls"], 0);
      assert.equal(observed.source["closeCalls"], 0);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
