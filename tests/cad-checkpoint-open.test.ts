import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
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

const prepareNative = (prepared: ReturnType<typeof prepare>) =>
  preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );

const pythonHarness = `
import contextlib, io, json, sys, types

payload = json.load(sys.stdin)
calls = []

class TemporaryFileRuntimeError(RuntimeError):
    pass

class Collection:
    def __init__(self, values):
        self.values = list(values)
        self.itemCalls = 0
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        self.itemCalls += 1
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
        self.activateCalls = 0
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
    def activate(self):
        self.activateCalls += 1
        app.activeDocument = self
        return True

source = Document(payload["source"])
peer = Document({"name": "Other focused document", "creationId": "other-focused-document"})
imported = Document({"name": "Imported checkpoint", "creationId": "imported-checkpoint"})
app = types.SimpleNamespace(documents=Collection([source, peer]), activeDocument=peer)

class ImportManager:
    def __init__(self):
        self.activeAtImport = None
    def createFusionArchiveImportOptions(self, path):
        calls.append(["options", path])
        result = payload.get("optionsResult")
        if result == "none":
            return None
        if result == "false":
            return False
        return {"path": path}
    def importToNewDocument(self, options):
        calls.append(["import", options["path"]])
        self.activeAtImport = app.activeDocument
        result = payload.get("importResult")
        if result == "none":
            return None
        if result == "false":
            return False
        app.documents.values.append(imported)
        app.activeDocument = imported
        return imported

app.importManager = ImportManager()
core = types.ModuleType("adsk.core")
core.Application = types.SimpleNamespace(get=lambda: app)
core.DataFile = type("DataFile", (), {})
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = core
sys.modules.update({"adsk": adsk, "adsk.core": core})

manager = ImportManager()
app.importManager = manager
captured = io.StringIO()
scope = {"__swarm_document__": source}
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
        "activateCalls": source.activateCalls,
    },
    "activeIsImported": app.activeDocument is imported,
    "activeWasPeerAtImport": manager.activeAtImport is peer,
    "documentItemCalls": app.documents.itemCalls,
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

const assertMinimalHandlerCasts = (code: string) => {
  const { handler } = inspectPayload(code);
  assert.equal(handler.match(/\bcast\(/g)?.length, 2, handler);
  assert.match(
    handler,
    /options = cast\(['"]adsk\.core\.FusionArchiveImportOptions \| None['"], manager\.createFusionArchiveImportOptions\(str\(path\)\)\)/
  );
  assert.match(
    handler,
    /imported_document = cast\(['"]adsk\.core\.Document \| None['"], manager\.importToNewDocument\(options\)\)/
  );
  assert.match(handler, /data_file = source_document\.dataFile/);
  assert.match(handler, /if not options:/);
  assert.match(handler, /if not imported_document:/);
  for (const unnecessary of [
    "object | None",
    'cast("adsk.core.ImportOptions"',
    'cast("adsk.core.Document", imported_result)',
    'cast("adsk.core.DataFile | None"',
  ]) {
    assert.ok(!handler.includes(unnecessary), `${unnecessary}\n${handler}`);
  }
};

const inspectCompiledCaller = (nativeCode: string) => {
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
calls = [
    node for node in ast.walk(tree)
    if isinstance(node, ast.Call)
    and isinstance(node.func, ast.Name)
    and node.func.id == "exec"
    and node.args
    and isinstance(node.args[0], ast.Call)
    and isinstance(node.args[0].func, ast.Name)
    and node.args[0].func.id == "compile"
]
if len(calls) != 1 or not calls[0].args:
    raise ValueError("Expected one literal-compiled Native caller")
caller = ast.literal_eval(calls[0].args[0].args[0])
if not isinstance(caller, str):
    raise ValueError("Native caller compile input must be a literal string")
print(json.dumps(caller))
`,
    ],
    { encoding: "utf8", input: nativeCode }
  );
  assert.equal(inspected.status, 0, inspected.stderr);
  return JSON.parse(inspected.stdout) as string;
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
  assertMinimalHandlerCasts(code);

  assert.equal(prepared.operation, "checkpoint.open");
  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.requestId, "checkpoint-open-offline");
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(code).digest("hex")
  );
  assert.deepEqual(payload.functions, [
    "_cad_readonly_input_file",
    "_cad_readonly_input_path",
    "_cad_readonly_input_suffix_check",
    "checkpoint_open",
  ]);
  assert.deepEqual(payload.protocols, {});
  assert.deepEqual(payload.imports, [
    "from pathlib import Path",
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
    "_cad_document_",
    "_cad_document_design",
    "_cad_document_target(",
    "document_pin",
    ".documents.item(",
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
  assert.match(
    code,
    /source_document = cast\("adsk\.core\.Document", globals\(\)\["__swarm_document__"\]\)/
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
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");

    const native = prepareNative(prepared);
    assert.doesNotMatch(
      native.code,
      /_swarm_scope(?:\.get\("_mcp_result"\)|\["_mcp_result"\])/
    );
    assert.doesNotMatch(native.code, /str\(_swarm_scope/);
    assert.match(native.code, /"returnValue": None/);
    assert.match(native.code, /_swarm_result = _swarm_json\.dumps/);
    assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
    assert.doesNotMatch(native.code, /DOCUMENT_ACTIVATION_MISMATCH/);
    assert.match(native.code, /if not _swarm_document\.isValid/);
    assert.match(native.code, /exec\(compile\(/);

    const embeddedCaller = inspectCompiledCaller(native.code);
    assert.equal(embeddedCaller, prepared.request.code);
    assertMinimalHandlerCasts(embeddedCaller);
    const callerPayload = inspectPayload(embeddedCaller);
    assert.deepEqual(callerPayload.protocols, {});
    assert.doesNotMatch(
      embeddedCaller,
      /\b(?:TYPE_CHECKING|Protocol|_CadPinDocument|_cad_document_target_identity)\b/
    );
    assert.doesNotMatch(embeddedCaller, /\.documents\.item\(/);
    const callerChecked = await admission.check(
      admission.prepare(embeddedCaller)
    );
    assert.equal(
      callerChecked.report.status,
      "passed",
      JSON.stringify(callerChecked.report, null, 2)
    );
    assert.deepEqual(callerChecked.report.diagnostics, []);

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
      source: { activateCalls: number };
      activeWasPeerAtImport: boolean;
      activeIsImported: boolean;
      documentItemCalls: number;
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
    assert.equal(captured.activeWasPeerAtImport, true);
    assert.equal(captured.source.activateCalls, 0);
    assert.equal(captured.activeIsImported, true);
    assert.equal(captured.documentItemCalls, 2);
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test("checkpoint.open binds the one broker-checked target for every document pin shape", async () => {
  const pins: {
    readonly pin: DocumentPin;
  }[] = [
    { pin: document },
    { pin: { ...document, fileId: "checkpoint-open-file" } },
    { pin: { ...document, fileId: "checkpoint-open-file", version: 4 } },
    { pin: { name: document.name, fileId: "checkpoint-open-file" } },
    {
      pin: {
        name: document.name,
        fileId: "checkpoint-open-file",
        version: 4,
      },
    },
  ];

  for (const { pin } of pins) {
    const prepared = prepare({ path: "/tmp/checkpoint.f3d" }, pin);
    const code = prepared.request.code;
    const payload = inspectPayload(code);
    assert.deepEqual(prepared.request.document, pin);
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.deepEqual(payload.protocols, {});
    assert.doesNotMatch(
      code,
      /_cad_document_target_identity|_cad_document_pin_/
    );
    assert.doesNotMatch(code, /\.documents\.item\(/);
    assert.match(
      code,
      /source_document = cast\("adsk\.core\.Document", globals\(\)\["__swarm_document__"\]\)/
    );

    const native = prepareNative(prepared);
    const embeddedCaller = inspectCompiledCaller(native.code);
    assert.equal(embeddedCaller, code);
    assert.equal(
      native.code.match(/_swarm_documents\.item\(i\)/g)?.length ?? 0,
      1
    );
    assert.equal(
      native.code.includes("_swarm_assert_file"),
      pin.fileId !== undefined
    );
    assert.equal(
      native.code.includes("DOCUMENT_VERSION_MISMATCH"),
      pin.version !== undefined
    );
    assert.doesNotMatch(native.code, /DOCUMENT_ACTIVATION_MISMATCH/);
    const checked = await admission.check(admission.prepare(code));
    assert.equal(
      checked.report.status,
      "passed",
      JSON.stringify(checked.report, null, 2)
    );
    const nativeChecked = await admission.check(admission.prepare(native.code));
    assert.equal(
      nativeChecked.report.status,
      "passed",
      JSON.stringify(nativeChecked.report, null, 2)
    );
    assert.deepEqual(nativeChecked.report.diagnostics, []);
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
      activeWasPeerAtImport: boolean;
      documentItemCalls: number;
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
      activateCalls: 0,
    });
    assert.equal(observed.activeWasPeerAtImport, true);
    assert.equal(observed.documentItemCalls, 0);
    assert.equal(observed.activeIsImported, true);
    assert.equal(observed.documentCount, 3);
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
    const prepared = prepare({ path });
    const execution = runPython(prepareNative(prepared).code, {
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
    assert.equal(observed.documentCount, 3);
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
      const failedExecution = runPython(prepareNative(prepared).code, {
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
      assert.equal(failed.documentCount, 3);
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
      const execution = runPython(prepareNative(prepare(data)).code);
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
      assert.equal(observed.documentCount, 2);
      assert.equal(observed.source["saveCalls"], 0);
      assert.equal(observed.source["closeCalls"], 0);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("checkpoint.open refuses ambiguous or mismatched source pins before import", () => {
  const prepared = prepare(
    { path: "/tmp/checkpoint.f3d" },
    document,
    "checkpoint-open-wrong-document"
  );
  const execution = runPython(prepareNative(prepared).code, {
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
  assert.ok(
    observed.error.includes("DOCUMENT_IDENTITY_MISMATCH"),
    observed.error
  );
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
        error: "DOCUMENT_FILE_MISMATCH",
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
        error: "DOCUMENT_VERSION_MISMATCH",
      },
    ];

    for (const { pin, source, error } of invalid) {
      const prepared = prepare({ path }, pin);
      const execution = runPython(prepareNative(prepared).code, {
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

test("checkpoint.open treats null and False SDK results as failure without claiming an import", () => {
  const directory = mkdtempSync(join(tmpdir(), "checkpoint-open-"));
  const path = join(directory, "checkpoint.f3d");
  writeFileSync(path, "fixture archive bytes");
  try {
    for (const result of ["none", "false"] as const) {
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
          [option]: result,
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
        assert.equal(observed.documentCount, 2);
        assert.equal(observed.source["saveCalls"], 0);
        assert.equal(observed.source["closeCalls"], 0);
      }
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
