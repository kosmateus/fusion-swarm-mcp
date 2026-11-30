import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { ExecuteRequest, JobView, JsonValue } from "../src/contracts";
import { createCadAdmissionContext } from "../src/cad/admission-context";
import { createCadObservedAdmission } from "../src/cad/observed-admission";
import {
  cadObservedChildRequestId,
  type CadObservationJournal,
  type CadObservedPlanner,
} from "../src/cad/observed-advance";
import { createCadObservedBuildFence } from "../src/cad/observed-build";

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const buildId = hash("host-build");
const input = {
  operation: "fixture.observed",
  requestId: "root",
  document: { name: "Owned", creationId: "owned" },
  data: {},
};
const journal = (): CadObservationJournal => {
  const records = new Map<string, JsonValue>();
  return {
    read: async (key) => records.get(key),
    create: async (key, value) => {
      if (records.has(key)) return false;
      records.set(key, JSON.parse(JSON.stringify(value)) as JsonValue);
      return true;
    },
  };
};
const fixture = () => {
  const contexts = journal();
  const observations = journal();
  const jobs = new Map<string, JobView>();
  const requests: ExecuteRequest[] = [];
  const fence = createCadObservedBuildFence(buildId);
  const planner: CadObservedPlanner = {
    ...fence,
    next: (root, accepted) => {
      const code = accepted.length
        ? "print('selected-execute')\n"
        : "print('owned-observation')\n";
      return {
        kind: accepted.length ? "execute" : "observe",
        prepared: {
          request: {
            requestId: cadObservedChildRequestId(root, accepted.length),
            document: root.input.document,
            code,
          },
          sourceHash: hash(code),
          typeCheckPrelude: "class HostOnlyContext: pass\n",
        },
      };
    },
  };
  const broker = {
    submit: async (_client: string, request: ExecuteRequest) => {
      requests.push(request);
      const job: JobView = {
        id: `physical-${requests.length}`,
        requestId: request.requestId,
        sourceHash: hash(request.code),
        state: "succeeded",
        result: { stdout: '{"observed":true}', stderr: "", returnValue: null },
      };
      jobs.set(job.requestId, job);
      return job;
    },
    get: async (_client: string, id: string) => {
      const job = jobs.get(id);
      if (!job) throw new Error("NOT_FOUND");
      return job;
    },
  };
  const options = {
    buildId,
    journal: observations,
    contexts,
    broker,
    planners: new Map([[input.operation, planner]]),
    assertOwner: () => {},
  };
  return {
    options,
    broker,
    jobs,
    requests,
    contexts,
    create: () => createCadObservedAdmission(options),
  };
};

test("host observed children retain durable context and actual public broker identity", async () => {
  const f = fixture();
  const first = await f.create().advance("client", input);
  assert.equal(first.state, "pending");
  assert.equal(f.requests.length, 1);
  assert.ok("job" in first);
  assert.equal(first.job.requestId, f.requests[0]?.requestId);
  assert.match(first.job.requestId, /^cad-checked:/);
  assert.equal(Object.hasOwn(f.requests[0]!, "typeCheckPrelude"), false);
  const request = f.requests[0]!;
  const resolver = createCadAdmissionContext({
    buildId,
    journal: f.contexts,
    broker: f.broker,
    compile: () => {
      throw new Error("Resolving must not recompile or submit");
    },
    assertOwner: () => {},
  });
  const context = await resolver.resolve({
    request,
    hashes: {
      inputHash: hash(JSON.stringify(request)),
      sourceHash: hash(request.code),
    },
  });
  assert.equal(context?.typeCheckPrelude, "class HostOnlyContext: pass\n");
  assert.equal((await f.create().advance("client", input)).state, "observed");
  assert.equal(f.requests.length, 1);
  const executed = await f.create().advance("client", input);
  assert.equal(executed.state, "pending");
  assert.equal(f.requests.length, 2);
  assert.equal((await f.create().advance("client", input)).state, "finished");
  assert.equal(f.requests.length, 2);
});

test("public observed input cannot supply contexts, code, observations or another root binding", async () => {
  const f = fixture();
  for (const extra of [
    { code: "pass" },
    { typeCheckPrelude: "forged" },
    { observations: [] },
    { buildId },
    { planner: {} },
  ])
    await assert.rejects(f.create().advance("client", { ...input, ...extra }));
  assert.equal(f.requests.length, 0);
  await f.create().advance("client", input);
  await assert.rejects(
    f.create().advance("client", { ...input, data: { changed: true } })
  );
  assert.equal(f.requests.length, 1);
});

test("UNKNOWN and missing child readback never authorize another observed submit", async () => {
  const f = fixture();
  await f.create().advance("client", input);
  const request = f.requests[0]!;
  const physical = f.jobs.get(request.requestId)!;
  f.jobs.set(request.requestId, {
    ...physical,
    state: "needs_reconciliation",
  });
  const unknown = await f.create().advance("client", input);
  assert.equal(unknown.state, "needs_reconciliation");
  assert.ok("requestId" in unknown);
  assert.equal(unknown.requestId, request.requestId);
  assert.equal(f.requests.length, 1);
  f.jobs.clear();
  await assert.rejects(f.create().advance("client", input), /NOT_FOUND/);
  assert.equal(f.requests.length, 1);
});

test("lost submit reply cannot replay the mutation, even across host reconstruction", async () => {
  const f = fixture();
  const original = f.options.broker.submit;
  f.options.broker.submit = async (client, request) => {
    await original(client, request);
    throw new Error("Reply lost after dispatch");
  };
  const first = await f.create().advance("client", input);
  assert.equal(first.state, "needs_reconciliation");
  const retry = await f.create().advance("client", input);
  assert.equal(retry.state, "needs_reconciliation");
  assert.deepEqual(retry, first);
  assert.equal(f.requests.length, 1);
});

test("actual broker identities cannot be silently rewritten into matching logical children", async () => {
  const f = fixture();
  const original = f.options.broker.submit;
  f.options.broker.submit = async (client, request) => ({
    ...(await original(client, request)),
    requestId: "another-physical-request",
  });
  const result = await f.create().advance("client", input);
  assert.equal(result.state, "needs_reconciliation");
  assert.equal(f.requests.length, 1);
  assert.equal(
    (await f.create().advance("client", input)).state,
    "needs_reconciliation"
  );
  assert.equal(f.requests.length, 1);
});

test("a changed host build refuses the existing root before dispatching any child", async () => {
  const f = fixture();
  await f.create().advance("client", input);
  await assert.rejects(
    createCadObservedAdmission({
      ...f.options,
      buildId: hash("replaced-build"),
    }).advance("client", input)
  );
  assert.equal(f.requests.length, 1);
});

test("ownership lost while reading a child cannot accept its observation", async () => {
  const f = fixture();
  let lost = false;
  f.options.assertOwner = () => {
    if (lost) throw new Error("Host owner lost");
  };
  await f.create().advance("client", input);
  const original = f.options.broker.get;
  f.options.broker.get = async (client, id) => {
    const job = await original(client, id);
    lost = true;
    return job;
  };
  await assert.rejects(f.create().advance("client", input), /Host owner lost/);
  assert.equal(f.requests.length, 1);
});
