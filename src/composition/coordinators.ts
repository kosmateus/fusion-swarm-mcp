import { constants as fsConstants } from "node:fs";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { executeCapabilityInspection } from "../catalog/inspect";
import type { BrokerPort, CoordinatorPort, JsonValue } from "../contracts";
import {
  executeBatchSummary,
  type BatchSummaryFilePort,
} from "../coordinators/batch-summary";
import { createCoordinatorDispatcher } from "../coordinators/dispatcher";
import { executeReferenceCalibration } from "../coordinators/reference-calibrate";
import { runReferencePipeline } from "../coordinators/reference-worker";
import {
  executeBatchPreview,
  executeBatchValidation,
} from "../coordinators/batch-validation";
import { createDrawingCheckCoordinator } from "../coordinators/drawing-check";
import { createDrawingExporter } from "../coordinators/drawing-export";
import { executeDefinitionExpand } from "../coordinators/definition-expand";
import { executeDefinitionInspection } from "../coordinators/definition-inspect";
import { executeBrepBaselineInspection } from "../coordinators/brep-baseline-inspect";
import { executeDrawingPackage } from "../coordinators/drawing-package";
import { createDrawingArtifactsPort } from "../persistence/drawing-artifacts";
import { createDocumentStatusReadbackPort } from "./document-status-readback";
import { createBrepBaselineInspectionPort } from "./brep-baseline-inspection";
import { createReferenceCompareHandler } from "./reference-compare";
import { executeReferenceLayout } from "../coordinators/reference-layout";
import { createReferenceWorker } from "./reference-worker";

const batchSummaryFiles: BatchSummaryFilePort = {
  resolve: (reportPath) => path.resolve(reportPath),
  readdir: (reportPath) => fs.readdir(reportPath),
  readFile: async (reportPath, name) => {
    const file = await fs.open(
      path.join(reportPath, name),
      fsConstants.O_RDONLY | fsConstants.O_NONBLOCK
    );
    try {
      if (!(await file.stat()).isFile())
        throw new Error("Batch report entry must be a regular file");
      return await file.readFile("utf8");
    } finally {
      await file.close();
    }
  },
};

const batchSummaryDigest = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const drawingExporter = createDrawingExporter(createDrawingArtifactsPort());

const drawingArtifacts = createDrawingArtifactsPort();
const referenceWorker = createReferenceWorker();
const referenceCalibrationHandler = (input: JsonValue) =>
  executeReferenceCalibration(input, (data) =>
    runReferencePipeline("reference.calibrate", data, referenceWorker)
  );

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

const drawingPackageHandler = (input: unknown) => {
  try {
    return executeDrawingPackage(input, drawingArtifacts);
  } catch (error) {
    throw new TypeError(
      error instanceof Error ? error.message : "Invalid drawing package",
      { cause: error }
    );
  }
};

const drawingCheckCoordinator = createDrawingCheckCoordinator(
  createDrawingArtifactsPort()
);
const drawingCheckHandler = (input: unknown) => {
  try {
    return drawingCheckCoordinator(input);
  } catch (error) {
    throw new TypeError(
      error instanceof Error
        ? error.message
        : "Invalid drawing check invocation",
      { cause: error }
    );
  }
};

const drawingExportHandler = (
  input: Parameters<typeof drawingExporter.execute>[0]
) => {
  try {
    return drawingExporter.execute(input);
  } catch (error) {
    throw new TypeError(
      error instanceof Error
        ? error.message
        : "Invalid drawing export invocation",
      { cause: error }
    );
  }
};

const referenceCompareHandler = () =>
  createReferenceCompareHandler(createReferenceWorker());

export const createLocalCoordinatorPort = (): CoordinatorPort =>
  createCoordinatorDispatcher({
    "capabilities.inspect": capabilityHandler,
    "batch.validate": batchValidationHandler,
    "batch.preview": batchPreviewHandler,
    "batch.summary": batchSummaryHandler,
    "definition.expand": executeDefinitionExpand,
    "definition.inspect": definitionInspectionHandler,
    "measure.baseline.inspect": brepBaselineInspectionHandler,
    "drawing.package": drawingPackageHandler,
    "drawing.check": drawingCheckHandler,
    "drawing.export": drawingExportHandler,
    "reference.compare": referenceCompareHandler(),
    "reference.layout": (input) =>
      executeReferenceLayout(input, createReferenceWorker()),
    "reference.calibrate": referenceCalibrationHandler,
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
    "definition.expand": executeDefinitionExpand,
    "definition.inspect": definitionInspectionHandler,
    "measure.baseline.inspect": brepBaselineInspectionHandler,
    "drawing.package": drawingPackageHandler,
    "drawing.check": drawingCheckHandler,
    "drawing.export": drawingExportHandler,
    "reference.compare": referenceCompareHandler(),
    "reference.layout": (input) =>
      executeReferenceLayout(input, createReferenceWorker()),
    "reference.calibrate": referenceCalibrationHandler,
    "document.status.readback": (input) => statusReadback.read(input),
  });
};
