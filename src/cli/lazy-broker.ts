import type {
  ApplicationDocumentsDiscoveryPort,
  BrokerPort,
  CloudFileInspectInput,
  CloudFileInspectPort,
} from "../contracts";
import type { CloudFileInspectResult } from "../contracts";

type LazyBrokerPort = BrokerPort &
  ApplicationDocumentsDiscoveryPort &
  CloudFileInspectPort;

/** Defers CLI broker startup until a BrokerPort operation is requested. */
export const createLazyBrokerPort = (
  factory: () => Promise<
    BrokerPort &
      Partial<ApplicationDocumentsDiscoveryPort> &
      Partial<CloudFileInspectPort>
  >
): LazyBrokerPort => {
  let connection:
    | Promise<
        BrokerPort &
          Partial<ApplicationDocumentsDiscoveryPort> &
          Partial<CloudFileInspectPort>
      >
    | undefined;
  const getBroker = (): Promise<
    BrokerPort &
      Partial<ApplicationDocumentsDiscoveryPort> &
      Partial<CloudFileInspectPort>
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
    inspectCloudFile: async (
      clientId: string,
      input: CloudFileInspectInput
    ): Promise<CloudFileInspectResult> => {
      const current = await getBroker();
      if (!current.inspectCloudFile)
        throw Object.assign(new Error("Cloud file inspection is unavailable"), {
          code: "CLOUD_FILE_INSPECT_UNAVAILABLE",
        });
      return current.inspectCloudFile(clientId, input);
    },
  };

  return broker;
};
