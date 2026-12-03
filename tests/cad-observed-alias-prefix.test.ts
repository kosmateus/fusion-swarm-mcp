import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { BrokerPort, JsonValue, JobView } from "../src/contracts";
import {
  advanceObservedCad,
  createCadObservedBuildFence,
  type CadObservedPlanner,
  type CadObservedRoot,
} from "../src/cad";
import { cadObservedChildRequestId } from "../src/cad/observed-advance";
import { createCadObservationJournal } from "../src/cad/observed-journal";
import {
  reduceCadObservedAliasPrefix,
  reduceCadObservedAliasBatchPrefix,
} from "../src/cad/observed-alias-prefix";

const document = { name: "Owned", creationId: "owned-cid" };
const record = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const observation = (aliases: JsonValue, target = document): JsonValue => ({
  stdout: JSON.stringify({ version: 1, document: target, aliases }),
  stderr: "",
  returnValue: null,
});

test("the reducer stops at the exact closed prefix without interpreting a method suffix", () => {
  const first = observation({ first: '{"name":"second"}' });
  const query = { kind: "body", filters: { name: "Owned" } };
  const raw = JSON.stringify({ query });
  const second = observation({ second: raw });
  const suffix = { motionType: "private-fact-not-an-alias-envelope" };
  assert.deepEqual(reduceCadObservedAliasPrefix("first", document, []), {
    kind: "observe",
    names: ["first"],
    snapshot: {},
    consumed: 0,
  });
  assert.deepEqual(reduceCadObservedAliasPrefix("first", document, [first]), {
    kind: "observe",
    names: ["second"],
    snapshot: { first: '{"name":"second"}' },
    consumed: 1,
  });
  const closed = reduceCadObservedAliasPrefix("first", document, [
    first,
    second,
    suffix,
  ]);
  assert.deepEqual(closed, {
    kind: "closed",
    snapshot: { first: '{"name":"second"}', second: raw },
    queries: [query],
    consumed: 2,
  });
  assert.ok(Object.isFrozen(closed) && Object.isFrozen(closed.snapshot));
  if (closed.kind !== "closed") throw new Error("Expected closed prefix");
  assert.ok(Object.isFrozen(closed.queries));
});

test("no-alias and explicit-null prefixes do not consume later facts", () => {
  const suffix = { privateFacts: true };
  assert.deepEqual(
    reduceCadObservedAliasPrefix(
      { kind: "component", name: "root" },
      document,
      [suffix]
    ),
    { kind: "closed", snapshot: {}, queries: [], consumed: 0 }
  );
  assert.deepEqual(
    reduceCadObservedAliasPrefix("first", document, [
      observation({ first: null }),
      suffix,
    ]),
    { kind: "closed", snapshot: { first: null }, queries: [], consumed: 1 }
  );
});

test("invalid, foreign, cyclic and incomplete alias observations never become a suffix", () => {
  for (const invalid of [
    { privateFacts: true },
    observation({ other: null }),
    observation({ first: false }),
    observation({ first: null }, { ...document, creationId: "foreign" }),
    observation({ first: "" }),
    observation({ first: "not JSON" }),
    observation({ first: '{"name":"first"}' }),
  ]) {
    assert.throws(() =>
      reduceCadObservedAliasPrefix("first", document, [invalid])
    );
  }
  const next = reduceCadObservedAliasPrefix("first", document, [
    observation({ first: '{"name":"second"}' }),
  ]);
  assert.equal(next.kind, "observe");
  assert.equal(next.consumed, 1);
});

test("profile expected-kind discovery retains the sketch alias prefix", () => {
  const raw = '{"kind":"profile","sketch":"owned-sketch","index":0}';
  const first = observation({ profile: raw });
  const prefix = reduceCadObservedAliasPrefix(
    "profile",
    document,
    [first],
    "profile"
  );
  assert.deepEqual(prefix, {
    kind: "observe",
    names: ["owned-sketch"],
    snapshot: { profile: raw },
    consumed: 1,
  });
});

test("batch prefixes discover every independent typed reference without flattening queries", () => {
  const references = [
    {
      reference: { sketch: "owned-sketch", index: 0 },
      expectedKind: "profile",
    },
    { reference: "owned-body", expectedKind: "body" },
  ];
  assert.deepEqual(
    reduceCadObservedAliasBatchPrefix(references, document, []),
    {
      kind: "observe",
      names: ["owned-sketch", "owned-body"],
      snapshot: {},
      consumed: 0,
    }
  );
  const sketch = { kind: "sketch", filters: { name: "Sketch" } };
  const body = { kind: "body", filters: { name: "Body" } };
  const aliases = {
    "owned-sketch": JSON.stringify({ query: sketch }),
    "owned-body": JSON.stringify({ query: body }),
  };
  assert.deepEqual(
    reduceCadObservedAliasBatchPrefix(references, document, [
      observation(aliases),
      { privateFacts: true },
    ]),
    { kind: "closed", snapshot: aliases, queries: [sketch, body], consumed: 1 }
  );
  assert.throws(
    () =>
      reduceCadObservedAliasBatchPrefix(references, document, [
        observation({ "owned-body": aliases["owned-body"] }),
      ]),
    /exactly the requested/
  );
});

test("batch aliases share raw observations but retain each reference's query occurrence", () => {
  const references = [{ reference: "left" }, { reference: "right" }];
  const shared = '{"name":"shared"}';
  const first = observation({ left: shared, right: shared });
  assert.deepEqual(
    reduceCadObservedAliasBatchPrefix(references, document, [first]),
    {
      kind: "observe",
      names: ["shared"],
      snapshot: { left: shared, right: shared },
      consumed: 1,
    }
  );
  const query = { kind: "body", filters: { name: "Shared" } };
  const raw = JSON.stringify({ query });
  assert.deepEqual(
    reduceCadObservedAliasBatchPrefix(references, document, [
      first,
      observation({ shared: raw }),
    ]),
    {
      kind: "closed",
      snapshot: { left: shared, right: shared, shared: raw },
      queries: [query, query],
      consumed: 2,
    }
  );
  assert.throws(
    () =>
      reduceCadObservedAliasBatchPrefix(references, document, [
        observation({ left: '{"name":"right"}', right: '{"name":"left"}' }),
      ]),
    /Cyclic/
  );
});

test("batch roots are explicit slots, including an empty prefix before method facts", () => {
  assert.deepEqual(
    reduceCadObservedAliasBatchPrefix([], document, [{ privateFacts: true }]),
    { kind: "closed", snapshot: {}, queries: [], consumed: 0 }
  );
  // Fail closed on accidental raw-ref arrays rather than treating every
  // undefined .reference as a permission to omit hidden alias queries.
  const invalid = JSON.parse('[{"name":"hidden-alias"}]') as {
    reference: JsonValue;
  }[];
  assert.throws(
    () => reduceCadObservedAliasBatchPrefix(invalid, document, []),
    /explicit reference slots/
  );
});

test("the existing durable advance can continue from guarded aliases to method-owned facts", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "alias-prefix-"));
  const root: CadObservedRoot = {
    clientId: "host",
    requestId: "root",
    buildId: "build",
    input: {
      operation: "test.alias-prefix-continuation",
      data: { joint: "owned-joint", motionType: "forged-client-fact" },
      document,
    },
  };
  const raw = '{"token":"actual-joint-token"}';
  const build = createCadObservedBuildFence(root.buildId);
  const prepared = (bound: CadObservedRoot, index: number, code: string) => ({
    request: {
      requestId: cadObservedChildRequestId(bound, index),
      document: bound.input.document,
      code,
    },
    sourceHash: createHash("sha256").update(code).digest("hex"),
  });
  const planner: CadObservedPlanner = {
    currentBuildId: build.currentBuildId,
    withBuild: build.withBuild,
    next: (bound, observations) => {
      const data = bound.input.data;
      assert.ok(record(data));
      const reference = data["joint"];
      assert.notEqual(reference, undefined);
      const prefix = reduceCadObservedAliasPrefix(
        reference!,
        bound.input.document,
        observations
      );
      if (prefix.kind === "observe") {
        assert.deepEqual(prefix.names, ["owned-joint"]);
        return {
          kind: "observe",
          prepared: prepared(bound, prefix.consumed, "# observe aliases"),
        };
      }
      assert.deepEqual(prefix.snapshot, { "owned-joint": raw });
      const suffix = observations.slice(prefix.consumed);
      const guard =
        "# guard exact raw alias " + JSON.stringify(prefix.snapshot);
      if (suffix.length === 0)
        return {
          kind: "observe",
          prepared: prepared(
            bound,
            prefix.consumed,
            guard + "\n# observe motion"
          ),
        };
      assert.equal(suffix.length, 1, "Unexpected method-owned observations");
      assert.deepEqual(suffix[0], { motionType: "accepted-child-rotation" });
      return {
        kind: "execute",
        prepared: prepared(
          bound,
          observations.length,
          guard + "\n# verify motion and read selected rotation"
        ),
      };
    },
  };
  const jobs = new Map<string, JobView>();
  const codes: string[] = [];
  const broker: BrokerPort = {
    submit: async (_client, request) => {
      codes.push(request.code);
      const result =
        codes.length === 1
          ? observation({ "owned-joint": raw })
          : codes.length === 2
            ? { motionType: "accepted-child-rotation" }
            : { value: 0.25 };
      const job: JobView = {
        id: `job-${codes.length}`,
        requestId: request.requestId,
        state: "succeeded",
        sourceHash: createHash("sha256").update(request.code).digest("hex"),
        result,
      };
      jobs.set(request.requestId, job);
      return job;
    },
    get: async (_client, id) => {
      const job = jobs.get(id);
      if (!job) throw new Error("NOT_FOUND");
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
    for (const expected of [
      "pending",
      "observed",
      "pending",
      "observed",
      "pending",
      "finished",
    ]) {
      const state = await advanceObservedCad(
        createCadObservationJournal(directory),
        broker,
        planner,
        root
      );
      assert.equal(state.state, expected);
    }
    assert.equal(codes.length, 3);
    assert.ok(codes[1]!.includes(JSON.stringify({ "owned-joint": raw })));
    assert.ok(codes[2]!.includes(JSON.stringify({ "owned-joint": raw })));
    assert.ok(codes.every((code) => !code.includes("forged-client-fact")));
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});
