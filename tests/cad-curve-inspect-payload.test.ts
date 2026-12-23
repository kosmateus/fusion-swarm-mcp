import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  createCadCurveInspectMethod,
  createCadObservedCurveInspectPlanner,
} from "../src/cad/methods/curve-inspect";
import type {
  CadObservedRoot,
  CadObservedStep,
} from "../src/cad/observed-advance";
import { decodeExecuteRequest, type JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const fixture = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/curve-inspect-oracle.json"),
    "utf8"
  )
) as {
  readonly input: JsonValue;
};
const document = {
  name: "Curve inspect oracle",
  creationId: "curve-inspect-oracle",
};
interface TestObservedSlot {
  readonly kind: string;
  readonly objectType: string;
  readonly token: string | null;
  readonly name: string | null;
}

const fixtureObservedSlots = [
  {
    kind: "sketch",
    objectType: "adsk::fusion::Sketch",
    token: "sketch-token",
    name: "Profile",
  },
  {
    kind: "SketchLine",
    objectType: "adsk::fusion::SketchLine",
    token: "curve-token",
    name: "Line",
  },
] as const;

const isJsonObject = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

const observedRoot = (
  data: JsonValue,
  requestId = "curve-inspect-payload-root"
): CadObservedRoot => ({
  clientId: "curve-inspect-payload-test",
  requestId,
  buildId: "curve-inspect-payload-build",
  input: {
    operation: "curve.inspect",
    data,
    document,
  },
});

const typeCheckPrelude = (prepared: object): string => {
  if (
    !("typeCheckPrelude" in prepared) ||
    typeof prepared.typeCheckPrelude !== "string" ||
    !prepared.typeCheckPrelude.trim()
  )
    throw new Error("Observed curve child has no detached type-check prelude");
  return prepared.typeCheckPrelude;
};

const kindObservation = (
  root: CadObservedRoot,
  slots: readonly {
    readonly kind: string;
    readonly objectType: string;
    readonly token: string | null;
    readonly name: string | null;
  }[],
  queryFacts: readonly JsonValue[] = [],
  aliasFacts: readonly (readonly [string, string | null])[] = []
): JsonValue => {
  const data = root.input.data as {
    readonly sketch: JsonValue;
    readonly entities: readonly JsonValue[];
  };
  return {
    stdout: JSON.stringify({
      version: 1,
      documentIdentity: {
        name: document.name,
        creationId: document.creationId,
      },
      binding: {
        buildId: root.buildId,
        documentDigest: digest(document),
        referenceDigest: digest([data.sketch, ...data.entities]),
        queryFactsDigest: digest(queryFacts),
        aliasFactsDigest: digest(aliasFacts),
      },
      slots,
    }),
    stderr: "",
    returnValue: null,
  };
};

const prepareObserved = (
  data: JsonValue = fixture.input,
  slots: readonly TestObservedSlot[] = fixtureObservedSlots,
  queryFacts: readonly JsonValue[] = []
) => {
  const root = observedRoot(data);
  const planner = createCadObservedCurveInspectPlanner({
    sourceRoot,
    build: {
      currentBuildId: () => root.buildId,
      withBuild: async (_expected, admit) => admit(),
      replaceBuild: async () => {},
    },
  });
  const kindStep = planner.next(root, []);
  assert.equal(kindStep.kind, "observe");
  const finalStep = planner.next(root, [
    kindObservation(root, slots, queryFacts),
  ]);
  assert.equal(finalStep.kind, "execute");
  return finalStep.prepared;
};

const prepare = (data: JsonValue = fixture.input) => prepareObserved(data);

const inspectPayload = (source: string) => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "functions = [node for node in tree.body if isinstance(node, ast.FunctionDef)]",
    "classes = [node for node in tree.body if isinstance(node, ast.ClassDef)]",
    "print(json.dumps({",
    '  "imports": [ast.unparse(node) for node in tree.body if isinstance(node, (ast.Import, ast.ImportFrom))],',
    '  "functions": [node.name for node in functions],',
    '  "classes": {node.name: [member.name for member in node.body if isinstance(member, ast.FunctionDef)] for node in classes},',
    '  "classBranches": {node.name: {member.name: sum(isinstance(child, ast.If) for child in ast.walk(member)) for member in node.body if isinstance(member, ast.FunctionDef)} for node in classes},',
    '  "branches": {node.name: sum(isinstance(child, ast.If) for child in ast.walk(node)) for node in functions},',
    "}))",
  ].join("\n");
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: source,
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    readonly imports: readonly string[];
    readonly functions: readonly string[];
    readonly classes: Readonly<Record<string, readonly string[]>>;
    readonly classBranches: Readonly<
      Record<string, Readonly<Record<string, number>>>
    >;
    readonly branches: Readonly<Record<string, number>>;
  };
};

test("curve.inspect compiles a pinned caller with the method handler", () => {
  const prepared = prepare();
  assert.equal(prepared.request.document.creationId, document.creationId);
  assert.match(prepared.request.code, /def curve_inspect\(/);
  assert.match(prepared.request.code, /ctx\.assert_identity\(\)/);
});

test("the emitted token-reference payload contains only its required source closure", () => {
  const source = prepare().request.code;
  const shape = inspectPayload(source);
  assert.equal(shape.functions.includes("_model_fields"), false);
  assert.equal(shape.functions.includes("_curve_limits"), false);
  assert.doesNotMatch(source, /_curve_observed_slots/);
  assert.doesNotMatch(source, /_expression_text|def length\(/);
  assert.deepEqual(shape, {
    imports: [
      "import json",
      "from typing import cast as _cad_cast",
      "import math",
      "import time",
      "from typing import cast as _cad_document_cast",
      "import adsk.fusion as _cad_document_fusion",
      "import adsk.core",
    ],
    functions: [
      "_sketch_target",
      "_model_entities",
      "_curve_distance",
      "_curve_xyz",
      "_curve_segment_distance",
      "_curve_intersections",
      "_curve_reference",
      "_curve_evidence",
      "_sketch_identity",
      "_curve_result",
      "curve_inspect",
      "_cad_basic_reference_token_candidates",
      "_cad_unique",
      "_cad_basic_reference_data",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_cad_document_design",
      "_cad_basic_reference_resolver",
    ],
    classes: {
      CadContext: [
        "__init__",
        "assert_identity",
        "resolve",
        "_cad_resolve_basic_reference",
      ],
    },
    classBranches: {
      CadContext: {
        __init__: 1,
        assert_identity: 2,
        resolve: 1,
        _cad_resolve_basic_reference: 0,
      },
    },
    branches: {
      _sketch_target: 2,
      _model_entities: 4,
      _curve_distance: 0,
      _curve_xyz: 0,
      _curve_segment_distance: 0,
      _curve_intersections: 5,
      _curve_reference: 0,
      _curve_evidence: 8,
      _sketch_identity: 0,
      _curve_result: 0,
      curve_inspect: 1,
      _cad_basic_reference_token_candidates: 0,
      _cad_unique: 2,
      _cad_basic_reference_data: 1,
      _cad_document_pin_fields: 2,
      _cad_document_target_identity: 5,
      _cad_document_design: 1,
      _cad_basic_reference_resolver: 0,
    },
  });
  assert.doesNotMatch(source, /_cad_basic_reference_(?:profile|ref_full)/);
  assert.equal(source.includes("curve_fit"), false);
  assert.equal(source.includes("curve_offset"), false);
  assert.doesNotMatch(source, /\b(?:TYPE_CHECKING|Protocol|_CAD_PROTOCOL)\b/);
  assert.doesNotMatch(
    source,
    /basic_reference_serializer|lambda _ctx, _entity: \{\}/
  );
});

test("payload-minimum assertions reject added methods, imports, and branches", () => {
  const source = prepare().request.code;
  const shape = inspectPayload(source);
  assert.notDeepEqual(
    inspectPayload(`${source}\ndef _unused_curve_helper():\n    pass\n`),
    shape
  );
  assert.notDeepEqual(inspectPayload(`${source}\nimport random\n`), shape);
  const branchMutation = source.replace(
    "        for l, j, c, d in segments[index + 1 :]:",
    "        if False:\n            pass\n        for l, j, c, d in segments[index + 1 :]:"
  );
  assert.notEqual(branchMutation, source);
  assert.notDeepEqual(inspectPayload(branchMutation), shape);
  const classBranchMutation = source.replace(
    "    def assert_identity(self) -> None:\n        if not self.doc.isValid",
    "    def assert_identity(self) -> None:\n        if False:\n            pass\n        if not self.doc.isValid"
  );
  assert.notEqual(classBranchMutation, source);
  assert.notDeepEqual(inspectPayload(classBranchMutation), shape);
});

test("unobserved aliases fail closed and declared queries get an exact plan", () => {
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [
      createCadCurveInspectMethod(Object.freeze({}), fixtureObservedSlots),
    ],
    detachTypeCheckSources: true,
  });
  assert.throws(
    () =>
      runtime.prepare({
        operation: "curve.inspect",
        data: {
          schemaVersion: 1,
          sketch: { token: "sketch-token" },
          frame: "sketch",
          entities: [{ name: "curve-alias" }],
        },
        document,
      }),
    /requires observed aliases/
  );
  const queryData = {
    schemaVersion: 1,
    sketch: {
      query: { kind: "sketch", filters: { name: "Profile" } },
    },
    frame: "sketch",
    entities: [{ token: "curve-token" }],
  } satisfies JsonValue;
  const query = prepareObserved(queryData, fixtureObservedSlots, [
    { kind: "sketch", filters: { name: "Profile" } },
  ]);
  assert.match(query.request.code, /def _reference_query_variant_0\(/);
  assert.match(query.request.code, /def _reference_query_query_composed\(/);
  assert.match(query.request.code, /def _reference_query_resolve_composed\(/);
  assert.doesNotMatch(
    query.request.code,
    /_curve_query_dispatch|_for_plan_[0-9]+/
  );
  assert.match(query.request.code, /_curve_reference_resolver/);
  assert.doesNotMatch(query.request.code, /_curve_observed_slots/);
  assert.doesNotMatch(
    query.request.code,
    /basic_reference_serializer|_curve_query_serializer|lambda _ctx, _entity: \{\}/
  );
  assert.equal(query.request.code.includes("curve_fit"), false);
  assert.equal(query.request.code.includes("curve_offset"), false);
  const shape = inspectPayload(query.request.code);
  assert.ok(shape.functions.includes("_reference_query_variant_0"));
  assert.ok(shape.functions.includes("_reference_query_query_composed"));
  assert.ok(shape.functions.includes("_reference_query_resolve_composed"));
  assert.equal(shape.functions.includes("_entity_query"), false);
  assert.equal(shape.functions.includes("_cad_context_entities"), false);
  assert.equal(shape.functions.includes("_cad_context_proxy"), false);
  assert.equal(shape.functions.includes("_curve_query_serializer"), false);
  const inferredSketchQuery = prepareObserved(
    {
      ...queryData,
      sketch: { query: { filters: { name: "Profile" } } },
    } satisfies JsonValue,
    fixtureObservedSlots,
    [{ filters: { name: "Profile" }, kind: "sketch" }]
  );
  assert.match(inferredSketchQuery.request.code, /_curve_reference_resolver/);
  assert.doesNotMatch(inferredSketchQuery.request.code, /\b_cad_kind\b/);
  assert.deepEqual(
    shape.functions.filter((symbol) =>
      /_cad_basic_reference_(?:profile|ref_full)/.test(symbol)
    ),
    []
  );
  assert.deepEqual(shape.classes["CadContext"], [
    "__init__",
    "assert_identity",
    "resolve",
    "_cad_resolve_basic_reference",
  ]);
  const duplicateData = {
    schemaVersion: 1,
    sketch: {
      query: { kind: "sketch", filters: { name: "Profile" } },
    },
    frame: "sketch",
    entities: [
      { query: { kind: "sketch", filters: { name: "Profile" } } },
      { query: { filters: { name: "Profile" }, kind: "sketch" } },
    ],
  } satisfies JsonValue;
  const duplicateQueries = prepareObserved(
    duplicateData,
    [...fixtureObservedSlots, fixtureObservedSlots[1]],
    [
      { kind: "sketch", filters: { name: "Profile" } },
      { kind: "sketch", filters: { name: "Profile" } },
      { filters: { name: "Profile" }, kind: "sketch" },
    ]
  );
  assert.equal(
    (
      duplicateQueries.request.code.match(
        /def _reference_query_variant_[0-9]+\(/g
      ) ?? []
    ).length,
    1
  );
});

test("default limits omit runtime input validation and expression parsing", () => {
  const prepared = prepare();
  const source = prepared.request.code;
  const shape = inspectPayload(source);
  assert.equal(shape.functions.includes("_model_fields"), false);
  assert.equal(shape.functions.includes("_curve_limits"), false);
  assert.equal(
    shape.classes["_CadQueryContext"]?.includes("length") ?? false,
    false
  );
  assert.doesNotMatch(source, /_expression_(?:text|dimensional)/);
  assert.match(source, /tolerance = 0\.0001/);
});

test("input shape and fixed limits are rejected before Python payload preparation", () => {
  const invalidInputs: readonly [JsonValue, RegExp][] = [
    [
      { ...(fixture.input as object), schemaVersion: 2 } as JsonValue,
      /requires version 1 and sketch frame/,
    ],
    [
      { ...(fixture.input as object), frame: "world" } as JsonValue,
      /requires version 1 and sketch frame/,
    ],
    [
      { ...(fixture.input as object), maxSamples: true } as JsonValue,
      /Invalid curve tolerance\/work budget/,
    ],
    [
      { ...(fixture.input as object), maxSamples: 1 } as JsonValue,
      /Invalid curve tolerance\/work budget/,
    ],
    [
      { ...(fixture.input as object), budgetMs: 120001 } as JsonValue,
      /Invalid curve tolerance\/work budget/,
    ],
    [
      { ...(fixture.input as object), budgetMs: null } as JsonValue,
      /Invalid curve tolerance\/work budget/,
    ],
  ];
  for (const [data, error] of invalidInputs)
    assert.throws(() => prepare(data), error);

  const customLimits = prepare({
    ...(fixture.input as object),
    maxSamples: 77,
    budgetMs: 2500,
  } as JsonValue).request.code;
  assert.match(customLimits, /maximum = 77/);
  assert.match(customLimits, /deadline = time\.monotonic\(\) \+ 2\.5/);
  assert.doesNotMatch(customLimits, /_curve_limits|_model_fields/);
});

test("custom tolerance retains only the selected expression conversion", async () => {
  const prepared = prepare({
    ...(fixture.input as object),
    tolerance: "0.001 mm",
  } as JsonValue);
  const source = prepared.request.code;
  const shape = inspectPayload(source);
  assert.ok(shape.functions.includes("_curve_tolerance"));
  assert.ok(shape.classes["_CadQueryContext"]?.includes("length"));
  assert.match(
    source,
    /tolerance = _curve_tolerance\(ctx, data\['tolerance'\]\)/
  );
  assert.equal(shape.functions.includes("_model_fields"), false);
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    typeCheckPrelude(prepared)
  );
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed", JSON.stringify(checked.report));
  assert.deepEqual(checked.report.diagnostics, []);
});

test("observed curve queries use ROOT192 composition and pass strict admission", async () => {
  const query = { kind: "sketch", filters: { name: "Profile" } };
  const prepared = prepareObserved(
    {
      schemaVersion: 1,
      sketch: { query },
      frame: "sketch",
      entities: [{ token: "curve-token" }],
    } satisfies JsonValue,
    fixtureObservedSlots,
    [query]
  );
  const source = prepared.request.code;
  const functions = inspectPayload(source).functions;
  assert.match(source, /def _reference_query_variant_0\(/);
  assert.match(source, /def _reference_query_query_composed\(/);
  assert.match(source, /def _reference_query_resolve_composed\(/);
  assert.doesNotMatch(source, /_curve_query_dispatch|_for_plan_[0-9]+/);
  assert.doesNotMatch(source, /_cad_context_proxy/);
  assert.doesNotMatch(source, /setattr\(ctx, '_proxy', ctx\.proxy\)/);
  assert.match(source, /Reference query context occurrence changed/);
  assert.ok(functions.includes("_reference_query_query_composed"));

  const native = preparePinnedPython(
    source,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    typeCheckPrelude(prepared)
  );
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed", JSON.stringify(checked.report));
  assert.deepEqual(checked.report.diagnostics, []);
});

test("root-only sketch query closure omits the context-proxy helper", () => {
  const query = { kind: "sketch", filters: { name: "Profile" } };
  const prepared = prepareObserved(
    {
      schemaVersion: 1,
      sketch: { query },
      frame: "sketch",
      entities: [{ token: "curve-token" }],
    } satisfies JsonValue,
    fixtureObservedSlots,
    [query]
  );
  const source = prepared.request.code;
  const functions = inspectPayload(source).functions;
  assert.equal(functions.includes("_cad_context_proxy"), false);
  assert.doesNotMatch(source, /_cad_context_proxy\(/);
  assert.match(
    source,
    /self\.occurrence: adsk\.fusion\.Occurrence \| None = None/
  );
  assert.match(source, /Reference query context occurrence changed/);
});

test("observed alias query capabilities compile only after identity-bound observation", async () => {
  const root: CadObservedRoot = {
    clientId: "curve-inspect-test",
    requestId: "curve-inspect-root",
    buildId: "curve-inspect-build",
    input: {
      operation: "curve.inspect",
      data: {
        schemaVersion: 1,
        sketch: "sketch-alias",
        frame: "sketch",
        entities: [{ token: "curve-token" }],
      },
      document,
    },
  };
  const planner = createCadObservedCurveInspectPlanner({
    sourceRoot,
    build: {
      currentBuildId: () => root.buildId,
      withBuild: async (expected, admit) => {
        assert.equal(expected, root.buildId);
        return admit();
      },
      replaceBuild: async () => {},
    },
  });
  const first = planner.next(root, []);
  if (first.kind !== "observe")
    throw new Error("Expected alias observation before execution");
  assert.match(first.prepared.request.code, /_cad_alias_snapshot/);
  const alias = JSON.stringify({
    query: { kind: "sketch", filters: { name: "Profile" } },
  });
  const observed: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: { "sketch-alias": alias },
    }),
    stderr: "",
    returnValue: null,
  };
  const kindStep = planner.next(root, [observed]);
  if (kindStep.kind !== "observe")
    throw new Error("Expected kind observation after alias resolution");
  const kindObserved = kindObservation(
    root,
    fixtureObservedSlots,
    [{ kind: "sketch", filters: { name: "Profile" } }],
    [["sketch-alias", alias]]
  );
  const final = planner.next(root, [observed, kindObserved]);
  if (final.kind !== "execute")
    throw new Error(
      "Expected exact curve.inspect execution after kind observation"
    );
  assert.doesNotMatch(final.prepared.request.code, /\b_cad_kind\b/);
  assert.doesNotMatch(
    final.prepared.request.code,
    /_cad_basic_reference_(?:profile|ref_full)/
  );
  assert.match(
    final.prepared.request.code,
    /def _reference_query_query_composed\(/
  );
  assert.match(final.prepared.request.code, /def _reference_query_variant_0\(/);
  assert.match(
    final.prepared.request.code,
    /_cad_basic_reference_name_present_snapshot/
  );
  assert.match(final.prepared.request.code, /sketch-alias/);
  assert.match(
    final.prepared.request.code,
    /Entity alias changed after its reference snapshot/
  );
  const observedShape = inspectPayload(final.prepared.request.code);
  assert.deepEqual(
    observedShape.functions.filter((symbol) =>
      /_cad_basic_reference_(?:profile|ref_full)/.test(symbol)
    ),
    []
  );
  const aliasFunctions = new Set(observedShape.functions);
  for (const required of [
    "_curve_basic_reference_name_alias_root_sketch",
    "_cad_basic_reference_name_present_snapshot",
    "_cad_basic_reference_name_candidates_collection_root",
    "_reference_query_variant_0",
    "_cad_alias_assert_current",
  ])
    assert.ok(aliasFunctions.has(required), required);
  for (const unnecessary of [
    "_cad_basic_reference_scope",
    "_cad_basic_reference_input",
    "_cad_items",
    "_cad_require_result",
    "_cad_entity_proxy",
    "_cad_entity_candidate_bodies",
    "_cad_basic_reference_name_candidates_bodies",
    "_cad_basic_reference_name_candidates_points",
    "_cad_basic_reference_name_candidates_components",
    "_cad_basic_reference_name_candidates_occurrences",
  ])
    assert.equal(aliasFunctions.has(unnecessary), false, unnecessary);
  assert.equal(
    observedShape.branches[
      "_cad_basic_reference_name_candidates_collection_root"
    ],
    0
  );
  assert.equal(observedShape.classes["CadContext"]?.includes("ref"), false);
  assert.doesNotMatch(
    final.prepared.request.code,
    /basic_reference_serializer|_curve_query_serializer|lambda _ctx, _entity: \{\}/
  );

  const runtimePrepared = createCadRuntime({
    sourceRoot,
    methods: [
      createCadCurveInspectMethod(
        { "sketch-alias": alias },
        fixtureObservedSlots
      ),
    ],
    detachTypeCheckSources: true,
  }).prepare({
    operation: "curve.inspect",
    data: root.input.data,
    document,
    requestId: final.prepared.request.requestId,
  });
  assert.equal(runtimePrepared.request.code, final.prepared.request.code);
  assert.equal(runtimePrepared.sourceHash, final.prepared.sourceHash);
  assert.equal(
    runtimePrepared.typeCheckPrelude,
    typeCheckPrelude(final.prepared)
  );
  const native = preparePinnedPython(
    runtimePrepared.request.code,
    runtimePrepared.request.document,
    runtimePrepared.request.resultMode,
    runtimePrepared.request.activateDocument,
    runtimePrepared.request.documentBinding,
    [],
    runtimePrepared.typeCheckPrelude
  );
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed", JSON.stringify(checked.report));
  assert.deepEqual(checked.report.diagnostics, []);
});

test("observed curve children keep typing context outside Caller and Native payloads", async () => {
  const root = observedRoot({
    schemaVersion: 1,
    sketch: "sketch-alias",
    frame: "sketch",
    entities: [{ token: "curve-token" }],
  });
  const planner = createCadObservedCurveInspectPlanner({
    sourceRoot,
    build: {
      currentBuildId: () => root.buildId,
      withBuild: async (_expected, admit) => admit(),
      replaceBuild: async () => {},
    },
  });
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const assertStrictNativeChild = async (
    prepared: CadObservedStep["prepared"]
  ) => {
    const request = decodeExecuteRequest(prepared.request);
    const prelude = typeCheckPrelude(prepared);
    assert.equal(Object.hasOwn(request, "typeCheckPrelude"), false);
    assert.doesNotMatch(
      request.code,
      /\b(?:TYPE_CHECKING|Protocol|_CAD_PROTOCOL)\b/
    );
    const native = preparePinnedPython(
      request.code,
      request.document,
      request.resultMode,
      request.activateDocument,
      request.documentBinding,
      [],
      prelude
    );
    assert.doesNotMatch(
      native.code,
      /\b(?:TYPE_CHECKING|Protocol|_CAD_PROTOCOL)\b/
    );
    assert.match(native.admissionCode, /\bTYPE_CHECKING\b/);
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(
      checked.report.status,
      "passed",
      JSON.stringify(checked.report)
    );
    assert.deepEqual(checked.report.diagnostics, []);
  };

  const aliasStep = planner.next(root, []);
  assert.equal(aliasStep.kind, "observe");
  await assertStrictNativeChild(aliasStep.prepared);

  const alias = JSON.stringify({
    query: { kind: "sketch", filters: { name: "Profile" } },
  });
  const aliasObserved: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: { "sketch-alias": alias },
    }),
    stderr: "",
    returnValue: null,
  };
  const kindStep = planner.next(root, [aliasObserved]);
  assert.equal(kindStep.kind, "observe");
  await assertStrictNativeChild(kindStep.prepared);

  const kindObserved = kindObservation(
    root,
    fixtureObservedSlots,
    [{ kind: "sketch", filters: { name: "Profile" } }],
    [["sketch-alias", alias]]
  );
  const executeStep = planner.next(root, [aliasObserved, kindObserved]);
  assert.equal(executeStep.kind, "execute");
  await assertStrictNativeChild(executeStep.prepared);
});

test("nested observed alias queries keep untyped collision checks without proxy helpers", async () => {
  const root = observedRoot({
    schemaVersion: 1,
    sketch: "sketch-alias",
    frame: "sketch",
    entities: [{ token: "curve-token" }],
  });
  const planner = createCadObservedCurveInspectPlanner({
    sourceRoot,
    build: {
      currentBuildId: () => root.buildId,
      withBuild: async (_expected, admit) => admit(),
      replaceBuild: async () => {},
    },
  });
  const firstStep = planner.next(root, []);
  assert.equal(firstStep.kind, "observe");
  const firstAlias = JSON.stringify({ name: "nested-alias" });
  const firstObservation: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: { "sketch-alias": firstAlias },
    }),
    stderr: "",
    returnValue: null,
  };
  const secondStep = planner.next(root, [firstObservation]);
  assert.equal(secondStep.kind, "observe");
  const queryAlias = JSON.stringify({
    query: { kind: "sketch", filters: { name: "Profile" } },
  });
  const secondObservation: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: { "nested-alias": queryAlias },
    }),
    stderr: "",
    returnValue: null,
  };
  const kindStep = planner.next(root, [firstObservation, secondObservation]);
  assert.equal(kindStep.kind, "observe");
  const final = planner.next(root, [
    firstObservation,
    secondObservation,
    kindObservation(
      root,
      fixtureObservedSlots,
      [{ kind: "sketch", filters: { name: "Profile" } }],
      [
        ["sketch-alias", firstAlias],
        ["nested-alias", queryAlias],
      ]
    ),
  ]);
  if (final.kind !== "execute")
    throw new Error("Expected execution after alias and kind observations");

  const code = final.prepared.request.code;
  const payload = inspectPayload(code);
  const functions = new Set(payload.functions);
  for (const required of [
    "_curve_basic_reference_name_alias_root_sketch",
    "_cad_basic_reference_name_present_snapshot",
    "_cad_basic_reference_name_candidates_bodies_root",
    "_cad_basic_reference_name_candidates_collection_root",
    "_cad_basic_reference_name_candidates_points_root",
    "_cad_basic_reference_name_candidates_components",
    "_cad_basic_reference_name_candidates_occurrences",
    "_reference_query_variant_0",
    "_cad_alias_assert_current",
  ])
    assert.ok(functions.has(required), required);
  for (const unnecessary of [
    "_curve_basic_reference_name_alias",
    "_cad_basic_reference_scope",
    "_cad_basic_reference_input",
    "_cad_items",
    "_cad_require_result",
    "_cad_entity_proxy",
    "_cad_context_proxy",
    "_cad_entity_candidate_bodies",
    "_cad_basic_reference_name_candidates_bodies",
    "_cad_basic_reference_name_candidates_collection",
    "_cad_basic_reference_name_candidates_points",
  ])
    assert.equal(functions.has(unnecessary), false, unnecessary);
  assert.equal(
    payload.branches["_curve_basic_reference_name_alias_root_sketch"],
    1
  );
  assert.doesNotMatch(code, /_curve_alias_shapes/);
  assert.match(code, /_cad_alias_assert_current\(ctx\.root, "sketch-alias"/);
  assert.match(code, /_cad_alias_assert_current\(ctx\.root, "nested-alias"/);
  assert.equal(payload.classes["CadContext"]?.includes("ref"), false);
  assert.doesNotMatch(
    code,
    /basic_reference_serializer|_curve_query_serializer|lambda _ctx, _entity: \{\}/
  );

  const native = preparePinnedPython(
    final.prepared.request.code,
    final.prepared.request.document,
    final.prepared.request.resultMode,
    final.prepared.request.activateDocument,
    final.prepared.request.documentBinding,
    [],
    typeCheckPrelude(final.prepared)
  );
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed", JSON.stringify(checked.report));
  assert.deepEqual(checked.report.diagnostics, []);
});

test("prepared curve.inspect caller passes strict Python admission", async () => {
  const prepared = prepare();
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    typeCheckPrelude(prepared)
  );
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed", JSON.stringify(checked.report));
  assert.deepEqual(checked.report.diagnostics, []);
});

test("runtime kind observation binds token references and emits a kind-specific closure", () => {
  const root: CadObservedRoot = {
    clientId: "curve-inspect-kind-test",
    requestId: "curve-inspect-kind-root",
    buildId: "curve-inspect-kind-build",
    input: {
      operation: "curve.inspect",
      data: fixture.input,
      document,
    },
  };
  const planner = createCadObservedCurveInspectPlanner({
    sourceRoot,
    build: {
      currentBuildId: () => root.buildId,
      withBuild: async (_expected, admit) => admit(),
      replaceBuild: async () => {},
    },
  });
  const observation = planner.next(root, []);
  assert.equal(observation.kind, "observe");
  assert.equal(
    observation.prepared.request.documentBinding,
    "__swarm_document__"
  );
  assert.match(observation.prepared.request.code, /_cad_kind/);
  assert.doesNotMatch(
    observation.prepared.request.code,
    /_model_fields|_curve_limits|_curve_tolerance|_expression_text/
  );
  assert.doesNotMatch(
    observation.prepared.request.code,
    /_curve_query_serializer|_curve_observed_slots/
  );

  const execution = planner.next(root, [
    kindObservation(root, [
      {
        kind: "sketch",
        objectType: "adsk::fusion::Sketch",
        token: "sketch-token",
        name: "Profile",
      },
      {
        kind: "SketchLine",
        objectType: "adsk::fusion::SketchLine",
        token: "curve-token",
        name: "Line",
      },
    ]),
  ]);
  assert.equal(execution.kind, "execute");
  const caller = execution.prepared.request.code;
  assert.doesNotMatch(caller, /\b_cad_kind\b/);
  assert.doesNotMatch(caller, /_cad_basic_reference_(?:profile|ref_full)/);
  assert.match(caller, /Entity kind or reference changed after its snapshot/);

  const native = preparePinnedPython(
    caller,
    execution.prepared.request.document,
    execution.prepared.request.resultMode,
    execution.prepared.request.activateDocument,
    execution.prepared.request.documentBinding,
    [],
    typeCheckPrelude(execution.prepared)
  );
  assert.doesNotMatch(native.code, /\b_cad_kind\b/);
  assert.doesNotMatch(native.code, /_cad_basic_reference_(?:profile|ref_full)/);
});

test("kind observation rejects foreign bindings, incomplete slots, and token drift", () => {
  const root = observedRoot(fixture.input, "curve-inspect-kind-drift-root");
  const planner = createCadObservedCurveInspectPlanner({
    sourceRoot,
    build: {
      currentBuildId: () => root.buildId,
      withBuild: async (_expected, admit) => admit(),
      replaceBuild: async () => {},
    },
  });
  const mutate = (
    change: (payload: {
      binding: Record<string, string>;
      documentIdentity: Record<string, string>;
      slots: Array<{
        kind: string;
        objectType: string;
        token: string | null;
        name: string | null;
      }>;
    }) => void
  ): JsonValue => {
    const result = kindObservation(root, fixtureObservedSlots);
    if (!isJsonObject(result) || typeof result["stdout"] !== "string")
      throw new Error("Expected an encoded kind observation");
    const payload = JSON.parse(result["stdout"]) as {
      binding: Record<string, string>;
      documentIdentity: Record<string, string>;
      slots: Array<{
        kind: string;
        objectType: string;
        token: string | null;
        name: string | null;
      }>;
    };
    change(payload);
    return { ...result, stdout: JSON.stringify(payload) };
  };
  const invalid = [
    mutate((payload) => {
      payload.binding["buildId"] = "foreign-build";
    }),
    mutate((payload) => {
      payload.binding["documentDigest"] = "foreign-document";
    }),
    mutate((payload) => {
      payload.binding["referenceDigest"] = "foreign-references";
    }),
    mutate((payload) => {
      payload.binding["queryFactsDigest"] = "foreign-queries";
    }),
    mutate((payload) => {
      payload.binding["aliasFactsDigest"] = "foreign-aliases";
    }),
    mutate((payload) => {
      payload.documentIdentity["name"] = "Foreign document";
    }),
    mutate((payload) => {
      payload.slots[1]!.token = "foreign-token";
    }),
    mutate((payload) => {
      payload.slots[0]!.kind = "component";
    }),
    mutate((payload) => {
      payload.slots.pop();
    }),
  ];
  for (const result of invalid)
    assert.throws(() => planner.next(root, [result]));
  const valid = kindObservation(root, fixtureObservedSlots) as {
    readonly stdout: string;
    readonly stderr: string;
    readonly returnValue: null;
  };
  assert.throws(() =>
    planner.next(root, [
      {
        ...valid,
        stderr: "ambiguous result",
      },
    ])
  );
  assert.throws(() =>
    planner.next(root, [
      {
        ...valid,
        returnValue: "UNKNOWN",
      },
    ])
  );
});

test("the prepared caller runs against fake Fusion document, sketch, and evaluator APIs", () => {
  const source = prepare().request.code;
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      resolve(sourceRoot, "tests/fixtures/curve-inspect-payload-oracle.py"),
    ],
    {
      encoding: "utf8",
      input: JSON.stringify({
        fixture,
        source,
      }),
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const report = JSON.parse(result.stdout) as Record<string, unknown>;
  assert.equal(report["status"], "pass");
  assert.equal(report["strokeCalls"], 1);
  assert.equal(report["curvatureCalls"], 65);
  assert.equal(report["derivativeCalls"], 65);
  assert.ok(
    typeof report["identityReads"] === "number" && report["identityReads"] >= 4
  );
});

test("the prepared caller rejects SDK kind and reference drift after observation", () => {
  const source = prepare().request.code;
  for (const drift of [
    { sketchObjectType: "adsk::fusion::ConstructionPlane" },
    { sketchToken: "changed-sketch-token" },
    { sketchName: "Changed sketch" },
    { curveObjectType: "adsk::fusion::SketchArc" },
    { curveToken: "changed-curve-token" },
    { curveName: "Changed curve" },
  ]) {
    const result = spawnSync(
      "python3",
      [
        "-I",
        "-S",
        "-B",
        resolve(sourceRoot, "tests/fixtures/curve-inspect-payload-oracle.py"),
      ],
      {
        encoding: "utf8",
        input: JSON.stringify({ fixture, source, drift }),
      }
    );
    assert.equal(result.error, undefined, result.error?.message);
    assert.notEqual(result.status, 0, JSON.stringify(drift));
    assert.match(
      result.stderr,
      /Entity kind or reference changed after its snapshot|Entity token: expected one match, found 0/,
      JSON.stringify(drift)
    );
  }
});
