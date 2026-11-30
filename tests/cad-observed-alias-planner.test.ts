import assert from "node:assert/strict";
import test from "node:test";
import type { JsonValue } from "../src/contracts";
import {
  cadObservedChildRequestId,
  type CadObservedRoot,
} from "../src/cad/observed-advance";
import {
  createCadObservedAliasPlanner,
  createCadObservedBuildFence,
} from "../src/cad";

const root: CadObservedRoot = {
  clientId: "host",
  requestId: "root",
  buildId: "build",
  input: {
    operation: "fixture",
    document: { name: "Owned", creationId: "cid" },
    data: { entity: "first" },
  },
};

const observation = (aliases: JsonValue): JsonValue => ({
  stdout: JSON.stringify({
    version: 1,
    document: root.input.document,
    aliases,
  }),
  stderr: "",
  returnValue: null,
});

test("each alias round carries previous raw guards before a query-specific final plan", () => {
  const calls: unknown[] = [];
  const prepared = (index: number) => ({
    request: {
      requestId: cadObservedChildRequestId(root, index),
      code: "# selected canonical fragment",
      document: root.input.document,
    },
    sourceHash: "hash",
  });
  const planner = createCadObservedAliasPlanner({
    build: createCadObservedBuildFence(root.buildId),
    reference: () => "first",
    observation: (_bound, names, previous, index) => {
      calls.push({ names, previous, index });
      return prepared(index);
    },
    execution: (_bound, snapshot, queries, index) => {
      calls.push({ snapshot, queries, index });
      return prepared(index);
    },
  });
  assert.equal(planner.next(root, []).kind, "observe");
  const first = observation({ first: '{"name":"second"}' });
  assert.equal(planner.next(root, [first]).kind, "observe");
  const query = { kind: "body", name: "OwnedBox" };
  const second = observation({ second: JSON.stringify({ query }) });
  assert.equal(planner.next(root, [first, second]).kind, "execute");
  assert.deepEqual(calls, [
    { names: ["first"], previous: {}, index: 0 },
    { names: ["second"], previous: { first: '{"name":"second"}' }, index: 1 },
    {
      snapshot: {
        first: '{"name":"second"}',
        second: JSON.stringify({ query }),
      },
      queries: [query],
      index: 2,
    },
  ]);
});

test("absence suppresses hidden queries but unexpected observations never authorize execution", () => {
  let final = 0;
  const planner = createCadObservedAliasPlanner({
    build: createCadObservedBuildFence(root.buildId),
    reference: () => "first",
    observation: () => {
      throw new Error("Unexpected collector");
    },
    execution: (_bound, snapshot, queries) => {
      assert.deepEqual(snapshot, { first: null });
      assert.deepEqual(queries, []);
      final += 1;
      return {
        request: {
          requestId: cadObservedChildRequestId(root, 1),
          document: root.input.document,
          code: "# physical name selection with raw absence guard",
        },
        sourceHash: "hash",
      };
    },
  });
  const absent = observation({ first: null });
  assert.equal(planner.next(root, [absent]).kind, "execute");
  assert.throws(
    () => planner.next(root, [absent, absent]),
    /Unexpected additional/
  );
  assert.throws(
    () => planner.next(root, [observation({ other: null })]),
    /exactly the requested/
  );
  assert.equal(final, 1);
});

test("explicit alias-target profile kind retains sketch aliases across raw alias rounds", () => {
  const collected: unknown[] = [];
  const profile = '{"kind":"profile","sketch":"profile-sketch","index":0}';
  const planner = createCadObservedAliasPlanner({
    expectedKind: () => "profile",
    build: createCadObservedBuildFence(root.buildId),
    reference: () => "profile-alias",
    observation: (_bound, names, previous, index) => {
      collected.push({ names, previous });
      return {
        request: {
          requestId: cadObservedChildRequestId(root, index),
          document: root.input.document,
          code: "# observe required profile sketch",
        },
        sourceHash: "hash",
      };
    },
    execution: (_bound, snapshot, queries, index) => {
      assert.deepEqual(snapshot, {
        "profile-alias": profile,
        "profile-sketch": '{"query":{"kind":"sketch","name":"OwnedSketch"}}',
      });
      assert.deepEqual(queries, [{ kind: "sketch", name: "OwnedSketch" }]);
      return {
        request: {
          requestId: cadObservedChildRequestId(root, index),
          document: root.input.document,
          code: "# method-owned final profile resolver and raw guards",
        },
        sourceHash: "hash",
      };
    },
  });
  assert.equal(planner.next(root, []).kind, "observe");
  assert.deepEqual(collected, [{ names: ["profile-alias"], previous: {} }]);
  const first = observation({ "profile-alias": profile });
  assert.equal(planner.next(root, [first]).kind, "observe");
  assert.deepEqual(collected[1], {
    names: ["profile-sketch"],
    previous: { "profile-alias": profile },
  });
  assert.equal(
    planner.next(root, [
      first,
      observation({
        "profile-sketch": '{"query":{"kind":"sketch","name":"OwnedSketch"}}',
      }),
    ]).kind,
    "execute"
  );
});
