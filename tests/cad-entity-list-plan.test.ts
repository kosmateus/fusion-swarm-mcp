import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import type { JsonValue } from "../src/contracts";
import { createCadRuntime } from "../src/cad";
import type { CadMethodBuildInput, CadMethodModule } from "../src/cad/types";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import { planPayloadDependencies } from "../src/cad/source-registry";
import {
  cadEntityListEnumerationPlan,
  cadEntityListObservedScopeReferenceBatch,
  cadEntityListObservedScopeReferences,
  cadEntityListScopeSourcePlan,
  cadEntityListScopePlans,
  cadEntityListProfileMethodForSnapshot,
} from "../src/cad/entity-list-plan";
import { reduceCadObservedAliasBatchPrefix } from "../src/cad/observed-alias-prefix";

const document = { name: "Entity list plan", creationId: "entity-list-plan" };
const enumerationOperation = "fixture.entity-list-enumeration";

const input = (data: JsonValue): CadMethodBuildInput => ({ data, document });

const classMethodNames = (source: string, name: string): string[] => {
  const declaration = new RegExp(
    `^class ${name}(?:\\([^\\n]*\\))?:\\n`,
    "m"
  ).exec(source);
  if (!declaration) return [];
  const bodyStart = declaration.index + declaration[0].length;
  const nextDeclaration = source.slice(bodyStart).search(/^(?:class|def) /m);
  const body = source.slice(
    bodyStart,
    nextDeclaration === -1 ? source.length : bodyStart + nextDeclaration
  );
  return [...body.matchAll(/^ {4}def ([A-Za-z_]\w*)\(/gm)].map(
    (match) => match[1]!
  );
};

const enumerationMethod: CadMethodModule = {
  operation: enumerationOperation,
  resultMode: "none",
  activateDocument: false,
  roots: (buildInput) => cadEntityListEnumerationPlan(buildInput).roots,
  conditions: {},
  definitions: [],
  sources: [],
  selectSourcePlan: (buildInput) => {
    const plan = cadEntityListEnumerationPlan(buildInput);
    return { definitions: plan.definitions, sources: plan.sources };
  },
  typeCheckSources: (buildInput) =>
    cadEntityListEnumerationPlan(buildInput).typeCheckSources,
  buildWrapper: (buildInput) =>
    cadEntityListEnumerationPlan(buildInput).requiresOccurrenceProxy
      ? "entity = _cad_cast('adsk.core.Base', None)\noccurrence = _cad_cast('adsk.fusion.Occurrence | None', None)\nentity = _cad_entity_proxy(entity, occurrence)\nprint(None)\n"
      : "print(None)\n",
};

const enumerationRuntime = createCadRuntime({
  sourceRoot: process.cwd(),
  detachTypeCheckSources: true,
  methods: [enumerationMethod],
});

const scopeOperation = "fixture.entity-list-scope";
const scopeSnapshot = { Part: null };
const scopeSourcePlan = (buildInput: CadMethodBuildInput) =>
  cadEntityListScopeSourcePlan(buildInput, scopeSnapshot);
const scopeMethod: CadMethodModule = {
  operation: scopeOperation,
  resultMode: "none",
  activateDocument: false,
  roots: (buildInput) => scopeSourcePlan(buildInput).roots,
  conditions: {},
  definitions: [],
  sources: [],
  selectSourcePlan: (buildInput) => {
    const plan = scopeSourcePlan(buildInput);
    return { definitions: plan.definitions, sources: plan.sources };
  },
  typeCheckSources: (buildInput) =>
    scopeSourcePlan(buildInput).typeCheckSources,
  buildWrapper: (buildInput) => {
    const plan = scopeSourcePlan(buildInput);
    if (!plan.basic)
      throw new Error("The fixture requires a basic scope reference");
    const scope = cadEntityListObservedScopeReferences(buildInput)[0];
    if (!scope)
      throw new Error("The fixture requires a component scope reference");
    return [
      "import adsk.core",
      plan.basic.resolverSource,
      'def _fixture_reference_unavailable(_ctx: "CadContext", _entity: "adsk.core.Base") -> "JsonRecord":',
      "    return {}",
      'doc = _cad_cast("adsk.core.Document", globals()["__swarm_document__"])',
      'design = _cad_cast("adsk.fusion.Design", None)',
      "ctx = CadContext(doc, design, _cad_basic_reference_resolver, _fixture_reference_unavailable, " +
        `${plan.basic.aliasSnapshotExpression ?? "{}"})`,
      `component = _cad_basic_reference_resolver(ctx, ${JSON.stringify(scope.reference)}, "component")`,
      "print(None)",
      "",
    ].join("\n");
  },
};
const scopeRuntime = createCadRuntime({
  sourceRoot: process.cwd(),
  detachTypeCheckSources: true,
  methods: [scopeMethod],
});

const queryScopeOperation = "fixture.entity-list-query-scope";
const queryScopeSourcePlan = (buildInput: CadMethodBuildInput) =>
  cadEntityListScopeSourcePlan(buildInput, {});
const queryScopeMethod: CadMethodModule = {
  operation: queryScopeOperation,
  resultMode: "none",
  activateDocument: false,
  roots: (buildInput) => queryScopeSourcePlan(buildInput).roots,
  conditions: {},
  definitions: [],
  sources: [],
  selectSourcePlan: (buildInput) => {
    const plan = queryScopeSourcePlan(buildInput);
    return { definitions: plan.definitions, sources: plan.sources };
  },
  typeCheckSources: (buildInput) =>
    queryScopeSourcePlan(buildInput).typeCheckSources,
  buildWrapper: (buildInput) => {
    const plan = queryScopeSourcePlan(buildInput);
    const source = plan.queryResolverSource;
    if (!source) throw new Error("The fixture requires a query scope");
    return [
      source,
      'def _resolve_scope(ctx: object, reference: "JsonObject", kind: str | None) -> "adsk.core.Base":',
      "    return _entity_resolve_reference_impl(ctx, reference, kind, _cad_entity_list_query_for_scope)",
      "print(None)",
      "",
    ].join("\n");
  },
};
const queryScopeRuntime = createCadRuntime({
  sourceRoot: process.cwd(),
  detachTypeCheckSources: true,
  methods: [queryScopeMethod],
});

test("entity.list selects one native enumerator for each explicit kind", () => {
  const expected = {
    component: { symbol: "_cad_entities_component", proxy: false },
    occurrence: { symbol: "_cad_entities_occurrence", proxy: false },
    body: { symbol: "_cad_entity_candidate_bodies", proxy: false },
    sketch: { symbol: "_cad_entities_sketch", proxy: false },
    feature: { symbol: "_cad_entities_feature", proxy: false },
    face: { symbol: "_cad_entities_face", proxy: false },
    edge: { symbol: "_cad_entities_edge", proxy: false },
    vertex: { symbol: "_cad_entities_vertex", proxy: false },
    profile: { symbol: "_cad_entities_profile", proxy: false },
    plane: { symbol: "_cad_entities_plane", proxy: false },
    axis: { symbol: "_cad_entities_axis", proxy: false },
    point: { symbol: "_cad_entities_point", proxy: false },
    parameter: { symbol: "_cad_entities_parameter", proxy: false },
  } as const;

  for (const [kind, { symbol, proxy }] of Object.entries(expected)) {
    const plan = cadEntityListEnumerationPlan(input({ kind }));
    assert.equal(plan.kind, kind);
    assert.equal(plan.requiresOccurrenceProxy, proxy, kind);
    assert.deepEqual(
      plan.roots,
      [symbol, ...(proxy ? ["_cad_entity_proxy"] : [])],
      kind
    );
    assert.deepEqual(
      plan.definitions.map(({ symbol: definition }) => definition),
      [
        symbol,
        ...(proxy
          ? ["_cad_require_result", "_cad_entity_proxy", "_cad_cast"]
          : []),
      ],
      `${kind} definitions`
    );
    assert.deepEqual(
      plan.sources.map(({ symbol: source }) => source),
      [
        symbol,
        ...(proxy
          ? ["_cad_require_result", "_cad_entity_proxy", "_cad_cast"]
          : []),
      ],
      `${kind} source`
    );
  }
});

test("missing and null kind preserve default component enumeration", () => {
  const expectedRoots = [
    "_cad_entity_candidate_bodies",
    "_cad_entities_sketch",
    "_cad_entities_feature",
    "_cad_entities_plane",
    "_cad_entities_axis",
    "_cad_entity_list_default_points",
  ];

  for (const data of [{}, { kind: null }]) {
    const plan = cadEntityListEnumerationPlan(input(data));
    assert.equal(plan.kind, null);
    assert.equal(plan.requiresOccurrenceProxy, false);
    assert.deepEqual(plan.roots, expectedRoots);
    assert.ok(
      plan.sources.some(
        ({ symbol }) => symbol === "_cad_entity_list_default_points"
      )
    );
    assert.ok(
      !plan.roots.includes("_cad_entities_point"),
      "default includes construction points only, not sketch points"
    );
  }
});

test("entity.list includes proxying only for occurrence-scoped nonproxy kinds", () => {
  for (const kind of [null, "body", "edge", "point"]) {
    const data: JsonValue = {
      ...(kind === null ? {} : { kind }),
      occurrence: { name: "Assembly:1+Part:1" },
    };
    const plan = cadEntityListEnumerationPlan(input(data));
    assert.equal(plan.requiresOccurrenceProxy, true, String(kind));
    assert.ok(plan.roots.includes("_cad_entity_proxy"), String(kind));
  }
  for (const kind of ["component", "occurrence", "parameter"]) {
    const plan = cadEntityListEnumerationPlan(
      input({ kind, occurrence: { name: "Assembly:1+Part:1" } })
    );
    assert.equal(plan.requiresOccurrenceProxy, false, kind);
    assert.ok(!plan.roots.includes("_cad_entity_proxy"), kind);
  }

  for (const occurrence of [false, 42, []]) {
    const plan = cadEntityListEnumerationPlan(
      input({ kind: "body", occurrence })
    );
    assert.equal(plan.requiresOccurrenceProxy, false);
    assert.ok(!plan.roots.includes("_cad_entity_proxy"));
  }
});

test("entity.list rejects malformed operation data and unsupported kinds", () => {
  assert.throws(
    () => cadEntityListEnumerationPlan(input([])),
    /Operation data must be an object/
  );
  assert.throws(
    () => cadEntityListEnumerationPlan(input({ kind: 42 })),
    /Entity kind must be a string or null/
  );
  assert.throws(
    () => cadEntityListEnumerationPlan(input({ kind: "not-a-kind" })),
    /Unsupported entity\.list kind/
  );
});

test("entity.list scope plans preserve concrete reference resolver branches", () => {
  const plans = cadEntityListScopePlans(
    input({
      component: { name: "Part" },
      occurrence: { token: "occurrence-token" },
    }),
    { Part: null }
  );

  assert.deepEqual(
    plans.map(({ field, expectedKind }) => [field, expectedKind]),
    [
      ["component", "component"],
      ["occurrence", "occurrence"],
    ]
  );
  assert.deepEqual(plans[0]?.basic?.branches, ["name:Part"]);
  assert.equal(plans[0]?.basic?.referenceSerializerSymbol, undefined);
  assert.ok(
    !plans[0]?.basic?.roots.includes("_cad_basic_reference_ref_full"),
    "scope-only reference resolution does not serialize result entities"
  );
  assert.deepEqual(plans[0]?.queries, []);
  assert.deepEqual(plans[1]?.basic?.branches, ["token"]);
  assert.deepEqual(plans[1]?.queries, []);
});

test("query-backed scope uses only the observed query plan", () => {
  const plans = cadEntityListScopePlans(
    input({
      component: {
        query: {
          kind: "component",
          filters: { name: "Part" },
        },
      },
    }),
    {}
  );

  assert.equal(plans.length, 1);
  assert.equal(plans[0]?.basic, undefined);
  assert.equal(plans[0]?.queries.length, 1);
  assert.equal(plans[0]?.queries[0]?.queryKind, "component");
});

test("entity.list scope source plan binds its closure to observed query facts", () => {
  const buildInput = input({
    kind: "body",
    component: {
      query: {
        kind: "component",
        filters: { name: "Part" },
      },
    },
  });
  const observed = [
    {
      kind: "component",
      filters: { name: "Part" },
    },
  ] satisfies readonly JsonValue[];

  const plan = cadEntityListScopeSourcePlan(buildInput, {}, observed);
  assert.deepEqual(plan.queryValues, observed);
  assert.ok(
    plan.roots.includes("_entity_resolve_reference_impl"),
    "entity.list's query-backed reference wrapper requires the shared resolver"
  );
  assert.throws(
    () => cadEntityListScopeSourcePlan(buildInput, {}, []),
    /Observed entity\.list queries do not match/
  );
});

test("entity.list combines only observed basic and query scope capabilities", () => {
  const plan = cadEntityListScopeSourcePlan(
    input({
      component: { name: "ComponentAlias" },
      occurrence: {
        query: {
          kind: "occurrence",
          component: "NestedComponentAlias",
          filters: { name: "Part:1" },
        },
      },
    }),
    {
      ComponentAlias: null,
      NestedComponentAlias: null,
    }
  );

  assert.deepEqual(plan.basic?.branches, [
    "name:ComponentAlias",
    "name:NestedComponentAlias",
  ]);
  assert.deepEqual(
    plan.queries.map(({ queryKind, filterKeys }) => [queryKind, filterKeys]),
    [["occurrence", ["name"]]]
  );
  assert.match(
    plan.basic?.resolverSource ?? "",
    /def _cad_basic_reference_resolver\(/
  );
  assert.ok(plan.roots.includes("_entity_resolve_reference_impl"));
  assert.ok(
    !planPayloadDependencies(plan.definitions, plan.roots, {}).includes(
      "_cad_entity_context"
    ),
    "the projected resolver must not pull the full reference context"
  );
});

test("prepared entity.list basic scope preserves minimal Caller and Native payloads", async () => {
  const prepared = scopeRuntime.prepare({
    operation: scopeOperation,
    data: { component: { name: "Part" } },
    document,
  });
  assert.match(prepared.request.code, /def _cad_basic_reference_resolver\(/);
  assert.match(prepared.request.code, /_cad_basic_reference_name_physical/);
  assert.doesNotMatch(
    prepared.request.code,
    /_CadQueryContext|_cad_entity_query_context|_cad_entity_native_body_snapshot|_cad_entities_edge/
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
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.ok(native.code.includes(JSON.stringify(prepared.request.code)));
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
});

test("prepared entity.list query scope preserves minimal Caller and Native payloads", async () => {
  const prepared = queryScopeRuntime.prepare({
    operation: queryScopeOperation,
    data: {
      component: {
        query: {
          kind: "component",
          filters: { name: "Part" },
        },
      },
    },
    document,
  });
  assert.match(prepared.request.code, /def _cad_entity_list_query_for_scope/);
  assert.match(prepared.request.code, /_reference_query_query_for_plan_0/);
  assert.doesNotMatch(
    prepared.request.code,
    /def _reference_query_resolve_for_plan/
  );
  for (const fragment of [
    "def _component_query_fields(",
    "def _component_filter_fields(",
    "def _component_filter_values(",
    "def _entity_fields(",
    "_ENTITY_QUERY_FIELDS",
    "_COMPONENT_FILTER_FIELDS",
    "def _component_scope_root(",
    "def _component_global_candidates(",
    "basic_reference_aliases",
    "_profile_selections",
    "occurrence_reference = data.get('occurrence')",
  ])
    assert.equal(prepared.request.code.includes(fragment), false, fragment);
  assert.match(
    prepared.request.code,
    /normalized_name = _entity_name_filter\(filters\["name"\]\)/
  );
  assert.match(prepared.request.code, /_component_query_identity\(ctx\)/);
  assert.match(prepared.request.code, /ctx\.assert_identity\(\)/);
  assert.doesNotMatch(
    prepared.request.code,
    /_cad_entity_native_body_snapshot|_cad_entities_edge|_CadQueryContext/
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
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.ok(native.code.includes(JSON.stringify(prepared.request.code)));
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
});

test("prepared component and occurrence query scopes keep their concrete plans", async () => {
  const cases = [
    {
      data: {
        component: {
          query: {
            kind: "component",
            frame: "root",
            filters: {
              geometry: "plane",
              bbox: {
                min: ["0 cm", "0 cm", "0 cm"],
                max: ["1 cm", "1 cm", "1 cm"],
              },
            },
          },
        },
      },
      required: [
        "def _component_bounds_in_root_frame(",
        "_ENTITY_GEOMETRY_PLANE =",
        "def _component_bbox_reasons(",
      ],
      excluded: [
        "def _component_bounds_in_target_frame(",
        "_ENTITY_GEOMETRY_CYLINDER =",
        "def _reference_query_filter_adjacency_reasons(",
      ],
    },
    {
      data: {
        occurrence: {
          query: {
            kind: "occurrence",
            filters: { name: "Part:1" },
          },
        },
      },
      required: [
        "def _reference_query_query_for_plan_0(",
        "def _reference_query_candidates_occurrence_scoped(",
        "def _entity_name_filter(",
      ],
      excluded: [
        "def _component_global_candidates(",
        "_ENTITY_GEOMETRY_PLANE =",
        "def _entity_native_body_snapshot(",
      ],
    },
  ] as const;
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });

  for (const { data, required, excluded } of cases) {
    const prepared = queryScopeRuntime.prepare({
      operation: queryScopeOperation,
      data,
      document,
    });
    for (const symbol of required)
      assert.ok(prepared.request.code.includes(symbol), symbol);
    for (const symbol of excluded)
      assert.ok(!prepared.request.code.includes(symbol), symbol);
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    assert.equal(native.sourceHash, prepared.sourceHash);
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
});

test("entity.list scope planning requires every alias observation", () => {
  assert.throws(
    () =>
      cadEntityListScopePlans(
        input({ occurrence: { name: "Assembly:1+Part:1" } }),
        {}
      ),
    /requires observed aliases/
  );
  assert.deepEqual(cadEntityListScopePlans(input({}), {}), []);
  assert.throws(
    () => cadEntityListScopePlans(input(null), {}),
    /Operation data must be an object/
  );
});

test("entity.list scope observations keep independent kinds and nested aliases", () => {
  const references = cadEntityListObservedScopeReferences(
    input({
      component: { name: "ComponentAlias" },
      occurrence: {
        query: {
          kind: "occurrence",
          component: "NestedComponentAlias",
          filters: { name: "Part:1" },
        },
      },
    })
  );
  assert.deepEqual(references, [
    {
      reference: { name: "ComponentAlias" },
      expectedKind: "component",
    },
    {
      reference: {
        query: {
          kind: "occurrence",
          component: "NestedComponentAlias",
          filters: { name: "Part:1" },
        },
      },
      expectedKind: "occurrence",
    },
  ]);
  assert.deepEqual(
    reduceCadObservedAliasBatchPrefix(references, document, []),
    {
      kind: "observe",
      names: ["ComponentAlias", "NestedComponentAlias"],
      snapshot: {},
      consumed: 0,
    }
  );
  assert.deepEqual(
    reduceCadObservedAliasBatchPrefix(references, document, [
      {
        stdout: JSON.stringify({
          version: 1,
          document,
          aliases: {
            ComponentAlias: JSON.stringify({
              query: { kind: "component", filters: { name: "Part" } },
            }),
            NestedComponentAlias: null,
          },
        }),
        stderr: "",
        returnValue: null,
      },
    ]),
    {
      kind: "closed",
      snapshot: {
        ComponentAlias: JSON.stringify({
          query: { kind: "component", filters: { name: "Part" } },
        }),
        NestedComponentAlias: null,
      },
      queries: [
        { kind: "component", filters: { name: "Part" } },
        {
          kind: "occurrence",
          component: "NestedComponentAlias",
          filters: { name: "Part:1" },
        },
      ],
      consumed: 1,
    }
  );

  const snapshot = {
    ComponentAlias: JSON.stringify({
      query: { kind: "component", filters: { name: "Part" } },
    }),
    NestedComponentAlias: null,
  };
  const plans = cadEntityListScopePlans(
    input({
      component: { name: "ComponentAlias" },
      occurrence: {
        query: {
          kind: "occurrence",
          component: "NestedComponentAlias",
          filters: { name: "Part:1" },
        },
      },
    }),
    snapshot
  );
  assert.deepEqual(
    plans.map(({ expectedKind, queries }) => [
      expectedKind,
      queries.map(({ queryKind }) => queryKind),
    ]),
    [
      ["component", ["component"]],
      ["occurrence", ["occurrence"]],
    ]
  );
});

test("entity.list scope observation imposes kind only for an untyped input", () => {
  assert.deepEqual(
    cadEntityListObservedScopeReferences(
      input({
        component: { name: "Part" },
        occurrence: { query: { filters: { name: "Part:1" } } },
      })
    ),
    [
      { reference: { name: "Part" }, expectedKind: "component" },
      {
        reference: { query: { filters: { name: "Part:1" } } },
        expectedKind: "occurrence",
      },
    ]
  );
  assert.deepEqual(
    cadEntityListObservedScopeReferences(
      input({ component: { kind: "body", token: "wrong-kind" } })
    ),
    [
      {
        reference: { kind: "body", token: "wrong-kind" },
        expectedKind: "component",
      },
    ]
  );
});

test("entity.list scope observation batches kinds and skips unreachable conflicts", () => {
  const batch = cadEntityListObservedScopeReferenceBatch(
    input({
      component: { name: "ComponentAlias" },
      occurrence: { query: { filters: { name: "Part:1" } } },
    })
  );
  assert.deepEqual(batch, [
    { kind: "component", name: "ComponentAlias" },
    {
      kind: "occurrence",
      query: {
        filters: { name: "Part:1" },
        kind: "occurrence",
      },
    },
  ]);
  assert.deepEqual(
    reduceCadObservedAliasBatchPrefix(
      batch.map((reference) => ({ reference })),
      document,
      []
    ),
    {
      kind: "observe",
      names: ["ComponentAlias"],
      snapshot: {},
      consumed: 0,
    }
  );

  const conflicts = cadEntityListObservedScopeReferenceBatch(
    input({
      component: { kind: "body", component: "UnreachableAlias" },
      occurrence: {
        kind: null,
        query: { kind: "occurrence", component: "UnreachableQueryAlias" },
      },
    })
  );
  assert.deepEqual(conflicts, [null, null]);
  assert.deepEqual(
    reduceCadObservedAliasBatchPrefix(
      conflicts.map((reference) => ({ reference })),
      document,
      []
    ),
    {
      kind: "closed",
      snapshot: {},
      queries: [],
      consumed: 0,
    }
  );
});

test("prepared entity.list enumerators are input-minimal in caller and Native payloads", async () => {
  const expected = {
    component: ["_cad_entities_component"],
    occurrence: ["_cad_entities_occurrence"],
    body: ["_cad_entity_candidate_bodies"],
    sketch: ["_cad_entities_sketch"],
    feature: ["_cad_entities_feature"],
    face: ["_cad_entities_face"],
    edge: ["_cad_entities_edge"],
    vertex: ["_cad_entities_vertex"],
    profile: ["_cad_entities_profile"],
    plane: ["_cad_entities_plane"],
    axis: ["_cad_entities_axis"],
    point: ["_cad_entities_point"],
    parameter: ["_cad_entities_parameter"],
    default: [
      "_cad_entity_candidate_bodies",
      "_cad_entities_sketch",
      "_cad_entities_feature",
      "_cad_entities_plane",
      "_cad_entities_axis",
      "_cad_entity_list_default_points",
    ],
    "body+occurrence": [
      "_cad_entity_candidate_bodies",
      "_cad_entity_proxy",
      "_cad_require_result",
    ],
  } as const;
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });

  for (const [variant, symbols] of Object.entries(expected)) {
    const data: JsonValue =
      variant === "default"
        ? {}
        : variant === "body+occurrence"
          ? { kind: "body", occurrence: { name: "Assembly:1+Part:1" } }
          : { kind: variant };
    const prepared = enumerationRuntime.prepare({
      operation: enumerationOperation,
      data,
      document,
    });
    const runtimeFunctions = [
      ...prepared.request.code.matchAll(/^def ([A-Za-z_]\w*)\(/gm),
    ]
      .map((match) => match[1])
      .sort();
    assert.deepEqual(runtimeFunctions, [...symbols].sort(), variant);

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    assert.equal(native.sourceHash, prepared.sourceHash, variant);
    assert.ok(native.code.includes(JSON.stringify(prepared.request.code)));
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed", variant);
    assert.deepEqual(checked.report.diagnostics, [], variant);
  }
});

test("the entity.list factory resolves minimal basic, query, and combined scopes", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    detachTypeCheckSources: true,
    methods: [
      cadEntityListProfileMethodForSnapshot({
        Part: null,
        "Part:1": null,
        ComponentAlias: null,
        NestedComponentAlias: null,
      }),
    ],
  });
  const cases = [
    {
      name: "basic component scope",
      data: { kind: "body", component: { name: "Part" } },
      basicResolver: true,
      queryResolver: false,
      queryMethods: [],
    },
    {
      name: "basic occurrence scope with proxy enumeration",
      data: { kind: "edge", occurrence: { name: "Part:1" } },
      basicResolver: true,
      queryResolver: false,
      queryMethods: [],
    },
    {
      name: "two independent basic scopes",
      data: {
        kind: "face",
        component: { name: "Part" },
        occurrence: { name: "Part:1" },
      },
      basicResolver: true,
      queryResolver: false,
      queryMethods: [],
    },
    {
      name: "component query with bounds",
      data: {
        kind: "body",
        component: {
          query: {
            kind: "component",
            filters: {
              name: "Part",
              bbox: {
                min: ["0 cm", "0 cm", "0 cm"],
                max: ["1 cm", "1 cm", "1 cm"],
              },
            },
          },
        },
      },
      basicResolver: false,
      queryResolver: true,
      queryMethods: ["_expression", "length", "point"],
    },
    {
      name: "component query with angular filter",
      data: {
        kind: "body",
        component: {
          query: {
            kind: "component",
            filters: {
              angleTolerance: "0.1 deg",
              axis: [1, 0, 0],
            },
          },
        },
      },
      basicResolver: false,
      queryResolver: true,
      queryMethods: ["_expression", "angle"],
    },
    {
      name: "occurrence query by name",
      data: {
        kind: "body",
        occurrence: {
          query: { kind: "occurrence", filters: { name: "Part:1" } },
        },
      },
      basicResolver: false,
      queryResolver: true,
      queryMethods: [],
    },
    {
      name: "occurrence query with angular filter",
      data: {
        kind: "body",
        occurrence: {
          query: {
            kind: "occurrence",
            filters: { axis: [1, 0, 0] },
          },
        },
      },
      basicResolver: false,
      queryResolver: true,
      queryMethods: ["_expression", "angle"],
    },
    {
      name: "query adjacency default tolerances",
      data: {
        kind: "body",
        component: {
          query: {
            kind: "component",
            filters: {
              adjacency: { kind: "face", filters: { name: "Side" } },
            },
          },
        },
      },
      basicResolver: false,
      queryResolver: true,
      queryMethods: ["_expression", "length", "angle"],
    },
    {
      name: "basic and query scope references",
      data: {
        kind: "face",
        component: { name: "ComponentAlias" },
        occurrence: {
          query: {
            kind: "occurrence",
            component: "NestedComponentAlias",
            filters: { name: "Part:1" },
          },
        },
      },
      basicResolver: true,
      queryResolver: true,
      queryMethods: [],
    },
  ] as const;
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });

  for (const {
    name,
    data,
    basicResolver,
    queryResolver,
    queryMethods,
  } of cases) {
    const prepared = runtime.prepare({
      operation: "entity.list",
      data,
      document,
    });
    const code = prepared.request.code;
    assert.equal(
      code.includes("def _cad_basic_reference_resolver("),
      basicResolver,
      name
    );
    assert.equal(
      code.includes("def _cad_entity_list_query_for_scope("),
      queryResolver,
      name
    );
    if (queryMethods.length === 0) {
      assert.doesNotMatch(code, /class _CadEntityListQueryContext/);
      assert.doesNotMatch(code, /def _expression\(/);
    } else {
      assert.deepEqual(
        classMethodNames(code, "_CadEntityListQueryContext"),
        queryMethods,
        `${name} query context methods`
      );
    }
    assert.doesNotMatch(
      code,
      /_CadQueryContext|_cad_entity_query_context|_cad_entity_native_body_snapshot/
    );
    assert.deepEqual(
      classMethodNames(code, "CadContext"),
      [
        "__init__",
        "assert_identity",
        "resolve",
        "_cad_resolve_basic_reference",
        "ref",
      ],
      `${name} reference context methods`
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
    assert.equal(native.sourceHash, prepared.sourceHash, name);
    assert.ok(native.code.includes(JSON.stringify(code)), name);
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed", name);
    assert.deepEqual(checked.report.diagnostics, [], name);
  }
});

test("entity.list omits the unused kind validator for component scopes and keeps it for other query kinds", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    detachTypeCheckSources: true,
    methods: [cadEntityListProfileMethodForSnapshot({})],
  });
  const cases = [
    {
      name: "name-only component query scope",
      data: {
        kind: "body",
        component: {
          query: {
            kind: "component",
            filters: { name: "Qualification Component" },
          },
        },
      },
      kindValidator: false,
    },
    {
      name: "occurrence query scope",
      data: {
        kind: "body",
        occurrence: {
          query: { kind: "occurrence", filters: { name: "Part:1" } },
        },
      },
      kindValidator: true,
    },
  ] as const;
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });

  for (const { name, data, kindValidator } of cases) {
    const prepared = runtime.prepare({
      operation: "entity.list",
      data,
      document,
    });
    const code = prepared.request.code;
    assert.equal(
      code.includes("def _reference_query_validate_kind("),
      kindValidator,
      `${name} validator definition`
    );
    assert.equal(
      code.includes("_reference_query_validate_kind(data.get("),
      kindValidator,
      `${name} validator call`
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
    assert.equal(native.sourceHash, prepared.sourceHash, name);
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed", name);
    assert.deepEqual(checked.report.diagnostics, [], name);
  }
});

test("the entity.list factory prepares minimal Caller and Native payloads for every kind", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    detachTypeCheckSources: true,
    methods: [cadEntityListProfileMethodForSnapshot({})],
  });
  const variants = {
    component: {
      data: { kind: "component" },
      enumerators: ["_cad_entities_component"],
      descriptions: ["_cad_entity_list_component_description"],
    },
    occurrence: {
      data: { kind: "occurrence" },
      enumerators: ["_cad_entities_occurrence"],
      descriptions: ["_cad_entity_native_occurrence_snapshot"],
    },
    body: {
      data: { kind: "body" },
      enumerators: ["_cad_entity_candidate_bodies"],
      descriptions: ["_cad_entity_list_root_body_description"],
    },
    sketch: {
      data: { kind: "sketch" },
      enumerators: ["_cad_entities_sketch"],
      descriptions: ["_cad_entity_list_sketch_description"],
    },
    feature: {
      data: { kind: "feature" },
      enumerators: ["_cad_entities_feature"],
      descriptions: ["_cad_entity_list_feature_description"],
    },
    face: {
      data: { kind: "face" },
      enumerators: ["_cad_entities_face"],
      descriptions: ["_cad_entity_list_face_description"],
    },
    edge: {
      data: { kind: "edge" },
      enumerators: ["_cad_entities_edge"],
      descriptions: ["_cad_entity_list_edge_proxy_description"],
    },
    vertex: {
      data: { kind: "vertex" },
      enumerators: ["_cad_entities_vertex"],
      descriptions: ["_cad_entity_list_vertex_description"],
    },
    profile: {
      data: { kind: "profile" },
      enumerators: ["_cad_entities_profile"],
      descriptions: ["_cad_entity_list_profile_description"],
    },
    plane: {
      data: { kind: "plane" },
      enumerators: ["_cad_entities_plane"],
      descriptions: ["_cad_entity_list_plane_description"],
    },
    axis: {
      data: { kind: "axis" },
      enumerators: ["_cad_entities_axis"],
      descriptions: ["_cad_entity_list_axis_description"],
    },
    point: {
      data: { kind: "point" },
      enumerators: ["_cad_entities_point"],
      descriptions: ["_cad_entity_list_point_description"],
    },
    parameter: {
      data: { kind: "parameter" },
      enumerators: ["_cad_entities_parameter"],
      descriptions: ["_cad_entity_parameter_description"],
    },
    default: {
      data: {},
      enumerators: [
        "_cad_entity_candidate_bodies",
        "_cad_entities_sketch",
        "_cad_entities_feature",
        "_cad_entities_plane",
        "_cad_entities_axis",
        "_cad_entity_list_default_points",
      ],
      descriptions: [
        "_cad_entity_list_root_body_description",
        "_cad_entity_list_sketch_description",
        "_cad_entity_list_feature_description",
        "_cad_entity_list_plane_description",
        "_cad_entity_list_axis_description",
        "_cad_entity_list_point_description",
      ],
    },
  } satisfies Record<
    string,
    {
      readonly data: JsonValue;
      readonly enumerators: readonly string[];
      readonly descriptions: readonly string[];
    }
  >;
  const allEnumerators = [
    "_cad_entity_candidate_bodies",
    "_cad_entities_component",
    "_cad_entities_occurrence",
    "_cad_entities_sketch",
    "_cad_entities_feature",
    "_cad_entities_face",
    "_cad_entities_edge",
    "_cad_entities_vertex",
    "_cad_entities_profile",
    "_cad_entities_plane",
    "_cad_entities_axis",
    "_cad_entities_point",
    "_cad_entities_parameter",
    "_cad_entity_list_default_points",
  ];
  const allDescriptions = [
    "_cad_entity_list_component_description",
    "_cad_entity_native_occurrence_snapshot",
    "_cad_entity_list_root_body_description",
    "_cad_entity_list_sketch_description",
    "_cad_entity_list_feature_description",
    "_cad_entity_list_face_description",
    "_cad_entity_list_edge_proxy_description",
    "_cad_entity_list_vertex_description",
    "_cad_entity_list_profile_description",
    "_cad_entity_list_plane_description",
    "_cad_entity_list_axis_description",
    "_cad_entity_list_point_description",
    "_cad_entity_parameter_description",
  ];
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const serializerAssertions: Readonly<
    Record<
      string,
      {
        readonly required: readonly string[];
        readonly excluded: readonly string[];
      }
    >
  > = {
    occurrence: {
      required: [
        `kind = {"Occurrence": "occurrence", "Component": "component"}.get(object_type)`,
        "if entity == ctx.root:",
        "owner = _cad_cast('adsk.fusion.Component', getattr(native, 'component'))",
        "result['path'] = _cad_cast('adsk.fusion.Occurrence', entity).fullPathName",
      ],
      excluded: [
        "_CAD_KINDS =",
        "_cad_owner(",
        "parentComponent",
        "parentSketch",
        "profile_selections",
        "BRepBody",
        "BRepFace",
        "BRepEdge",
        "BRepVertex",
        "Profile",
        "ConstructionPlane",
        "ConstructionAxis",
        "ConstructionPoint",
        "SketchPoint",
        "UserParameter",
        "ModelParameter",
      ],
    },
    sketch: {
      required: [
        `kind = {"Sketch": "sketch", "Component": "component"}.get(object_type)`,
        "getattr(native, 'parentComponent', None)",
      ],
      excluded: [
        "_CAD_KINDS =",
        "_cad_owner(",
        "Occurrence",
        "parentSketch",
        "profile_selections",
        "BRepBody",
        "BRepFace",
        "BRepEdge",
        "BRepVertex",
        "Profile",
        "ConstructionPlane",
        "ConstructionAxis",
        "ConstructionPoint",
        "SketchPoint",
        "UserParameter",
        "ModelParameter",
      ],
    },
    feature: {
      required: [
        `kind = {"Component": "component"}.get(object_type)`,
        "object_type.endswith('Feature')",
        "getattr(native, 'parentComponent', None)",
      ],
      excluded: [
        "_CAD_KINDS =",
        "_cad_owner(",
        "Occurrence",
        "parentSketch",
        "profile_selections",
        "BRepBody",
        "BRepFace",
        "BRepEdge",
        "BRepVertex",
        "Sketch",
        "Profile",
        "ConstructionPlane",
        "ConstructionAxis",
        "ConstructionPoint",
        "SketchPoint",
        "UserParameter",
        "ModelParameter",
      ],
    },
    face: {
      required: [
        `kind = {"BRepFace": "face", "Component": "component"}.get(object_type)`,
        "body = _cad_cast('adsk.fusion.BRepBody', getattr(native, 'body'))",
        "getattr(body, 'parentComponent', None)",
      ],
      excluded: [
        "_CAD_KINDS =",
        "_cad_owner(",
        "Occurrence",
        "parentSketch",
        "profile_selections",
        "BRepEdge",
        "BRepVertex",
        "Sketch",
        "Profile",
        "ConstructionPlane",
        "ConstructionAxis",
        "ConstructionPoint",
        "SketchPoint",
        "UserParameter",
        "ModelParameter",
      ],
    },
    edge: {
      required: [
        `kind = {"BRepEdge": "edge", "Component": "component"}.get(object_type)`,
        "body = _cad_cast('adsk.fusion.BRepBody', getattr(native, 'body'))",
        "getattr(body, 'parentComponent', None)",
      ],
      excluded: [
        "_CAD_KINDS =",
        "_cad_owner(",
        "Occurrence",
        "parentSketch",
        "profile_selections",
        "BRepFace",
        "BRepVertex",
        "Sketch",
        "Profile",
        "ConstructionPlane",
        "ConstructionAxis",
        "ConstructionPoint",
        "SketchPoint",
        "UserParameter",
        "ModelParameter",
      ],
    },
    vertex: {
      required: [
        `kind = {"BRepVertex": "vertex", "Component": "component"}.get(object_type)`,
        "body = _cad_cast('adsk.fusion.BRepBody', getattr(native, 'body'))",
        "getattr(body, 'parentComponent', None)",
      ],
      excluded: [
        "_CAD_KINDS =",
        "_cad_owner(",
        "Occurrence",
        "parentSketch",
        "profile_selections",
        "BRepFace",
        "BRepEdge",
        "Sketch",
        "Profile",
        "ConstructionPlane",
        "ConstructionAxis",
        "ConstructionPoint",
        "SketchPoint",
        "UserParameter",
        "ModelParameter",
      ],
    },
    profile: {
      required: [
        `kind = {"Profile": "profile", "Sketch": "sketch", "Component": "component"}.get(object_type)`,
        "getattr(native, 'parentSketch')",
        "result['sketch'] = ctx.ref(sketch)",
      ],
      excluded: [
        "_CAD_KINDS =",
        "_cad_owner(",
        "Occurrence",
        "BRepBody",
        "BRepFace",
        "BRepEdge",
        "BRepVertex",
        "ConstructionPlane",
        "ConstructionAxis",
        "ConstructionPoint",
        "SketchPoint",
        "UserParameter",
        "ModelParameter",
        "profile_selections",
      ],
    },
    plane: {
      required: [
        `kind = {"ConstructionPlane": "plane", "Component": "component"}.get(object_type)`,
        "getattr(native, 'component', None)",
      ],
      excluded: [
        "_CAD_KINDS =",
        "_cad_owner(",
        "Occurrence",
        "parentComponent",
        "parentSketch",
        "profile_selections",
        "BRepBody",
        "Sketch",
        "Profile",
        "ConstructionAxis",
        "ConstructionPoint",
        "SketchPoint",
        "UserParameter",
        "ModelParameter",
      ],
    },
    axis: {
      required: [
        `kind = {"ConstructionAxis": "axis", "Component": "component"}.get(object_type)`,
        "getattr(native, 'component', None)",
      ],
      excluded: [
        "_CAD_KINDS =",
        "_cad_owner(",
        "Occurrence",
        "parentComponent",
        "parentSketch",
        "profile_selections",
        "BRepBody",
        "Sketch",
        "Profile",
        "ConstructionPlane",
        "ConstructionPoint",
        "SketchPoint",
        "UserParameter",
        "ModelParameter",
      ],
    },
    point: {
      required: [
        `"ConstructionPoint": "point"`,
        `"SketchPoint": "point"`,
        "object_type == 'SketchPoint'",
        "getattr(native, 'parentSketch')",
        "getattr(native, 'component', None)",
      ],
      excluded: [
        "_CAD_KINDS =",
        "_cad_owner(",
        "Occurrence",
        "profile_selections",
        "BRepBody",
        "BRepFace",
        "BRepEdge",
        "BRepVertex",
        "Profile",
        "ConstructionPlane",
        "ConstructionAxis",
        "UserParameter",
        "ModelParameter",
      ],
    },
    parameter: {
      required: [
        `kind = {"UserParameter": "parameter", "ModelParameter": "parameter"}.get(object_type)`,
        "'token': _cad_cast('str | None', getattr(entity, 'entityToken', None))",
      ],
      excluded: [
        "_CAD_KINDS =",
        "_cad_owner(",
        "nativeObject",
        "owner:",
        "ctx.root",
        "return {'kind': 'component', 'name': 'root'}",
        "parentComponent",
        "parentSketch",
        "profile_selections",
        "Occurrence",
        "Component",
        "Profile",
        "BRepBody",
        "BRepFace",
        "BRepEdge",
        "BRepVertex",
        "Sketch",
        "Feature",
        "ConstructionPlane",
        "ConstructionAxis",
        "ConstructionPoint",
        "SketchPoint",
      ],
    },
    default: {
      required: [
        `"BRepBody": "body"`,
        `"Sketch": "sketch"`,
        `"ConstructionPlane": "plane"`,
        `"ConstructionAxis": "axis"`,
        `"ConstructionPoint": "point"`,
        `"SketchPoint": "point"`,
        "object_type.endswith('Feature')",
        "object_type == 'SketchPoint'",
        "parentSketch",
        "getattr(native, 'parentComponent', None)",
      ],
      excluded: [
        "_CAD_KINDS =",
        "_cad_owner(",
        "profile_selections",
        "Profile",
        "Occurrence",
        "UserParameter",
        "ModelParameter",
        "BRepFace",
        "BRepEdge",
        "BRepVertex",
      ],
    },
    "body+occurrence": {
      required: [
        `"BRepBody": "body"`,
        `"Occurrence": "occurrence"`,
        `"Component": "component"`,
        "if kind != 'occurrence':",
        "getattr(entity, 'assemblyContext', None)",
      ],
      excluded: [
        "_CAD_KINDS =",
        "_cad_owner(",
        "parentSketch",
        "profile_selections",
        "BRepFace",
        "BRepEdge",
        "BRepVertex",
        "Sketch",
        "Profile",
        "Feature",
        "ConstructionPlane",
        "ConstructionAxis",
        "ConstructionPoint",
        "SketchPoint",
        "UserParameter",
        "ModelParameter",
      ],
    },
  };

  for (const [variant, { data, enumerators, descriptions }] of Object.entries(
    variants
  )) {
    const prepared = runtime.prepare({
      operation: "entity.list",
      data,
      document,
    });
    const declarations = (pattern: RegExp) =>
      [...prepared.request.code.matchAll(pattern)].map((match) => match[1]!);
    assert.deepEqual(
      declarations(/^def ([A-Za-z_]\w*)\(/gm)
        .filter((symbol) => allEnumerators.includes(symbol))
        .sort(),
      [...enumerators].sort(),
      `${variant} enumerator dispatch`
    );
    assert.deepEqual(
      declarations(/^def ([A-Za-z_]\w*)\(/gm)
        .filter((symbol) => allDescriptions.includes(symbol))
        .sort(),
      [...descriptions].sort(),
      `${variant} descriptions`
    );
    assert.doesNotMatch(
      prepared.request.code,
      /_CadQueryContext|_cad_entity_query_context|_cad_entity_native_body_snapshot|_cad_basic_reference_resolver/
    );
    if (variant === "body") {
      assert.deepEqual(
        classMethodNames(prepared.request.code, "_CadDocumentContext"),
        ["__init__", "assert_identity"],
        `${variant} pinned document context`
      );
      assert.deepEqual(
        classMethodNames(prepared.request.code, "_CadRootBodyContext"),
        ["ref"],
        `${variant} reference context`
      );
    } else if (variant === "component") {
      assert.deepEqual(
        classMethodNames(prepared.request.code, "_CadDocumentContext"),
        ["__init__", "assert_identity"],
        `${variant} pinned document context`
      );
    } else {
      assert.deepEqual(
        classMethodNames(prepared.request.code, "CadContext"),
        ["__init__", "assert_identity", "ref"],
        `${variant} selected context methods`
      );
    }
    assert.doesNotMatch(
      prepared.request.code,
      /^ {4}def (?:entities|describe|proxy|_scope|resolve|record_profile_selection)\(/m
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
    assert.equal(native.sourceHash, prepared.sourceHash, variant);
    assert.ok(native.code.includes(JSON.stringify(prepared.request.code)));
    if (variant === "component" || variant === "body")
      assert.doesNotMatch(
        prepared.request.code,
        /def _cad_entity_list_reference\(/
      );
    const serializer = serializerAssertions[variant];
    if (serializer) {
      const serializerStart = prepared.request.code.indexOf(
        "def _cad_entity_list_reference("
      );
      const serializerEnd = prepared.request.code.indexOf(
        "\napp =",
        serializerStart
      );
      assert.ok(serializerStart >= 0 && serializerEnd > serializerStart);
      const serializerSource = prepared.request.code.slice(
        serializerStart,
        serializerEnd
      );
      assert.ok(
        native.code.includes(JSON.stringify(serializerSource).slice(1, -1)),
        `${variant} Native serializer must preserve the prepared Caller source`
      );
      for (const fragment of serializer.required) {
        assert.ok(
          serializerSource.includes(fragment),
          `${variant}: ${fragment}`
        );
      }
      for (const fragment of serializer.excluded) {
        assert.ok(
          !serializerSource.includes(fragment),
          `${variant} serializer: ${fragment}`
        );
      }
    }
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed", variant);
    assert.deepEqual(checked.report.diagnostics, [], variant);
  }
});
