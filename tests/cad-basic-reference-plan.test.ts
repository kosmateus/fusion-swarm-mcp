import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  cadObservedBasicReferenceBranches,
  cadObservedBasicReferenceSourcePlan as buildCadObservedBasicReferenceSourcePlan,
} from "../src/cad/basic-reference-plan";
import { cadEntityContextMethodProjection } from "../src/cad/methods/shared/entity-context";
import {
  planPayloadDependencies,
  resolveCadSourceClosure,
} from "../src/cad/source-registry";
import type { CadSourcePlan } from "../src/cad/types";

const helperSource = (
  plan: ReturnType<typeof buildCadObservedBasicReferenceSourcePlan>
) =>
  resolveCadSourceClosure(process.cwd(), {
    operation: "test.basic-reference-source-plan",
    roots: plan.roots.filter((root) => root !== "CadContext"),
    conditions: plan.conditions,
    definitions: plan.definitions,
    sources: plan.sources,
    buildWrapper: () => "",
  } satisfies CadSourcePlan)
    .map(({ source }) => source)
    .join("\n");

const observedSourcePlan = (
  reference: Parameters<typeof buildCadObservedBasicReferenceSourcePlan>[0],
  snapshot: Parameters<typeof buildCadObservedBasicReferenceSourcePlan>[1],
  expectedKind?: string,
  options: Parameters<typeof buildCadObservedBasicReferenceSourcePlan>[5] = {}
) =>
  buildCadObservedBasicReferenceSourcePlan(
    reference,
    snapshot,
    cadEntityContextMethodProjection,
    expectedKind,
    false,
    options
  );

const runResolver = (
  reference: Parameters<typeof buildCadObservedBasicReferenceSourcePlan>[0],
  snapshot: Parameters<typeof buildCadObservedBasicReferenceSourcePlan>[1],
  expectedKind?: string,
  candidateType = "BRepBody"
) => {
  const source = observedSourcePlan(
    reference,
    snapshot,
    expectedKind
  ).resolverSource;
  const script = [
    "import json, sys",
    "request = json.loads(sys.stdin.read())",
    "calls = []",
    "def _cad_cast(_type, value): return value",
    "def _cad_basic_reference_data(ref, required_kind):",
    "    data = {'name': ref} if isinstance(ref, str) else dict(ref)",
    "    reference_kind = data.get('kind')",
    "    if required_kind and reference_kind and required_kind != reference_kind:",
    "        raise ValueError('Reference kind conflicts with required kind')",
    "    return data, required_kind or reference_kind",
    "def _cad_basic_reference_scope(ctx, data):",
    "    return ctx.component, ctx.occurrence",
    "def _cad_basic_reference_input(ctx, ref, required_kind):",
    "    data, kind = _cad_basic_reference_data(ref, required_kind)",
    "    component, occurrence = _cad_basic_reference_scope(ctx, data)",
    "    return data, kind, component, occurrence",
    "def _cad_basic_reference_root(ctx):",
    "    calls.append(['root'])",
    "    return ctx.root",
    "def _cad_basic_reference_token_candidates(ctx, data):",
    "    calls.append(['token-candidates', data.get('token')])",
    "    return ['token:' + data['token']]",
    "def _cad_type(entity): return request['candidateType']",
    "def _cad_unique(entities, label):",
    "    if len(entities) != 1:",
    "        raise ValueError('%s: expected one match, found %d' % (label, len(entities)))",
    "    return entities[0]",
    "def _cad_basic_reference_name_candidates_bodies(name, component, occurrence):",
    "    calls.append(['body-candidate', name])",
    "    return ['body:' + name]",
    "def _cad_basic_reference_name_physical(ctx, data, matches):",
    "    calls.append(['physical', data['name'], matches])",
    "    return matches[0]",
    "class Context:",
    "    root = 'root-entity'",
    "    component = 'root-component'",
    "    occurrence = None",
    "namespace = globals()",
    "exec(request['source'], namespace)",
    "try:",
    "    result = namespace['_cad_basic_reference_resolver'](",
    "        Context(), request['reference'], request.get('expectedKind'))",
    "    output = {'result': result, 'calls': calls}",
    "except Exception as error:",
    "    output = {'errorType': type(error).__name__, 'error': str(error), 'calls': calls}",
    "print(json.dumps(output))",
  ].join("\n");
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: JSON.stringify({ source, reference, expectedKind, candidateType }),
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    readonly result?: unknown;
    readonly errorType?: string;
    readonly error?: string;
    readonly calls: readonly unknown[];
  };
};

test("selects only the token branch for a token reference", () => {
  assert.deepEqual(
    cadObservedBasicReferenceBranches(
      { kind: "body", token: "body-token" },
      {}
    ),
    ["token"]
  );
});

test("includes profile validation and sketch resolution for indexed profile tokens", () => {
  assert.deepEqual(
    cadObservedBasicReferenceBranches(
      {
        kind: "profile",
        token: "profile-token",
        sketch: "section",
        index: 0,
      },
      { section: null }
    ),
    ["token", "profile-token-check", "profile", "name:section"]
  );
});

test("plans scope references before the outer root branch", () => {
  assert.deepEqual(
    cadObservedBasicReferenceBranches(
      { kind: "component", name: "root", component: "assembly" },
      { assembly: null },
      "component"
    ),
    ["root", "name:assembly"]
  );
});

test("selects origin and ordinary name branches distinctly", () => {
  assert.deepEqual(
    cadObservedBasicReferenceBranches({ kind: "point", name: "origin" }, {}),
    ["origin:origin"]
  );
  assert.deepEqual(
    cadObservedBasicReferenceBranches({ name: "Part" }, { Part: null }),
    ["name:Part"]
  );
});

test("follows observed alias targets and fails closed for unobserved aliases", () => {
  assert.deepEqual(
    cadObservedBasicReferenceBranches("alias", {
      alias: '{"name":"nested"}',
      nested: null,
    }),
    ["name:alias", "name:nested"]
  );
  assert.throws(
    () => cadObservedBasicReferenceBranches("alias", {}),
    /requires observed aliases: alias/
  );
});

test("token variants keep observed alias identity and target contents guarded", () => {
  const aliasTarget = JSON.stringify({ kind: "body", token: "body-token" });
  const plan = observedSourcePlan(
    { kind: "body", name: "alias" },
    { alias: aliasTarget },
    "body"
  );
  const source = helperSource(plan);

  assert.deepEqual(plan.branches, ["name:alias", "token"]);
  assert.equal(
    plan.aliasSnapshotExpression,
    `{"alias": ${JSON.stringify(aliasTarget)}}`
  );
  assert.ok(plan.roots.includes("_cad_basic_reference_name_alias"));
  assert.match(source, /def _cad_basic_reference_name_present_snapshot\(/);
  assert.match(source, /Entity alias changed after its reference snapshot/);
  assert.match(source, /json\.loads\(alias_snapshot\)/);
  assert.match(plan.resolverSource, /_cad_basic_reference_token_candidates/);
  assert.doesNotMatch(plan.resolverSource, /_cad_basic_reference_token\(/);
  assert.throws(
    () => observedSourcePlan({ kind: "body", name: "alias" }, {}, "body"),
    /requires observed aliases: alias/
  );
});

test("selects alias and physical-name handlers from the observed raw snapshot", () => {
  const plan = observedSourcePlan("alias", {
    alias: '{"name":"nested"}',
    nested: null,
  });

  assert.deepEqual(plan.branches, ["name:alias", "name:nested"]);
  assert.equal(
    plan.aliasSnapshotExpression,
    '{"alias": "{\\"name\\":\\"nested\\"}", "nested": None}'
  );
  assert.ok(plan.roots.includes("_cad_basic_reference_name_alias"));
  assert.ok(plan.roots.includes("_cad_basic_reference_name_physical"));
  assert.ok(!plan.roots.includes("_cad_basic_reference_name"));
  const source = helperSource(plan);
  assert.match(source, /def _cad_basic_reference_name_alias\(/);
  assert.match(source, /def _cad_basic_reference_name_physical\(/);
  assert.match(source, /def _cad_basic_reference_name_present_snapshot\(/);
  assert.match(source, /def _cad_basic_reference_name_absent_snapshot\(/);
  assert.doesNotMatch(source, /def _cad_basic_reference_name_snapshot\(/);
  assert.doesNotMatch(source, /def _cad_basic_reference_name_candidates\(/);
  for (const candidate of [
    "_cad_basic_reference_name_candidates_bodies",
    "_cad_basic_reference_name_candidates_collection",
    "_cad_basic_reference_name_candidates_points",
    "_cad_basic_reference_name_candidates_components",
    "_cad_basic_reference_name_candidates_occurrences",
  ])
    assert.match(source, new RegExp(`def ${candidate}\\(`));
  assert.match(source, /json\.loads\(alias_snapshot\)/);
});

test("absent aliases prepare the physical name handler without alias target code", () => {
  const plan = observedSourcePlan({ name: "Part" }, { Part: null });
  const source = helperSource(plan);

  assert.deepEqual(plan.branches, ["name:Part"]);
  assert.match(source, /def _cad_basic_reference_name_physical\(/);
  assert.doesNotMatch(source, /def _cad_basic_reference_name_alias\(/);
  assert.doesNotMatch(source, /def _cad_basic_reference_name_alias_target\(/);
  assert.doesNotMatch(source, /json\.loads/);
  assert.doesNotMatch(source, /def _cad_owner\(/);
});

test("keeps kind-conflict and malformed-reference paths narrow", () => {
  const conflict = observedSourcePlan(
    { kind: "face", name: "Face", component: "unreachable" },
    {},
    "body"
  );
  assert.deepEqual(conflict.branches, ["kind-conflict"]);
  assert.ok(conflict.roots.includes("_cad_basic_reference_data"));
  assert.ok(!conflict.roots.includes("_cad_basic_reference_input"));
  assert.ok(!conflict.roots.includes("_cad_basic_reference_scope"));
  assert.deepEqual(
    cadObservedBasicReferenceBranches(
      { kind: "face", name: "Face", component: "unvisited" },
      {},
      "body"
    ),
    ["kind-conflict"]
  );
  const invalid = observedSourcePlan({}, {});
  assert.deepEqual(invalid.branches, ["invalid"]);
  assert.ok(invalid.roots.includes("_cad_basic_reference_data"));
  assert.match(
    invalid.resolverSource,
    /data, kind = _cad_basic_reference_data\(ref, required_kind\)/
  );
  assert.ok(
    invalid.resolverSource.indexOf(
      "_cad_basic_reference_data(ref, required_kind)"
    ) <
      invalid.resolverSource.indexOf(
        "raise ValueError('Reference requires token, name, or a profile sketch')"
      )
  );
});

test("query roots are handled by the query plan, while their scopes stay basic", () => {
  assert.deepEqual(
    cadObservedBasicReferenceBranches(
      { query: { kind: "body", scope: { component: "assembly" } } },
      { assembly: null }
    ),
    ["name:assembly"]
  );
});

test("token arrays retain kind-specific candidates without generic token helpers", () => {
  const plan = observedSourcePlan(
    [
      { kind: "body", token: "body-token" },
      { kind: "face", token: "face-token" },
    ],
    {}
  );
  const symbols = planPayloadDependencies(plan.definitions, plan.roots, {});

  assert.deepEqual(plan.branches, ["token"]);
  assert.ok(symbols.includes("_cad_basic_reference_token_candidates"));
  assert.ok(symbols.includes("_cad_unique"));
  assert.ok(symbols.includes("_cad_type"));
  for (const unnecessary of [
    "_cad_basic_reference_token",
    "_cad_items",
    "_cad_owner",
    "_cad_entity_proxy",
    "_cad_kind",
    "_CAD_KINDS",
  ])
    assert.ok(!symbols.includes(unnecessary), unnecessary);
  assert.match(plan.resolverSource, /kind == "body"/);
  assert.match(plan.resolverSource, /kind == "face"/);
  assert.match(plan.resolverSource, /_cad_type\(entity\) == "BRepBody"/);
  assert.match(plan.resolverSource, /_cad_type\(entity\) == "BRepFace"/);
  assert.equal(
    (plan.resolverSource.match(/_cad_basic_reference_token_candidates/g) ?? [])
      .length,
    2
  );
  assert.doesNotMatch(plan.resolverSource, /_cad_basic_reference_token\(/);
});

test("source plan closes over only selected canonical handlers", () => {
  const requestedMembers: string[][] = [];
  const constructorBindings: (Readonly<Record<string, null>> | undefined)[] =
    [];
  const projectContext = (
    members: readonly string[],
    bindings?: Readonly<Record<string, null>>
  ) => {
    requestedMembers.push([...members]);
    constructorBindings.push(bindings);
    return cadEntityContextMethodProjection(members, bindings);
  };
  const plan = buildCadObservedBasicReferenceSourcePlan(
    { kind: "component", name: "root" },
    {},
    projectContext
  );
  const symbols = planPayloadDependencies(plan.definitions, plan.roots, {});

  assert.deepEqual(requestedMembers, [["resolve"]]);
  assert.deepEqual(constructorBindings, [
    {
      basic_reference_aliases: null,
      track_profile_selections: null,
      track_reference_scope: null,
    },
  ]);
  assert.deepEqual(plan.branches, ["root"]);
  assert.deepEqual(symbols, [
    "_cad_cast",
    "CadContext",
    "_cad_basic_reference_root",
  ]);
  assert.ok(!plan.roots.includes("_cad_basic_reference_data"));
  assert.equal(plan.aliasSnapshotExpression, undefined);
  assert.doesNotMatch(
    plan.resolverSource,
    /_cad_basic_reference_data|data, kind =/
  );
  assert.doesNotMatch(
    plan.resolverSource,
    /data\.get\('token'\)|kind == 'profile'/
  );
  assert.match(plan.resolverSource, /_cad_basic_reference_root\(ctx\)/);
});

test("keeps kind and input validation for root-like references that require it", () => {
  const conflict = observedSourcePlan(
    { kind: "component", name: "root" },
    {},
    "body"
  );
  assert.deepEqual(conflict.branches, ["kind-conflict"]);
  assert.ok(conflict.roots.includes("_cad_basic_reference_data"));
  assert.match(
    conflict.resolverSource,
    /^def _cad_basic_reference_resolver[\s\S]*data, kind = _cad_basic_reference_data\(ref, required_kind\)/
  );

  const finalKind = observedSourcePlan({ name: "root" }, {}, "body");
  assert.deepEqual(finalKind.branches, ["root", "final-kind"]);
  assert.ok(finalKind.roots.includes("_cad_basic_reference_data"));
  assert.ok(!finalKind.roots.includes("_cad_basic_reference_input"));
  assert.match(
    finalKind.resolverSource,
    /_, kind = _cad_basic_reference_data\(ref, required_kind\)/
  );
  assert.ok(
    finalKind.resolverSource.indexOf(
      "_cad_basic_reference_data(ref, required_kind)"
    ) < finalKind.resolverSource.indexOf("if _cad_kind(entity) != kind")
  );

  const explicitExpectedKind = observedSourcePlan(
    { kind: "component", name: "root" },
    {},
    "component"
  );
  assert.deepEqual(explicitExpectedKind.branches, ["root"]);
  assert.ok(explicitExpectedKind.roots.includes("_cad_basic_reference_data"));
  assert.match(
    explicitExpectedKind.resolverSource,
    /data, kind = _cad_basic_reference_data\(ref, required_kind\)/
  );
});

test("typed root final-kind keeps validation without unused data or optional-kind guard", () => {
  const plan = observedSourcePlan({ kind: "plane", name: "root" }, {});
  assert.deepEqual(plan.branches, ["root", "final-kind"]);
  assert.ok(plan.roots.includes("_cad_basic_reference_data"));
  assert.ok(!plan.roots.includes("_cad_basic_reference_input"));
  assert.match(
    plan.resolverSource,
    /_, kind = _cad_basic_reference_data\(ref, required_kind\)/
  );
  assert.match(plan.resolverSource, /if _cad_kind\(entity\) != kind:/);
  assert.doesNotMatch(plan.resolverSource, /\bdata\b(?!\(ref)|if kind and/);
});

test("a root reached through an observed alias retains alias normalization", () => {
  const plan = observedSourcePlan("rootAlias", {
    rootAlias: JSON.stringify({ kind: "component", name: "root" }),
  });
  const symbols = planPayloadDependencies(plan.definitions, plan.roots, {});

  assert.deepEqual(plan.branches, ["name:rootAlias", "root"]);
  assert.ok(plan.roots.includes("_cad_basic_reference_input"));
  assert.ok(symbols.includes("_cad_basic_reference_data"));
  assert.match(
    plan.resolverSource,
    /_cad_basic_reference_input\(ctx, ref, required_kind\)/
  );
  assert.ok(
    plan.resolverSource.indexOf(
      "_cad_basic_reference_input(ctx, ref, required_kind)"
    ) < plan.resolverSource.indexOf("if name ==")
  );
  assert.equal(
    plan.aliasSnapshotExpression,
    `{"rootAlias": ${JSON.stringify(JSON.stringify({ kind: "component", name: "root" }))}}`
  );
});

test("one source plan unions only the branches required by reference arrays", () => {
  const plan = observedSourcePlan(
    [
      { kind: "body", name: "Body" },
      { kind: "face", name: "Face" },
    ],
    { Body: null, Face: null }
  );
  const symbols = planPayloadDependencies(plan.definitions, plan.roots, {});

  assert.deepEqual(plan.branches, ["name:Body", "name:Face"]);
  assert.equal(plan.aliasSnapshotExpression, '{"Body": None, "Face": None}');
  assert.ok(symbols.includes("_cad_basic_reference_name_candidates_bodies"));
  assert.ok(
    symbols.includes("_cad_basic_reference_name_candidates_body_subentities")
  );
  assert.ok(!symbols.includes("_cad_basic_reference_name_candidates"));
  assert.match(plan.resolverSource, /name == "Body" and kind == "body"/);
  assert.match(plan.resolverSource, /name == "Face" and kind == "face"/);
  assert.doesNotMatch(plan.resolverSource, /ctx\.entities/);
});

test("the same observed name dispatches only through its required kind", () => {
  const plan = observedSourcePlan(
    { kind: "body", name: "Shared", component: "Shared" },
    { Shared: null },
    "body"
  );
  const symbols = planPayloadDependencies(plan.definitions, plan.roots, {});

  assert.deepEqual(plan.branches, ["name:Shared"]);
  assert.ok(
    symbols.includes("_cad_basic_reference_name_candidates_components")
  );
  assert.ok(symbols.includes("_cad_basic_reference_name_candidates_bodies"));
  assert.ok(!symbols.includes("_cad_basic_reference_name_candidates"));
  assert.match(plan.resolverSource, /name == "Shared" and kind == "component"/);
  assert.match(plan.resolverSource, /name == "Shared" and kind == "body"/);
  assert.doesNotMatch(plan.resolverSource, /ctx\.entities/);
});

test("root candidate sources are opt-in and preserve explicit scopes", () => {
  const reference = { kind: "sketch", name: "Section" };
  const snapshot = { Section: null };
  const standard = observedSourcePlan(reference, snapshot);
  const rootCandidates = observedSourcePlan(reference, snapshot, undefined, {
    useRootCandidateSources: true,
  });
  const scoped = observedSourcePlan(
    { kind: "sketch", name: "Section", component: "Part" },
    { Section: null, Part: null },
    undefined,
    { useRootCandidateSources: true }
  );
  const rootSymbols = planPayloadDependencies(
    rootCandidates.definitions,
    rootCandidates.roots,
    {}
  );
  const scopedSymbols = planPayloadDependencies(
    scoped.definitions,
    scoped.roots,
    {}
  );

  assert.ok(
    rootSymbols.includes("_cad_basic_reference_name_candidates_collection_root")
  );
  assert.ok(
    !rootSymbols.includes("_cad_basic_reference_name_candidates_collection")
  );
  assert.ok(!rootSymbols.includes("_cad_basic_reference_scope"));
  assert.ok(!rootCandidates.roots.includes("_cad_basic_reference_input"));
  assert.match(
    rootCandidates.resolverSource,
    /_cad_basic_reference_name_candidates_collection_root/
  );
  assert.match(
    rootCandidates.resolverSource,
    /component, occurrence = ctx\.component, ctx\.occurrence/
  );

  assert.ok(
    planPayloadDependencies(standard.definitions, standard.roots, {}).includes(
      "_cad_basic_reference_name_candidates_collection"
    )
  );
  assert.ok(
    !standard.roots.includes(
      "_cad_basic_reference_name_candidates_collection_root"
    )
  );
  assert.ok(
    scopedSymbols.includes("_cad_basic_reference_name_candidates_collection")
  );
  assert.ok(
    !scopedSymbols.includes(
      "_cad_basic_reference_name_candidates_collection_root"
    )
  );
  assert.ok(scopedSymbols.includes("_cad_basic_reference_scope"));
  assert.ok(scoped.roots.includes("_cad_basic_reference_input"));
  assert.match(
    scoped.resolverSource,
    /_cad_basic_reference_name_candidates_collection\(.*component, occurrence/
  );
});

test("a requested serializer kind selects exactly its narrow serializer", () => {
  const face = buildCadObservedBasicReferenceSourcePlan(
    { kind: "face", token: "face-token" },
    {},
    cadEntityContextMethodProjection,
    "face",
    false,
    { referenceSerializerKind: "face" }
  );
  const plane = buildCadObservedBasicReferenceSourcePlan(
    { kind: "face", token: "face-token" },
    {},
    cadEntityContextMethodProjection,
    "face",
    false,
    { referenceSerializerKind: "plane" }
  );
  const faceSymbols = planPayloadDependencies(face.definitions, face.roots, {});
  const planeSymbols = planPayloadDependencies(
    plane.definitions,
    plane.roots,
    {}
  );

  assert.equal(face.referenceSerializerSymbol, "_cad_basic_reference_ref_face");
  assert.ok(faceSymbols.includes("_cad_basic_reference_ref_face"));
  assert.ok(!faceSymbols.includes("_cad_basic_reference_ref_full"));
  assert.equal(
    plane.referenceSerializerSymbol,
    "_cad_basic_reference_ref_plane"
  );
  assert.ok(planeSymbols.includes("_cad_basic_reference_ref_plane"));
  assert.ok(!planeSymbols.includes("_cad_basic_reference_ref_full"));
  assert.throws(
    () =>
      buildCadObservedBasicReferenceSourcePlan(
        { kind: "face", token: "face-token" },
        {},
        cadEntityContextMethodProjection,
        "face",
        false,
        { referenceSerializerKind: "body" as never }
      ),
    /Unsupported basic reference serializer kind: body/
  );
  assert.throws(
    () =>
      buildCadObservedBasicReferenceSourcePlan(
        { kind: "face", token: "face-token" },
        {},
        cadEntityContextMethodProjection,
        "face",
        false,
        { referenceSerializerKind: "toString" as never }
      ),
    /Unsupported basic reference serializer kind: toString/
  );
  assert.throws(
    () =>
      buildCadObservedBasicReferenceSourcePlan(
        { kind: "face", token: "face-token" },
        {},
        cadEntityContextMethodProjection,
        "face",
        false,
        { useRootCandidateSources: "yes" as never }
      ),
    /useRootCandidateSources must be a boolean/
  );
  const legacy = buildCadObservedBasicReferenceSourcePlan(
    { kind: "face", token: "face-token" },
    {},
    cadEntityContextMethodProjection,
    "face",
    true
  );
  assert.equal(
    legacy.referenceSerializerSymbol,
    "_cad_basic_reference_ref_full"
  );
});

test("emitted resolver executes token, root, typed-name, and kind guards", () => {
  assert.deepEqual(
    runResolver(
      { kind: "body", token: "body-token", name: "stale-name" },
      {},
      "body"
    ),
    {
      result: "token:body-token",
      calls: [["token-candidates", "body-token"]],
    }
  );
  assert.deepEqual(
    runResolver({ kind: "body", token: "face-token" }, {}, "body", "BRepFace"),
    {
      errorType: "ValueError",
      error: "Entity token: expected one match, found 0",
      calls: [["token-candidates", "face-token"]],
    }
  );
  assert.deepEqual(runResolver({ kind: "component", name: "root" }, {}), {
    result: "root-entity",
    calls: [["root"]],
  });
  assert.deepEqual(
    runResolver({ kind: "body", name: "Body" }, { Body: null }, "body"),
    {
      result: "body:Body",
      calls: [
        ["body-candidate", "Body"],
        ["physical", "Body", ["body:Body"]],
      ],
    }
  );
  assert.deepEqual(
    runResolver({ kind: "face", name: "Body" }, { Body: null }, "body"),
    {
      errorType: "ValueError",
      error: "Reference kind conflicts with required kind",
      calls: [],
    }
  );
});
