import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/document-clear";
import type { DocumentPin } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const fileId = "document-clear-file";
const pin: DocumentPin = {
  name: "Document clear fixture",
  creationId: "document-clear-creation",
  fileId,
};
const runtime = createCadRuntime({
  sourceRoot: process.cwd(),
  methods: [cadMethod],
});

const prepare = (dryRun: boolean) =>
  runtime.prepare({
    operation: "document.clear",
    data: { fileId, confirm: true, dryRun },
    document: pin,
    requestId: `document-clear-${dryRun ? "inspect" : "mutate"}`,
  });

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
      "_document_clear_fields",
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
      "_document_clear_fields",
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
  }
  assert.deepEqual(inspectShape.calls, []);
  assert.deepEqual(mutateShape.calls, ["timeline.deleteAllAfterMarker()"]);
  assert.ok(
    !inspectShape.imports.some(
      ([name, alias]) => name === "json" && alias === "_document_clear_json"
    )
  );
  assert.ok(
    mutateShape.imports.some(
      ([name, alias]) => name === "json" && alias === "_document_clear_json"
    )
  );
  assert.ok(
    !mutateShape.imports.some(
      ([name, alias]) => name === "json" && alias === null
    )
  );
  assert.match(inspectCode, /_document_clear_inspect\(/);
  assert.doesNotMatch(inspectCode, /_document_clear_activate\(|FMCAD_PROGRESS/);
  assert.doesNotMatch(inspectCode, /_document_clear_core/);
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

test("document.clear rejects a mismatched file pin and unconfirmed inputs", () => {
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
  assert.throws(
    () =>
      runtime.prepare({
        operation: "document.clear",
        data: { fileId, confirm: false },
        document: pin,
        requestId: "document-clear-unconfirmed",
      }),
    /confirm must be true/
  );
});
