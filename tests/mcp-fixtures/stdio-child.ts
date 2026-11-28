import type {
  BrokerPort,
  BrokerSnapshot,
  ExecuteRequest,
  JobView,
} from "../../src/contracts";
import { serveStdio } from "../../src/mcp";

const clientIds: string[] = [];

const job = (requestId: string): JobView => {
  return {
    id: `job-${requestId}`,
    requestId,
    state: "queued",
    sourceHash: "b".repeat(64),
  };
};

const broker: BrokerPort = {
  async submit(clientId: string, request: ExecuteRequest) {
    clientIds.push(clientId);
    return job(request.requestId);
  },
  async get(clientId: string, requestId: string) {
    clientIds.push(clientId);
    return job(requestId);
  },
  async cancel(clientId: string, requestId: string) {
    clientIds.push(clientId);
    return { ...job(requestId), state: "cancelled" };
  },
  async status(): Promise<BrokerSnapshot> {
    return {
      instanceId: "child-broker",
      generation: 1,
      paused: false,
      active: null,
      unresolved: 0,
    };
  },
  async control(): Promise<BrokerSnapshot> {
    return {
      instanceId: "child-broker",
      generation: 1,
      paused: false,
      active: null,
      unresolved: 0,
    };
  },
};

void serveStdio(broker).closed.then(() => {
  process.stderr.write(`fake-broker-client-ids:${JSON.stringify(clientIds)}\n`);
});
