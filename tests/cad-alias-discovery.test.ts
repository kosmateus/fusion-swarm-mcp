import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import {
  decodeCadAliasObservation,
  discoverCadReferenceGraph,
  discoverCadReferenceObservations,
} from "../src/cad/routing/alias-observations";

test("alias capabilities follow raw target graphs without replacing physical names", () => {
  assert.deepEqual(discoverCadReferenceObservations("owned", {}), {
    missing: ["owned"],
    queries: [],
  });
  assert.deepEqual(discoverCadReferenceObservations("owned", { owned: null }), {
    missing: [],
    queries: [],
  });
  const query = { kind: "body", scope: { component: "assembly" } };
  assert.deepEqual(
    discoverCadReferenceObservations("owned", {
      owned: '{"name":"nested"}',
      nested: JSON.stringify({ query }),
    }),
    { missing: ["assembly"], queries: [query] }
  );
});

test("top-level reference arrays collect alias observations for every root", () => {
  const references = [
    { kind: "body", name: "Body" },
    { kind: "face", name: "Face", component: "Owner" },
  ];

  assert.deepEqual(discoverCadReferenceObservations(references, {}), {
    missing: ["Body", "Face", "Owner"],
    queries: [],
  });
  assert.deepEqual(
    discoverCadReferenceObservations(references, {
      Body: null,
      Face: null,
      Owner: null,
    }),
    { missing: [], queries: [] }
  );
});

test("reference graph exposes hidden aliases and normalized references from canonical traversal", () => {
  const query = { kind: "sketch", scope: { component: "part" } };
  assert.deepEqual(
    discoverCadReferenceGraph(
      { kind: "profile", sketch: "sketch-alias", index: 0 },
      {
        "sketch-alias": JSON.stringify({ query }),
        part: null,
      },
      "profile"
    ),
    {
      missing: [],
      queries: [query],
      references: [
        {
          reference: {
            kind: "profile",
            sketch: "sketch-alias",
            index: 0,
          },
          expectedKind: "profile",
        },
        {
          reference: { name: "sketch-alias" },
          expectedKind: "sketch",
          parentIndex: 0,
        },
        { reference: { query }, parentIndex: 1 },
        {
          reference: "part",
          expectedKind: "component",
          parentIndex: 2,
        },
      ],
    }
  );
});

test("only resolver reference slots contribute alias observations", () => {
  const result = discoverCadReferenceObservations(
    {
      token: "native-token",
      name: "stale-name",
      component: "assembly",
      metadata: { name: "not-a-reference", query: { body: "ignored" } },
      sketch: "unused-sketch",
    },
    {}
  );
  assert.deepEqual(result, { missing: ["assembly"], queries: [] });
  assert.deepEqual(
    discoverCadReferenceObservations({ token: [], name: "real-name" }, {}),
    { missing: ["real-name"], queries: [] }
  );
  assert.deepEqual(
    discoverCadReferenceObservations(
      { kind: "face", name: "stale-name", component: "unreachable" },
      {},
      "body"
    ),
    { missing: [], queries: [] }
  );
});

test("profile token validation still discovers explicit sketch queries", () => {
  const query = { kind: "sketch", scope: { component: "part" } };
  assert.deepEqual(
    discoverCadReferenceObservations(
      { token: "profile-token", index: 0, sketch: { query } },
      {},
      "profile"
    ),
    { missing: ["part"], queries: [query] }
  );
  assert.deepEqual(
    discoverCadReferenceObservations(
      { token: "profile-token", sketch: "unused" },
      {},
      "profile"
    ),
    { missing: [], queries: [] }
  );
});

test("alias targets reset required kind exactly as canonical name resolution does", () => {
  for (const reference of ["profile-alias", { name: "profile-alias" }]) {
    assert.deepEqual(
      discoverCadReferenceObservations(
        reference,
        {
          "profile-alias": '{"name":"nested-profile"}',
          "nested-profile": '{"sketch":"sketch-alias","index":0}',
        },
        "profile"
      ),
      { missing: [], queries: [] }
    );
    const query = { kind: "sketch", scope: { component: "part" } };
    assert.deepEqual(
      discoverCadReferenceObservations(
        reference,
        {
          "profile-alias": '{"name":"nested-profile"}',
          "nested-profile":
            '{"kind":"profile","sketch":"sketch-alias","index":0}',
          "sketch-alias": JSON.stringify({ query }),
        },
        "body"
      ),
      { missing: ["part"], queries: [query] }
    );
  }
});

test("canonical resolver independently confirms the alias target kind reset", () => {
  const oracle = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import json, sys, types
adsk = types.ModuleType("adsk")
adsk.core = types.ModuleType("adsk.core")
adsk.core.Base = object
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})
canonical = {}
exec(sys.stdin.read(), canonical)
component = types.SimpleNamespace()
body = types.SimpleNamespace(objectType="adsk::fusion::BRepBody", parentComponent=component)
raw = '{"kind":"body","name":"Target"}'
component.attributes = types.SimpleNamespace(itemByName=lambda group, name: types.SimpleNamespace(value=raw))
ctx = types.SimpleNamespace(root=component, component=component, occurrence=None, entities=lambda *args: [], proxy=lambda entity, occurrence: entity)
ctx.basic_reference_aliases = None
ctx.resolve = lambda reference, kind: target(reference, kind)
ctx._scope = lambda data: (component, None)
received = []
def target(reference, kind):
    received.append({"reference": reference, "kind": kind})
    return body
result = canonical["_cad_resolve_basic_reference_full"](ctx, "alias", "body")
assert result is body
print(json.dumps(received))
`,
    ],
    {
      input: readFileSync(
        resolve("src/cad/methods/shared/entity-context.py"),
        "utf8"
      ),
      encoding: "utf8",
      timeout: 5000,
    }
  );
  assert.equal(oracle.status, 0, oracle.stderr);
  assert.deepEqual(JSON.parse(oracle.stdout), [
    { reference: { kind: "body", name: "Target" }, kind: null },
  ]);
});

test("nested scope, frame and adjacency references retain hidden queries", () => {
  const inner = { kind: "body", scope: { component: "deep" } };
  const query = {
    kind: "face",
    scope: { body: "scope-body" },
    frame: { sketch: "frame-sketch" },
    filters: { adjacency: { refs: ["neighbor"] } },
    metadata: { name: "ignored" },
  };
  assert.deepEqual(
    discoverCadReferenceObservations(
      { query },
      { neighbor: JSON.stringify({ query: inner }) }
    ),
    {
      missing: ["deep", "frame-sketch", "scope-body"],
      queries: [query, inner],
    }
  );
});

test("cycles, invalid JSON and empty bytes fail closed, not as absent aliases", () => {
  for (const bytes of ["", "{", "undefined"])
    assert.throws(() =>
      discoverCadReferenceObservations("owned", { owned: bytes })
    );
  assert.throws(
    () =>
      discoverCadReferenceObservations("a", {
        a: '{"name":"b"}',
        b: '{"name":"a"}',
      }),
    /Cyclic observed alias/
  );
  assert.deepEqual(
    discoverCadReferenceObservations({ name: "root", component: "part" }, {}),
    { missing: ["part"], queries: [] }
  );
});

test("observation decoder binds exact names, target and raw presence bytes", () => {
  const document = { name: "Owned", creationId: "owned-id" };
  const decoded = {
    version: 1,
    document,
    aliases: { absent: null, empty: "", query: '{"query":{}}' },
  };
  const envelope = {
    stdout: JSON.stringify(decoded),
    stderr: "",
    returnValue: null,
  };
  assert.deepEqual(
    decodeCadAliasObservation(envelope, document, ["query", "absent", "empty"]),
    decoded.aliases
  );
  for (const changed of [
    { ...envelope, stderr: "SDK warning" },
    { ...envelope, returnValue: {} },
    { ...envelope, stdout: "prefix\n" + envelope.stdout },
    {
      ...envelope,
      stdout: JSON.stringify({
        ...decoded,
        document: { ...document, creationId: "foreign" },
      }),
    },
    {
      ...envelope,
      stdout: JSON.stringify({
        ...decoded,
        aliases: { ...decoded.aliases, unrequested: null },
      }),
    },
    {
      ...envelope,
      stdout: JSON.stringify({
        ...decoded,
        aliases: { ...decoded.aliases, empty: false },
      }),
    },
  ])
    assert.throws(() =>
      decodeCadAliasObservation(changed, document, ["query", "absent", "empty"])
    );
});
