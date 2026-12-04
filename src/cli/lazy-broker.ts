import type {
  ApplicationDocumentsDiscoveryPort,
  BrokerPort,
} from "../contracts";

type LazyBrokerPort = BrokerPort & ApplicationDocumentsDiscoveryPort;

/** Defers CLI broker startup until a BrokerPort operation is requested. */
export const createLazyBrokerPort = (
  factory: () => Promise<
    BrokerPort & Partial<ApplicationDocumentsDiscoveryPort>
  >
): LazyBrokerPort => {
  let connection:
    | Promise<BrokerPort & Partial<ApplicationDocumentsDiscoveryPort>>
    | undefined;
  const getBroker = (): Promise<
    BrokerPort & Partial<ApplicationDocumentsDiscoveryPort>
  > => (connection ??= Promise.resolve().then(factory));

  const broker: LazyBrokerPort = {
    submit: async (clientId, request) =>
      (await getBroker()).submit(clientId, request),
    get: async (clientId, requestId) =>
      (await getBroker()).get(clientId, requestId),
    cancel: async (clientId, requestId) =>
      (await getBroker()).cancel(clientId, requestId),
    status: async () => (await getBroker()).status(),
    control: async (action, requestId) =>
      (await getBroker()).control(action, requestId),
    discoverOpenDocuments: async (clientId, requestId) => {
      const current = await getBroker();
      if (!current.discoverOpenDocuments)
        throw Object.assign(
          new Error("Application document discovery is unavailable"),
          { code: "APPLICATION_DISCOVERY_UNAVAILABLE" }
        );
      return current.discoverOpenDocuments(clientId, requestId);
    },
  };

  return broker;
};
