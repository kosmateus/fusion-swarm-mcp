import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import type { BrokerPort, JobView, JsonValue } from "../src/contracts";
import { createCadObservedAliasPlanner } from "../src/cad/observed-alias-planner";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import { createCadRuntime } from "../src/cad/compiler";
import {
  cadMethod,
  createSectionViewObservedAliasPreparation,
} from "../src/cad/methods/section-view";
import {
  advanceObservedCad,
  cadObservedChildRequestId,
  type CadObservedRoot,
} from "../src/cad/observed-advance";
import { createCadObservationJournal } from "../src/cad/observed-journal";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = process.cwd();
const typingRoot = path.resolve(sourceRoot, "runtime/python/typing");
const sectionOracle = JSON.parse(
  fs.readFileSync(
    path.resolve(sourceRoot, "tests/fixtures/cad-section-view-oracle.json"),
    "utf8"
  )
) as {
  createOffset: { expression: string; centimeters: number };
  helperRequest: {
    name: string;
    plane: { kind: string; token: string };
    offset: string;
  };
  helper: {
    representation: string;
    entity: {
      ref: { token: string; kind: string; name: string };
    };
  };
};
const document = { name: "Pinned", creationId: "pin-1" };
const runtime = createCadRuntime({
  sourceRoot,
  methods: [cadMethod],
  detachTypeCheckSources: true,
});

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "section.view",
    data,
    document,
    requestId: "section-view-contract-test",
  });

const classMethods = (code: string, className: string): readonly string[] => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "cls = next(node for node in ast.walk(tree) if isinstance(node, ast.ClassDef) and node.name == sys.argv[1])",
    "print(json.dumps([node.name for node in cls.body if isinstance(node, ast.FunctionDef)]))",
  ].join("\n");
  const result = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", script, className],
    { encoding: "utf8", input: code }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const basicReferenceDefinitions = (code: string): readonly string[] =>
  [...code.matchAll(/^def (_cad_basic_reference_[^(]+)\(/gm)]
    .map((match) => match[1]!)
    .sort();

const callerFromNative = (nativeCode: string): string => {
  const result = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "calls = [",
        "    node for node in ast.walk(tree)",
        "    if isinstance(node, ast.Call)",
        "    and isinstance(node.func, ast.Name)",
        "    and node.func.id == 'exec'",
        "    and node.args",
        "    and isinstance(node.args[0], ast.Call)",
        "    and isinstance(node.args[0].func, ast.Name)",
        "    and node.args[0].func.id == 'compile'",
        "]",
        "if len(calls) != 1:",
        "    raise ValueError('Expected one literal-compiled Native caller')",
        "caller = ast.literal_eval(calls[0].args[0].args[0])",
        "if not isinstance(caller, str):",
        "    raise ValueError('Native caller compile input must be a string')",
        "print(json.dumps(caller))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: nativeCode }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string;
};

test("create payload contains only the selected section.view mode handler", () => {
  const prepared = prepare({
    mode: "create",
    name: "Cut",
    plane: { kind: "plane", token: "plane-token" },
    offset: "-2 mm",
  });
  const code = prepared.request.code;

  assert.equal(prepared.request.document.creationId, document.creationId);
  assert.match(code, /def _section_view_create\(/);
  assert.match(code, /sections\.createInput\(plane,/);
  assert.match(code, /sections\.add\(section_input\)/);
  assert.match(code, /runtime_ctx = _CadQueryContext\(/);
  assert.match(code, /ctx: "CadRootExpressionContext" = runtime_ctx/);
  assert.match(code, /def length\(self, expression/);
  assert.deepEqual(basicReferenceDefinitions(code), [
    "_cad_basic_reference_data",
    "_cad_basic_reference_ref_full",
    "_cad_basic_reference_resolver",
    "_cad_basic_reference_token_candidates",
  ]);
  assert.deepEqual(classMethods(code, "CadContext"), [
    "__init__",
    "assert_identity",
    "resolve",
    "_cad_resolve_basic_reference",
    "ref",
  ]);
  assert.deepEqual(classMethods(code, "_CadQueryContext"), [
    "_expression_text",
    "_expression_require_explicit_units",
    "_expression_dimensional",
    "length",
  ]);
  assert.match(code, /_cad_document_target_identity/);
  assert.doesNotMatch(code, /_cad_entity_context\(/);
  assert.doesNotMatch(
    code,
    /def (?:describe|point|angle|proxy|entities|record_profile_selection)\(/
  );
  assert.doesNotMatch(
    code,
    /def _cad_basic_reference_(?:profile|name|origin_xz|root|origin_xy|origin_yz)\(/
  );
  assert.doesNotMatch(code, /def _section_view_toggle\(/);
  assert.doesNotMatch(code, /def _section_view_helper\(/);
  assert.doesNotMatch(code, /activeDocument|viewport|confirm/);
});

test("show and hide payloads do not include create or helper handlers", () => {
  for (const mode of ["show", "hide"] as const) {
    const code = prepare({ mode, name: "Cut" }).request.code;
    assert.match(code, /def _section_view_toggle\(/);
    assert.match(code, /_cad_unique\(/);
    assert.doesNotMatch(code, /def _section_view_create\(/);
    assert.doesNotMatch(code, /def _section_view_helper\(/);
    assert.doesNotMatch(code, /sectionAnalyses\.createInput/);
  }
});

test("input planning rejects unsupported fields and modes before producing a request", () => {
  assert.throws(
    () => prepare({ mode: "show", name: "Cut", plane: "XZ" }),
    /unsupported inputs/
  );
  assert.throws(
    () =>
      prepare({
        mode: "helper",
        name: "Helper",
        plane: "XZ",
        offset: "0 mm",
        visible: true,
      }),
    /unsupported inputs/
  );
  assert.throws(
    () => prepare({ mode: "activate", name: "Cut" }),
    /mode must be create/
  );
});

test("prepared create, show, and hide payloads pass strict offline admission", async () => {
  const checker = createPythonAdmission({
    typingRoot,
    definitionsRoot: typingRoot,
    pythonExecutable:
      process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["PYTHON"] ??
      "python3",
  });
  const cases = [
    {
      data: {
        mode: "create",
        name: "Cut",
        plane: { kind: "plane", token: "plane-token" },
        offset: "-2 mm",
      } satisfies JsonValue,
      document,
    },
    {
      data: {
        mode: "create",
        name: "Cut",
        plane: { token: "face-token" },
        offset: "-2 mm",
      } satisfies JsonValue,
      document,
    },
    {
      data: {
        mode: "create",
        name: "Cut",
        plane: "XZ",
        offset: "-2 mm",
      } satisfies JsonValue,
      document,
    },
    {
      data: { mode: "show", name: "Cut" } satisfies JsonValue,
      document,
    },
    {
      data: { mode: "hide", name: "Cut" } satisfies JsonValue,
      document: { name: "Pinned", fileId: "file-1", creationId: "pin-1" },
    },
    {
      data: { mode: "show", name: "Cut" } satisfies JsonValue,
      document: { name: "Pinned", fileId: "file-1", version: 7 },
    },
  ];

  for (const [index, item] of cases.entries()) {
    const prepared = runtime.prepare({
      operation: "section.view",
      data: item.data,
      document: item.document,
      requestId: `section-view-admission-${index}`,
    });
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    const certificate = await checker.check(
      checker.prepare(native.admissionCode)
    );

    assert.equal(certificate.report.status, "passed");
    if (index < 2) {
      assert.match(native.admissionCode, /class CadRootExpressionContext/);
      assert.doesNotMatch(native.code, /class CadRootExpressionContext/);
    }
    assert.equal(Object.hasOwn(prepared.request, "typeCheckPrelude"), false);
    certificate.fence(native.admissionCode);
  }
});

test("create payload plans origin-plane references without token or name handlers", () => {
  const code = prepare({
    mode: "create",
    name: "Cut",
    plane: "XZ",
    offset: "0 mm",
  }).request.code;

  assert.deepEqual(basicReferenceDefinitions(code), [
    "_cad_basic_reference_data",
    "_cad_basic_reference_origin_xz",
    "_cad_basic_reference_ref_full",
    "_cad_basic_reference_resolver",
    "_cad_basic_reference_scope",
  ]);
  assert.match(code, /def length\(self, expression/);
  assert.deepEqual(classMethods(code, "CadContext"), [
    "__init__",
    "assert_identity",
    "resolve",
    "_cad_resolve_basic_reference",
    "ref",
  ]);
  assert.deepEqual(classMethods(code, "_CadQueryContext"), [
    "_expression_text",
    "_expression_require_explicit_units",
    "_expression_dimensional",
    "length",
  ]);
});

test("untyped section plane tokens retain the runtime plane-or-face guard", () => {
  const code = prepare({
    mode: "create",
    name: "Cut",
    plane: { token: "face-token" },
    offset: "0 mm",
  }).request.code;
  const resolverStart = code.indexOf("def _cad_basic_reference_resolver(");
  const resolverEnd = code.indexOf("\nruntime_ctx =", resolverStart);
  assert.ok(resolverStart >= 0 && resolverEnd > resolverStart);
  const resolver = code.slice(resolverStart, resolverEnd);

  assert.deepEqual(basicReferenceDefinitions(code), [
    "_cad_basic_reference_data",
    "_cad_basic_reference_ref_full",
    "_cad_basic_reference_resolver",
    "_cad_basic_reference_token_candidates",
  ]);
  assert.doesNotMatch(
    resolver,
    /candidates = \[entity for entity in candidates if _cad_kind\(entity\) == kind\]/
  );
  assert.match(code, /if _cad_kind\(plane\) not in \("plane", "face"\):/);
});

test("create payload fails closed when a name reference has no observed alias fact", () => {
  assert.throws(
    () =>
      prepare({
        mode: "create",
        name: "Cut",
        plane: { kind: "plane", name: "Custom Plane" },
        offset: "0 mm",
      }),
    /requires observed aliases/
  );
});

test("the method-owned observed planner compiles a named plane from exact accepted aliases", async () => {
  const root: CadObservedRoot = {
    clientId: "host",
    requestId: "section-view-observed-root",
    buildId: "section-view-observed-build",
    input: {
      operation: "section.view",
      data: {
        mode: "create",
        name: "Cut",
        plane: { kind: "plane", name: "Custom Plane" },
        offset: "0 mm",
      },
      document,
    },
  };
  assert.ok(cadMethod.createObservedPlanner);
  const planner = cadMethod.createObservedPlanner!({
    sourceRoot,
    build: createCadObservedBuildFence(root.buildId),
  });
  const first = planner.next(root, []);
  assert.equal(first.kind, "observe");
  assert.match(first.prepared.request.code, /Custom Plane/);

  const accepted: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: {
        "Custom Plane": JSON.stringify({
          kind: "plane",
          token: "plane-token",
        }),
      },
    }),
    stderr: "",
    returnValue: null,
  };
  const final = planner.next(root, [accepted]);
  assert.equal(final.kind, "execute");
  assert.equal(final.prepared.request.document.creationId, document.creationId);
  assert.deepEqual(basicReferenceDefinitions(final.prepared.request.code), [
    "_cad_basic_reference_data",
    "_cad_basic_reference_name_alias",
    "_cad_basic_reference_name_alias_target",
    "_cad_basic_reference_name_candidates_collection",
    "_cad_basic_reference_name_present_snapshot",
    "_cad_basic_reference_ref_full",
    "_cad_basic_reference_resolver",
    "_cad_basic_reference_scope",
    "_cad_basic_reference_token_candidates",
  ]);
  assert.deepEqual(classMethods(final.prepared.request.code, "CadContext"), [
    "__init__",
    "assert_identity",
    "resolve",
    "_cad_resolve_basic_reference",
    "ref",
  ]);
  assert.deepEqual(
    classMethods(final.prepared.request.code, "_CadQueryContext"),
    [
      "_expression_text",
      "_expression_require_explicit_units",
      "_expression_dimensional",
      "length",
    ]
  );
  assert.match(
    final.prepared.request.code,
    /def _cad_basic_reference_name_alias/
  );
  assert.match(
    final.prepared.request.code,
    /_cad_basic_reference_name_present_snapshot/,
    "final caller must recheck the exact alias bytes before resolution"
  );
  assert.match(final.prepared.request.code, /plane-token/);
  assert.doesNotMatch(
    final.prepared.request.code,
    /def _cad_basic_reference_(?:profile|origin_xy|origin_yz|root)\(/
  );

  const absentAlias: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: { "Custom Plane": null },
    }),
    stderr: "",
    returnValue: null,
  };
  const physical = planner.next(root, [absentAlias]);
  assert.equal(physical.kind, "execute");
  assert.match(
    physical.prepared.request.code,
    /def _cad_basic_reference_name_physical/
  );
  assert.doesNotMatch(
    physical.prepared.request.code,
    /def _cad_basic_reference_name_alias_target/
  );
  assert.doesNotMatch(physical.prepared.request.code, /plane-token/);
  assert.throws(
    () =>
      planner.next(root, [
        accepted,
        { methodOwnedFact: "not-an-alias-envelope" },
      ]),
    /Unexpected additional alias observation/
  );
  const queryAlias: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: {
        "Custom Plane": JSON.stringify({
          query: { kind: "face", filters: { name: "Flat Face" } },
        }),
      },
    }),
    stderr: "",
    returnValue: null,
  };
  const checker = createPythonAdmission({
    typingRoot,
    definitionsRoot: typingRoot,
    pythonExecutable:
      process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["PYTHON"] ??
      "python3",
  });
  const queryFinal = planner.next(root, [queryAlias]);
  assert.equal(queryFinal.kind, "execute");
  assert.throws(
    () =>
      planner.next(root, [
        queryAlias,
        { methodOwnedFact: "unconsumed-query-fact" },
      ]),
    /Unexpected additional alias observation/
  );
  assert.deepEqual(
    basicReferenceDefinitions(queryFinal.prepared.request.code),
    [
      "_cad_basic_reference_data",
      "_cad_basic_reference_name_alias",
      "_cad_basic_reference_name_alias_target",
      "_cad_basic_reference_name_candidates_collection",
      "_cad_basic_reference_name_present_snapshot",
      "_cad_basic_reference_ref_full",
      "_cad_basic_reference_resolver",
      "_cad_basic_reference_scope",
    ]
  );
  assert.deepEqual(
    [
      ...queryFinal.prepared.request.code.matchAll(
        /^def (_reference_query_[^(]+)\(/gm
      ),
    ]
      .map((match) => match[1]!)
      .sort(),
    [
      "_reference_query_assert_identity",
      "_reference_query_candidates_for_plan",
      "_reference_query_candidates_single",
      "_reference_query_entity_valid",
      "_reference_query_filter_values_for_plan",
      "_reference_query_query_for_plan",
      "_reference_query_reasons_for_plan",
      "_reference_query_resolve_for_plan",
      "_reference_query_scope_root",
      "_reference_query_topology_candidates",
      "_reference_query_validate_kind",
    ]
  );
  assert.deepEqual(
    classMethods(queryFinal.prepared.request.code, "CadContext"),
    [
      "__init__",
      "assert_identity",
      "resolve",
      "_cad_resolve_basic_reference",
      "ref",
    ]
  );
  assert.deepEqual(
    classMethods(queryFinal.prepared.request.code, "_CadQueryContext"),
    [
      "__init__",
      "resolve",
      "_expression_text",
      "_expression_require_explicit_units",
      "_expression_dimensional",
      "length",
    ]
  );
  assert.match(
    queryFinal.prepared.request.code,
    /def _reference_query_resolve_for_plan\(/
  );
  assert.match(
    queryFinal.prepared.request.code,
    /design, _reference_query_resolve_for_plan, _cad_basic_reference_resolver\)/
  );
  assert.match(
    queryFinal.prepared.request.code,
    /runtime_ctx\.basic_reference_aliases = \{"Custom Plane":/
  );
  assert.match(
    queryFinal.prepared.request.code,
    /def resolve\(self, ref: object, kind: str \| None=None\)/
  );
  assert.doesNotMatch(queryFinal.prepared.request.code, /def _entity_query\(/);
  const queryTypeCheckPrelude =
    "typeCheckPrelude" in queryFinal.prepared &&
    typeof queryFinal.prepared.typeCheckPrelude === "string"
      ? queryFinal.prepared.typeCheckPrelude
      : undefined;
  const queryNative = preparePinnedPython(
    queryFinal.prepared.request.code,
    queryFinal.prepared.request.document,
    queryFinal.prepared.request.resultMode,
    queryFinal.prepared.request.activateDocument,
    queryFinal.prepared.request.documentBinding,
    [],
    queryTypeCheckPrelude
  );
  const queryCertificate = await checker.check(
    checker.prepare(queryNative.admissionCode)
  );
  assert.equal(queryCertificate.report.status, "passed");
  queryCertificate.fence(queryNative.admissionCode);

  const nestedQueryAlias: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: {
        "Custom Plane": JSON.stringify({
          query: {
            kind: "face",
            filters: {
              adjacency: {
                kind: "body",
                filters: { name: "Body" },
                refs: [
                  {
                    query: {
                      kind: "body",
                      filters: { name: "Body" },
                    },
                  },
                  {
                    query: {
                      filters: { name: "Body" },
                      kind: "body",
                    },
                  },
                ],
              },
            },
          },
        }),
      },
    }),
    stderr: "",
    returnValue: null,
  };
  const nestedQueryFinal = planner.next(root, [nestedQueryAlias]);
  assert.equal(nestedQueryFinal.kind, "execute");
  assert.match(
    nestedQueryFinal.prepared.request.code,
    /def _section_view_observed_query_resolve\(/
  );
  assert.match(
    nestedQueryFinal.prepared.request.code,
    /_reference_query_resolve_for_plan_0/
  );
  assert.match(
    nestedQueryFinal.prepared.request.code,
    /_reference_query_resolve_for_plan_1/
  );
  assert.doesNotMatch(
    nestedQueryFinal.prepared.request.code,
    /_reference_query_resolve_for_plan_2/
  );
  assert.deepEqual(
    [
      ...nestedQueryFinal.prepared.request.code.matchAll(
        /^def (_reference_query_[^(]+)\(/gm
      ),
    ]
      .map((match) => match[1]!)
      .sort(),
    [
      "_reference_query_assert_identity",
      "_reference_query_candidates_body",
      "_reference_query_candidates_for_plan_0",
      "_reference_query_candidates_for_plan_1",
      "_reference_query_candidates_single",
      "_reference_query_context_resolve",
      "_reference_query_entity_valid",
      "_reference_query_filter_adjacency_fields",
      "_reference_query_filter_adjacency_for_plan_0",
      "_reference_query_filter_adjacency_reasons",
      "_reference_query_filter_nested_adjacency",
      "_reference_query_filter_values_for_plan_0",
      "_reference_query_filter_values_for_plan_1",
      "_reference_query_nested_reasons_for_plan_0",
      "_reference_query_query_for_plan_0",
      "_reference_query_query_for_plan_1",
      "_reference_query_reasons_for_plan_0",
      "_reference_query_reasons_for_plan_1",
      "_reference_query_resolve_for_plan_0",
      "_reference_query_resolve_for_plan_1",
      "_reference_query_scope_root",
      "_reference_query_topology_candidates",
      "_reference_query_validate_kind",
    ]
  );
  assert.deepEqual(
    classMethods(nestedQueryFinal.prepared.request.code, "CadContext"),
    [
      "__init__",
      "assert_identity",
      "resolve",
      "_cad_resolve_basic_reference",
      "ref",
    ]
  );
  assert.deepEqual(
    classMethods(nestedQueryFinal.prepared.request.code, "_CadQueryContext"),
    [
      "__init__",
      "resolve",
      "_expression_text",
      "_expression_require_explicit_units",
      "_expression_dimensional",
      "length",
    ]
  );
  assert.doesNotMatch(
    nestedQueryFinal.prepared.request.code,
    /def _entity_query\(|def _entity_candidates\(|def _entity_describe\(/
  );
  const dispatcherStart = nestedQueryFinal.prepared.request.code.indexOf(
    "def _section_view_observed_query_resolve("
  );
  const dispatcherEnd = nestedQueryFinal.prepared.request.code.indexOf(
    "\nimport adsk.core",
    dispatcherStart
  );
  assert.ok(dispatcherStart >= 0 && dispatcherEnd > dispatcherStart);
  const dispatcherSource = nestedQueryFinal.prepared.request.code.slice(
    dispatcherStart,
    dispatcherEnd
  );
  const dispatchBehavior = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import json",
        "_section_view_json = json",
        "selected = []",
        "def _reference_query_resolve_for_plan_0(*args): selected.append(0); return 0",
        "def _reference_query_resolve_for_plan_1(*args): selected.append(1); return 1",
        dispatcherSource,
        `outer = json.loads(${JSON.stringify(JSON.stringify({ kind: "face", filters: { adjacency: { kind: "body", filters: { name: "Body" }, refs: [{ query: { kind: "body", filters: { name: "Body" } } }, { query: { filters: { name: "Body" }, kind: "body" } }] } } }))})`,
        "first = _section_view_observed_query_resolve(None, {'query': outer}, None)",
        "second = _section_view_observed_query_resolve(None, {'query': {'filters': {'name': 'Body'} }}, 'body')",
        "try:",
        "    _section_view_observed_query_resolve(None, {'query': {'kind': 'body', 'filters': {'name': 'Changed'}}}, None)",
        "except ValueError as error:",
        "    rejected = str(error)",
        "else:",
        "    raise AssertionError('unobserved query was accepted')",
        "print(json.dumps([first, second, selected, rejected]))",
      ].join("\n"),
    ],
    { encoding: "utf8" }
  );
  assert.equal(dispatchBehavior.status, 0, dispatchBehavior.stderr);
  assert.deepEqual(JSON.parse(dispatchBehavior.stdout), [
    0,
    1,
    [0, 1],
    "Reference query plan was not observed",
  ]);
  const nestedQueryTypeCheckPrelude =
    "typeCheckPrelude" in nestedQueryFinal.prepared &&
    typeof nestedQueryFinal.prepared.typeCheckPrelude === "string"
      ? nestedQueryFinal.prepared.typeCheckPrelude
      : undefined;
  const nestedQueryNative = preparePinnedPython(
    nestedQueryFinal.prepared.request.code,
    nestedQueryFinal.prepared.request.document,
    nestedQueryFinal.prepared.request.resultMode,
    nestedQueryFinal.prepared.request.activateDocument,
    nestedQueryFinal.prepared.request.documentBinding,
    [],
    nestedQueryTypeCheckPrelude
  );
  const nestedQueryCertificate = await checker.check(
    checker.prepare(nestedQueryNative.admissionCode)
  );
  assert.equal(nestedQueryCertificate.report.status, "passed");
  nestedQueryCertificate.fence(nestedQueryNative.admissionCode);

  const componentScopeQuery = {
    kind: "component",
    filters: { name: "Panel" },
    expect: 1,
  };
  const componentFrameQuery = {
    kind: "component",
    instances: true,
    filters: { name: "Root" },
    expect: { min: 1, max: 1 },
  };
  const componentQueryAlias: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: {
        "Custom Plane": JSON.stringify({
          query: {
            kind: "face",
            scope: { component: { query: componentScopeQuery } },
            frame: { component: { query: componentFrameQuery } },
            filters: { name: "Flat Face" },
          },
        }),
      },
    }),
    stderr: "",
    returnValue: null,
  };
  const componentQueryFinal = planner.next(root, [componentQueryAlias]);
  assert.equal(componentQueryFinal.kind, "execute");
  const componentResolverNames = [
    ...componentQueryFinal.prepared.request.code.matchAll(
      /^def (_reference_query_[^(]+)\(/gm
    ),
  ].map((match) => match[1]!);
  assert.equal(
    new Set(componentResolverNames).size,
    componentResolverNames.length
  );
  assert.deepEqual(componentResolverNames.sort(), [
    "_reference_query_assert_identity",
    "_reference_query_candidates_for_plan_0",
    "_reference_query_candidates_for_plan_1",
    "_reference_query_candidates_for_plan_2",
    "_reference_query_candidates_single",
    "_reference_query_context_ref",
    "_reference_query_context_resolve",
    "_reference_query_entity_valid",
    "_reference_query_filter_values_for_plan_0",
    "_reference_query_query_for_plan_0",
    "_reference_query_query_for_plan_1",
    "_reference_query_query_for_plan_2",
    "_reference_query_reasons_for_plan_0",
    "_reference_query_resolve_for_plan_0",
    "_reference_query_resolve_for_plan_1",
    "_reference_query_resolve_for_plan_2",
    "_reference_query_scope",
    "_reference_query_topology_candidates",
    "_reference_query_validate_kind",
  ]);
  assert.deepEqual(
    [
      ...componentQueryFinal.prepared.request.code.matchAll(
        /^def (_component_[^(]+)\(/gm
      ),
    ]
      .map((match) => match[1]!)
      .sort(),
    [
      "_component_global_candidates",
      "_component_instance_candidates",
      "_component_query_identity",
      "_component_scope_root",
    ]
  );
  const componentDispatcherStart =
    componentQueryFinal.prepared.request.code.indexOf(
      "def _section_view_observed_query_resolve("
    );
  const componentDispatcherEnd =
    componentQueryFinal.prepared.request.code.indexOf(
      "\nimport adsk.core",
      componentDispatcherStart
    );
  assert.ok(
    componentDispatcherStart >= 0 &&
      componentDispatcherEnd > componentDispatcherStart
  );
  const componentDispatcherSource =
    componentQueryFinal.prepared.request.code.slice(
      componentDispatcherStart,
      componentDispatcherEnd
    );
  const componentDispatchBehavior = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import json",
        "_section_view_json = json",
        "selected = []",
        "def _reference_query_resolve_for_plan_0(*args): selected.append(0); return 0",
        "def _reference_query_resolve_for_plan_1(*args): selected.append(1); return 1",
        "def _reference_query_resolve_for_plan_2(*args): selected.append(2); return 2",
        componentDispatcherSource,
        `outer = json.loads(${JSON.stringify(JSON.stringify({ kind: "face", scope: { component: { query: componentScopeQuery } }, frame: { component: { query: componentFrameQuery } }, filters: { name: "Flat Face" } }))})`,
        `scope = json.loads(${JSON.stringify(JSON.stringify(componentScopeQuery))})`,
        `frame = json.loads(${JSON.stringify(JSON.stringify(componentFrameQuery))})`,
        "results = [_section_view_observed_query_resolve(None, {'query': query}, None) for query in (outer, scope, frame)]",
        "scope['filters']['name'] = 'Changed'",
        "try:",
        "    _section_view_observed_query_resolve(None, {'query': scope}, None)",
        "except ValueError as error:",
        "    rejected = str(error)",
        "else:",
        "    raise AssertionError('drifted component query was accepted')",
        "print(json.dumps([results, selected, rejected]))",
      ].join("\n"),
    ],
    { encoding: "utf8" }
  );
  assert.equal(
    componentDispatchBehavior.status,
    0,
    componentDispatchBehavior.stderr
  );
  assert.deepEqual(JSON.parse(componentDispatchBehavior.stdout), [
    [0, 1, 2],
    [0, 1, 2],
    "Reference query plan was not observed",
  ]);
  const componentQueryOracle = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast",
        "import json",
        "import sys",
        "import types",
        "source = sys.stdin.read()",
        `selected_names = set(${JSON.stringify([
          ...componentResolverNames,
          "_section_view_observed_query_resolve",
          "_component_global_candidates",
          "_component_instance_candidates",
          "_component_scope_root",
        ])})`,
        "tree = ast.parse(source)",
        "functions = [ast.get_source_segment(source, node) for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in selected_names]",
        "exec('from __future__ import annotations\\n' + '\\n\\n'.join(functions), globals())",
        "class Collection:",
        "    def __init__(self, values): self.values = list(values); self.count = len(self.values)",
        "    def item(self, index): return self.values[index]",
        "class Component:",
        "    def __init__(self, name): self.name = name",
        "class Occurrence:",
        "    def __init__(self, component, path): self.component = component; self.fullPathName = path",
        "class Context:",
        "    def __init__(self, root, components): self.root = root; self.design = types.SimpleNamespace(allComponents=Collection(components)); self.identity_checks = 0",
        "    def assert_identity(self): self.identity_checks += 1",
        "def _cad_cast(_type_name, value): return value",
        "def _cad_items(collection): return [collection.item(index) for index in range(collection.count)]",
        "def _entity_input_keys(data, required=(), optional=()):",
        "    if set(data) - set(required) - set(optional): raise ValueError('unsupported query field')",
        "def _entity_json_object(value, _label):",
        "    if not isinstance(value, dict): raise ValueError('expected object')",
        "    return value",
        "def _component_query_fields(data, count_interval, default_expect): return count_interval(data.get('expect', default_expect), 'expect')",
        "def _entity_count_interval_exact(value, _label): return value, value",
        "def _entity_count_interval_bounds(value, _label): return value.get('min'), value.get('max')",
        "def _entity_in(value, interval): return (interval[0] is None or value >= interval[0]) and (interval[1] is None or value <= interval[1])",
        "def _component_query_identity(ctx): ctx.assert_identity()",
        "def _component_filter_fields(filters, allowed=('name',)):",
        "    unsupported = set(filters) - set(allowed)",
        "    if unsupported: raise ValueError('unsupported component filter')",
        "    return dict(filters)",
        "def _entity_name_filter(value):",
        "    if not isinstance(value, str): raise ValueError('name must be text')",
        "    return value",
        "def _component_filter_values(filters, validators): return {key: validate(filters[key]) for key, validate in validators}",
        "root = Component('Root')",
        "panel = Component('Panel')",
        "other = Component('Other')",
        "root.allOccurrences = Collection([Occurrence(panel, 'Panel:1')])",
        "ctx = Context(root, [root, panel, other])",
        `scope_query = json.loads(${JSON.stringify(JSON.stringify(componentScopeQuery))})`,
        `frame_query = json.loads(${JSON.stringify(JSON.stringify(componentFrameQuery))})`,
        "scope_matches, scope_result = _reference_query_query_for_plan_1(ctx, scope_query)",
        "frame_matches, frame_result = _reference_query_query_for_plan_2(ctx, frame_query)",
        "print(json.dumps([[entity.name for entity in scope_matches], scope_result, [entity.name for entity in frame_matches], frame_result, ctx.identity_checks]))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: componentQueryFinal.prepared.request.code }
  );
  assert.equal(componentQueryOracle.status, 0, componentQueryOracle.stderr);
  assert.deepEqual(JSON.parse(componentQueryOracle.stdout), [
    ["Panel"],
    {
      success: true,
      status: "pass",
      count: 1,
      candidateCount: 3,
      expect: { min: 1, max: 1, passed: true },
    },
    ["Root"],
    {
      success: true,
      status: "pass",
      count: 1,
      candidateCount: 2,
      expect: { min: 1, max: 1, passed: true },
    },
    4,
  ]);
  assert.deepEqual(
    classMethods(componentQueryFinal.prepared.request.code, "CadContext"),
    [
      "__init__",
      "assert_identity",
      "resolve",
      "_cad_resolve_basic_reference",
      "ref",
    ]
  );
  assert.deepEqual(
    classMethods(componentQueryFinal.prepared.request.code, "_CadQueryContext"),
    [
      "__init__",
      "resolve",
      "_expression_text",
      "_expression_require_explicit_units",
      "_expression_dimensional",
      "length",
    ]
  );
  assert.doesNotMatch(
    componentQueryFinal.prepared.request.code,
    /def _entity_query\(|def _entity_candidates\(|def _entity_describe\(/
  );
  assert.match(
    componentQueryFinal.prepared.request.code,
    /def _component_global_candidates\(/
  );
  assert.match(
    componentQueryFinal.prepared.request.code,
    /def _component_instance_candidates\(/
  );
  assert.doesNotMatch(
    componentQueryFinal.prepared.request.code,
    /def _component_target_single_candidate\(/
  );
  const componentQueryTypeCheckPrelude =
    "typeCheckPrelude" in componentQueryFinal.prepared &&
    typeof componentQueryFinal.prepared.typeCheckPrelude === "string"
      ? componentQueryFinal.prepared.typeCheckPrelude
      : undefined;
  const componentQueryNative = preparePinnedPython(
    componentQueryFinal.prepared.request.code,
    componentQueryFinal.prepared.request.document,
    componentQueryFinal.prepared.request.resultMode,
    componentQueryFinal.prepared.request.activateDocument,
    componentQueryFinal.prepared.request.documentBinding,
    [],
    componentQueryTypeCheckPrelude
  );
  const componentQueryCertificate = await checker.check(
    checker.prepare(componentQueryNative.admissionCode)
  );
  assert.equal(componentQueryCertificate.report.status, "passed");
  componentQueryCertificate.fence(componentQueryNative.admissionCode);

  const typeCheckPrelude =
    "typeCheckPrelude" in final.prepared &&
    typeof final.prepared.typeCheckPrelude === "string"
      ? final.prepared.typeCheckPrelude
      : undefined;
  const native = preparePinnedPython(
    final.prepared.request.code,
    final.prepared.request.document,
    final.prepared.request.resultMode,
    final.prepared.request.activateDocument,
    final.prepared.request.documentBinding,
    [],
    typeCheckPrelude
  );
  const certificate = await checker.check(
    checker.prepare(native.admissionCode)
  );
  assert.equal(certificate.report.status, "passed");
  certificate.fence(native.admissionCode);

  const showRoot: CadObservedRoot = {
    ...root,
    requestId: "section-view-show-root",
    input: {
      ...root.input,
      data: { mode: "show", name: "Cut" },
    },
  };
  const show = planner.next(showRoot, []);
  assert.equal(show.kind, "execute");
  assert.match(show.prepared.request.code, /def _section_view_toggle\(/);
  assert.doesNotMatch(show.prepared.request.code, /cad\.alias\.observe/);

  const helperRoot: CadObservedRoot = {
    ...root,
    requestId: "section-view-helper-root",
    input: {
      ...root.input,
      data: {
        mode: "helper",
        name: "Helper",
        plane: { name: "Custom Plane" },
        offset: "0 mm",
      },
    },
  };
  const helperObservation = planner.next(helperRoot, []);
  assert.equal(helperObservation.kind, "observe");
  assert.match(helperObservation.prepared.request.code, /Custom Plane/);
  const helperAlias = JSON.stringify({
    kind: "plane",
    token: "helper-plane-token",
  });
  const helperFinal = planner.next(helperRoot, [
    {
      stdout: JSON.stringify({
        version: 1,
        document,
        aliases: { "Custom Plane": helperAlias },
      }),
      stderr: "",
      returnValue: null,
    },
  ]);
  assert.equal(helperFinal.kind, "execute");
  const helperCode = helperFinal.prepared.request.code;
  assert.deepEqual(basicReferenceDefinitions(helperCode), [
    "_cad_basic_reference_data",
    "_cad_basic_reference_name_alias",
    "_cad_basic_reference_name_alias_target",
    "_cad_basic_reference_name_candidates_collection",
    "_cad_basic_reference_name_present_snapshot",
    "_cad_basic_reference_ref_full",
    "_cad_basic_reference_resolver",
    "_cad_basic_reference_scope",
    "_cad_basic_reference_token_candidates",
  ]);
  assert.deepEqual(
    [...helperCode.matchAll(/^def (_datum_plane_[^(]+|_datum_plane)\(/gm)]
      .map((match) => match[1]!)
      .sort(),
    [
      "_datum_plane_apply",
      "_datum_plane_associativity",
      "_datum_plane_finish",
      "_datum_plane_name",
      "_datum_plane_start",
      "_datum_plane_with_kind",
    ]
  );
  assert.deepEqual(classMethods(helperCode, "CadContext"), [
    "__init__",
    "assert_identity",
    "proxy",
    "resolve",
    "_cad_resolve_basic_reference",
    "ref",
  ]);
  assert.deepEqual(classMethods(helperCode, "_CadQueryContext"), [
    "_expression_text",
    "_expression_require_explicit_units",
    "_expression_dimensional",
    "length",
  ]);
  assert.match(
    helperCode,
    /_section_view_helper\(ctx, data, _datum_plane_with_kind, "plane"\)/
  );
  assert.match(helperCode, /resolve\(data\["plane"\], reference_kind\)/);
  assert.doesNotMatch(helperCode, /def _datum_plane_reference_kind\(/);
  assert.doesNotMatch(helperCode, /def _entity_query\(/);
  const helperQueryAlias: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: {
        "Custom Plane": JSON.stringify({
          query: { kind: "component", filters: { name: "Root" } },
        }),
      },
    }),
    stderr: "",
    returnValue: null,
  };
  assert.throws(
    () => planner.next(helperRoot, [helperQueryAlias]),
    /query plans do not match/
  );
  const helperTypeCheckPrelude =
    "typeCheckPrelude" in helperFinal.prepared &&
    typeof helperFinal.prepared.typeCheckPrelude === "string"
      ? helperFinal.prepared.typeCheckPrelude
      : undefined;
  const helperNative = preparePinnedPython(
    helperCode,
    helperFinal.prepared.request.document,
    helperFinal.prepared.request.resultMode,
    helperFinal.prepared.request.activateDocument,
    helperFinal.prepared.request.documentBinding,
    [],
    helperTypeCheckPrelude
  );
  assert.equal(callerFromNative(helperNative.code), helperCode);
  const helperCertificate = await checker.check(
    checker.prepare(helperNative.admissionCode)
  );
  assert.equal(helperCertificate.report.status, "passed");
  helperCertificate.fence(helperNative.admissionCode);
});

test("helper preserves the observed planar-face input and offset contract", async () => {
  assert.deepEqual(sectionOracle.helperRequest, {
    name: "Helper",
    plane: { kind: "face", token: "planar-face-token" },
    offset: "-2 mm",
  });
  assert.equal(
    sectionOracle.helper.representation,
    "construction plane helper, NOT a clipping section"
  );
  assert.equal(sectionOracle.helper.entity.ref.kind, "ConstructionPlane");

  const helperFaceRoot: CadObservedRoot = {
    clientId: "host",
    requestId: "section-view-helper-face-root",
    buildId: "section-view-helper-face-build",
    input: {
      operation: "section.view",
      data: {
        mode: "helper",
        name: sectionOracle.helperRequest.name,
        plane: { name: "Planar Face" },
        offset: sectionOracle.helperRequest.offset,
      },
      document,
    },
  };
  assert.ok(cadMethod.createObservedPlanner);
  const planner = cadMethod.createObservedPlanner!({
    sourceRoot,
    build: createCadObservedBuildFence(helperFaceRoot.buildId),
  });
  const observation = planner.next(helperFaceRoot, []);
  assert.equal(observation.kind, "observe");
  assert.match(observation.prepared.request.code, /Planar Face/);

  const faceAlias = JSON.stringify(sectionOracle.helperRequest.plane);
  const final = planner.next(helperFaceRoot, [
    {
      stdout: JSON.stringify({
        version: 1,
        document,
        aliases: { "Planar Face": faceAlias },
      }),
      stderr: "",
      returnValue: null,
    },
  ]);
  assert.equal(final.kind, "execute");
  assert.equal(final.prepared.request.document.creationId, document.creationId);
  const code = final.prepared.request.code;
  assert.match(code, /planar-face-token/);
  assert.match(
    code,
    /_section_view_helper\(ctx, data, _datum_plane_with_kind, "face"\)/
  );
  assert.deepEqual(basicReferenceDefinitions(code), [
    "_cad_basic_reference_data",
    "_cad_basic_reference_name_alias",
    "_cad_basic_reference_name_alias_target",
    "_cad_basic_reference_name_candidates_body_subentities",
    "_cad_basic_reference_name_present_snapshot",
    "_cad_basic_reference_ref_full",
    "_cad_basic_reference_resolver",
    "_cad_basic_reference_scope",
    "_cad_basic_reference_token_candidates",
  ]);
  assert.deepEqual(
    [...code.matchAll(/^def (_datum_plane_[^(]+|_datum_plane)\(/gm)]
      .map((match) => match[1]!)
      .sort(),
    [
      "_datum_plane_apply",
      "_datum_plane_associativity",
      "_datum_plane_finish",
      "_datum_plane_name",
      "_datum_plane_start",
      "_datum_plane_with_kind",
    ]
  );
  assert.deepEqual(classMethods(code, "CadContext"), [
    "__init__",
    "assert_identity",
    "proxy",
    "resolve",
    "_cad_resolve_basic_reference",
    "ref",
  ]);
  assert.deepEqual(classMethods(code, "_CadQueryContext"), [
    "_expression_text",
    "_expression_require_explicit_units",
    "_expression_dimensional",
    "length",
  ]);

  const typeCheckPrelude =
    "typeCheckPrelude" in final.prepared &&
    typeof final.prepared.typeCheckPrelude === "string"
      ? final.prepared.typeCheckPrelude
      : undefined;
  const native = preparePinnedPython(
    code,
    final.prepared.request.document,
    final.prepared.request.resultMode,
    final.prepared.request.activateDocument,
    final.prepared.request.documentBinding,
    [],
    typeCheckPrelude
  );
  assert.equal(callerFromNative(native.code), code);
  const checker = createPythonAdmission({
    typingRoot,
    definitionsRoot: typingRoot,
    pythonExecutable:
      process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["PYTHON"] ??
      "python3",
  });
  const certificate = await checker.check(
    checker.prepare(native.admissionCode)
  );
  assert.equal(certificate.report.status, "passed");
  certificate.fence(native.admissionCode);

  assert.match(
    code,
    /_section_view_helper\(ctx, data, _datum_plane_with_kind, "face"\)/,
    "helper dispatch must use the kind from the accepted host alias observation"
  );
  assert.match(code, /ctx\.resolve\(data\["plane"\], reference_kind\)/);
  assert.doesNotMatch(code, /def _datum_plane_reference_kind\(/);
  assert.doesNotMatch(code, /_cad_basic_reference_ref_face/);
});

test("the section.view alias adapter advances durable observation into its final child", async () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "section-view-observed-")
  );
  const root: CadObservedRoot = {
    clientId: "host",
    requestId: "section-view-durable-root",
    buildId: "section-view-durable-build",
    input: {
      operation: "section.view",
      data: {
        mode: "create",
        name: "Cut",
        plane: { kind: "plane", name: "Custom Plane" },
        offset: "0 mm",
      },
      document,
    },
  };
  const planner = createCadObservedAliasPlanner(
    createSectionViewObservedAliasPreparation({
      sourceRoot,
      build: createCadObservedBuildFence(root.buildId),
    })
  );
  const codes: string[] = [];
  const jobs = new Map<string, JobView>();
  const broker: BrokerPort = {
    submit: async (_clientId, request) => {
      codes.push(request.code);
      const result: JsonValue =
        codes.length === 1
          ? {
              stdout: JSON.stringify({
                version: 1,
                document,
                aliases: {
                  "Custom Plane": JSON.stringify({
                    kind: "plane",
                    token: "plane-token",
                  }),
                },
              }),
              stderr: "",
              returnValue: null,
            }
          : { value: "section request accepted by fake broker" };
      const job: JobView = {
        id: `section-view-child-${codes.length}`,
        requestId: request.requestId,
        state: "succeeded",
        sourceHash: createHash("sha256").update(request.code).digest("hex"),
        result,
      };
      jobs.set(request.requestId, job);
      return job;
    },
    get: async (_clientId, requestId) => {
      const job = jobs.get(requestId);
      if (job === undefined) throw new Error("NOT_FOUND");
      return job;
    },
    cancel: async () => {
      throw new Error("Unexpected cancel");
    },
    status: async () => {
      throw new Error("Unexpected status");
    },
    control: async () => {
      throw new Error("Unexpected control");
    },
  };

  try {
    for (const expected of ["pending", "observed", "pending", "finished"]) {
      const state = await advanceObservedCad(
        createCadObservationJournal(directory),
        broker,
        planner,
        root
      );
      assert.equal(state.state, expected);
    }

    assert.equal(codes.length, 2);
    assert.match(codes[0]!, /_cad_alias_snapshot/);
    assert.match(codes[1]!, /_cad_basic_reference_name_alias/);
    assert.match(codes[1]!, /plane-token/);
    assert.equal(
      jobs.get(cadObservedChildRequestId(root, 1))?.state,
      "succeeded"
    );
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});

test("fake SDK preserves planar-face inputs and rejects nonplanar targets", async () => {
  const prepared = prepare({
    mode: "create",
    name: "Cut",
    plane: { kind: "plane", token: "plane-token" },
    offset: sectionOracle.createOffset.expression,
  });
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const prepareNative = (data: JsonValue) => {
    const operation = prepare(data);
    return preparePinnedPython(
      operation.request.code,
      operation.request.document,
      operation.request.resultMode,
      operation.request.activateDocument,
      operation.request.documentBinding,
      [],
      operation.typeCheckPrelude
    );
  };
  const untypedFaceNative = prepareNative({
    mode: "create",
    name: "Cut",
    plane: { token: "face-token" },
    offset: sectionOracle.createOffset.expression,
  });
  const nonPlanarNative = prepareNative({
    mode: "create",
    name: "Cut",
    plane: { token: "body-token" },
    offset: sectionOracle.createOffset.expression,
  });
  const aliasRoot: CadObservedRoot = {
    clientId: "host",
    requestId: "section-view-face-alias-root",
    buildId: "section-view-face-alias-build",
    input: {
      operation: "section.view",
      data: {
        mode: "create",
        name: "Cut",
        plane: { name: "Planar Face" },
        offset: sectionOracle.createOffset.expression,
      },
      document,
    },
  };
  assert.ok(cadMethod.createObservedPlanner);
  const aliasPlanner = cadMethod.createObservedPlanner!({
    sourceRoot,
    build: createCadObservedBuildFence(aliasRoot.buildId),
  });
  const aliasObservationStep = aliasPlanner.next(aliasRoot, []);
  assert.equal(aliasObservationStep.kind, "observe");
  const aliasValue = JSON.stringify({
    kind: "face",
    token: "face-token",
  });
  const aliasFact: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: { "Planar Face": aliasValue },
    }),
    stderr: "",
    returnValue: null,
  };
  const aliasFinal = aliasPlanner.next(aliasRoot, [aliasFact]);
  assert.equal(aliasFinal.kind, "execute");
  const aliasFaceNative = preparePinnedPython(
    aliasFinal.prepared.request.code,
    aliasFinal.prepared.request.document,
    aliasFinal.prepared.request.resultMode,
    aliasFinal.prepared.request.activateDocument,
    aliasFinal.prepared.request.documentBinding,
    []
  );
  const script = String.raw`import contextlib, io, json, sys, types
request = json.load(sys.stdin)
trace = []
current_app = None
current_design = None
current_alias_value = None

class Base:
    pass

adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
core.Base = Base

class Application:
    @staticmethod
    def get():
        return current_app

core.Application = Application
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
sys.modules["adsk.fusion"] = fusion
adsk.core = core
adsk.fusion = fusion

class Attributes:
    def itemByName(self, group, name):
        assert group == "fmcad.aliases"
        if name == "Planar Face" and current_alias_value is not None:
            return types.SimpleNamespace(value=current_alias_value)
        return None

class Units:
    def isValidExpression(self, expression, units):
        trace.append(["valid", expression, units])
        return expression == request["offset"]["expression"] and units == "cm"
    def evaluateExpression(self, expression, units):
        trace.append(["evaluate", expression, units])
        assert expression == request["offset"]["expression"]
        assert units == "cm"
        return request["offset"]["centimeters"]

class References:
    count = 0

class Collection:
    def __init__(self, values=()):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

class Root:
    objectType = "adsk::fusion::Component"
    name = "root"
    entityToken = "root-token"
    nativeObject = None
    assemblyContext = None
    attributes = Attributes()
    bRepBodies = Collection()
    sketches = Collection()
    features = Collection()
    constructionPlanes = Collection()
    constructionAxes = Collection()
    constructionPoints = Collection()
    allOccurrences = Collection()

root = Root()

class Plane:
    objectType = "adsk::fusion::ConstructionPlane"
    name = "XZ"
    entityToken = "plane-token"
    nativeObject = None
    assemblyContext = None
    component = root

plane = Plane()

class Face:
    objectType = "adsk::fusion::BRepFace"
    name = "Planar Face"
    entityToken = "face-token"
    parentComponent = root
    nativeObject = None
    assemblyContext = None

face = Face()

class Body:
    objectType = "adsk::fusion::BRepBody"
    name = "Nonplanar Body"
    entityToken = "body-token"
    parentComponent = root
    nativeObject = None
    assemblyContext = None

body = Body()

class Section:
    objectType = "adsk::fusion::SectionAnalysis"
    entityToken = "section-token"
    parentComponent = root
    nativeObject = None
    assemblyContext = None
    def __init__(self, analyses):
        self.name = ""
        self.analyses = analyses
        self._visible = False
    @property
    def isLightBulbOn(self):
        trace.append(["read-section-light-bulb"])
        return self._visible
    @isLightBulbOn.setter
    def isLightBulbOn(self, value):
        trace.append(["write-section-light-bulb", value])
        self._visible = value
    @property
    def isVisible(self):
        trace.append(["read-section-is-visible"])
        return self._visible and self.analyses.isLightBulbOn

class Sections:
    def __init__(self, analyses):
        self.analyses = analyses
        self.values = []
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]
    def createInput(self, input_plane, offset_cm):
        trace.append(["createInput", input_plane.entityToken, offset_cm])
        return {"plane": input_plane, "offsetCm": offset_cm}
    def add(self, section_input):
        trace.append(["add", section_input["offsetCm"]])
        section = Section(self.analyses)
        self.values.append(section)
        return section

class Analyses:
    def __init__(self):
        self._visible = False
        self.sectionAnalyses = Sections(self)
    @property
    def isLightBulbOn(self):
        trace.append(["read-analyses-light-bulb"])
        return self._visible

class Design:
    def __init__(self, document):
        self.parentDocument = document
        self.rootComponent = root
        self.unitsManager = Units()
        self.analyses = Analyses()
        self.allComponents = Collection([root])
    def findEntityByToken(self, token):
        trace.append(["findEntityByToken", token])
        targets = {
            plane.entityToken: plane,
            face.entityToken: face,
            body.entityToken: body,
        }
        return [targets[token]] if token in targets else []

class Products:
    def itemByProductType(self, product_type):
        assert product_type == "DesignProductType"
        return current_design

class Document:
    name = "Pinned"
    creationId = "pin-1"
    isValid = True
    allDocumentReferences = References()
    def __init__(self):
        self.products = Products()

class Documents:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

class DesignApi:
    @staticmethod
    def cast(value):
        return value if value is current_design else None

fusion.Design = DesignApi

def execute(native_code, alias_value=None):
    global trace, current_app, current_design, current_alias_value
    trace = []
    current_alias_value = alias_value
    doc = Document()
    current_design = Design(doc)
    current_app = types.SimpleNamespace(
        documents=Documents([doc]), activeDocument=doc
    )
    namespace = {}
    output = io.StringIO()
    error = None
    try:
        with contextlib.redirect_stdout(output):
            exec(native_code, namespace)
    except Exception as exception:
        error = {"type": type(exception).__name__, "message": str(exception)}
    result = json.loads(output.getvalue()) if output.getvalue() else None
    return {
        "error": error,
        "result": result,
        "trace": trace,
        "folderVisible": current_design.analyses.isLightBulbOn,
        "receipt": (
            json.loads(namespace["_mcp_result"])
            if "_mcp_result" in namespace else None
        ),
    }

json.dump({
    "actual": execute(request["nativeCode"]),
    "withoutLength": execute(request["withoutLengthCode"]),
    "untypedFace": execute(request["untypedFaceNativeCode"]),
    "aliasFace": execute(request["aliasFaceNativeCode"], request["aliasValue"]),
    "nonPlanar": execute(request["nonPlanarNativeCode"]),
}, sys.stdout)
`;
  const lengthDefinition = /^ {4}def length\(self, expression[^)]*\)/gm;
  assert.equal([...prepared.request.code.matchAll(lengthDefinition)].length, 1);
  const withoutLengthCaller = prepared.request.code.replace(
    lengthDefinition,
    "    def _omitted_length(self, expression: object)"
  );
  const withoutLengthNative = preparePinnedPython(
    withoutLengthCaller,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const result = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    ["-I", "-c", script],
    {
      cwd: sourceRoot,
      encoding: "utf8",
      input: JSON.stringify({
        nativeCode: native.code,
        withoutLengthCode: withoutLengthNative.code,
        untypedFaceNativeCode: untypedFaceNative.code,
        aliasFaceNativeCode: aliasFaceNative.code,
        nonPlanarNativeCode: nonPlanarNative.code,
        aliasValue,
        offset: sectionOracle.createOffset,
      }),
    }
  );
  assert.equal(result.status, 0, result.stderr);
  const reports = JSON.parse(result.stdout) as {
    actual: {
      error: { type: string; message: string } | null;
      result: { representation: string; isVisible: boolean } | null;
      trace: unknown[][];
      folderVisible: boolean;
      receipt: {
        document: { creationId: string; name: string };
        returnValue: null;
      } | null;
    };
    withoutLength: {
      error: { type: string; message: string } | null;
      result: unknown;
      trace: unknown[][];
      receipt: null;
    };
    untypedFace: {
      error: { type: string; message: string } | null;
      trace: unknown[][];
    };
    aliasFace: {
      error: { type: string; message: string } | null;
      trace: unknown[][];
    };
    nonPlanar: {
      error: { type: string; message: string } | null;
      trace: unknown[][];
      receipt: unknown;
    };
  };
  const report = reports.actual;
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.doesNotMatch(native.code, /class CadRootExpressionContext/);
  assert.equal(report.error, null, report.error?.message);
  assert.equal(report.result?.representation, "real section analysis");
  assert.equal(report.result?.isVisible, false);
  assert.equal(report.folderVisible, false);
  assert.ok(report.receipt);
  assert.equal(report.receipt.document.creationId, document.creationId);
  assert.equal(report.receipt.document.name, document.name);
  assert.equal(report.receipt.returnValue, null);
  assert.equal(reports.withoutLength.error?.type, "AttributeError");
  assert.match(reports.withoutLength.error?.message ?? "", /length/);
  assert.equal(reports.withoutLength.result, null);
  assert.equal(reports.withoutLength.receipt, null);
  assert.equal(
    reports.withoutLength.trace.some(
      ([operation]) => operation === "createInput"
    ),
    false,
    "omitting canonical length must fail before section SDK creation"
  );
  assert.equal(reports.untypedFace.error, null);
  assert.ok(
    reports.untypedFace.trace.some(
      ([operation, token, centimeters]) =>
        operation === "createInput" &&
        token === "face-token" &&
        centimeters === sectionOracle.createOffset.centimeters
    ),
    "an untyped token resolving to a planar face remains a valid section plane"
  );
  assert.equal(reports.aliasFace.error, null);
  assert.ok(
    reports.aliasFace.trace.some(
      ([operation, token, centimeters]) =>
        operation === "createInput" &&
        token === "face-token" &&
        centimeters === sectionOracle.createOffset.centimeters
    ),
    "an observed name alias resolving to a planar face remains valid"
  );
  assert.equal(reports.nonPlanar.error?.type, "ValueError");
  assert.match(
    reports.nonPlanar.error?.message ?? "",
    /construction plane or planar face/
  );
  assert.equal(reports.nonPlanar.receipt, null);
  assert.equal(
    reports.nonPlanar.trace.some(([operation]) => operation === "createInput"),
    false,
    "nonplanar targets must be rejected before section creation"
  );
  assert.ok(
    report.trace.some(
      ([operation, expression, units]) =>
        operation === "evaluate" &&
        expression === sectionOracle.createOffset.expression &&
        units === "cm"
    ),
    "canonical CadContext.length semantics evaluate the signed expression in cm"
  );
  assert.ok(
    report.trace.some(
      ([operation, token, centimeters]) =>
        operation === "createInput" &&
        token === "plane-token" &&
        centimeters === sectionOracle.createOffset.centimeters
    )
  );
});

test("offline behavioral fixture preserves section.view effects and output", () => {
  const python =
    process.env["REFERENCE_TEST_PYTHON"] ?? process.env["PYTHON"] ?? "python3";
  const result = spawnSync(python, ["tests/cad-section-view-contract.py"], {
    cwd: sourceRoot,
    encoding: "utf8",
    env: {
      ...process.env,
      REFERENCE_TEST_PYTHON: python,
      FMCAD_REFERENCE_PYTHON: python,
      FMCAD_PYTHON: python,
    },
  });

  const output = `${result.stdout}${result.stderr}`;
  assert.equal(result.status, 0, output);
  assert.match(output, /Ran 8 tests/);
  assert.match(output, /OK/);
});
