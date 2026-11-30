import type {
  BrokerPort,
  BrokerSnapshot,
  ExecuteRequest,
  JobView,
} from "../../src/contracts";
import { serveStdio } from "../../src/mcp";
import { createLocalCoordinatorPort } from "../../src/composition/coordinators";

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
  submit: async (clientId: string, request: ExecuteRequest) => {
    clientIds.push(clientId);
    return job(request.requestId);
  },
  get: async (clientId: string, requestId: string) => {
    clientIds.push(clientId);
    return job(requestId);
  },
  cancel: async (clientId: string, requestId: string) => {
    clientIds.push(clientId);
    return { ...job(requestId), state: "cancelled" };
  },
  status: async (): Promise<BrokerSnapshot> => ({
    instanceId: "child-broker",
    generation: 1,
    paused: false,
    active: null,
    unresolved: 0,
  }),
  control: async (): Promise<BrokerSnapshot> => ({
    instanceId: "child-broker",
    generation: 1,
    paused: false,
    active: null,
    unresolved: 0,
  }),
};

void serveStdio(broker, {
  createCoordinatorPort: () => createLocalCoordinatorPort(),
}).closed.then(() => {
  process.stderr.write(`fake-broker-client-ids:${JSON.stringify(clientIds)}\n`);
});
