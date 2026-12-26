import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import type { JsonValue } from "../src/contracts";
import { createCadRuntime } from "../src/cad";
import {
  cadObservedBasicReferenceSourcePlan,
  type CadBasicReferenceSourcePlanOptions,
} from "../src/cad/basic-reference-plan";
import {
  cadEntityContextMethodProjection,
  cadEntityContextDefinitions,
  cadEntityContextSources,
} from "../src/cad/methods/shared/entity-context";
import { planPayloadDependencies } from "../src/cad/source-registry";
import type { CadAliasSnapshot } from "../src/cad/routing/alias-observations";
import type { CadMethodBuildInput, CadMethodModule } from "../src/cad/types";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const operation = "test.cad-basic-reference-prepared";
const document = { creationId: "basic-reference-projection", name: "Context" };
const pythonTypingRoot =
  process.env["FMCAD_TEST_TYPING_ROOT"] ?? resolve("runtime/python/typing");

const planFor = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  expectedKind?: string,
  includeReferenceSerializer = false,
  options: CadBasicReferenceSourcePlanOptions = {}
) =>
  cadObservedBasicReferenceSourcePlan(
    reference,
    snapshot,
    cadEntityContextMethodProjection,
    expectedKind,
    includeReferenceSerializer,
    options
  );

const methodFor = (
  snapshot: CadAliasSnapshot,
  expectedKind: string | undefined,
  includeReferenceSerializer = false,
  options: CadBasicReferenceSourcePlanOptions = {}
): CadMethodModule => ({
  operation,
  roots: (input) => [
    ...planFor(
      input.data,
      snapshot,
      expectedKind,
      includeReferenceSerializer,
      options
    ).roots,
    "json",
  ],
  conditions: (input) =>
    planFor(
      input.data,
      snapshot,
      expectedKind,
      includeReferenceSerializer,
      options
    ).conditions,
  definitions: cadEntityContextDefinitions,
  sources: cadEntityContextSources,
  selectSourcePlan: (input) => {
    const plan = planFor(
      input.data,
      snapshot,
      expectedKind,
      includeReferenceSerializer,
      options
    );
    return { definitions: plan.definitions, sources: plan.sources };
  },
  typeCheckSources: (input) =>
    planFor(
      input.data,
      snapshot,
      expectedKind,
      includeReferenceSerializer,
      options
    ).typeCheckSources,
  buildWrapper: (input: CadMethodBuildInput) => {
    const plan = planFor(
      input.data,
      snapshot,
      expectedKind,
      includeReferenceSerializer,
      options
    );
    const dataType = Array.isArray(input.data)
      ? "list[JsonValue]"
      : "JsonObject";
    const resolveSource = Array.isArray(input.data)
      ? "for reference in data:\n    ctx.resolve(reference, None)"
      : `ctx.resolve(data, ${expectedKind === undefined ? "None" : JSON.stringify(expectedKind)})`;
    const constructorArguments = ["_cad_basic_reference_resolver"];
    constructorArguments.push(
      plan.referenceSerializerSymbol ??
        "_cad_cast('Callable[[CadContext, adsk.core.Base], JsonRecord]', None)"
    );
    if (
      plan.aliasSnapshotExpression !== undefined ||
      plan.trackProfileSelections
    )
      constructorArguments.push(plan.aliasSnapshotExpression ?? "None");
    if (plan.trackProfileSelections) constructorArguments.push("True");
    return [
      `data = _cad_cast('${dataType}', json.loads(${JSON.stringify(JSON.stringify(input.data))}))`,
      "doc = _cad_cast('adsk.core.Document', None)",
      "design = _cad_cast('adsk.fusion.Design', None)",
      plan.resolverSource,
      `ctx = CadContext(doc, design, ${constructorArguments.join(", ")})`,
      "ctx.assert_identity()",
      resolveSource,
      ...(includeReferenceSerializer ||
      options.referenceSerializerKind !== undefined
        ? ["ctx.ref(ctx.root)"]
        : []),
      "",
    ].join("\n");
  },
});

const prepareFor = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  expectedKind: string | undefined,
  includeReferenceSerializer = false,
  options: CadBasicReferenceSourcePlanOptions = {}
) =>
  createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      methodFor(snapshot, expectedKind, includeReferenceSerializer, options),
    ],
    detachTypeCheckSources: true,
  }).prepare({
    operation,
    data: reference,
    document,
  });

const prepare = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot = {},
  expectedKind = "component"
) => prepareFor(reference, snapshot, expectedKind);

const prepareUnqualified = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot = {},
  options: CadBasicReferenceSourcePlanOptions = {}
) => prepareFor(reference, snapshot, undefined, false, options);

test("typed root final-kind payload excludes unrelated scope parsing", () => {
  const reference = { kind: "plane", name: "root" };
  assert.deepEqual(planFor(reference, {}).branches, ["root", "final-kind"]);
  const code = prepareUnqualified(reference).request.code;
  assert.match(code, /def _cad_basic_reference_root\(/);
  assert.match(code, /def _cad_basic_reference_data\(/);
  assert.match(code, /Expected %s, got %s/);
  assert.doesNotMatch(code, /def _cad_basic_reference_input\(/);
  assert.doesNotMatch(code, /def _cad_basic_reference_scope\(/);
  assert.doesNotMatch(code, /self\.component\s*=/);
  assert.doesNotMatch(code, /self\.occurrence\s*=/);
});

const symbols = (code: string): readonly string[] => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "result = []",
    "for node in tree.body:",
    "    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):",
    "        result.append(node.name)",
    "    elif isinstance(node, (ast.Import, ast.ImportFrom)):",
    "        result.extend(alias.asname or (alias.name.split('.')[0] if isinstance(node, ast.Import) else alias.name) for alias in node.names)",
    "print(json.dumps(result))",
  ].join("\n");
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: code,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const classMethods = (code: string): readonly string[] => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "cls = next(node for node in ast.walk(tree) if isinstance(node, ast.ClassDef) and node.name == 'CadContext')",
    "print(json.dumps([node.name for node in cls.body if isinstance(node, ast.FunctionDef)]))",
  ].join("\n");
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: code,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const classMethodArguments = (
  code: string,
  methodName: string
): readonly string[] => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "cls = next(node for node in ast.walk(tree) if isinstance(node, ast.ClassDef) and node.name == 'CadContext')",
    "method = next(node for node in cls.body if isinstance(node, ast.FunctionDef) and node.name == sys.argv[1])",
    "print(json.dumps([arg.arg for arg in method.args.args]))",
  ].join("\n");
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", script, methodName],
    {
      encoding: "utf8",
      input: code,
    }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const functionBranches = (
  code: string,
  functionName: string
): readonly string[] => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "fn = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == sys.argv[1])",
    "print(json.dumps([ast.unparse(node.test) for node in ast.walk(fn) if isinstance(node, ast.If)]))",
  ].join("\n");
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", script, functionName],
    {
      encoding: "utf8",
      input: code,
    }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const functionSource = (code: string, functionName: string): string => {
  const script = [
    "import ast, sys",
    "source = sys.stdin.read()",
    "tree = ast.parse(source)",
    "fn = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == sys.argv[1])",
    "print(ast.get_source_segment(source, fn))",
  ].join("\n");
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", script, functionName],
    {
      encoding: "utf8",
      input: code,
    }
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trimEnd();
};

const embeddedCallerSource = (nativeCode: string): string => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "compile_call = next(node for node in ast.walk(tree) if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'compile')",
    "print(json.dumps(ast.literal_eval(compile_call.args[0])))",
  ].join("\n");
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: nativeCode,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string;
};

const runSerializerOracle = (
  source: string,
  kind: "face" | "plane"
): unknown => {
  const result = spawnSync(
    "python3",
    [resolve("tests/fixtures/basic-reference-options-serializer-run.py")],
    {
      encoding: "utf8",
      input: JSON.stringify({ source, kind }),
    }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

const runRootCandidateOracle = (
  source: string,
  collectionName: string,
  requestedName: string,
  candidateNames: readonly (string | null)[]
): unknown => {
  const result = spawnSync(
    "python3",
    [resolve("tests/fixtures/basic-reference-options-root-candidate-run.py")],
    {
      encoding: "utf8",
      input: JSON.stringify({
        source,
        collectionName,
        requestedName,
        candidateNames,
      }),
    }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

test(
  "prepared root-reference payload contains only the selected basic handler closure",
  { timeout: 30_000 },
  async () => {
    const prepared = prepareUnqualified({
      kind: "component",
      name: "root",
    });
    const payloadSymbols = symbols(prepared.request.code);

    assert.deepEqual(classMethods(prepared.request.code), [
      "__init__",
      "assert_identity",
      "resolve",
      "_cad_resolve_basic_reference",
    ]);
    assert.deepEqual(classMethodArguments(prepared.request.code, "__init__"), [
      "self",
      "doc",
      "design",
      "basic_reference_resolver",
      "basic_reference_serializer",
    ]);
    assert.deepEqual(
      functionBranches(prepared.request.code, "_cad_basic_reference_resolver"),
      []
    );
    assert.doesNotMatch(
      prepared.request.code,
      /_profile_selections|basic_reference_aliases|_cad_kind|_CAD_KINDS|_cad_type/
    );
    assert.doesNotMatch(
      prepared.request.code,
      /_cad_basic_reference_scope|_cad_basic_reference_input|self\.component|self\.occurrence/
    );
    assert.ok(payloadSymbols.includes("_cad_basic_reference_root"));
    assert.ok(!payloadSymbols.includes("_cad_basic_reference_data"));
    for (const unnecessary of [
      "_cad_basic_reference_token",
      "_cad_basic_reference_profile",
      "_cad_basic_reference_name",
      "_cad_basic_reference_name_candidates",
      "_cad_basic_reference_name_alias_target",
      "_cad_entity_candidate_bodies",
      "_cad_owner",
      "_cad_alias_snapshot",
    ]) {
      assert.ok(!payloadSymbols.includes(unnecessary), unnecessary);
    }
    assert.match(prepared.request.code, /ctx\.assert_identity\(\)/);
    assert.match(prepared.request.code, /ctx\.resolve\(data, None\)/);
    assert.ok(prepared.typeCheckPrelude);

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    assert.doesNotMatch(native.code, /\b_cad_basic_reference_data\b/);
    const admission = createPythonAdmission({
      typingRoot: pythonTypingRoot,
    });
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
);

test(
  "prepared root-reference serializer keeps only its root identity guard",
  { timeout: 30_000 },
  async () => {
    const reference = { kind: "component", name: "root" };
    const prepared = prepareFor(reference, {}, "component", true);
    const payloadSymbols = symbols(prepared.request.code);

    assert.deepEqual(classMethods(prepared.request.code), [
      "__init__",
      "assert_identity",
      "resolve",
      "_cad_resolve_basic_reference",
      "ref",
    ]);
    assert.deepEqual(classMethodArguments(prepared.request.code, "__init__"), [
      "self",
      "doc",
      "design",
      "basic_reference_resolver",
      "basic_reference_serializer",
    ]);
    assert.deepEqual(
      functionBranches(prepared.request.code, "_cad_basic_reference_resolver"),
      []
    );
    assert.deepEqual(
      functionBranches(prepared.request.code, "_cad_basic_reference_ref_root"),
      ["entity != ctx.root"]
    );
    assert.ok(payloadSymbols.includes("_cad_basic_reference_ref_root"));
    assert.ok(!payloadSymbols.includes("_cad_basic_reference_ref_full"));
    assert.doesNotMatch(
      prepared.request.code,
      /_scope|def proxy\(|def entities\(|self\.(?:component|occurrence|_profile_selections)|basic_reference_aliases/
    );
    assert.match(prepared.request.code, /ctx\.assert_identity\(\)/);
    assert.match(prepared.request.code, /ctx\.ref\(ctx\.root\)/);

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    const admission = createPythonAdmission({
      typingRoot: pythonTypingRoot,
    });
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
);

test(
  "prepared reference-array payload unions exact handlers and passes strict admission",
  { timeout: 120_000 },
  async () => {
    const references = [
      { kind: "body", name: "Body" },
      { kind: "face", name: "Face" },
    ];
    const snapshot = { Body: null, Face: null };
    const prepared = prepareUnqualified(references, snapshot);

    assert.deepEqual(
      functionBranches(prepared.request.code, "_cad_basic_reference_resolver"),
      ["name == 'Body' and kind == 'body'", "name == 'Face' and kind == 'face'"]
    );
    const payloadSymbols = new Set(symbols(prepared.request.code));
    assert.ok(
      payloadSymbols.has("_cad_basic_reference_name_candidates_bodies")
    );
    assert.ok(
      payloadSymbols.has(
        "_cad_basic_reference_name_candidates_body_subentities"
      )
    );
    assert.ok(!payloadSymbols.has("_cad_basic_reference_name_candidates"));
    assert.match(prepared.request.code, /for reference in data:/);
    assert.match(prepared.request.code, /ctx\.resolve\(reference, None\)/);
    assert.match(prepared.request.code, /ctx\.assert_identity\(\)/);

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    const admission = createPythonAdmission({
      typingRoot: pythonTypingRoot,
    });
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
);

test(
  "prepared physical-name payload excludes alias-target and broad entity enumeration",
  { timeout: 30_000 },
  async () => {
    const reference = { kind: "component", name: "Part" };
    const snapshot = { Part: null };
    const prepared = prepare(reference, snapshot);
    const plan = cadObservedBasicReferenceSourcePlan(
      reference,
      snapshot,
      cadEntityContextMethodProjection,
      "component"
    );
    const sourceSymbols = new Set(
      planPayloadDependencies(plan.definitions, plan.roots, {})
    );
    assert.ok(sourceSymbols.has("_cad_basic_reference_name_physical"));
    assert.ok(
      sourceSymbols.has("_cad_basic_reference_name_candidates_components")
    );
    assert.ok(!sourceSymbols.has("_cad_basic_reference_name_alias_target"));
    assert.ok(!sourceSymbols.has("_cad_basic_reference_name_candidates"));
    assert.match(
      prepared.request.code,
      /def _cad_basic_reference_name_physical\(/
    );
    assert.match(
      prepared.request.code,
      /def _cad_basic_reference_name_candidates_components\(/
    );
    assert.doesNotMatch(
      prepared.request.code,
      /def _cad_basic_reference_name_alias_target\(/
    );
    assert.doesNotMatch(
      prepared.request.code,
      /def _cad_basic_reference_name_candidates\(/
    );
    assert.equal(
      classMethods(prepared.request.code).includes("entities"),
      false
    );
    assert.doesNotMatch(
      prepared.request.code,
      /_cad_entity_candidate_bodies|_CAD_KINDS|_cad_kind/
    );
    assert.doesNotMatch(prepared.request.code, /json\.loads\(alias_snapshot\)/);

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    const admission = createPythonAdmission({
      typingRoot: pythonTypingRoot,
    });
    await admission.check(admission.prepare(native.admissionCode));
  }
);

test(
  "prepared token, origin, profile, and alias payloads keep their selected capabilities",
  { timeout: 120_000 },
  async () => {
    const aliasSnapshot = JSON.stringify({ kind: "body", name: "Target" });
    const cases = [
      {
        reference: { kind: "body", token: "body-token" },
        snapshot: {},
        expectedKind: "body",
        required: ["_cad_basic_reference_token_candidates"],
        candidate: null,
        excluded: [
          "_cad_basic_reference_token",
          "_cad_items",
          "_cad_owner",
          "_cad_entity_proxy",
          "_cad_kind",
          "_CAD_KINDS",
          "_cad_basic_reference_profile",
          "_cad_basic_reference_name_alias",
          "_cad_basic_reference_origin_xy",
          "_cad_entity_candidate_bodies",
          "_cad_basic_reference_name_candidates",
        ],
        methods: [],
      },
      {
        reference: { kind: "plane", name: "XY" },
        snapshot: {},
        expectedKind: "plane",
        required: ["_cad_basic_reference_origin_xy"],
        candidate: null,
        excluded: [
          "_cad_basic_reference_token",
          "_cad_basic_reference_profile",
          "_cad_basic_reference_name_alias",
          "_cad_entity_candidate_bodies",
          "_cad_basic_reference_name_candidates",
          "_CAD_KINDS",
          "_cad_kind",
          "_cad_type",
        ],
        methods: [],
      },
      {
        reference: { kind: "profile", sketch: "Section", index: 0 },
        snapshot: { Section: null },
        expectedKind: "profile",
        required: [
          "_cad_basic_reference_profile",
          "_cad_basic_reference_name_physical",
          "_cad_basic_reference_name_absent_snapshot",
        ],
        candidate: "_cad_basic_reference_name_candidates_collection",
        excluded: [
          "_cad_basic_reference_token",
          "_cad_basic_reference_name_alias",
          "_cad_basic_reference_origin_xy",
          "_cad_basic_reference_name_alias_target",
          "_cad_basic_reference_name_candidates",
          "_CAD_KINDS",
          "_cad_kind",
          "_cad_type",
        ],
        methods: ["record_profile_selection"],
      },
      {
        reference: "alias",
        snapshot: { alias: aliasSnapshot, Target: null },
        expectedKind: "body",
        required: [
          "_cad_basic_reference_name_alias",
          "_cad_basic_reference_name_physical",
          "_cad_basic_reference_name_alias_target",
          "_cad_basic_reference_name_present_snapshot",
          "_cad_basic_reference_name_absent_snapshot",
        ],
        candidate: "_cad_basic_reference_name_candidates_bodies",
        excluded: [
          "_cad_basic_reference_token",
          "_cad_basic_reference_profile",
          "_cad_basic_reference_origin_xy",
          "_cad_basic_reference_name_candidates",
        ],
        methods: [],
      },
    ] as const;
    const admission = createPythonAdmission({
      typingRoot: pythonTypingRoot,
    });

    for (const fixture of cases) {
      const prepared = prepare(
        fixture.reference,
        fixture.snapshot,
        fixture.expectedKind
      );
      const payloadSymbols = new Set(symbols(prepared.request.code));
      for (const required of fixture.required)
        assert.ok(payloadSymbols.has(required), required);
      for (const excluded of fixture.excluded)
        assert.equal(payloadSymbols.has(excluded), false, excluded);
      if (fixture.candidate !== null)
        assert.deepEqual(
          functionBranches(prepared.request.code, fixture.candidate),
          []
        );
      const methods = classMethods(prepared.request.code);
      assert.equal(methods.includes("entities"), false);
      assert.equal(methods.includes("proxy"), false);
      for (const selected of fixture.methods)
        assert.ok(methods.includes(selected), selected);
      assert.ok(methods.includes("assert_identity"));
      assert.match(prepared.request.code, /ctx\.assert_identity\(\)/);

      const native = preparePinnedPython(
        prepared.request.code,
        prepared.request.document,
        prepared.request.resultMode,
        prepared.request.activateDocument,
        prepared.request.documentBinding,
        [],
        prepared.typeCheckPrelude
      );
      await admission.check(admission.prepare(native.admissionCode));
    }
  }
);

test(
  "prepared token-only Caller and Native payloads omit path and scope branches",
  { timeout: 120_000 },
  async () => {
    const prepared = prepareUnqualified({
      kind: "body",
      token: "body-token",
    });
    const code = prepared.request.code;
    const payloadSymbols = new Set(symbols(code));
    const resolver = functionSource(code, "_cad_basic_reference_resolver");

    assert.ok(payloadSymbols.has("_cad_basic_reference_token_candidates"));
    assert.ok(payloadSymbols.has("_cad_unique"));
    assert.ok(payloadSymbols.has("_cad_type"));
    for (const unnecessary of [
      "_cad_basic_reference_token",
      "_cad_basic_reference_token_path",
      "_cad_basic_reference_token_scope",
      "_cad_basic_reference_token_proxy",
      "_cad_basic_reference_input",
      "_cad_basic_reference_scope",
      "_cad_items",
      "_cad_owner",
      "_cad_entity_proxy",
      "_cad_kind",
      "_CAD_KINDS",
    ])
      assert.equal(payloadSymbols.has(unnecessary), false, unnecessary);
    assert.match(resolver, /_cad_basic_reference_token_candidates/);
    assert.match(resolver, /_cad_type/);
    assert.match(resolver, /_cad_unique\(candidates, 'Entity token'\)/);
    assert.doesNotMatch(
      resolver,
      /_cad_basic_reference_token_path|_cad_basic_reference_token_scope|_cad_basic_reference_token_proxy/
    );
    assert.doesNotMatch(
      code,
      /allOccurrences|createForAssemblyContext|data\.get\('path'\)|data\['component'\]|data\['occurrence'\]/
    );
    assert.ok(!classMethods(code).includes("_scope"));
    assert.match(code, /ctx\.assert_identity\(\)/);

    const native = preparePinnedPython(
      code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    for (const unnecessary of [
      "_cad_basic_reference_token",
      "_cad_items",
      "_cad_owner",
      "_cad_entity_proxy",
      "_cad_kind",
    ])
      assert.equal(
        symbols(native.code).includes(unnecessary),
        false,
        unnecessary
      );
    const admission = createPythonAdmission({
      typingRoot: pythonTypingRoot,
    });
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
);

test("untyped token-only references do not carry a kind-discovery helper", () => {
  const prepared = prepareUnqualified({ token: "opaque-token" });
  const code = prepared.request.code;
  const payloadSymbols = new Set(symbols(code));

  assert.ok(payloadSymbols.has("_cad_basic_reference_token_candidates"));
  assert.ok(payloadSymbols.has("_cad_unique"));
  for (const unnecessary of [
    "_cad_basic_reference_token",
    "_cad_type",
    "_cad_kind",
    "_CAD_KINDS",
    "_cad_items",
    "_cad_owner",
    "_cad_entity_proxy",
    "_cad_basic_reference_scope",
  ])
    assert.equal(payloadSymbols.has(unnecessary), false, unnecessary);
  assert.doesNotMatch(
    functionSource(code, "_cad_basic_reference_resolver"),
    /_cad_type|_cad_kind|component|occurrence|path/
  );
});

test(
  "token path and explicit component select only their required guards",
  { timeout: 120_000 },
  async () => {
    const pathReference = {
      kind: "body",
      token: "body-token",
      path: "Assembly:1+Part:1",
    };
    const path = planFor(pathReference, {}, "body");
    const pathSymbols = new Set(
      planPayloadDependencies(path.definitions, path.roots, {})
    );
    assert.ok(pathSymbols.has("_cad_basic_reference_token_path"));
    assert.ok(!pathSymbols.has("_cad_items"));
    assert.ok(!pathSymbols.has("_cad_basic_reference_token_scope"));
    assert.ok(!pathSymbols.has("_cad_owner"));
    assert.ok(!pathSymbols.has("_cad_entity_proxy"));
    assert.match(path.resolverSource, /_cad_basic_reference_token_path/);
    assert.doesNotMatch(path.resolverSource, /_cad_basic_reference_scope/);

    const scopedReference = {
      kind: "body",
      token: "body-token",
      component: { kind: "component", name: "Owner" },
    };
    const preparedPath = prepareFor(pathReference, {}, "body");
    const preparedScope = prepareFor(scopedReference, { Owner: null }, "body");
    const pathPayloadSymbols = new Set(symbols(preparedPath.request.code));
    assert.equal(pathPayloadSymbols.has("_cad_items"), false);
    const scoped = planFor(scopedReference, { Owner: null }, "body");
    const scopeSymbols = new Set(
      planPayloadDependencies(scoped.definitions, scoped.roots, {})
    );
    assert.ok(scopeSymbols.has("_cad_basic_reference_scope"));
    assert.ok(scopeSymbols.has("_cad_basic_reference_token_body_scope"));
    assert.ok(scopeSymbols.has("_cad_basic_reference_body_owner"));
    assert.ok(!scopeSymbols.has("_cad_basic_reference_token_path"));
    assert.ok(!scopeSymbols.has("_cad_basic_reference_token_proxy"));
    assert.ok(!scopeSymbols.has("_cad_owner"));
    assert.ok(!scopeSymbols.has("_cad_kind"));
    assert.match(
      scoped.resolverSource,
      /_cad_basic_reference_token_body_scope/
    );

    const admission = createPythonAdmission({
      typingRoot: pythonTypingRoot,
    });
    for (const [prepared, isPath] of [
      [preparedPath, true],
      [preparedScope, false],
    ] as const) {
      const code = prepared.request.code;
      assert.match(code, /ctx\.assert_identity\(\)/);
      const native = preparePinnedPython(
        code,
        prepared.request.document,
        prepared.request.resultMode,
        prepared.request.activateDocument,
        prepared.request.documentBinding,
        [],
        prepared.typeCheckPrelude
      );
      if (isPath)
        assert.equal(symbols(native.code).includes("_cad_items"), false);
      const checked = await admission.check(
        admission.prepare(native.admissionCode)
      );
      assert.equal(checked.report.status, "passed");
      assert.deepEqual(checked.report.diagnostics, []);
    }
  }
);

test(
  "prepared mixed-kind token arrays retain narrow type guards in Caller and Native",
  { timeout: 120_000 },
  async () => {
    const prepared = prepareUnqualified(
      [
        { kind: "body", token: "body-token" },
        { kind: "face", token: "face-token" },
      ],
      {}
    );
    const code = prepared.request.code;
    const resolver = functionSource(code, "_cad_basic_reference_resolver");
    const payloadSymbols = new Set(symbols(code));

    assert.deepEqual(
      functionBranches(code, "_cad_basic_reference_resolver").length,
      2
    );
    assert.match(resolver, /kind == ['"]body['"]/);
    assert.match(resolver, /kind == ['"]face['"]/);
    assert.match(resolver, /_cad_type\(entity\) == ['"]BRepBody['"]/);
    assert.match(resolver, /_cad_type\(entity\) == ['"]BRepFace['"]/);
    assert.ok(payloadSymbols.has("_cad_basic_reference_token_candidates"));
    assert.ok(payloadSymbols.has("_cad_type"));
    assert.ok(payloadSymbols.has("_cad_unique"));
    for (const unnecessary of [
      "_cad_basic_reference_token",
      "_cad_items",
      "_cad_owner",
      "_cad_entity_proxy",
      "_cad_kind",
      "_CAD_KINDS",
    ])
      assert.equal(payloadSymbols.has(unnecessary), false, unnecessary);

    const native = preparePinnedPython(
      code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    const admission = createPythonAdmission({
      typingRoot: pythonTypingRoot,
    });
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
);

test(
  "prepared occurrence token keeps only its required body scope and proxy guards",
  { timeout: 120_000 },
  async () => {
    const prepared = prepareUnqualified({
      kind: "body",
      token: "body-token",
      occurrence: { kind: "occurrence", token: "occurrence-token" },
    });
    const code = prepared.request.code;
    const payloadSymbols = new Set(symbols(code));

    for (const required of [
      "_cad_basic_reference_token_candidates",
      "_cad_basic_reference_input",
      "_cad_basic_reference_scope",
      "_cad_basic_reference_token_body_scope",
      "_cad_basic_reference_body_owner",
      "_cad_type",
      "_cad_unique",
      "_cad_entity_proxy",
      "_cad_require_result",
    ])
      assert.ok(payloadSymbols.has(required), required);
    for (const unnecessary of [
      "_cad_basic_reference_token",
      "_cad_basic_reference_token_path",
      "_cad_basic_reference_token_scope",
      "_cad_basic_reference_token_proxy",
      "_cad_items",
      "_cad_owner",
      "_cad_kind",
      "_CAD_KINDS",
    ])
      assert.equal(payloadSymbols.has(unnecessary), false, unnecessary);
    assert.match(code, /Component and occurrence contexts disagree/);
    assert.match(code, /createForAssemblyContext/);
    assert.match(code, /ctx\.assert_identity\(\)/);

    const native = preparePinnedPython(
      code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    const admission = createPythonAdmission({
      typingRoot: pythonTypingRoot,
    });
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
);

test(
  "prepared root-candidate Caller and Native omit scoped collection plumbing",
  { timeout: 120_000 },
  async () => {
    const prepared = prepareUnqualified(
      { kind: "sketch", name: "Section" },
      { Section: null },
      { useRootCandidateSources: true }
    );
    const code = prepared.request.code;
    const expectedSource =
      "_cad_basic_reference_name_candidates_collection_root";

    assert.match(code, new RegExp(`def ${expectedSource}\\(`));
    assert.doesNotMatch(
      code,
      /def _cad_basic_reference_name_candidates_collection\(/
    );
    assert.doesNotMatch(
      code,
      /def _cad_basic_reference_scope\(|def _cad_basic_reference_input\(/
    );
    assert.match(
      functionSource(code, "_cad_basic_reference_resolver"),
      /component, occurrence = ctx\.component, ctx\.occurrence/
    );
    assert.match(code, /ctx\.assert_identity\(\)/);

    const scopedPrepared = prepareFor(
      { kind: "sketch", name: "Section", component: "Part" },
      { Section: null, Part: null },
      undefined,
      false,
      { useRootCandidateSources: true }
    );
    const scoped = scopedPrepared.request.code;
    assert.match(
      scoped,
      /def _cad_basic_reference_name_candidates_collection\(/
    );
    assert.doesNotMatch(
      scoped,
      /def _cad_basic_reference_name_candidates_collection_root\(/
    );
    assert.match(scoped, /def _cad_basic_reference_scope\(/);
    assert.match(scoped, /def _cad_basic_reference_input\(/);

    const native = preparePinnedPython(
      code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    const nativeCaller = embeddedCallerSource(native.code);
    for (const payload of [code, nativeCaller]) {
      const payloadSymbols = new Set(symbols(payload));
      assert.ok(payloadSymbols.has(expectedSource));
      assert.equal(
        payloadSymbols.has("_cad_basic_reference_name_candidates_collection"),
        false
      );
      assert.equal(payloadSymbols.has("_cad_basic_reference_scope"), false);
      assert.equal(payloadSymbols.has("_cad_basic_reference_input"), false);
      assert.equal(payloadSymbols.has("_cad_items"), false);
      assert.equal(payloadSymbols.has("_cad_entity_proxy"), false);
      assert.equal(payloadSymbols.has("_cad_entity_candidate_bodies"), false);
      assert.match(payload, /ctx\.assert_identity\(\)/);
    }

    const admission = createPythonAdmission({
      typingRoot: pythonTypingRoot,
    });
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);

    const scopedNative = preparePinnedPython(
      scoped,
      scopedPrepared.request.document,
      scopedPrepared.request.resultMode,
      scopedPrepared.request.activateDocument,
      scopedPrepared.request.documentBinding,
      [],
      scopedPrepared.typeCheckPrelude
    );
    const scopedNativeCaller = embeddedCallerSource(scopedNative.code);
    for (const payload of [scoped, scopedNativeCaller]) {
      const payloadSymbols = new Set(symbols(payload));
      assert.equal(
        payloadSymbols.has("_cad_basic_reference_name_candidates_collection"),
        true
      );
      assert.equal(
        payloadSymbols.has(
          "_cad_basic_reference_name_candidates_collection_root"
        ),
        false
      );
      assert.equal(payloadSymbols.has("_cad_basic_reference_scope"), true);
      assert.equal(payloadSymbols.has("_cad_basic_reference_input"), true);
      assert.match(payload, /ctx\.assert_identity\(\)/);
    }
    const scopedChecked = await admission.check(
      admission.prepare(scopedNative.admissionCode)
    );
    assert.equal(scopedChecked.report.status, "passed");
    assert.deepEqual(scopedChecked.report.diagnostics, []);
  }
);

for (const { kind, collectionName } of [
  { kind: "face", collectionName: "faces" },
  { kind: "edge", collectionName: "edges" },
  { kind: "vertex", collectionName: "vertices" },
]) {
  test(
    `prepared root-candidate ${kind} selection matches the requested name`,
    { timeout: 120_000 },
    async () => {
      const prepared = prepareUnqualified(
        { kind, name: "Requested" },
        { Requested: null },
        { useRootCandidateSources: true }
      );
      const native = preparePinnedPython(
        prepared.request.code,
        prepared.request.document,
        prepared.request.resultMode,
        prepared.request.activateDocument,
        prepared.request.documentBinding,
        [],
        prepared.typeCheckPrelude
      );
      const admission = createPythonAdmission({
        typingRoot: pythonTypingRoot,
      });
      const checked = await admission.check(
        admission.prepare(native.admissionCode)
      );
      assert.equal(checked.report.status, "passed");
      assert.deepEqual(checked.report.diagnostics, []);
      const nativeCaller = embeddedCallerSource(native.code);
      for (const payload of [prepared.request.code, nativeCaller]) {
        assert.deepEqual(
          runRootCandidateOracle(payload, collectionName, "Requested", [
            "Unrelated",
            null,
            "Requested",
            "Another",
          ]),
          ["Requested"]
        );
        assert.deepEqual(
          runRootCandidateOracle(payload, collectionName, "Requested", [
            "Only unrelated",
          ]),
          []
        );
      }
    }
  );
}

test(
  "prepared typed serializers select only face or plane code in Caller and Native",
  { timeout: 120_000 },
  async () => {
    const cases = [
      {
        kind: "face",
        expectedKind: "face",
        reference: { kind: "face", token: "face-token" },
        required: [
          "_cad_basic_reference_ref_face",
          "_cad_type(entity) != 'BRepFace'",
          "getattr(body, 'parentComponent', None)",
          "result['path'] = occurrence.fullPathName",
        ],
        excluded: [
          "_cad_basic_reference_ref_full",
          "_cad_basic_reference_ref_plane",
          "_profile_selections",
          "_cad_owner",
          "_cad_kind",
          "_CAD_KINDS",
        ],
      },
      {
        kind: "plane",
        expectedKind: "face",
        reference: { kind: "face", token: "face-token" },
        required: [
          "_cad_basic_reference_ref_plane",
          "_cad_type(entity) != 'ConstructionPlane'",
          "getattr(native, 'component', None)",
          "result['path'] = occurrence.fullPathName",
        ],
        excluded: [
          "_cad_basic_reference_ref_full",
          "_cad_basic_reference_ref_face",
          "_profile_selections",
          "_cad_owner",
          "_cad_kind",
          "_CAD_KINDS",
        ],
      },
    ] as const;
    const admission = createPythonAdmission({
      typingRoot: pythonTypingRoot,
    });

    for (const fixture of cases) {
      const prepared = prepareFor(
        fixture.reference,
        {},
        fixture.expectedKind,
        false,
        { referenceSerializerKind: fixture.kind }
      );
      const code = prepared.request.code;
      const serializer = `_cad_basic_reference_ref_${fixture.kind}`;
      const serializerCode = functionSource(code, serializer);

      assert.ok(symbols(code).includes(serializer));
      assert.equal(
        symbols(code).includes("_cad_basic_reference_ref_full"),
        false
      );
      assert.deepEqual(classMethods(code), [
        "__init__",
        "assert_identity",
        "resolve",
        "_cad_resolve_basic_reference",
        "ref",
      ]);
      for (const required of fixture.required)
        assert.ok(serializerCode.includes(required), required);
      for (const excluded of fixture.excluded)
        assert.equal(serializerCode.includes(excluded), false, excluded);
      assert.match(code, /ctx\.assert_identity\(\)/);

      const native = preparePinnedPython(
        code,
        prepared.request.document,
        prepared.request.resultMode,
        prepared.request.activateDocument,
        prepared.request.documentBinding,
        [],
        prepared.typeCheckPrelude
      );
      const nativeCaller = embeddedCallerSource(native.code);
      const nativeSerializer = functionSource(nativeCaller, serializer);
      assert.equal(
        symbols(nativeCaller).includes("_cad_basic_reference_ref_full"),
        false
      );
      for (const required of fixture.required)
        assert.ok(nativeSerializer.includes(required), required);

      const checked = await admission.check(
        admission.prepare(native.admissionCode)
      );
      assert.equal(checked.report.status, "passed");
      assert.deepEqual(checked.report.diagnostics, []);
      assert.deepEqual(runSerializerOracle(code, fixture.kind), {
        root: { kind: "component", name: "root" },
        native: {
          token: `${fixture.kind}-token`,
          kind: fixture.kind,
          name: `${fixture.kind} target`,
          component: {
            token: "part-proxy-token",
            kind: "component",
            name: "Part proxy",
            occurrence: {
              token: "owner-occurrence-token",
              kind: "occurrence",
              name: "Owner occurrence",
              component: {
                token: "part-token",
                kind: "component",
                name: "Part",
              },
              path: "Assembly:1+Part:1",
            },
          },
          occurrence: {
            token: "entity-occurrence-token",
            kind: "occurrence",
            name: "Entity occurrence",
            component: {
              token: "part-token",
              kind: "component",
              name: "Part",
            },
            path: "Assembly:1+Part:2",
          },
        },
        rootOwner: {
          token: "root-owned-token",
          kind: fixture.kind,
          name: "Root-owned target",
          component: { kind: "component", name: "root" },
        },
        invalid: {
          name: "ValueError",
          message:
            fixture.kind === "face"
              ? "Expected a face reference"
              : "Expected a construction plane reference",
        },
      });
    }
  }
);

test(
  "prepared kind-specific name payloads emit only their candidate family",
  { timeout: 120_000 },
  async () => {
    const cases = [
      {
        kind: "component",
        candidate: "_cad_basic_reference_name_candidates_components",
      },
      {
        kind: "occurrence",
        candidate: "_cad_basic_reference_name_candidates_occurrences",
      },
      {
        kind: "parameter",
        candidate: "_cad_basic_reference_name_candidates_parameters",
      },
      {
        kind: "body",
        candidate: "_cad_basic_reference_name_candidates_bodies",
        bodies: true,
      },
      {
        kind: "sketch",
        candidate: "_cad_basic_reference_name_candidates_collection",
        property: "sketches",
      },
      {
        kind: "feature",
        candidate: "_cad_basic_reference_name_candidates_collection",
        property: "features",
      },
      {
        kind: "plane",
        candidate: "_cad_basic_reference_name_candidates_collection",
        property: "constructionPlanes",
      },
      {
        kind: "axis",
        candidate: "_cad_basic_reference_name_candidates_collection",
        property: "constructionAxes",
      },
      {
        kind: "point",
        candidate: "_cad_basic_reference_name_candidates_points",
      },
      {
        kind: "profile",
        candidate: "_cad_basic_reference_name_candidates_profiles",
      },
      {
        kind: "face",
        candidate: "_cad_basic_reference_name_candidates_body_subentities",
        property: "faces",
        bodies: true,
      },
      {
        kind: "edge",
        candidate: "_cad_basic_reference_name_candidates_body_subentities",
        property: "edges",
        bodies: true,
      },
      {
        kind: "vertex",
        candidate: "_cad_basic_reference_name_candidates_body_subentities",
        property: "vertices",
        bodies: true,
      },
    ] as const;
    const candidates = [
      "_cad_basic_reference_name_candidates_components",
      "_cad_basic_reference_name_candidates_occurrences",
      "_cad_basic_reference_name_candidates_parameters",
      "_cad_basic_reference_name_candidates_bodies",
      "_cad_basic_reference_name_candidates_collection",
      "_cad_basic_reference_name_candidates_body_subentities",
      "_cad_basic_reference_name_candidates_profiles",
      "_cad_basic_reference_name_candidates_points",
    ];
    const admission = createPythonAdmission({
      typingRoot: pythonTypingRoot,
    });

    for (const fixture of cases) {
      const name = `Name-${fixture.kind}`;
      const prepared = prepare(
        { kind: fixture.kind, name },
        { [name]: null },
        fixture.kind
      );
      const payloadSymbols = new Set(symbols(prepared.request.code));
      assert.ok(payloadSymbols.has(fixture.candidate), fixture.kind);
      for (const candidate of candidates) {
        if (candidate !== fixture.candidate)
          assert.equal(
            payloadSymbols.has(candidate),
            false,
            `${fixture.kind}: ${candidate}`
          );
      }
      assert.equal(
        payloadSymbols.has("_cad_basic_reference_name_candidates"),
        false
      );
      assert.equal(
        payloadSymbols.has("_cad_entity_candidate_bodies"),
        Boolean("bodies" in fixture && fixture.bodies)
      );
      assert.equal(payloadSymbols.has("_cad_kind"), false);
      assert.equal(payloadSymbols.has("_CAD_KINDS"), false);
      assert.equal(payloadSymbols.has("_cad_type"), false);
      if (fixture.kind === "component" || fixture.kind === "occurrence")
        assert.equal(payloadSymbols.has("_cad_items"), false, fixture.kind);
      assert.equal(
        classMethods(prepared.request.code).includes("entities"),
        false
      );
      assert.equal(
        classMethods(prepared.request.code).includes("proxy"),
        false
      );
      assert.deepEqual(
        functionBranches(prepared.request.code, fixture.candidate),
        []
      );
      if ("property" in fixture)
        assert.ok(
          prepared.request.code.includes(JSON.stringify(fixture.property))
        );

      const native = preparePinnedPython(
        prepared.request.code,
        prepared.request.document,
        prepared.request.resultMode,
        prepared.request.activateDocument,
        prepared.request.documentBinding,
        [],
        prepared.typeCheckPrelude
      );
      await admission.check(admission.prepare(native.admissionCode));
    }
  }
);

test(
  "unqualified physical and alias names use only canonical untyped candidates",
  { timeout: 60_000 },
  async () => {
    const cases = [
      { reference: "Part", snapshot: { Part: null } },
      { reference: "alias", snapshot: { alias: '"Part"', Part: null } },
    ] as const;
    const requiredCandidates = [
      "_cad_basic_reference_name_candidates_bodies",
      "_cad_basic_reference_name_candidates_collection",
      "_cad_basic_reference_name_candidates_points",
      "_cad_basic_reference_name_candidates_components",
      "_cad_basic_reference_name_candidates_occurrences",
    ];
    const excludedCandidates = [
      "_cad_basic_reference_name_candidates_parameters",
      "_cad_basic_reference_name_candidates_profiles",
      "_cad_basic_reference_name_candidates_body_subentities",
    ];
    const admission = createPythonAdmission({
      typingRoot: pythonTypingRoot,
    });

    for (const fixture of cases) {
      const prepared = prepareUnqualified(fixture.reference, fixture.snapshot);
      const payloadSymbols = new Set(symbols(prepared.request.code));
      for (const candidate of requiredCandidates)
        assert.ok(payloadSymbols.has(candidate), candidate);
      for (const candidate of excludedCandidates)
        assert.equal(payloadSymbols.has(candidate), false, candidate);
      assert.equal(
        payloadSymbols.has("_cad_basic_reference_name_candidates"),
        false
      );
      assert.equal(
        classMethods(prepared.request.code).includes("entities"),
        false
      );
      assert.equal(
        classMethods(prepared.request.code).includes("proxy"),
        false
      );
      assert.match(
        prepared.request.code,
        /matches\.extend\(_cad_basic_reference_name_candidates_bodies/
      );
      assert.match(
        prepared.request.code,
        /matches\.extend\(_cad_basic_reference_name_candidates_occurrences/
      );

      const native = preparePinnedPython(
        prepared.request.code,
        prepared.request.document,
        prepared.request.resultMode,
        prepared.request.activateDocument,
        prepared.request.documentBinding,
        [],
        prepared.typeCheckPrelude
      );
      await admission.check(admission.prepare(native.admissionCode));
    }
  }
);
