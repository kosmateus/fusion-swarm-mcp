import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadObservedBasicReferenceSourcePlan } from "../src/cad/basic-reference-plan";
import type { JsonValue } from "../src/contracts";
import {
  cadEntityContextMethodProjection,
  type CadEntityContextProjection,
} from "../src/cad/methods/shared/entity-context";
import {
  cadRootExpressionReferencePlan,
  type CadBasicReferencePlanner,
  type CadRootExpressionMethod,
  type CadRootReferencePlanEvidence,
} from "../src/cad/methods/shared/root-expression-facet";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const contextSourcePath = "src/cad/methods/shared/entity-context.py";
const facetSourcePath = "src/cad/methods/shared/root-expression-facet.py";
const contextSource = readFileSync(join(sourceRoot, contextSourcePath), "utf8");
const createWrapper = (
  methods: readonly CadRootExpressionMethod[],
  resolverSource: string
): string => {
  const expressions = methods
    .map((method) => `ctx.${method}(${method}_expression)`)
    .join(", ");
  return [
    resolverSource,
    `def _cad_root_expression_probe(doc: "adsk.core.Document",`,
    `                                  design: "adsk.fusion.Design",`,
    ...methods.map(
      (method) =>
        `                                  ${method}_expression: object,`
    ),
    `                                  ) -> 'tuple[${[...methods.map(() => "float"), "JsonRecord"].join(", ")}]':`,
    `    runtime_ctx = _CadQueryContext(doc, design, _cad_basic_reference_ref_root)`,
    '    ctx: "CadRootExpressionContext" = runtime_ctx',
    "    ctx.assert_identity()",
    "    entity = _cad_basic_reference_resolver(runtime_ctx, {'name': 'root'}, None)",
    `    result = (${expressions}, ctx.ref(entity))`,
    "    ctx.assert_identity()",
    "    return result",
    "",
  ].join("\n");
};

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

type TestReferencePlan = CadEntityContextProjection &
  CadRootReferencePlanEvidence;

const contextBindings = {
  basic_reference_aliases: null,
  track_profile_selections: null,
  track_reference_scope: null,
} as const;

const basicReferencePlanner: CadBasicReferencePlanner<
  Readonly<Record<string, unknown>>,
  TestReferencePlan
> = (
  reference,
  _snapshot,
  projectContext,
  _expectedKind,
  includeSerializer
) => {
  const isRoot =
    isRecord(reference) &&
    reference["name"] === "root" &&
    !Object.hasOwn(reference, "component") &&
    !Object.hasOwn(reference, "occurrence");
  const projection = projectContext(
    ["resolve", ...(includeSerializer ? ["ref"] : [])],
    contextBindings
  );
  return {
    ...projection,
    branches: [isRoot ? "root" : "name:Widget"],
    ...(includeSerializer
      ? {
          referenceSerializerSymbol: isRoot
            ? "_cad_basic_reference_ref_root"
            : "_cad_basic_reference_ref_full",
        }
      : {}),
  };
};

const prepareRootExpression = (
  methods: readonly CadRootExpressionMethod[],
  root = sourceRoot
) => {
  const plan = cadRootExpressionReferencePlan(
    { name: "root" } as JsonValue,
    {},
    cadEntityContextMethodProjection,
    cadObservedBasicReferenceSourcePlan,
    methods
  );
  const operation = "test.cad-root-expression-facet";
  return createCadRuntime({
    sourceRoot: root,
    methods: [
      {
        operation,
        roots: plan.roots,
        conditions: plan.conditions,
        definitions: plan.definitions,
        sources: plan.sources,
        typeCheckSources: plan.typeCheckSources,
        buildWrapper: () => createWrapper(methods, plan.resolverSource),
      },
    ],
    detachTypeCheckSources: true,
  }).prepare({
    operation,
    data: {},
    document: {
      name: "Root expression test",
      creationId: "root-expression-test",
    },
  });
};

const executeOracle = (code: string) =>
  spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      join(sourceRoot, "tests/fixtures/root-expression-facet-test.py"),
    ],
    { encoding: "utf8", input: code }
  );

const classMethods = (source: string, name: string): readonly string[] => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    `cls = next(node for node in ast.walk(tree) if isinstance(node, ast.ClassDef) and node.name == ${JSON.stringify(name)})`,
    "print(json.dumps([node.name for node in cls.body if isinstance(node, ast.FunctionDef)]))",
  ].join("\n");
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: source,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const classMethodSource = (
  source: string,
  className: string,
  methodName: string
): string => {
  const script = [
    "import ast, sys",
    "tree = ast.parse(sys.stdin.read())",
    `cls = next(node for node in ast.walk(tree) if isinstance(node, ast.ClassDef) and node.name == ${JSON.stringify(className)})`,
    `method = next(node for node in cls.body if isinstance(node, ast.FunctionDef) and node.name == ${JSON.stringify(methodName)})`,
    "print(ast.unparse(method))",
  ].join("\n");
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: source,
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trimEnd();
};

const moduleSymbols = (source: string): readonly string[] => {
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
    input: source,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const assertMinimalExpressionMethodProjection = (
  payload: string,
  methods: readonly CadRootExpressionMethod[]
) => {
  assert.deepEqual(classMethods(payload, "_CadQueryContext"), [
    "_expression_text",
    "_expression_require_explicit_units",
    "_expression_dimensional",
    ...(methods.includes("length") ? ["length"] : []),
    ...(methods.includes("angle") ? ["angle"] : []),
  ]);
  assert.match(
    classMethodSource(payload, "_CadQueryContext", "_expression_text"),
    /if not isinstance\(expression, str\) or not expression\.strip\(\)/
  );
  assert.match(
    classMethodSource(
      payload,
      "_CadQueryContext",
      "_expression_require_explicit_units"
    ),
    /not any/
  );
  assert.match(
    classMethodSource(
      payload,
      "_CadQueryContext",
      "_expression_require_explicit_units"
    ),
    /w not in constants/
  );
  assert.doesNotMatch(
    classMethodSource(
      payload,
      "_CadQueryContext",
      "_expression_require_explicit_units"
    ),
    /unitless/
  );
  const dimensionalSource = classMethodSource(
    payload,
    "_CadQueryContext",
    "_expression_dimensional"
  );
  assert.match(
    dimensionalSource,
    /manager\.isValidExpression\(expression, units\)/
  );
  assert.match(
    dimensionalSource,
    /manager\.isValidExpression\(expression, _CAD_UNITLESS\)/
  );
  assert.match(
    dimensionalSource,
    /manager\.evaluateExpression\(expression, units\)/
  );
  assert.match(dimensionalSource, /math\.isfinite\(value\)/);
  assert.doesNotMatch(
    dimensionalSource,
    /unitless:\s*bool|units is not None|candidates|_CAD_UNITLESS\]/
  );
  assert.doesNotMatch(payload, /def _expression\(/);
  if (methods.includes("length"))
    assert.match(
      classMethodSource(payload, "_CadQueryContext", "length"),
      /return self\._expression_dimensional\(expression, ['"]cm['"]\)/
    );
  else assert.doesNotMatch(payload, /def length\(/);
  if (methods.includes("angle"))
    assert.match(
      classMethodSource(payload, "_CadQueryContext", "angle"),
      /return self\._expression_dimensional\(expression, ['"]rad['"]\)/
    );
  else assert.doesNotMatch(payload, /def angle\(/);
};

const assertMinimalRootExpressionPayload = (
  payload: string,
  methods: readonly CadRootExpressionMethod[]
) => {
  assert.deepEqual(moduleSymbols(payload), [
    "CadContext",
    "_cad_cast",
    "re",
    "_CAD_UNITLESS",
    "math",
    "_CadQueryContext",
    "_cad_basic_reference_root",
    "_cad_basic_reference_ref_root",
    "_cad_basic_reference_resolver",
    "_cad_root_expression_probe",
  ]);
  assert.deepEqual(classMethods(payload, "CadContext"), [
    "__init__",
    "assert_identity",
    "ref",
  ]);
  assert.doesNotMatch(
    classMethodSource(payload, "CadContext", "__init__"),
    /basic_reference_resolver|_basic_reference_resolver/
  );
  assert.doesNotMatch(payload, /_cad_basic_reference_data/);
  assertMinimalExpressionMethodProjection(payload, methods);
  assert.match(payload, /def _cad_basic_reference_resolver/);
  assert.match(payload, /_cad_basic_reference_root\(ctx\)/);
  assert.match(payload, /ctx\.ref\(entity\)/);
};

const createMutatedSourceRoot = (source: string): string => {
  const root = mkdtempSync(join(tmpdir(), "cad-root-expression-"));
  const context = join(root, contextSourcePath);
  const facet = join(root, facetSourcePath);
  const extractor = join(root, "src/cad/payload_definitions.py");
  mkdirSync(dirname(context), { recursive: true });
  copyFileSync(join(sourceRoot, "src/cad/payload_definitions.py"), extractor);
  copyFileSync(join(sourceRoot, facetSourcePath), facet);
  writeFileSync(context, source);
  return root;
};

const checkStrictAdmission = async (
  prepared: ReturnType<typeof prepareRootExpression>
) => {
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
  assert.ok(
    native.code.includes(
      `compile(${JSON.stringify(prepared.request.code)}, "<swarm-caller>"`
    ),
    "Native must compile the exact inspected caller payload"
  );
  const admission = createPythonAdmission({
    typingRoot: join(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(native.admissionCode));
};

test("adds canonical length and angle methods only after exact root-plan proof", () => {
  const calls: string[] = [];
  const planner: CadBasicReferencePlanner<
    Readonly<Record<string, unknown>>,
    TestReferencePlan
  > = (...args) => {
    calls.push("plan");
    return basicReferencePlanner(...args);
  };

  const root = cadRootExpressionReferencePlan(
    { name: "root" },
    {},
    cadEntityContextMethodProjection,
    planner,
    ["length", "angle"]
  );
  assert.equal(calls.length, 2);
  assert.deepEqual(root.branches, ["root"]);
  assert.equal(root.referenceSerializerSymbol, "_cad_basic_reference_ref_root");
  const rootContext = root.sources.find(
    ({ symbol }) => symbol === "_CadQueryContext"
  );
  assert.deepEqual(rootContext?.members, [
    "length",
    "_expression_dimensional",
    "_expression_text",
    "_expression_require_explicit_units",
    "angle",
  ]);
  const basicContext = root.sources.find(
    ({ symbol }) => symbol === "CadContext"
  );
  assert.deepEqual(basicContext?.members, [
    "__init__",
    "assert_identity",
    "ref",
  ]);
  assert.equal(
    root.sources.some(
      ({ symbol, members }) =>
        symbol === "CadContext" && (members ?? []).includes("resolve")
    ),
    false
  );
  assert.deepEqual(
    root.typeCheckSources.find(
      ({ symbol }) => symbol === "CadRootExpressionContext"
    )?.typingMembers,
    ["assert_identity", "ref", "length", "angle"]
  );
  const genericContextType = root.typeCheckSources.find(
    ({ id }) => id === "shared.entity-context.type-check.CadContext"
  );
  assert.equal(genericContextType?.typingMembers?.includes("length"), false);
  assert.equal(genericContextType?.typingMembers?.includes("angle"), false);

  calls.length = 0;
  const named = cadRootExpressionReferencePlan(
    { name: "Widget" },
    {},
    cadEntityContextMethodProjection,
    planner,
    ["length", "angle"]
  );
  assert.equal(calls.length, 1);
  assert.deepEqual(named.branches, ["name:Widget"]);
  assert.equal(
    named.referenceSerializerSymbol,
    "_cad_basic_reference_ref_full"
  );
  assert.equal(
    named.sources.some(
      ({ symbol, members }) =>
        symbol === "_CadQueryContext" &&
        (members ?? []).some((member) =>
          ["_expression", "length", "angle"].includes(member)
        )
    ),
    false
  );
});

test("prepared root caller contains only the selected canonical expression closure", async () => {
  const prepared = prepareRootExpression(["length", "angle"]);
  const payload = prepared.request.code;

  assertMinimalRootExpressionPayload(payload, ["length", "angle"]);
  for (const unnecessary of ["describe", "point"])
    assert.doesNotMatch(payload, new RegExp(`def ${unnecessary}\\(`));
  assert.ok(prepared.typeCheckPrelude);
  assert.deepEqual(
    classMethods(prepared.typeCheckPrelude, "CadRootExpressionContext"),
    ["assert_identity", "ref", "length", "angle"]
  );
  await checkStrictAdmission(prepared);

  const result = executeOracle(payload);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Ran 5 tests/);
});

test("each root capability remains independently minimal", async () => {
  for (const [method, expectedMethods, absentMethod] of [
    [
      "length",
      [
        "_expression_text",
        "_expression_require_explicit_units",
        "_expression_dimensional",
        "length",
      ],
      "angle",
    ],
    [
      "angle",
      [
        "_expression_text",
        "_expression_require_explicit_units",
        "_expression_dimensional",
        "angle",
      ],
      "length",
    ],
  ] as const) {
    const prepared = prepareRootExpression([method]);
    assertMinimalRootExpressionPayload(prepared.request.code, [method]);
    assert.ok(prepared.typeCheckPrelude);
    assert.deepEqual(
      classMethods(prepared.request.code, "_CadQueryContext"),
      expectedMethods
    );
    assert.doesNotMatch(
      prepared.request.code,
      new RegExp(`def ${absentMethod}\\(`)
    );
    assert.deepEqual(
      classMethods(prepared.typeCheckPrelude ?? "", "CadRootExpressionContext"),
      ["assert_identity", "ref", method]
    );
    await checkStrictAdmission(prepared);
    const result = executeOracle(prepared.request.code);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /Ran 5 tests/);
  }
});

test("independent oracle rejects payloads missing canonical expression guards", () => {
  const mutations = [
    contextSource.replace(
      "        if not any(w not in constants for w in words):\n",
      "        if False:\n"
    ),
    contextSource.replace(
      "        if manager.isValidExpression(expression, _CAD_UNITLESS):\n",
      "        if False:\n"
    ),
    contextSource.replace(
      "        if not math.isfinite(value):\n",
      "        if False:\n"
    ),
  ];

  for (const mutated of mutations) {
    assert.notEqual(mutated, contextSource);
    const root = createMutatedSourceRoot(mutated);
    try {
      const prepared = prepareRootExpression(["length", "angle"], root);
      const result = executeOracle(prepared.request.code);
      assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`);
      assert.match(result.stderr, /FAILED \(failures=[1-9]/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("reference-plan evidence does not accept a root branch with a full serializer", () => {
  const unsafePlanner: CadBasicReferencePlanner<
    Readonly<Record<string, unknown>>,
    TestReferencePlan
  > = (
    reference,
    snapshot,
    projectContext,
    expectedKind,
    includeSerializer
  ) => {
    const plan = basicReferencePlanner(
      reference,
      snapshot,
      projectContext,
      expectedKind,
      includeSerializer
    );
    return {
      ...plan,
      referenceSerializerSymbol: "_cad_basic_reference_ref_full",
    };
  };
  const plan = cadRootExpressionReferencePlan(
    { name: "root" },
    {},
    cadEntityContextMethodProjection,
    unsafePlanner,
    ["length"]
  );
  assert.deepEqual(plan.branches, ["root"]);
  assert.equal(
    plan.sources.some(
      ({ symbol, members }) =>
        symbol === "_CadQueryContext" && (members ?? []).includes("length")
    ),
    false
  );

  const multiBranchPlanner: CadBasicReferencePlanner<
    Readonly<Record<string, unknown>>,
    TestReferencePlan
  > = (...args) => ({
    ...basicReferencePlanner(...args),
    branches: ["root", "name:Widget"],
    referenceSerializerSymbol: "_cad_basic_reference_ref_root",
  });
  const multiBranch = cadRootExpressionReferencePlan(
    { name: "root" },
    {},
    cadEntityContextMethodProjection,
    multiBranchPlanner,
    ["angle"]
  );
  assert.equal(
    multiBranch.sources.some(
      ({ symbol, members }) =>
        symbol === "_CadQueryContext" && (members ?? []).includes("angle")
    ),
    false
  );
});
