import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeCadAliasObservation,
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

test("method-required profile kind survives raw alias targets and named aliases", () => {
  for (const reference of [
    "profile-alias",
    { name: "profile-alias" },
    { name: "profile-alias", kind: "profile" },
  ]) {
    assert.deepEqual(
      discoverCadReferenceObservations(
        reference,
        {
          "profile-alias": '{"name":"nested-profile"}',
          "nested-profile": '{"sketch":"sketch-alias","index":0}',
        },
        "profile"
      ),
      { missing: ["sketch-alias"], queries: [] }
    );
    const query = { kind: "sketch", scope: { component: "part" } };
    assert.deepEqual(
      discoverCadReferenceObservations(
        reference,
        {
          "profile-alias": '{"name":"nested-profile"}',
          "nested-profile": '{"sketch":"sketch-alias","index":0}',
          "sketch-alias": JSON.stringify({ query }),
        },
        "profile"
      ),
      { missing: ["part"], queries: [query] }
    );
  }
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
