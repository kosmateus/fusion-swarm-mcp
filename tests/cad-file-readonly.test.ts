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

const hasKnownSizeData = (
  data: JsonValue
): data is { readonly [key: string]: JsonValue } =>
  data !== null && typeof data === "object" && !Array.isArray(data);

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

const method = (
  suffixes: readonly string[] | undefined,
  genericSuffix = false
): CadMethodModule => ({
  operation:
    suffixes === undefined
      ? "file.metadata"
      : genericSuffix
        ? suffixes.length
          ? "file.metadata.generic-suffix-nonempty"
          : "file.metadata.generic-suffix-empty"
        : suffixes.length
          ? "file.metadata.suffixed"
          : "file.metadata.empty",
  roots: [
    "_cad_readonly_input_path",
    ...(suffixes === undefined || (!genericSuffix && suffixes.length === 0)
      ? []
      : [
          genericSuffix
            ? "_cad_readonly_input_suffix"
            : "_cad_readonly_input_suffix_check",
        ]),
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
    const suffixTuple =
      suffixes === undefined
        ? undefined
        : `(${suffixes
            .map((suffix) => JSON.stringify(suffix))
            .join(", ")}${suffixes.length === 1 ? "," : ""})`;
    const lines = [
      "import json",
      `path_value: object = ${pythonLiteral(value)}`,
      'path = _cad_readonly_input_path(path_value, "path")',
      ...(suffixes === undefined || (!genericSuffix && suffixes.length === 0)
        ? []
        : [
            `${genericSuffix ? "_cad_readonly_input_suffix" : "_cad_readonly_input_suffix_check"}(path, ${suffixTuple})`,
          ]),
      "_cad_readonly_input_file(path)",
      "print(json.dumps(_cad_file_metadata(path), allow_nan=False))",
      "",
    ];
    return lines.join("\n");
  },
});

const knownSizeMethod: CadMethodModule = {
  operation: "file.metadata.known-size",
  roots: ["_cad_file_metadata_size"],
  conditions: {},
  definitions: cadReadOnlyFileDefinitions,
  sources: cadReadOnlyFileSources,
  typingSources: cadReadOnlyFileTypingSources,
  buildWrapper: ({ data }) => {
    if (!hasKnownSizeData(data))
      throw new Error("known-size metadata input must be an object");
    const path = data["path"];
    const size = data["size"];
    if (typeof path !== "string" || typeof size !== "number")
      throw new Error("known-size metadata requires a path and size");
    return [
      "import json",
      `path = Path(${pythonLiteral(path)})`,
      `print(json.dumps(_cad_file_metadata_size(path, ${size}), allow_nan=False))`,
      "",
    ].join("\n");
  },
};

const methods = [
  method(undefined),
  method([".f3d"]),
  method([]),
  method([], true),
  method([".f3d"], true),
  knownSizeMethod,
];
const runtime = createCadRuntime({ sourceRoot, methods });
const operation = (
  suffixes: readonly string[] | undefined,
  genericSuffix = false
) =>
  suffixes === undefined
    ? "file.metadata"
    : genericSuffix
      ? suffixes.length
        ? "file.metadata.generic-suffix-nonempty"
        : "file.metadata.generic-suffix-empty"
      : suffixes.length
        ? "file.metadata.suffixed"
        : "file.metadata.empty";
const prepare = (
  path: JsonValue,
  suffixes?: readonly string[],
  genericSuffix = false
) =>
  runtime.prepare({
    operation: operation(suffixes, genericSuffix),
    data: { path },
    document,
    requestId: "cad-file-readonly-offline",
  });

const prepareKnownSize = (path: string, size: number) =>
  runtime.prepare({
    operation: "file.metadata.known-size",
    data: { path, size },
    document,
    requestId: "cad-file-readonly-known-size-offline",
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
  const emptyCode = prepare("/tmp/input.bin", []).request.code;
  const f3dCode = prepare("/tmp/input.F3D", [".f3d"]).request.code;
  const genericEmptyCode = prepare("/tmp/input.bin", [], true).request.code;
  const genericF3DCode = prepare("/tmp/input.F3D", [".f3d"], true).request.code;
  const knownSizeCode = prepareKnownSize("/tmp/input.bin", 17).request.code;

  assert.ok(pathCode.includes("def _cad_readonly_input_path("));
  assert.ok(pathCode.includes("def _cad_readonly_input_file("));
  assert.ok(pathCode.includes("def _cad_file_metadata("));
  assert.ok(pathCode.includes("def _cad_file_metadata_size("));
  assert.ok(
    pathCode.includes("return _cad_file_metadata_size(path, file_stat.st_size)")
  );
  assert.equal(pathCode.match(/file_stat = path\.stat\(\)/g)?.length, 1);
  assert.equal(pathCode.match(/"path": str\(path\)/g)?.length, 1);
  assert.ok(!pathCode.includes("def _cad_readonly_input_suffix("));
  assert.ok(!pathCode.includes("def _cad_readonly_input_suffix_check("));
  assert.ok(!emptyCode.includes("def _cad_readonly_input_suffix("));
  assert.ok(!emptyCode.includes("def _cad_readonly_input_suffix_check("));
  assert.ok(f3dCode.includes("def _cad_readonly_input_suffix_check("));
  assert.ok(!f3dCode.includes("def _cad_readonly_input_suffix("));
  assert.ok(!f3dCode.includes("if suffixes"));
  for (const code of [genericEmptyCode, genericF3DCode]) {
    assert.ok(code.includes("def _cad_readonly_input_suffix("));
    assert.ok(code.includes("def _cad_readonly_input_suffix_check("));
    assert.ok(
      code.includes("_cad_readonly_input_suffix_check(path, suffixes)")
    );
  }
  for (const code of [
    pathCode,
    emptyCode,
    f3dCode,
    genericEmptyCode,
    genericF3DCode,
  ]) {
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
  assert.ok(!emptyCode.includes("path.suffix.lower()"));
  assert.ok(!pathCode.includes("Expected extension:"));
  assert.ok(!emptyCode.includes("Expected extension:"));

  assert.ok(knownSizeCode.includes("def _cad_file_metadata_size("));
  assert.ok(!knownSizeCode.includes("def _cad_file_metadata("));
  assert.ok(!knownSizeCode.includes("path.stat()"));
  assert.ok(!knownSizeCode.includes("file_stat"));
  assert.ok(!knownSizeCode.includes("st_size"));
  assert.ok(!knownSizeCode.includes("modifiedUnix"));
  assert.equal(knownSizeCode.match(/"path": str\(path\)/g)?.length, 1);
  const checked = await admission.check(admission.prepare(knownSizeCode));
  assert.equal(
    checked.report.status,
    "passed",
    JSON.stringify(checked.report, null, 2)
  );
});

test("known-size metadata uses the supplied size without statting the path", () => {
  const path = "/tmp/nonexistent-known-size.bin";
  const size = 137;
  const code = prepareKnownSize(path, size).request.code;

  assert.deepEqual(parseExecution(code), {
    path,
    exists: true,
    bytes: size,
    pathHost: "machine running Fusion",
    geometryVerified: false,
  });
});

test("read-only file metadata preserves the historical metadata contract", () => {
  const folder = mkdtempSync(join(tmpdir(), "cad-file-readonly-file-"));
  try {
    const file = join(folder, "not-an-archive.bin");
    const contents = Buffer.from("not a CAD archive");
    writeFileSync(file, contents);
    const expected = {
      path: file,
      exists: true,
      bytes: contents.byteLength,
      pathHost: "machine running Fusion",
      geometryVerified: false,
    };
    assert.deepEqual(parseExecution(prepare(file).request.code), expected);
    assert.deepEqual(parseExecution(prepare(file, []).request.code), expected);

    const f3d = join(folder, "uppercase.F3D");
    writeFileSync(f3d, contents);
    assert.equal(
      parseExecution(prepare(f3d, [".f3d"]).request.code)["bytes"],
      contents.byteLength
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("generic suffix plans delegate nonempty checks and preserve empty tuples", () => {
  const folder = mkdtempSync(
    join(tmpdir(), "cad-file-readonly-generic-suffix-")
  );
  try {
    const file = join(folder, "input.step");
    writeFileSync(file, "read-only");
    assert.equal(
      parseExecution(prepare(file, [], true).request.code)["bytes"],
      Buffer.byteLength("read-only")
    );

    const wrongSuffix = parseExecution(
      prepare(file, [".f3d"], true).request.code
    );
    assert.equal(wrongSuffix["errorType"], "ValueError");
    assert.match(String(wrongSuffix["error"]), /Expected extension: \.f3d/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("read-only file input preserves path, regular-file, and suffix errors", () => {
  const folder = mkdtempSync(join(tmpdir(), "cad-file-readonly-invalid-"));
  try {
    const directory = join(folder, "directory.f3d");
    mkdirSync(directory);
    const cases: readonly [JsonValue, readonly string[] | undefined, RegExp][] =
      [
        [null, undefined, /path must be a nonempty absolute/],
        [" ", undefined, /path must be a nonempty absolute/],
        [42, undefined, /path must be a nonempty absolute/],
        ["relative.f3d", undefined, /Use an absolute path/],
        [join(folder, "missing.f3d"), undefined, /Input file does not exist/],
        [directory, undefined, /Input file does not exist/],
        [join(folder, "wrong.step"), [".f3d"], /Expected extension: \.f3d/],
        [join(folder, "missing.step"), [".f3d"], /Expected extension: \.f3d/],
        [join(folder, "missing.f3d"), [".f3d"], /Input file does not exist/],
      ];

    for (const [path, suffixes, expected] of cases) {
      const result = parseExecution(prepare(path, suffixes).request.code);
      assert.equal(result["errorType"], "ValueError", String(path));
      assert.match(String(result["error"]), expected, String(path));
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
