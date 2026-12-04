import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/dock-sequence-check";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import type { DocumentPin, JsonValue } from "../src/contracts";

const sourceRoot = path.resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Dock sequence-check offline fixture",
  creationId: "dock-sequence-check-offline",
};

const prepare = (data: JsonValue) =>
  createCadRuntime({
    sourceRoot,
    methods: [cadMethod],
    detachTypeCheckSources: true,
  }).prepare({
    operation: "dock.sequence-check",
    data,
    document,
    requestId: "dock-sequence-check-offline",
  });

const prepareNative = (prepared: ReturnType<typeof prepare>) =>
  preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );

const moduleSymbols = (code: string): readonly string[] => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "symbols = []",
    "for node in tree.body:",
    "    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):",
    "        symbols.append(node.name)",
    "    elif isinstance(node, (ast.Import, ast.ImportFrom)):",
    "        symbols.extend(alias.asname or (alias.name.split('.')[0] if isinstance(node, ast.Import) else alias.name) for alias in node.names)",
    "    elif isinstance(node, ast.Assign):",
    "        symbols.extend(child.id for target in node.targets for child in ast.walk(target) if isinstance(child, ast.Name) and isinstance(child.ctx, ast.Store))",
    "    elif isinstance(node, ast.AnnAssign):",
    "        symbols.extend(child.id for child in ast.walk(node.target) if isinstance(child, ast.Name) and isinstance(child.ctx, ast.Store))",
    "print(json.dumps(symbols))",
  ].join("\n");
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: code,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const classMethods = (code: string, name: string): readonly string[] => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    `cls = next(node for node in ast.walk(tree) if isinstance(node, ast.ClassDef) and node.name == ${JSON.stringify(name)})`,
    "print(json.dumps([node.name for node in cls.body if isinstance(node, ast.FunctionDef)]))",
  ].join("\n");
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: code,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

test("dock.sequence-check matches the frozen canonical GM15 oracle", () => {
  const fixture = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      path.resolve("tests/fixtures/dock-sequence-check-test.py"),
    ],
    { encoding: "utf8", timeout: 15_000 }
  );
  assert.equal(fixture.status, 0, fixture.stderr);
});

test("the input plan selects only its disconnect direction and root serializer", () => {
  const rootSelector = cadMethod.roots;
  assert.equal(typeof rootSelector, "function");
  if (typeof rootSelector !== "function")
    throw new Error("expected an input-specific dock.sequence-check plan");

  const roots = (data: JsonValue) => rootSelector({ data, document });
  const defaultRoots = roots({
    schemaVersion: 1,
    frame: "component",
    connect: [],
  });
  assert.ok(defaultRoots.includes("_dock_sequence_default_disconnect"));
  assert.equal(
    defaultRoots.includes("_dock_sequence_explicit_disconnect"),
    false
  );
  assert.ok(defaultRoots.includes("_cad_basic_reference_root"));
  assert.ok(defaultRoots.includes("_cad_basic_reference_ref_root"));
  assert.equal(defaultRoots.includes("_cad_basic_reference_ref_full"), false);
  assert.equal(defaultRoots.includes("_cad_entity_query_context"), false);

  const explicitRoots = roots({
    schemaVersion: 1,
    frame: "component",
    connect: [],
    disconnect: [],
  });
  assert.ok(explicitRoots.includes("_dock_sequence_explicit_disconnect"));
  assert.equal(
    explicitRoots.includes("_dock_sequence_default_disconnect"),
    false
  );
});

test("the wrapper specializes disconnect and brackets execution with identity checks", () => {
  const defaultData: JsonValue = {
    schemaVersion: 1,
    frame: "component",
    connect: [],
  };
  const explicitData: JsonValue = {
    schemaVersion: 1,
    frame: "component",
    connect: [],
    disconnect: [],
  };
  const defaultWrapper = cadMethod.buildWrapper({
    data: defaultData,
    document,
  });
  const explicitWrapper = cadMethod.buildWrapper({
    data: explicitData,
    document,
  });

  assert.ok(
    defaultWrapper.includes(
      "result = _dock_sequence_check(ctx, data, _dock_sequence_default_disconnect)"
    )
  );
  assert.ok(
    explicitWrapper.includes(
      "result = _dock_sequence_check(ctx, data, _dock_sequence_explicit_disconnect)"
    )
  );
  assert.equal(
    (defaultWrapper.match(/ctx\.assert_identity\(\)/g) ?? []).length,
    2
  );
  assert.equal(
    (explicitWrapper.match(/ctx\.assert_identity\(\)/g) ?? []).length,
    2
  );
  assert.ok(
    defaultWrapper.includes(
      "ctx = _CadQueryContext(_cad_cast('adsk.core.Document', doc), design, _cad_basic_reference_resolver, _cad_basic_reference_ref_root)"
    )
  );
  assert.ok(defaultWrapper.includes("def _cad_basic_reference_resolver"));
  assert.ok(defaultWrapper.includes("_cad_document_target_identity"));
  assert.ok(defaultWrapper.includes("cad_document_creation_id"));
  assert.equal(
    defaultWrapper.includes("_dock_sequence_explicit_disconnect"),
    false
  );
  assert.equal(
    explicitWrapper.includes("_dock_sequence_default_disconnect"),
    false
  );

  const parsed = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", "import ast, sys; ast.parse(sys.stdin.read())"],
    {
      encoding: "utf8",
      input: `${defaultWrapper}\n${explicitWrapper}`,
      timeout: 15_000,
    }
  );
  assert.equal(parsed.status, 0, parsed.stderr);
});

test(
  "prepared Caller and Native payloads select exact per-input closures and pass host admission",
  { timeout: 30_000 },
  async () => {
    const admission = createPythonAdmission({
      typingRoot: path.join(sourceRoot, "runtime/python/typing"),
    });
    const scenarios = [
      {
        data: {
          schemaVersion: 1,
          frame: "component",
          connect: [
            { event: "seal-contact", at: "4 mm" },
            { event: "valve-open", at: "4.6 mm" },
            { event: "both-valve-open", at: "5 mm" },
          ],
        } satisfies JsonValue,
        selected: "_dock_sequence_default_disconnect",
        omitted: "_dock_sequence_explicit_disconnect",
      },
      {
        data: {
          schemaVersion: 1,
          frame: "component",
          connect: [
            { event: "seal-contact", at: "4 mm" },
            { event: "valve-open", at: "4.6 mm" },
            { event: "both-valve-open", at: "5 mm" },
          ],
          disconnect: [
            { event: "both-valve-open", at: "5 mm" },
            { event: "valve-open", at: "4.6 mm" },
            { event: "seal-contact", at: "4 mm" },
          ],
        } satisfies JsonValue,
        selected: "_dock_sequence_explicit_disconnect",
        omitted: "_dock_sequence_default_disconnect",
      },
    ] as const;

    for (const scenario of scenarios) {
      const prepared = prepare(scenario.data);
      const caller = prepared.request.code;
      assert.deepEqual(moduleSymbols(caller), [
        "_cad_cast",
        "_dock_sequence_mm",
        "_dock_sequence_contract",
        "_dock_sequence_check",
        scenario.selected,
        "json",
        "adsk",
        "CadContext",
        "re",
        "_CAD_UNITLESS",
        "math",
        "_CadQueryContext",
        "_cad_basic_reference_root",
        "_cad_basic_reference_ref_root",
        "_cad_basic_reference_data",
        "_cad_document_cast",
        "_cad_document_fusion",
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
        "data",
        "application",
        "document_pin",
        "cad_document_name",
        "cad_document_creation_id",
        "doc",
        "design",
        "_cad_basic_reference_resolver",
        "ctx",
        "result",
      ]);
      assert.match(caller, new RegExp(`def ${scenario.selected}\\(`));
      assert.doesNotMatch(caller, new RegExp(`def ${scenario.omitted}\\(`));
      assert.deepEqual(classMethods(caller, "CadContext"), [
        "__init__",
        "assert_identity",
        "ref",
      ]);
      assert.deepEqual(classMethods(caller, "_CadQueryContext"), [
        "_expression_text",
        "_expression_require_explicit_units",
        "_expression_dimensional",
        "length",
      ]);
      assert.doesNotMatch(
        caller,
        /def (?:angle|point|describe|resolve)\(|_cad_basic_reference_ref_full|_cad_basic_reference_(?:input|scope|token|profile|origin|name|alias)|_cad_entity_query_context|class CadRootExpressionContext|TYPE_CHECKING/
      );
      assert.match(caller, /def _cad_basic_reference_resolver\(/);
      assert.match(caller, /def _cad_basic_reference_root\(/);
      assert.match(caller, /def _cad_basic_reference_ref_root\(/);
      assert.match(caller, /ctx\.ref\(cad_context\.root\)/);
      assert.match(caller, /_cad_basic_reference_resolver\(/);
      assert.match(caller, /cad_document_creation_id/);
      assert.ok(prepared.typeCheckPrelude);
      assert.deepEqual(
        classMethods(
          prepared.typeCheckPrelude ?? "",
          "CadRootExpressionContext"
        ),
        ["assert_identity", "ref", "length"]
      );
      assert.doesNotMatch(
        prepared.typeCheckPrelude ?? "",
        /CadContextRuntimeInterface/
      );

      const native = prepareNative(prepared);
      const withoutHostTypes = preparePinnedPython(
        prepared.request.code,
        prepared.request.document,
        prepared.request.resultMode,
        prepared.request.activateDocument,
        prepared.request.documentBinding,
        []
      );
      assert.equal(native.code, withoutHostTypes.code);
      assert.equal(native.wireHash, withoutHostTypes.wireHash);
      assert.equal(native.sourceHash, prepared.sourceHash);
      assert.ok(native.code.includes(JSON.stringify(caller)));
      assert.doesNotMatch(
        native.code,
        /class CadRootExpressionContext|TYPE_CHECKING/
      );
      assert.match(native.code, /_swarm_assert_target/);
      assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
      assert.match(native.admissionCode, /CadRootExpressionContext/);
      await admission.check(admission.prepare(native.admissionCode));
    }
  }
);
