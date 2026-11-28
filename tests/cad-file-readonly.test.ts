import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import test, { after } from "node:test";
import { createCadRuntime } from "../src/cad";
import type { CadMethodModule } from "../src/cad/types";
import type { DocumentPin, JsonValue } from "../src/contracts";
import {
  cadReadOnlyFileDefinitions,
  cadReadOnlyFileSources,
  cadReadOnlyFileTypingSources,
} from "../src/cad/methods/shared/file-readonly";
import { createPythonAdmission } from "../src/python";

const sourceRoot = mkdtempSync(join(tmpdir(), "cad-file-readonly-source-"));
const source = "src/cad/methods/shared/file-readonly.py";
for (const filename of ["src/cad/payload_definitions.py", source]) {
  const sourcePath = join(sourceRoot, filename);
  mkdirSync(dirname(sourcePath), { recursive: true });
  writeFileSync(
    sourcePath,
    readFileSync(resolve(filename), "utf8").replace(/\r?\n/g, "\n")
  );
}
after(() => rmSync(sourceRoot, { recursive: true, force: true }));

const document: DocumentPin = {
  name: "Read-only file fixture",
  creationId: "read-only-file-creation",
};

const pythonLiteral = (value: JsonValue): string => {
  if (value === null) return "None";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "True" : "False";
  if (Array.isArray(value)) return `[${value.map(pythonLiteral).join(", ")}]`;
  return `{${Object.entries(value)
    .map(([key, item]) => `${JSON.stringify(key)}: ${pythonLiteral(item)}`)
    .join(", ")}}`;
};

const method = (suffixes?: readonly string[]): CadMethodModule => ({
  operation: suffixes ? "file.metadata.suffixed" : "file.metadata",
  roots: [
    "_cad_readonly_input_path",
    ...(suffixes ? ["_cad_readonly_input_suffix"] : []),
    "_cad_readonly_input_file",
    "_cad_file_metadata",
  ],
  conditions: {},
  definitions: cadReadOnlyFileDefinitions,
  sources: cadReadOnlyFileSources,
  typingSources: cadReadOnlyFileTypingSources,
  buildWrapper: ({ data }) => {
    let value: JsonValue = null;
    if (
      data !== null &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      "path" in data
    )
      value = data["path"];
    const lines = [
      "import json",
      `path_value: object = ${pythonLiteral(value)}`,
      'path = _cad_readonly_input_path(path_value, "path")',
      ...(suffixes
        ? [
            `_cad_readonly_input_suffix(path, (${suffixes
              .map((suffix) => JSON.stringify(suffix))
              .join(", ")}${suffixes.length === 1 ? "," : ""}))`,
          ]
        : []),
      "_cad_readonly_input_file(path)",
      "print(json.dumps(_cad_file_metadata(path), allow_nan=False))",
      "",
    ];
    return lines.join("\n");
  },
});

const methods = [method(), method([".f3d"])];
const runtime = createCadRuntime({ sourceRoot, methods });
const prepare = (path: JsonValue, suffixed = false) =>
  runtime.prepare({
    operation: suffixed ? "file.metadata.suffixed" : "file.metadata",
    data: { path },
    document,
    requestId: "cad-file-readonly-offline",
  });

const pythonHarness = `
import contextlib, io, json, sys
payload = json.load(sys.stdin)
captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(payload["code"], "<cad-file-readonly>", "exec"), {})
except Exception as error:
    result = {"errorType": type(error).__name__, "error": str(error)}
else:
    result = json.loads(captured.getvalue())
print(json.dumps(result))
`;

const runPython = (code: string) =>
  spawnSync("python3", ["-I", "-S", "-B", "-c", pythonHarness], {
    encoding: "utf8",
    input: JSON.stringify({ code }),
  });

const parseExecution = (code: string) => {
  const execution = runPython(code);
  assert.equal(execution.status, 0, execution.stderr);
  return JSON.parse(execution.stdout) as Record<string, unknown>;
};

const admission = createPythonAdmission({
  typingRoot: resolve("runtime/python/typing"),
});

test("read-only file plans emit only the helpers selected for each input", async () => {
  const pathCode = prepare("/tmp/input.bin").request.code;
  const f3dCode = prepare("/tmp/input.F3D", true).request.code;

  assert.ok(pathCode.includes("def _cad_readonly_input_path("));
  assert.ok(pathCode.includes("def _cad_readonly_input_file("));
  assert.ok(pathCode.includes("def _cad_file_metadata("));
  assert.ok(!pathCode.includes("def _cad_readonly_input_suffix("));
  assert.ok(f3dCode.includes("def _cad_readonly_input_suffix("));
  for (const code of [pathCode, f3dCode]) {
    assert.ok(code.includes("from pathlib import Path"));
    assert.ok(code.includes("path.is_absolute()"));
    assert.ok(code.includes("path.is_file()"));
    assert.ok(code.includes("file_stat.st_size"));
    assert.ok(code.includes('"geometryVerified": False'));
    for (const unnecessary of [
      "def _io_path(",
      "def _io_file(",
      "def _io_checkpoint(",
      "overwrite",
      "confirm",
      "ExportManager",
      "ImportManager",
      "mkdir(",
      "read_bytes(",
      "read_text(",
      "ZipFile",
    ])
      assert.ok(!code.includes(unnecessary), unnecessary);
    let checked;
    try {
      checked = await admission.check(admission.prepare(code));
    } catch (error) {
      assert.fail(
        JSON.stringify(
          error && typeof error === "object" && "pythonCheck" in error
            ? error.pythonCheck
            : error,
          null,
          2
        )
      );
    }
    assert.equal(
      checked.report.status,
      "passed",
      JSON.stringify(checked.report, null, 2)
    );
  }
  assert.ok(f3dCode.includes("path.suffix.lower()"));
  assert.ok(!pathCode.includes("path.suffix.lower()"));
  assert.ok(!pathCode.includes("Expected extension:"));
});

test("read-only file metadata preserves the historical metadata contract", () => {
  const folder = mkdtempSync(join(tmpdir(), "cad-file-readonly-file-"));
  try {
    const file = join(folder, "not-an-archive.bin");
    const contents = Buffer.from("not a CAD archive");
    writeFileSync(file, contents);
    const result = parseExecution(prepare(file).request.code);
    assert.deepEqual(result, {
      path: file,
      exists: true,
      bytes: contents.byteLength,
      pathHost: "machine running Fusion",
      geometryVerified: false,
    });

    const f3d = join(folder, "uppercase.F3D");
    writeFileSync(f3d, contents);
    assert.equal(
      parseExecution(prepare(f3d, true).request.code)["bytes"],
      contents.byteLength
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("read-only file input preserves path, regular-file, and suffix errors", () => {
  const folder = mkdtempSync(join(tmpdir(), "cad-file-readonly-invalid-"));
  try {
    const directory = join(folder, "directory.f3d");
    mkdirSync(directory);
    const cases: readonly [JsonValue, boolean, RegExp][] = [
      [null, false, /path must be a nonempty absolute/],
      [" ", false, /path must be a nonempty absolute/],
      [42, false, /path must be a nonempty absolute/],
      ["relative.f3d", false, /Use an absolute path/],
      [join(folder, "missing.f3d"), false, /Input file does not exist/],
      [directory, false, /Input file does not exist/],
      [join(folder, "wrong.step"), true, /Expected extension: \.f3d/],
      [join(folder, "missing.step"), true, /Expected extension: \.f3d/],
      [join(folder, "missing.f3d"), true, /Input file does not exist/],
    ];

    for (const [path, suffixed, expected] of cases) {
      const result = parseExecution(prepare(path, suffixed).request.code);
      assert.equal(result["errorType"], "ValueError", String(path));
      assert.match(String(result["error"]), expected, String(path));
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
