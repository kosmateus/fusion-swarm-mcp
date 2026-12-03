import { executeCapabilityInspection } from "../catalog/inspect";
import type { BrokerPort, CoordinatorPort } from "../contracts";
import { createCoordinatorDispatcher } from "../coordinators/dispatcher";
import {
  executeBatchPreview,
  executeBatchValidation,
} from "../coordinators/batch-validation";
import { executeDefinitionExpand } from "../coordinators/definition-expand";
import { executeDefinitionInspection } from "../coordinators/definition-inspect";
import { executeBrepBaselineInspection } from "../coordinators/brep-baseline-inspect";
import { createDocumentStatusReadbackPort } from "./document-status-readback";
import { createBrepBaselineInspectionPort } from "./brep-baseline-inspection";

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

const batchValidationHandler = (
  input: Parameters<typeof executeBatchValidation>[0]
) => {
  try {
    return executeBatchValidation(input);
  } catch (error) {
    throw new TypeError(
      error instanceof Error ? error.message : "Invalid batch invocation",
      { cause: error }
    );
  }
};

const batchPreviewHandler = (
  input: Parameters<typeof executeBatchPreview>[0]
) => {
  try {
    return executeBatchPreview(input);
  } catch (error) {
    throw new TypeError(
      error instanceof Error ? error.message : "Invalid batch invocation",
      { cause: error }
    );
  }
};

const definitionInspectionHandler = (
  input: Parameters<typeof executeDefinitionInspection>[0]
) => {
  try {
    return executeDefinitionInspection(input);
  } catch (error) {
    throw new TypeError(
      error instanceof Error
        ? error.message
        : "Invalid definition inspection invocation",
      { cause: error }
    );
  }
};

const brepBaselineInspectionHandler = (
  input: Parameters<typeof executeBrepBaselineInspection>[0]
) => executeBrepBaselineInspection(input, createBrepBaselineInspectionPort());

export const createLocalCoordinatorPort = (): CoordinatorPort =>
  createCoordinatorDispatcher({
    "capabilities.inspect": capabilityHandler,
    "batch.validate": batchValidationHandler,
    "batch.preview": batchPreviewHandler,
    "definition.expand": executeDefinitionExpand,
    "definition.inspect": definitionInspectionHandler,
    "measure.baseline.inspect": brepBaselineInspectionHandler,
  });

export const createCoordinatorPort = (options: {
  readonly broker: BrokerPort;
  readonly clientId: string;
  readonly sourceRoot: string;
}): CoordinatorPort => {
  const statusReadback = createDocumentStatusReadbackPort({
    broker: options.broker,
    clientId: options.clientId,
    sourceRoot: options.sourceRoot,
  });
  return createCoordinatorDispatcher({
    "capabilities.inspect": capabilityHandler,
    "batch.validate": batchValidationHandler,
    "batch.preview": batchPreviewHandler,
    "definition.expand": executeDefinitionExpand,
    "definition.inspect": definitionInspectionHandler,
    "measure.baseline.inspect": brepBaselineInspectionHandler,
    "document.status.readback": (input) => statusReadback.read(input),
  });
};
