import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { executeCapabilityInspection } from "../catalog/inspect";
import type { BrokerPort, CoordinatorPort } from "../contracts";
import {
  executeBatchSummary,
  type BatchSummaryFilePort,
} from "../coordinators/batch-summary";
import { createCoordinatorDispatcher } from "../coordinators/dispatcher";
import {
  executeBatchPreview,
  executeBatchValidation,
} from "../coordinators/batch-validation";
import { createDocumentStatusReadbackPort } from "./document-status-readback";

const batchSummaryFiles: BatchSummaryFilePort = {
  resolve: (reportPath) => path.resolve(reportPath),
  readdir: (reportPath) => fs.readdir(reportPath),
  readFile: (reportPath, name) =>
    fs.readFile(path.join(reportPath, name), "utf8"),
};

const batchSummaryDigest = (text: string) =>
  createHash("sha256").update(text).digest("hex");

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

const batchSummaryHandler = async (input: unknown) => {
  try {
    return await executeBatchSummary(
      input,
      batchSummaryFiles,
      batchSummaryDigest
    );
  } catch (error) {
    throw new TypeError(
      error instanceof Error
        ? error.message
        : "Invalid batch summary invocation",
      { cause: error }
    );
  }
};

export const createLocalCoordinatorPort = (): CoordinatorPort =>
  createCoordinatorDispatcher({
    "capabilities.inspect": capabilityHandler,
    "batch.validate": batchValidationHandler,
    "batch.preview": batchPreviewHandler,
    "batch.summary": batchSummaryHandler,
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
    "batch.summary": batchSummaryHandler,
    "document.status.readback": (input) => statusReadback.read(input),
  });
};
