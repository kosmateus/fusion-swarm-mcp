import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import {
  createCadRuntime,
  loadCadMethodModules,
  type CadMethodModule,
} from "../src/cad";
import type { BrokerPort, DocumentPin, ExecuteRequest } from "../src/contracts";

const sourceRoot = resolve(__dirname, "../..");

const runtime = createCadRuntime({
  sourceRoot,
  methods: loadCadMethodModules(resolve(__dirname, "fixtures/cad-methods")),
});

const pin: DocumentPin = Object.freeze({
  name: "Exact target",
  creationId: "fixture-creation",
  fileId: "fixture-file",
  version: 4,
});

const input = {
  operation: "fixture.read",
  data: { value: "fixture" },
  document: pin,
  requestId: "fixture-request",
};

test("prepares only the registered source and transitive type closure deterministically", () => {
  const first = runtime.prepare(input);
  const second = runtime.prepare(input);

  assert.equal(first.request.code, second.request.code);
  assert.equal(first.artifact.sha256, second.artifact.sha256);
  assert.equal(
    first.artifact.sha256,
    createHash("sha256").update(first.request.code).digest("hex")
  );
  assert.deepEqual(first.request.document, pin);
  assert.match(first.request.code, /def _cad_helper/);
  assert.match(first.request.code, /class _FixtureContext/);
  assert.match(first.request.code, /def read\(self\)/);
  assert.doesNotMatch(first.request.code, /def unused\(self\)/);
  assert.match(first.request.code, /class _FixtureNeeded/);
  assert.match(first.request.code, /class _FixtureNested/);
  assert.doesNotMatch(first.request.code, /class _FixtureUnused/);
  const execution = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", first.request.code],
    { encoding: "utf8" }
  );
  assert.equal(execution.status, 0, execution.stderr);
  assert.equal(execution.stdout.trim(), "fixture:fixture-creation");
});

test("submits the exact compiled code and document pin through BrokerPort", async () => {
  const submitted: ExecuteRequest[] = [];
  const broker: BrokerPort = {
    submit: async (_clientId, request) => {
      submitted.push(request);
      return {
        id: "job-1",
        requestId: request.requestId,
        state: "queued",
        sourceHash: createHash("sha256").update(request.code).digest("hex"),
      };
    },
    get: async () => {
      throw new Error("unexpected get");
    },
    cancel: async () => {
      throw new Error("unexpected cancel");
    },
    status: async () => {
      throw new Error("unexpected status");
    },
    control: async () => {
      throw new Error("unexpected control");
    },
  };

  const result = await runtime.execute(broker, "fixture-client", input);
  assert.equal(result.request.requestId, input.requestId);
  assert.equal(submitted.length, 1);
  assert.deepEqual(submitted[0]?.document, pin);
  assert.equal(submitted[0]?.code, runtime.prepare(input).request.code);
});

test("unknown methods and unresolved dependency graphs fail before broker submission", async () => {
  let submissions = 0;
  const broker: BrokerPort = {
    submit: async () => {
      submissions += 1;
      throw new Error("must not submit");
    },
    get: async () => {
      throw new Error("unexpected get");
    },
    cancel: async () => {
      throw new Error("unexpected cancel");
    },
    status: async () => {
      throw new Error("unexpected status");
    },
    control: async () => {
      throw new Error("unexpected control");
    },
  };

  await assert.rejects(
    runtime.execute(broker, "fixture-client", {
      ...input,
      operation: "missing",
    }),
    /Unknown CAD operation/
  );

  const badMethod: CadMethodModule = {
    ...loadCadMethodModules(resolve(__dirname, "fixtures/cad-methods"))[0]!,
    operation: "fixture.bad",
    roots: ["_missing_root"],
  };
  const badRuntime = createCadRuntime({ sourceRoot, methods: [badMethod] });
  await assert.rejects(
    badRuntime.execute(broker, "fixture-client", {
      ...input,
      operation: "fixture.bad",
    }),
    /Missing payload definition/
  );

  const missingSource: CadMethodModule = {
    ...loadCadMethodModules(resolve(__dirname, "fixtures/cad-methods"))[0]!,
    operation: "fixture.missing-source",
    roots: ["_cad_root"],
    definitions: [
      {
        symbol: "_cad_root",
        sourceId: "fixture.not-registered",
        dependencies: [],
      },
    ],
    sources: [],
  };
  const missingSourceRuntime = createCadRuntime({
    sourceRoot,
    methods: [missingSource],
  });
  await assert.rejects(
    missingSourceRuntime.execute(broker, "fixture-client", {
      ...input,
      operation: "fixture.missing-source",
    }),
    /Missing canonical source reference/
  );
  assert.equal(submissions, 0);
});

test("ambiguous dependencies and cycles are rejected", () => {
  const base = loadCadMethodModules(
    resolve(__dirname, "fixtures/cad-methods")
  )[0]!;
  assert.throws(
    () =>
      createCadRuntime({
        sourceRoot,
        methods: [
          {
            ...base,
            operation: "fixture.duplicate",
            definitions: [
              ...base.definitions,
              {
                symbol: "_cad_helper",
                sourceId: "fixture.other",
                dependencies: [],
              },
            ],
          },
        ],
      }).prepare({ ...input, operation: "fixture.duplicate" }),
    /Duplicate or empty payload symbol/
  );
  assert.throws(
    () =>
      createCadRuntime({
        sourceRoot,
        methods: [
          {
            ...base,
            operation: "fixture.cycle",
            roots: ["_cycle_a"],
            definitions: [
              {
                symbol: "_cycle_a",
                sourceId: "fixture.root",
                dependencies: [{ symbol: "_cycle_b" }],
              },
              {
                symbol: "_cycle_b",
                sourceId: "fixture.helper",
                dependencies: [{ symbol: "_cycle_a" }],
              },
            ],
          },
        ],
      }).prepare({ ...input, operation: "fixture.cycle" }),
    /Cyclic payload dependency/
  );
  assert.throws(
    () =>
      createCadRuntime({
        sourceRoot,
        methods: [
          {
            ...base,
            operation: "fixture.unresolved-condition",
            definitions: [
              {
                symbol: "_cad_root",
                sourceId: "fixture.root",
                dependencies: [{ symbol: "_cad_helper", when: "useHelper" }],
              },
              ...base.definitions.filter(
                (definition) => definition.symbol === "_cad_helper"
              ),
            ],
            roots: ["_cad_root"],
            sources: base.sources.filter(
              (reference) =>
                reference.id === "fixture.root" ||
                reference.id === "fixture.helper"
            ),
          },
        ],
      }).prepare({
        ...input,
        operation: "fixture.unresolved-condition",
      }),
    /Unresolved payload condition/
  );
});

test("recursive Python helpers and recursive type references remain valid", () => {
  const method: CadMethodModule = {
    operation: "fixture.recursive",
    roots: ["_cad_recursive_helper"],
    conditions: {},
    definitions: [
      {
        symbol: "_cad_recursive_helper",
        sourceId: "fixture.recursive",
        dependencies: [],
      },
    ],
    sources: [
      {
        id: "fixture.recursive",
        filename: "tests/fixtures/cad-source.py",
        symbol: "_cad_recursive_helper",
      },
    ],
    typingSources: [
      {
        id: "fixture.type.recursive",
        filename: "tests/fixtures/cad-source.py",
        symbol: "_FixtureNode",
        guard: "TYPE_CHECKING",
        typeOnly: true,
      },
    ],
    buildWrapper: () => "print(_cad_recursive_helper(None, 3))\n",
  };
  const recursiveRuntime = createCadRuntime({
    sourceRoot,
    methods: [method],
  });
  const prepared = recursiveRuntime.prepare({
    ...input,
    operation: "fixture.recursive",
  });
  const execution = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", prepared.request.code],
    { encoding: "utf8" }
  );

  assert.match(prepared.request.code, /class _FixtureNode/);
  assert.match(
    prepared.request.code,
    /_cad_recursive_helper\(node, depth - 1\)/
  );
  assert.equal(execution.status, 0, execution.stderr);
  assert.equal(execution.stdout.trim(), "3");
});
