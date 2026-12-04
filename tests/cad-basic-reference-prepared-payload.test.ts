import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import type { JsonValue } from "../src/contracts";
import { createCadRuntime } from "../src/cad";
import { cadObservedBasicReferenceSourcePlan } from "../src/cad/basic-reference-plan";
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

const planFor = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  expectedKind?: string,
  includeReferenceSerializer = false,
  referenceSerializerKind?: string,
  useRootCandidateSources = false
) =>
  cadObservedBasicReferenceSourcePlan(
    reference,
    snapshot,
    cadEntityContextMethodProjection,
    expectedKind,
    includeReferenceSerializer,
    referenceSerializerKind,
    { useRootCandidateSources }
  );

const methodFor = (
  snapshot: CadAliasSnapshot,
  expectedKind: string | undefined,
  includeReferenceSerializer = false,
  useRootCandidateSources = false
): CadMethodModule => ({
  operation,
  roots: (input) => [
    ...planFor(
      input.data,
      snapshot,
      expectedKind,
      includeReferenceSerializer,
      undefined,
      useRootCandidateSources
    ).roots,
    "json",
  ],
  conditions: (input) =>
    planFor(
      input.data,
      snapshot,
      expectedKind,
      includeReferenceSerializer,
      undefined,
      useRootCandidateSources
    ).conditions,
  definitions: cadEntityContextDefinitions,
  sources: cadEntityContextSources,
  selectSourcePlan: (input) => {
    const plan = planFor(
      input.data,
      snapshot,
      expectedKind,
      includeReferenceSerializer,
      undefined,
      useRootCandidateSources
    );
    return { definitions: plan.definitions, sources: plan.sources };
  },
  typeCheckSources: (input) =>
    planFor(
      input.data,
      snapshot,
      expectedKind,
      includeReferenceSerializer,
      undefined,
      useRootCandidateSources
    ).typeCheckSources,
  buildWrapper: (input: CadMethodBuildInput) => {
    const plan = planFor(
      input.data,
      snapshot,
      expectedKind,
      includeReferenceSerializer,
      undefined,
      useRootCandidateSources
    );
    const dataType = Array.isArray(input.data)
      ? "list[JsonValue]"
      : "JsonObject";
    const resolveSource = Array.isArray(input.data)
      ? "for reference in data:\n    ctx.resolve(reference, None)"
      : `${includeReferenceSerializer ? "entity = " : ""}ctx.resolve(data, ${expectedKind === undefined ? "None" : JSON.stringify(expectedKind)})`;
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
      ...(includeReferenceSerializer
        ? ["ctx.ref(entity)", "ctx.assert_identity()"]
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
  useRootCandidateSources = false
) =>
  createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      methodFor(
        snapshot,
        expectedKind,
        includeReferenceSerializer,
        useRootCandidateSources
      ),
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
  useRootCandidateSources = false
) => prepareFor(reference, snapshot, undefined, false, useRootCandidateSources);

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
    "tree = ast.parse(sys.stdin.read())",
    "fn = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == sys.argv[1])",
    "print(ast.unparse(fn))",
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
  return result.stdout.trim();
};

const classMethodSource = (
  code: string,
  className: string,
  methodName: string
): string => {
  const script = [
    "import ast, sys",
    "tree = ast.parse(sys.stdin.read())",
    "cls = next(node for node in tree.body if isinstance(node, ast.ClassDef) and node.name == sys.argv[1])",
    "method = next(node for node in cls.body if isinstance(node, ast.FunctionDef) and node.name == sys.argv[2])",
    "print(ast.unparse(method))",
  ].join("\n");
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", script, className, methodName],
    {
      encoding: "utf8",
      input: code,
    }
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};

const embeddedCaller = (source: string): string => {
  const match =
    /exec\(compile\(("(?:\\.|[^"\\])*"), "<swarm-caller>", "exec"\),/.exec(
      source
    );
  assert.ok(match);
  return JSON.parse(match[1]!) as string;
};

const runFaceSerializer = (source: string): unknown => {
  const result = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      resolve("tests/fixtures/basic-reference-face-serializer-run.py"),
    ],
    {
      encoding: "utf8",
      input: JSON.stringify({ source }),
    }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as unknown;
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
      typingRoot: resolve("runtime/python/typing"),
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
    assert.ok(!payloadSymbols.includes("_cad_basic_reference_ref_face"));
    assert.doesNotMatch(
      prepared.request.code,
      /_scope|def proxy\(|def entities\(|self\.(?:component|occurrence|_profile_selections)|basic_reference_aliases/
    );
    assert.match(prepared.request.code, /ctx\.assert_identity\(\)/);
    assert.match(prepared.request.code, /ctx\.ref\(entity\)/);
    assert.equal(
      (prepared.request.code.match(/ctx\.assert_identity\(\)/g) ?? []).length,
      2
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
      typingRoot: resolve("runtime/python/typing"),
    });
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
);

test(
  "prepared scoped root resolves its explicit owner before the root branch",
  { timeout: 120_000 },
  async () => {
    const prepared = prepareFor(
      { kind: "component", name: "root", component: "Owner" },
      { Owner: null },
      "component"
    );
    const code = prepared.request.code;
    const resolver = functionSource(code, "_cad_basic_reference_resolver");

    assert.match(
      resolver,
      /if data\.get\('component'\) is not None or data\.get\('occurrence'\) is not None/
    );
    assert.ok(
      resolver.indexOf("_cad_basic_reference_scope(ctx, data)") <
        resolver.indexOf("_cad_basic_reference_root(ctx)")
    );
    assert.match(code, /Component and occurrence contexts disagree/);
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
      typingRoot: resolve("runtime/python/typing"),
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
    const prepared = prepareUnqualified(references, snapshot, true);

    assert.deepEqual(
      functionBranches(prepared.request.code, "_cad_basic_reference_resolver"),
      ["name == 'Body' and kind == 'body'", "name == 'Face' and kind == 'face'"]
    );
    const payloadSymbols = new Set(symbols(prepared.request.code));
    assert.ok(
      payloadSymbols.has("_cad_basic_reference_name_candidates_bodies_root")
    );
    assert.ok(
      payloadSymbols.has(
        "_cad_basic_reference_name_candidates_body_subentities_root"
      )
    );
    assert.ok(
      !payloadSymbols.has("_cad_basic_reference_name_candidates_bodies")
    );
    assert.ok(
      !payloadSymbols.has(
        "_cad_basic_reference_name_candidates_body_subentities"
      )
    );
    assert.ok(!payloadSymbols.has("_cad_basic_reference_scope"));
    assert.ok(!payloadSymbols.has("_cad_entity_candidate_bodies"));
    assert.ok(!payloadSymbols.has("_cad_items"));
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
      typingRoot: resolve("runtime/python/typing"),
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
      typingRoot: resolve("runtime/python/typing"),
    });
    await admission.check(admission.prepare(native.admissionCode));
  }
);

test(
  "prepared token-only references exclude scope, kind discovery, proxy, and other token branches",
  { timeout: 120_000 },
  async () => {
    const cases = [
      {
        reference: { kind: "body", token: "body-token" },
        expectedKind: "body",
        typed: true,
      },
      {
        reference: { token: "radius-target" },
        expectedKind: undefined,
        typed: false,
      },
    ] as const;
    const admission = createPythonAdmission({
      typingRoot: resolve("runtime/python/typing"),
    });

    for (const fixture of cases) {
      const prepared = prepareFor(
        [fixture.reference],
        {},
        fixture.expectedKind
      );
      const code = prepared.request.code;
      const payloadSymbols = new Set(symbols(code));
      const resolver = functionSource(code, "_cad_basic_reference_resolver");

      assert.ok(payloadSymbols.has("_cad_basic_reference_token_candidates"));
      for (const unnecessary of [
        "_cad_basic_reference_token",
        "_cad_basic_reference_input",
        "_cad_basic_reference_scope",
        "_cad_owner",
        "_cad_kind",
        "_CAD_KINDS",
        "_cad_entity_proxy",
        "_cad_basic_reference_name_candidates",
        "_cad_basic_reference_profile",
      ])
        assert.equal(payloadSymbols.has(unnecessary), false, unnecessary);
      assert.equal(payloadSymbols.has("_cad_type"), fixture.typed);
      assert.match(
        code,
        /findEntityByToken\(_cad_cast\('str', data\['token'\]\)\)/
      );
      assert.match(code, /_cad_unique\(candidates, 'Entity token'\)/);
      assert.doesNotMatch(
        code,
        /allOccurrences|createForAssemblyContext|data\.get\('path'\)|data\['component'\]|data\['occurrence'\]/
      );
      assert.match(code, /ctx\.assert_identity\(\)/);
      assert.match(resolver, /_cad_basic_reference_token_candidates/);
      assert.match(resolver, /_cad_unique\(candidates, 'Entity token'\)/);
      assert.equal(resolver.includes("_cad_type"), fixture.typed);
      assert.doesNotMatch(
        resolver,
        /_cad_basic_reference_token_path|_cad_basic_reference_token_scope|_cad_basic_reference_token_proxy|_cad_basic_reference_scope/
      );

      const native = preparePinnedPython(
        code,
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
  "prepared token path, explicit owner, and occurrence proxy payloads select only required guards",
  { timeout: 120_000 },
  async () => {
    const cases = [
      {
        reference: {
          kind: "body",
          token: "body-token",
          path: "Assembly:1+Part:1",
        },
        snapshot: {},
        required: [
          "_cad_basic_reference_token_path",
          "ctx.root.allOccurrences",
          "entity.fullPathName",
        ],
        forbidden: [
          "_cad_basic_reference_scope",
          "_cad_basic_reference_token_scope",
          "_cad_basic_reference_token_proxy",
          "_cad_owner",
          "_cad_entity_proxy",
        ],
        mutation:
          "candidates = _cad_basic_reference_token_path(ctx, data, candidates)",
      },
      {
        reference: {
          kind: "body",
          token: "body-token",
          component: "Owner",
        },
        snapshot: { Owner: null },
        required: [
          "_cad_basic_reference_scope",
          "_cad_basic_reference_token_body_scope",
          "_cad_basic_reference_body_owner",
          "Component and occurrence contexts disagree",
        ],
        forbidden: [
          "_cad_basic_reference_token_path",
          "_cad_basic_reference_token_scope",
          "_cad_basic_reference_token_proxy",
          "_cad_entity_proxy",
          "_cad_owner",
          "_cad_kind",
          "_CAD_KINDS",
          "allOccurrences",
        ],
        mutation:
          "candidates = _cad_basic_reference_token_body_scope(candidates, component)",
      },
      {
        reference: {
          kind: "body",
          token: "body-token",
          occurrence: { kind: "occurrence", token: "occurrence-token" },
        },
        snapshot: {},
        required: [
          "_cad_basic_reference_scope",
          "_cad_basic_reference_token_body_scope",
          "_cad_entity_proxy",
          "createForAssemblyContext",
          "Entity cannot be represented in the requested occurrence context",
          "Component and occurrence contexts disagree",
        ],
        forbidden: [
          "_cad_basic_reference_token_path",
          "_cad_basic_reference_token_proxy",
          "_cad_basic_reference_profile",
          "_cad_basic_reference_ref_full",
        ],
        mutation:
          "entity = _cad_entity_proxy(entity, _cad_cast('adsk.fusion.Occurrence', occurrence))",
      },
    ] as const;
    const admission = createPythonAdmission({
      typingRoot: resolve("runtime/python/typing"),
    });

    for (const fixture of cases) {
      const prepared = prepareFor(fixture.reference, fixture.snapshot, "body");
      const code = prepared.request.code;
      const resolver = functionSource(code, "_cad_basic_reference_resolver");
      for (const fragment of fixture.required)
        assert.ok(code.includes(fragment), fragment);
      for (const fragment of fixture.forbidden)
        assert.equal(code.includes(fragment), false, fragment);
      assert.equal(resolver.includes(fixture.mutation), true);
      const mutated = code.replace(fixture.mutation, "");
      assert.throws(() => {
        assert.ok(
          mutated.includes(fixture.mutation),
          `Missing required payload fragment: ${fixture.mutation}`
        );
      }, /Missing required payload fragment/);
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
      await admission.check(admission.prepare(native.admissionCode));
    }
  }
);

test(
  "prepared body serializer preserves owner and occurrence identity without profile or sketch handling",
  { timeout: 120_000 },
  async () => {
    const reference = { token: "body-token" };
    const prepared = prepareFor(reference, {}, "body", true);
    const code = prepared.request.code;
    const payloadSymbols = new Set(symbols(code));
    const serializer = functionSource(code, "_cad_basic_reference_ref_body");

    assert.ok(payloadSymbols.has("_cad_basic_reference_ref_body"));
    assert.equal(payloadSymbols.has("_cad_basic_reference_ref_full"), false);
    for (const unnecessary of ["_cad_kind", "_CAD_KINDS", "_cad_owner"])
      assert.equal(payloadSymbols.has(unnecessary), false, unnecessary);
    assert.equal(payloadSymbols.has("_cad_basic_reference_profile"), false);
    assert.equal(
      payloadSymbols.has("_cad_basic_reference_profile_token_check"),
      false
    );
    assert.deepEqual(classMethods(code), [
      "__init__",
      "assert_identity",
      "resolve",
      "_cad_resolve_basic_reference",
      "ref",
    ]);
    assert.doesNotMatch(serializer, /profile|sketch/i);
    for (const fragment of [
      "if entity == ctx.root",
      "_cad_type(entity) != 'BRepBody'",
      "_cad_basic_reference_body_owner(entity)",
      "component_reference(owner)",
      "occurrence_reference(occurrence)",
      "result['path']",
    ])
      assert.ok(serializer.includes(fragment), fragment);
    assert.match(code, /ctx\.assert_identity\(\)/);
    assert.match(code, /ctx\.ref\(entity\)/);

    const mutation = "result['path'] = occurrence.fullPathName";
    assert.ok(serializer.includes(mutation));
    assert.throws(() => {
      assert.ok(
        serializer.replace(mutation, "").includes(mutation),
        `Missing required payload fragment: ${mutation}`
      );
    }, /Missing required payload fragment/);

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
      typingRoot: resolve("runtime/python/typing"),
    });
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
);

test(
  "prepared alias graph retains scoped token resolution and exact alias guards",
  { timeout: 120_000 },
  async () => {
    const snapshot = {
      alias: JSON.stringify({
        kind: "body",
        token: "body-token",
        component: "Owner",
      }),
      Owner: null,
    };
    const prepared = prepareFor("alias", snapshot, "body");
    const code = prepared.request.code;
    const payloadSymbols = new Set(symbols(code));

    for (const required of [
      "_cad_basic_reference_name_alias",
      "_cad_basic_reference_name_present_snapshot",
      "_cad_basic_reference_name_alias_target",
      "_cad_basic_reference_token_candidates",
      "_cad_basic_reference_token_body_scope",
      "_cad_basic_reference_scope",
      "_cad_owner",
    ])
      assert.ok(payloadSymbols.has(required), required);
    for (const unnecessary of [
      "_cad_basic_reference_token_path",
      "_cad_basic_reference_token_proxy",
      "_cad_basic_reference_profile",
      "_cad_basic_reference_ref_full",
    ])
      assert.equal(payloadSymbols.has(unnecessary), false, unnecessary);
    assert.match(code, /basic_reference_aliases/);
    assert.match(code, /Entity alias changed after its reference snapshot/);
    assert.match(code, /Component and occurrence contexts disagree/);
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
      typingRoot: resolve("runtime/python/typing"),
    });
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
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
      typingRoot: resolve("runtime/python/typing"),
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
      typingRoot: resolve("runtime/python/typing"),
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
      typingRoot: resolve("runtime/python/typing"),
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

test("observed face source plan selects a face serializer without profile state", () => {
  const plan = planFor({ token: "radius-target" }, {}, "face", true);

  assert.deepEqual(plan.branches, ["token"]);
  assert.equal(plan.referenceSerializerSymbol, "_cad_basic_reference_ref_face");
  assert.equal(plan.trackProfileSelections, false);
  assert.ok(plan.roots.includes("_cad_basic_reference_ref_face"));
  assert.equal(plan.roots.includes("_cad_basic_reference_ref_full"), false);
  assert.equal(plan.roots.includes("_cad_basic_reference_profile"), false);
  assert.equal(plan.roots.includes("_cad_basic_reference_scope"), false);

  const explicitlyTyped = planFor(
    { kind: "face", token: "radius-target" },
    {},
    undefined,
    true
  );
  assert.equal(
    explicitlyTyped.referenceSerializerSymbol,
    "_cad_basic_reference_ref_face"
  );
  assert.match(explicitlyTyped.resolverSource, /_cad_kind\(entity\) == kind/);

  const scoped = planFor(
    {
      kind: "face",
      token: "radius-target",
      path: "Assembly:1+Part:2",
      component: { kind: "component", token: "part-token" },
      occurrence: { kind: "occurrence", token: "occurrence-token" },
    },
    {},
    undefined,
    true
  );
  assert.equal(
    scoped.referenceSerializerSymbol,
    "_cad_basic_reference_ref_face"
  );
  for (const required of [
    "_cad_basic_reference_scope",
    "_cad_basic_reference_token_path",
    "_cad_basic_reference_token_scope",
    "_cad_basic_reference_token_proxy",
  ])
    assert.ok(scoped.roots.includes(required), required);
  assert.equal(scoped.roots.includes("_cad_basic_reference_ref_full"), false);

  const independentlyObservedOutputKind = planFor(
    { token: "radius-target" },
    {},
    undefined,
    true,
    "face"
  );
  assert.equal(
    independentlyObservedOutputKind.referenceSerializerSymbol,
    "_cad_basic_reference_ref_face"
  );
});

test(
  "prepared body serializer preserves owner and occurrence identity without profile or sketch handling",
  { timeout: 120_000 },
  async () => {
    const reference = { token: "body-token" };
    const prepared = prepareFor(reference, {}, "body", true);
    const code = prepared.request.code;
    const payloadSymbols = new Set(symbols(code));
    const serializer = functionSource(code, "_cad_basic_reference_ref_body");

    assert.ok(payloadSymbols.has("_cad_basic_reference_ref_body"));
    assert.equal(payloadSymbols.has("_cad_basic_reference_ref_full"), false);
    assert.equal(payloadSymbols.has("_cad_basic_reference_ref_face"), false);
    for (const unnecessary of ["_cad_kind", "_CAD_KINDS", "_cad_owner"])
      assert.equal(payloadSymbols.has(unnecessary), false, unnecessary);
    assert.equal(payloadSymbols.has("_cad_basic_reference_profile"), false);
    assert.equal(
      payloadSymbols.has("_cad_basic_reference_profile_token_check"),
      false
    );
    assert.deepEqual(classMethods(code), [
      "__init__",
      "assert_identity",
      "resolve",
      "_cad_resolve_basic_reference",
      "ref",
    ]);
    assert.doesNotMatch(serializer, /profile|sketch/i);
    for (const fragment of [
      "if entity == ctx.root",
      "_cad_type(entity) != 'BRepBody'",
      "_cad_basic_reference_body_owner(entity)",
      "component_reference(owner)",
      "occurrence_reference(occurrence)",
      "result['path']",
    ])
      assert.ok(serializer.includes(fragment), fragment);
    assert.match(code, /ctx\.assert_identity\(\)/);
    assert.match(code, /ctx\.ref\(entity\)/);

    const mutation = "result['path'] = occurrence.fullPathName";
    assert.ok(serializer.includes(mutation));
    assert.throws(() => {
      assert.ok(
        serializer.replace(mutation, "").includes(mutation),
        `Missing required payload fragment: ${mutation}`
      );
    }, /Missing required payload fragment/);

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
      typingRoot: resolve("runtime/python/typing"),
    });
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
);

test(
  "prepared face Caller and Native use only the face serializer and preserve identity",
  { timeout: 120_000 },
  async () => {
    const prepared = prepareFor({ token: "radius-target" }, {}, "face", true);
    const code = prepared.request.code;
    const serializer = functionSource(code, "_cad_basic_reference_ref_face");
    const assertFaceSerializer = (source: string): void => {
      for (const fragment of [
        "entity == ctx.root",
        "_cad_basic_reference_ref_root(ctx, entity)",
        "_cad_type(entity) != 'BRepFace'",
        "Expected a face reference",
        "getattr(entity, 'nativeObject', None) or entity",
        "getattr(native, 'body', None)",
        "getattr(body, 'parentComponent', None)",
        "component_reference(owner)",
        "occurrence_reference(occurrence)",
        "getattr(occurrence, 'nativeObject', None) or occurrence",
        "result['path'] = occurrence.fullPathName",
      ])
        assert.ok(
          source.includes(fragment),
          `Missing required face serializer fragment: ${fragment}`
        );
      assert.doesNotMatch(
        source,
        /_cad_basic_reference_ref_full|profile_selections|_cad_owner|_cad_kind|_CAD_KINDS/
      );
    };

    assert.deepEqual(classMethods(code), [
      "__init__",
      "assert_identity",
      "resolve",
      "_cad_resolve_basic_reference",
      "ref",
    ]);
    assert.deepEqual(classMethodArguments(code, "__init__"), [
      "self",
      "doc",
      "design",
      "basic_reference_resolver",
      "basic_reference_serializer",
    ]);
    const identityGuard = classMethodSource(
      code,
      "CadContext",
      "assert_identity"
    );
    assert.match(identityGuard, /self\.doc\.isValid/);
    assert.match(identityGuard, /self\.design\.parentDocument != self\.doc/);
    assert.equal((code.match(/ctx\.assert_identity\(\)/g) ?? []).length, 2);
    assert.doesNotMatch(
      code,
      /_cad_basic_reference_ref_full|_cad_basic_reference_profile|profile_selections|_cad_owner/
    );
    assert.doesNotMatch(
      functionSource(code, "_cad_basic_reference_resolver"),
      /_cad_basic_reference_(?:scope|token_path|token_proxy)|component|occurrence|path/
    );
    assertFaceSerializer(serializer);
    assert.throws(
      () =>
        assertFaceSerializer(
          serializer.replace("result['path'] = occurrence.fullPathName", "")
        ),
      /Missing required face serializer fragment/
    );
    assert.throws(
      () => assertFaceSerializer(`${serializer}\n    profile_selections = []`),
      /expected to not match/
    );
    assert.deepEqual(runFaceSerializer(code), {
      root: { kind: "component", name: "root" },
      native: {
        token: "face-token",
        kind: "face",
        name: "Front face",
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
      },
      proxy: {
        token: "face-token",
        kind: "face",
        name: "Front face",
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
          token: "face-occurrence-token",
          kind: "occurrence",
          name: "Face occurrence",
          component: {
            token: "part-token",
            kind: "component",
            name: "Part",
          },
          path: "Assembly:1+Part:2",
        },
      },
      rootOwner: {
        token: "root-face-token",
        kind: "face",
        name: "Root face",
        component: { kind: "component", name: "root" },
      },
      invalid: {
        name: "ValueError",
        message: "Expected a face reference",
      },
    });

    const native = preparePinnedPython(
      code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    const nativeCaller = embeddedCaller(native.code);
    assertFaceSerializer(
      functionSource(nativeCaller, "_cad_basic_reference_ref_face")
    );
    assert.equal(
      classMethodSource(nativeCaller, "CadContext", "assert_identity"),
      identityGuard
    );
    assert.equal(
      (nativeCaller.match(/ctx\.assert_identity\(\)/g) ?? []).length,
      2
    );
    assert.doesNotMatch(
      nativeCaller,
      /_cad_basic_reference_ref_full|_cad_basic_reference_profile|profile_selections|_cad_owner/
    );
    const admission = createPythonAdmission({
      typingRoot: resolve("runtime/python/typing"),
    });
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
);

test("untyped serialization fails closed until a method supplies an observed kind capability", () => {
  assert.throws(
    () =>
      cadObservedBasicReferenceSourcePlan(
        { token: "radius-target" },
        {},
        cadEntityContextMethodProjection,
        undefined,
        true
      ),
    /requires a method-owned observed kind/
  );
});
