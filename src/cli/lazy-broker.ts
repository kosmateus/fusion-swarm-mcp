import type { BrokerPort } from "../contracts";

/** Defers CLI broker startup until a BrokerPort operation is requested. */
export const createLazyBrokerPort = (
  factory: () => Promise<BrokerPort>
): BrokerPort => {
  let connection: Promise<BrokerPort> | undefined;
  const getBroker = (): Promise<BrokerPort> =>
    (connection ??= Promise.resolve().then(factory));

  const broker: BrokerPort = {
    submit: async (clientId, request) =>
      (await getBroker()).submit(clientId, request),
    get: async (clientId, requestId) =>
      (await getBroker()).get(clientId, requestId),
    cancel: async (clientId, requestId) =>
      (await getBroker()).cancel(clientId, requestId),
    status: async () => (await getBroker()).status(),
    control: async (action, requestId) =>
      (await getBroker()).control(action, requestId),
  };

  return broker;
};
