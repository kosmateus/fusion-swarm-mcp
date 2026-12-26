import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

interface OracleCase {
  readonly id: string;
  readonly pattern: "strips" | "grooves" | "waves" | "noise";
  readonly tileable: boolean;
  readonly methodFunctions: readonly string[];
  readonly imports?: readonly string[];
}

interface Oracle {
  readonly cases: readonly OracleCase[];
  readonly sharedFunctions: readonly string[];
  readonly imports: readonly string[];
  readonly validationOnlyImports: readonly string[];
}

interface SourceSummary {
  readonly methodFunctions: readonly string[];
  readonly sharedFunctions: readonly string[];
  readonly imports: readonly string[];
  readonly functions: Readonly<Record<string, string>>;
  readonly spans: Readonly<Record<string, readonly [number, number]>>;
}

const root = process.cwd();
const python =
  process.env["FMCAD_PYTHON"] ?? process.env["PYTHON"] ?? "python3";
const fixture = JSON.parse(
  readFileSync(
    resolve(root, "tests/fixtures/texture-heightmap/oracle.json"),
    "utf8"
  )
) as Oracle;
const document: DocumentPin = {
  name: "Texture heightmap offline fixture",
  creationId: "texture-heightmap-offline-fixture",
};
const method = loadCadMethodModules(
  resolve(__dirname, "../src/cad/methods")
).find((candidate) => candidate.operation === "texture.heightmap");
assert.ok(method);

const runtime = createCadRuntime({
  sourceRoot: root,
  methods: [method],
});

const inputFor = (
  item: OracleCase,
  extra: Readonly<Record<string, JsonValue>> = {}
): JsonValue => ({
  path: `/tmp/${item.id}.png`,
  width: 4,
  height: 3,
  seed: 7,
  amplitude: 0.5,
  period: 2,
  pattern: item.pattern,
  tileable: item.tileable,
  ...extra,
});

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "texture.heightmap",
    data,
    document,
    requestId: "texture-heightmap-offline",
  });

const summarize = (source: string): SourceSummary => {
  const script = `
import ast, json, sys
tree = ast.parse(sys.stdin.read())
functions = {
    node.name: ast.unparse(node)
    for node in ast.walk(tree)
    if isinstance(node, ast.FunctionDef)
}
spans = {
    node.name: [node.lineno, node.end_lineno]
    for node in ast.walk(tree)
    if isinstance(node, ast.FunctionDef)
}
imports = set()
for node in ast.walk(tree):
    if isinstance(node, ast.Import):
        imports.update(alias.name for alias in node.names)
    elif isinstance(node, ast.ImportFrom):
        imports.update(
            (node.module or "") + "." + alias.name
            for alias in node.names
        )
print(json.dumps({
    "methodFunctions": sorted(
        name for name in functions
        if name == "texture_heightmap" or name.startswith("_texture_heightmap_")
    ),
    "sharedFunctions": sorted(
        name for name in functions
        if name.startswith("_cad_document_") or name.startswith("_cad_output_")
    ),
    "imports": sorted(imports),
    "functions": functions,
    "spans": spans,
}))
`;
  const parsed = spawnSync(python, ["-I", "-S", "-B", "-c", script], {
    input: source,
    encoding: "utf8",
    timeout: 15_000,
  });
  if (parsed.error || parsed.status !== 0)
    throw new Error(
      `Could not inspect prepared Python: ${parsed.error?.message ?? parsed.stderr}`
    );
  return JSON.parse(parsed.stdout) as SourceSummary;
};

const assertOracle = (source: string, expected: OracleCase): SourceSummary => {
  const summary = summarize(source);
  assert.deepEqual(
    summary.methodFunctions,
    [...expected.methodFunctions].sort()
  );
  assert.deepEqual(
    summary.sharedFunctions,
    [...fixture.sharedFunctions].sort()
  );
  assert.deepEqual(
    summary.imports,
    [...(expected.imports ?? fixture.imports)].sort()
  );
  assert.doesNotMatch(source, /if\s+(?:pattern\s*==|tileable\s*(?:==|is))/);
  return summary;
};

test("the public method module is auto-discovered and uses the existing compiler", () => {
  assert.equal(method.operation, "texture.heightmap");
  assert.equal(method.resultMode, "none");
  assert.equal(method.activateDocument, false);

  for (const item of fixture.cases) {
    const prepared = prepare(inputFor(item));
    assert.equal(prepared.operation, "texture.heightmap");
    assert.equal(prepared.request.resultMode, "none");
    assert.equal(prepared.request.activateDocument, false);
  }
});

test("an independent per-input oracle matches actual prepared Caller definitions", () => {
  for (const item of fixture.cases) {
    const prepared = prepare(inputFor(item));
    assertOracle(prepared.request.code, item);
  }
});

test("inputs rejected before rendering omit every renderer and encoder definition", () => {
  const item = fixture.cases.find(
    (candidate) => candidate.id === "waves-tiled"
  );
  assert.ok(item);
  for (const extra of [
    { path: 7 },
    { path: "" },
    { width: 0 },
    { pattern: "custom" },
    { tileable: 1 },
    { unexpected: true },
  ]) {
    const prepared = prepare(inputFor(item, extra));
    const summary = summarize(prepared.request.code);
    assert.deepEqual(summary.methodFunctions, [
      "_texture_heightmap_fields",
      "_texture_heightmap_path",
      "texture_heightmap",
    ]);
    assert.deepEqual(
      summary.sharedFunctions,
      [...fixture.sharedFunctions].sort()
    );
    assert.deepEqual(
      summary.imports,
      [...fixture.validationOnlyImports].sort()
    );
    assert.doesNotMatch(
      prepared.request.code,
      /_texture_heightmap_(?:rows|sample|hash01|value_noise|png|output)/
    );
  }
});

test("the minimum oracle detects a required removal and an unrelated addition", () => {
  const item = fixture.cases.find(
    (candidate) => candidate.id === "noise-tiled"
  );
  assert.ok(item);
  const source = prepare(inputFor(item)).request.code;
  const summary = assertOracle(source, item);
  const [start, end] = summary.spans["_texture_heightmap_value_noise"]!;
  const lines = source.split("\n");
  lines.splice(start - 1, end - start + 1);
  assert.throws(() => assertOracle(lines.join("\n"), item));
  assert.throws(() =>
    assertOracle(
      `${source}\n\ndef _texture_heightmap_unrelated() -> None:\n    pass\n`,
      item
    )
  );
});

test("overwrite flags remove only the existing-target refusal helper", () => {
  const item = fixture.cases.find(
    (candidate) => candidate.id === "waves-tiled"
  );
  assert.ok(item);
  const prepared = prepare(inputFor(item, { overwrite: true, confirm: true }));
  const summary = summarize(prepared.request.code);
  assert.deepEqual(
    summary.sharedFunctions,
    fixture.sharedFunctions
      .filter((name) => name !== "_cad_output_require_missing")
      .sort()
  );
  assert.ok(!prepared.request.code.includes("_cad_output_require_missing"));
});

test("caller, Native wrapper, and offline RPC candidate bind exact bytes", () => {
  const item = fixture.cases.find(
    (candidate) => candidate.id === "waves-tiled"
  );
  assert.ok(item);
  const prepared = prepare(inputFor(item));
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode ?? "capture",
    prepared.request.activateDocument ?? true,
    prepared.request.documentBinding
  );
  const rpcCandidate = JSON.stringify(prepared.request);
  const callerHash = createHash("sha256")
    .update(prepared.request.code, "utf8")
    .digest("hex");
  const nativeHash = createHash("sha256")
    .update(native.code, "utf8")
    .digest("hex");
  const rpcCandidateHash = createHash("sha256")
    .update(rpcCandidate, "utf8")
    .digest("hex");

  assert.equal(prepared.sourceHash, callerHash);
  assert.equal(native.sourceHash, callerHash);
  assert.equal(native.wireHash, nativeHash);
  assert.ok(native.code.includes(JSON.stringify(prepared.request.code)));
  assert.ok(rpcCandidate.includes(JSON.stringify(prepared.request.code)));
  assert.match(rpcCandidateHash, /^[a-f0-9]{64}$/);
  assert.match(nativeHash, /^[a-f0-9]{64}$/);
  assert.match(callerHash, /^[a-f0-9]{64}$/);
  assert.match(native.code, /"returnValue": None/);
  assert.doesNotMatch(native.code, /_swarm_scope|_swarm_scope\.get/);
});

test("every declared pattern and tiling payload passes strict pinned SDK admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(root, "runtime/python/typing"),
    definitionsRoot: resolve(root, "runtime/python/typing"),
    pythonExecutable: python,
    pythonVersion: "3.12",
    pythonPlatform: "Linux",
  });

  for (const item of fixture.cases) {
    const prepared = prepare(inputFor(item));
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode ?? "capture",
      prepared.request.activateDocument ?? true,
      prepared.request.documentBinding
    );
    const callerCertificate = await admission.check(
      admission.prepare(prepared.request.code)
    );
    const nativeCertificate = await admission.check(
      admission.prepare(native.code)
    );
    assert.equal(
      callerCertificate.report.status,
      "passed",
      `${item.id} caller: ${JSON.stringify(callerCertificate.report)}`
    );
    assert.equal(
      nativeCertificate.report.status,
      "passed",
      `${item.id} Native: ${JSON.stringify(nativeCertificate.report)}`
    );
    callerCertificate.fence(prepared.request.code);
    nativeCertificate.fence(native.code);
  }
});
