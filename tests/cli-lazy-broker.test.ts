import assert from "node:assert/strict";
import test from "node:test";
import type {
  BrokerPort,
  BrokerSnapshot,
  ExecuteRequest,
  JobView,
} from "../src/contracts";
import { createLazyBrokerPort } from "../src/cli/lazy-broker";

const job = (requestId: string): JobView => ({
  id: `job:${requestId}`,
  requestId,
  state: "succeeded",
  sourceHash: `hash:${requestId}`,
});

const snapshot: BrokerSnapshot = {
  instanceId: "broker",
  generation: 2,
  paused: false,
  active: null,
  unresolved: 0,
};

test("CLI BrokerPort connects once on first use and passes owner and arguments unchanged", async () => {
  let resolveConnection!: (broker: BrokerPort) => void;
  let connections = 0;
  const connection = new Promise<BrokerPort>((resolve) => {
    resolveConnection = resolve;
  });
  const port = createLazyBrokerPort(() => {
    connections++;
    return connection;
  });
  const request: ExecuteRequest = {
    requestId: "request-1",
    code: "print('exact')",
    document: { name: "Target", creationId: "target-id" },
  };
  const calls: unknown[][] = [];
  const broker: BrokerPort = {
    submit: async (...args) => {
      calls.push(["submit", ...args]);
      return job(args[1].requestId);
    },
    get: async (...args) => {
      calls.push(["get", ...args]);
      return job(args[1]);
    },
    cancel: async (...args) => {
      calls.push(["cancel", ...args]);
      return job(args[1]);
    },
    status: async () => {
      calls.push(["status"]);
      return snapshot;
    },
    control: async (...args) => {
      calls.push(["control", ...args]);
      return snapshot;
    },
  };

  assert.equal(connections, 0);
  const pending = [
    port.submit("owner-a", request),
    port.get("owner-b", "request-2"),
    port.cancel("owner-c", "request-3"),
    port.status(),
    port.control("pause", "request-4"),
  ];
  await Promise.resolve();
  assert.equal(connections, 1);
  resolveConnection(broker);

  assert.deepEqual(await Promise.all(pending), [
    job("request-1"),
    job("request-2"),
    job("request-3"),
    snapshot,
    snapshot,
  ]);
  assert.deepEqual(calls, [
    ["submit", "owner-a", request],
    ["get", "owner-b", "request-2"],
    ["cancel", "owner-c", "request-3"],
    ["status"],
    ["control", "pause", "request-4"],
  ]);
  assert.equal(calls[0]?.[2], request);
  assert.equal(connections, 1);
});

test("CLI BrokerPort caches a failed connection without retrying", async () => {
  const failure = new Error("broker unavailable");
  let connections = 0;
  const port = createLazyBrokerPort(() => {
    connections++;
    return Promise.reject(failure);
  });

  await assert.rejects(port.status(), (error: unknown) => error === failure);
  await assert.rejects(port.status(), (error: unknown) => error === failure);
  assert.equal(connections, 1);
});
