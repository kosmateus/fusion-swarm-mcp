import { executeCapabilityInspection } from "../catalog/inspect";
import type { BrokerPort, CoordinatorPort } from "../contracts";
import { createCoordinatorDispatcher } from "../coordinators/dispatcher";
import { createDocumentStatusReadbackPort } from "./document-status-readback";
import { uiInspectConfigurationBlocked } from "../coordinators/ui-inspect";
import { createUiInspectPort, type UiInspectPortOverrides } from "./ui-inspect";

const capabilityHandler = (
  input: Parameters<typeof executeCapabilityInspection>[0]
) => {
  try {
    return executeCapabilityInspection(input);
  } catch (error) {
    throw new TypeError(
      error instanceof Error ? error.message : "Invalid capability invocation",
      { cause: error }
    );
  }
};

export const createLocalCoordinatorPort = (): CoordinatorPort =>
  createCoordinatorDispatcher({
    "capabilities.inspect": capabilityHandler,
  });

export const createCoordinatorPort = (options: {
  readonly broker: BrokerPort;
  readonly clientId: string;
  readonly sourceRoot: string;
  readonly directory?: string;
  readonly uiInspectOverrides?: UiInspectPortOverrides;
}): CoordinatorPort => {
  const statusReadback = createDocumentStatusReadbackPort({
    broker: options.broker,
    clientId: options.clientId,
    sourceRoot: options.sourceRoot,
  });
  const uiInspect = options.directory?.trim()
    ? createUiInspectPort(
        {
          broker: options.broker,
          clientId: options.clientId,
          sourceRoot: options.sourceRoot,
          directory: options.directory,
        },
        options.uiInspectOverrides
      )
    : undefined;
  return createCoordinatorDispatcher({
    "capabilities.inspect": capabilityHandler,
    "document.status.readback": (input) => statusReadback.read(input),
    "ui.inspect": (input) =>
      uiInspect
        ? uiInspect.inspect(input)
        : uiInspectConfigurationBlocked(input),
  });
};
