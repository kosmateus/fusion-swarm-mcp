import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/document-clear";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const fileId = "document-clear-file";
const pin: DocumentPin = {
  name: "Document clear fixture",
  creationId: "document-clear-creation",
  fileId,
  version: 1,
};
const runtime = createCadRuntime({
  sourceRoot: process.cwd(),
  methods: [cadMethod],
});

const prepareData = (data: JsonValue) =>
  runtime.prepare({
    operation: "document.clear",
    data,
    document: pin,
    requestId: "document-clear-test",
  });

const prepare = (dryRun: boolean) =>
  prepareData({ fileId, confirm: true, dryRun });

const inspectPython = (source: string) => {
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "functions = [node.name for node in tree.body if isinstance(node, ast.FunctionDef)]",
        "classes = sorted(node.name for node in ast.walk(tree) if isinstance(node, ast.ClassDef))",
        "imports = []",
        "for node in ast.walk(tree):",
        "    if isinstance(node, ast.Import):",
        "        imports.extend((alias.name, alias.asname) for alias in node.names)",
        "    elif isinstance(node, ast.ImportFrom):",
        "        imports.extend((node.module + '.' + alias.name, alias.asname) for alias in node.names)",
        "calls = [",
        "    ast.unparse(node) for node in ast.walk(tree)",
        "    if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)",
        "    and node.func.attr == 'deleteAllAfterMarker'",
        "]",
        "print(json.dumps({'functions': functions, 'classes': classes, 'imports': imports, 'calls': calls}))",
        "",
      ].join("\n"),
    ],
    { encoding: "utf8", input: source }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    functions: string[];
    classes: string[];
    imports: [string, string | null][];
    calls: string[];
  };
};

test("document.clear emits the minimum file-pinned read-only and mutating callers", async () => {
  const inspect = prepare(true);
  const mutate = prepare(false);
  const inspectCode = inspect.request.code;
  const mutateCode = mutate.request.code;
  const inspectShape = inspectPython(inspectCode);
  const mutateShape = inspectPython(mutateCode);

  assert.equal(inspect.request.resultMode, "none");
  assert.equal(mutate.request.resultMode, "none");
  for (const prepared of [inspect, mutate]) {
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
  }
  assert.deepEqual(
    inspectShape.functions.filter((name) => name.startsWith("_document_clear")),
    [
      "_document_clear_guard",
      "_document_clear_type",
      "_document_clear_items",
      "_document_clear_audit",
      "_document_clear_prepare",
      "_document_clear_inspect",
    ]
  );
  assert.deepEqual(
    mutateShape.functions.filter((name) => name.startsWith("_document_clear")),
    [
      "_document_clear_guard",
      "_document_clear_type",
      "_document_clear_items",
      "_document_clear_audit",
      "_document_clear_prepare",
      "_document_clear_activate",
      "_document_clear_require_result",
      "_document_clear",
    ]
  );
  assert.ok(inspectShape.classes.includes("_DocumentClearObject"));
  assert.ok(!inspectShape.classes.includes("_DocumentClearApplication"));
  assert.ok(
    !inspectShape.classes.includes("_DocumentClearActivatableDocument")
  );
  assert.ok(!inspectShape.classes.includes("_DocumentClearMutableTimeline"));
  for (const className of [
    "_DocumentClearApplication",
    "_DocumentClearActivatableDocument",
    "_DocumentClearMutableTimeline",
  ])
    assert.ok(mutateShape.classes.includes(className), className);

  for (const code of [inspectCode, mutateCode]) {
    assert.doesNotMatch(
      code,
      /_cad_document_pin_|versionNumber|Documents\.item|pin: dict\[/
    );
    assert.match(code, /globals\(\)\["__swarm_document__"\]/);
    assert.match(
      code,
      /document\.clear requires the exact complete, writable cloud DataFile/
    );
    assert.match(
      code,
      /document\.clear requires the exact valid, previously saved cloud document/
    );
    assert.doesNotMatch(code, /isinstance\(collection, \(list, tuple\)\)/);
    assert.doesNotMatch(code, /\.save\s*\(/);
    assert.doesNotMatch(
      code,
      /camera_save|camera_restore|_cad_document_target\(/
    );
    assert.doesNotMatch(
      code,
      /_document_clear_fields|json\.loads|context_file_id|context_file_id\s*!=\s*file_id/
    );
    assert.doesNotMatch(code, /\bdata\s*=/);
    assert.match(code, /file\.id != file_id/);
  }
  assert.match(inspectCode, /_document_clear_inspect\(doc, design, root,/);
  assert.doesNotMatch(inspectCode, /_document_clear_activate|FMCAD_PROGRESS/);
  assert.doesNotMatch(inspectCode, /def _document_clear\(/);
  assert.doesNotMatch(mutateCode, /def _document_clear_inspect\(/);
  assert.doesNotMatch(mutateCode, /values\["dryRun"\]|data\.get\(/);
  assert.match(mutateCode, /_document_clear\(app, doc, design, root,/);
  assert.match(inspectCode, /dryRun": True/);
  assert.match(mutateCode, /dryRun": False/);
  assert.match(inspectCode, /_document_clear_json\.dumps\(/);
  assert.match(mutateCode, /_document_clear_json\.dumps\(/);
  assert.match(inspectCode, /_document_clear_guard\(doc, file_id,/);
  assert.match(mutateCode, /_document_clear_guard\(doc, file_id,/);
  assert.doesNotMatch(inspectCode, /_DocumentClearMutableTimeline/);
  assert.doesNotMatch(inspectCode, /_DocumentClearApplication/);
  assert.doesNotMatch(inspectCode, /_document_clear_core/);
  assert.match(mutateCode, /_document_clear_core\.Application\.get\(\)/);
  assert.doesNotMatch(mutateCode, /_document_clear_inspect/);
  assert.deepEqual(inspectShape.calls, []);
  assert.deepEqual(mutateShape.calls, ["timeline.deleteAllAfterMarker()"]);
  for (const shape of [inspectShape, mutateShape]) {
    assert.ok(
      shape.imports.some(
        ([name, alias]) => name === "json" && alias === "_document_clear_json"
      )
    );
    assert.ok(
      !shape.imports.some(([name, alias]) => name === "json" && alias === null)
    );
  }
  assert.match(inspectCode, /_document_clear_inspect\(/);
  assert.doesNotMatch(inspectCode, /Application\.get\(\)/);
  assert.match(mutateCode, /_document_clear_activate\(/);
  assert.match(mutateCode, /FMCAD_PROGRESS/);
  assert.match(mutateCode, /_document_clear_core\.Application\.get\(\)/);

  const admission = createPythonAdmission({
    typingRoot: resolve(process.cwd(), "runtime/python/typing"),
  });
  for (const prepared of [inspect, mutate]) {
    const callerCode = prepared.request.code;
    const callerHash = createHash("sha256").update(callerCode).digest("hex");
    assert.equal(prepared.artifact.sha256, callerHash);
    assert.equal(prepared.sourceHash, callerHash);
    const native = preparePinnedPython(
      callerCode,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding
    );
    assert.equal(native.sourceHash, callerHash);
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code).digest("hex")
    );
    assert.ok(native.code.includes(JSON.stringify(callerCode)));
    assert.ok(native.code.includes(JSON.stringify(callerHash)));
    assert.ok(native.code.includes('"__swarm_document__"'));
    assert.doesNotMatch(native.code, /_swarm_document\.activate\(\)/);
    assert.match(native.code, /_swarm_file\.versionNumber != 1/);
    assert.match(native.code, /_swarm_assert_target\(\)/);
    await admission.check(admission.prepare(native.code));
  }
});

test("document.clear Python behavior tests run as part of the project test suite", () => {
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", resolve(process.cwd(), "tests/cad-document-clear.py")],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test("document.clear validates every static input before emitting a caller", () => {
  for (const data of [
    null,
    [],
    {},
    { fileId, confirm: true, save: true },
    { fileId: "", confirm: true },
    { fileId: " has-space", confirm: true },
    { fileId: "-wrong", confirm: true },
    { fileId, confirm: false },
    { fileId, confirm: 1 },
    { fileId, confirm: "true" },
    { fileId, confirm: true, dryRun: null },
    { fileId, confirm: true, dryRun: 1 },
    { fileId, confirm: true, dryRun: "true" },
  ] as const) {
    assert.throws(() => prepareData(data));
  }
  assert.throws(
    () =>
      runtime.prepare({
        operation: "document.clear",
        data: { fileId: "another-file", confirm: true, dryRun: true },
        document: pin,
        requestId: "document-clear-mismatch",
      }),
    /--doc-file-id to match data\.fileId/
  );
  assert.doesNotMatch(
    prepare(false).request.code,
    /json\.loads|_document_clear_fields/
  );
  assert.doesNotMatch(
    prepare(true).request.code,
    /json\.loads|_document_clear_fields/
  );
});
