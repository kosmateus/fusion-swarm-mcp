import assert from "node:assert/strict";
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
  expectedKind?: string
) =>
  buildCadObservedBasicReferenceSourcePlan(
    reference,
    snapshot,
    cadEntityContextMethodProjection,
    expectedKind
  );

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
  assert.ok(!finalKind.roots.includes("_cad_basic_reference_scope"));
  assert.match(
    finalKind.resolverSource,
    /_, kind = _cad_basic_reference_data\(ref, required_kind\)/
  );
  assert.doesNotMatch(
    finalKind.resolverSource,
    /\bdata,\s*kind = _cad_basic_reference_data\(ref, required_kind\)/
  );
  assert.match(finalKind.resolverSource, /if _cad_kind\(entity\) != kind:/);
  assert.doesNotMatch(
    finalKind.resolverSource,
    /if kind and _cad_kind\(entity\) != kind:/
  );
  assert.ok(
    finalKind.resolverSource.indexOf(
      "_cad_basic_reference_data(ref, required_kind)"
    ) < finalKind.resolverSource.indexOf("if _cad_kind(entity) != kind")
  );

  const scopedFinalKind = observedSourcePlan(
    { kind: "plane", name: "root", component: "assembly" },
    { assembly: null }
  );
  assert.ok(scopedFinalKind.branches.includes("root"));
  assert.ok(scopedFinalKind.branches.includes("final-kind"));
  assert.ok(scopedFinalKind.roots.includes("_cad_basic_reference_scope"));
  assert.ok(scopedFinalKind.roots.includes("_cad_basic_reference_data"));
  assert.match(
    scopedFinalKind.resolverSource,
    /data, kind = _cad_basic_reference_data\(ref, required_kind\)/
  );
  assert.match(
    scopedFinalKind.resolverSource,
    /_cad_basic_reference_scope\(ctx, data\)/
  );
  assert.match(
    scopedFinalKind.resolverSource,
    /if kind and _cad_kind\(entity\) != kind:/
  );

  const mixedRootArray = observedSourcePlan(
    [{ kind: "plane", name: "root" }, { name: "root" }],
    {}
  );
  assert.deepEqual(mixedRootArray.branches, ["root", "final-kind"]);
  assert.match(
    mixedRootArray.resolverSource,
    /data, kind = _cad_basic_reference_data\(ref, required_kind\)/
  );
  assert.match(
    mixedRootArray.resolverSource,
    /if kind and _cad_kind\(entity\) != kind:/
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

test("a root reached through an observed alias retains alias normalization", () => {
  const plan = observedSourcePlan("rootAlias", {
    rootAlias: JSON.stringify({ kind: "component", name: "root" }),
  });
  const symbols = planPayloadDependencies(plan.definitions, plan.roots, {});

  assert.deepEqual(plan.branches, ["name:rootAlias", "root"]);
  assert.ok(plan.roots.includes("_cad_basic_reference_data"));
  assert.ok(!plan.roots.includes("_cad_basic_reference_input"));
  assert.ok(plan.roots.includes("_cad_basic_reference_scope"));
  assert.ok(symbols.includes("_cad_basic_reference_data"));
  assert.match(
    plan.resolverSource,
    /data, kind = _cad_basic_reference_data\(ref, required_kind\)/
  );
  assert.ok(
    plan.resolverSource.indexOf("_cad_basic_reference_scope(ctx, data)") <
      plan.resolverSource.indexOf("_cad_basic_reference_name_alias")
  );
  assert.equal(
    plan.aliasSnapshotExpression,
    `{"rootAlias": ${JSON.stringify(JSON.stringify({ kind: "component", name: "root" }))}}`
  );
});

test("a typed root reached through an observed alias keeps dynamic kind validation", () => {
  const plan = observedSourcePlan("typedRootAlias", {
    typedRootAlias: JSON.stringify({ kind: "plane", name: "root" }),
  });

  assert.deepEqual(plan.branches, [
    "name:typedRootAlias",
    "root",
    "final-kind",
  ]);
  assert.ok(plan.roots.includes("_cad_basic_reference_scope"));
  assert.ok(plan.roots.includes("_cad_basic_reference_data"));
  assert.match(
    plan.resolverSource,
    /data, kind = _cad_basic_reference_data\(ref, required_kind\)/
  );
  assert.match(plan.resolverSource, /if kind and _cad_kind\(entity\) != kind:/);
  assert.doesNotMatch(
    plan.resolverSource,
    /_, kind = _cad_basic_reference_data\(ref, required_kind\)/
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
