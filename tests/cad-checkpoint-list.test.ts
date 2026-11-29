import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Checkpoint list target",
  creationId: "checkpoint-list-target-creation",
};
const runtime = createCadRuntime({
  sourceRoot,
  methods: loadCadMethodModules(resolve(sourceRoot, "dist/cad/methods")),
});

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "checkpoint.list",
    data,
    document,
    requestId: "checkpoint-list-offline",
  });

const runPython = (code: string) =>
  spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", code],
    {
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );

const inspectPayload = (code: string) =>
  runPython(`
import ast

source = ${JSON.stringify(code)}
tree = ast.parse(source, filename="checkpoint.list payload")
functions = {node.name for node in tree.body if isinstance(node, ast.FunctionDef)}
assert functions == {
    "checkpoint_list", "_cad_file_metadata", "_cad_file_metadata_size"
}, functions
assert not any(isinstance(node, ast.ClassDef) for node in tree.body)
imports = [
    ast.unparse(node)
    for node in tree.body
    if isinstance(node, (ast.Import, ast.ImportFrom))
]
expected_imports = {
    "import json",
    "from pathlib import Path",
    "from typing import cast",
}
assert set(imports) == expected_imports, imports
assert len(imports) == len(expected_imports), imports

handler = next(
    node for node in tree.body
    if isinstance(node, ast.FunctionDef) and node.name == "checkpoint_list"
)
handler_source = ast.unparse(handler)
for required in (
    "path.is_absolute()",
    "path.is_dir()",
    "sorted(path.iterdir())",
    "entry.is_file()",
    "entry.suffix.lower() == '.f3d'",
    "_cad_file_metadata(candidate)",
):
    assert required in handler_source, (required, handler_source)
assert "directory.strip()" not in handler_source

for forbidden in (
    "_cad_readonly_input_path",
    "_cad_readonly_input_suffix",
    "_io_file",
    "_io_checkpoint",
    "_io_export",
    "_io_import",
    "_io_path",
    "save",
    "open",
    "export",
    "import_file",
):
    assert forbidden not in source, forbidden
`);

test("checkpoint.list prepares a minimal public payload and passes strict admission", async () => {
  const prepared = prepare({ directory: "/tmp/checkpoint-list" });
  const code = prepared.request.code;

  assert.equal(prepared.operation, "checkpoint.list");
  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.requestId, "checkpoint-list-offline");
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(code).digest("hex")
  );
  assert.doesNotMatch(
    code,
    /adsk\.|_cad_document_|_io_(?:checkpoint|file|export|import)/
  );

  const minimum = inspectPayload(code);
  assert.equal(minimum.error, undefined, minimum.error?.message);
  assert.equal(minimum.status, 0, minimum.stdout + minimum.stderr);

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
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

test("checkpoint.list emits sorted nonrecursive candidate file metadata", () => {
  const directory = mkdtempSync(join(tmpdir(), "checkpoint-list-"));
  try {
    writeFileSync(join(directory, "a.F3D"), "upper suffix");
    writeFileSync(join(directory, "B.f3d"), "lower suffix");
    writeFileSync(join(directory, "ignored.step"), "other format");
    writeFileSync(join(directory, "ignored.f3d.tmp"), "other suffix");
    const nested = join(directory, "nested.F3D");
    mkdirSync(nested);
    writeFileSync(join(nested, "inside.f3d"), "nested");

    const prepared = prepare({ directory });
    const execution = runPython(prepared.request.code);
    assert.equal(execution.error, undefined, execution.error?.message);
    assert.equal(execution.status, 0, execution.stdout + execution.stderr);

    assert.deepEqual(JSON.parse(execution.stdout), {
      checkpoints: [
        {
          path: join(directory, "B.f3d"),
          exists: true,
          bytes: 12,
          pathHost: "machine running Fusion",
          geometryVerified: false,
        },
        {
          path: join(directory, "a.F3D"),
          exists: true,
          bytes: 12,
          pathHost: "machine running Fusion",
          geometryVerified: false,
        },
      ],
      limitations: [
        "Lists local F3D candidates, not authenticated provenance or cloud versions.",
      ],
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("checkpoint.list rejects missing, extra, invalid, or nonexistent directory input", () => {
  const directory = mkdtempSync(join(tmpdir(), "checkpoint-list-"));
  const file = join(directory, "not-a-directory");
  writeFileSync(file, "");
  try {
    const invalidInputs: {
      readonly data: JsonValue;
      readonly message: string;
    }[] = [
      { data: {}, message: "Missing inputs: ['directory']" },
      {
        data: { directory, recursive: true },
        message: "unsupported inputs: ['recursive']",
      },
      { data: { directory: null }, message: "absolute" },
      { data: { directory: "" }, message: "absolute" },
      { data: { directory: "   " }, message: "absolute" },
      { data: { directory: "relative" }, message: "absolute" },
      {
        data: { directory: join(directory, "missing") },
        message: "absolute",
      },
      { data: { directory: file }, message: "absolute" },
    ];

    for (const { data, message } of invalidInputs) {
      const execution = runPython(prepare(data).request.code);
      assert.equal(execution.error, undefined, execution.error?.message);
      assert.notEqual(execution.status, 0, JSON.stringify(data));
      assert.ok(execution.stderr.includes(message), execution.stderr);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
