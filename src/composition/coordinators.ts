import { constants as fsConstants } from "node:fs";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { executeCapabilityInspection } from "../catalog/inspect";
import type {
  BrokerPort,
  CoordinatorPort,
  JsonValue,
  OperationPort,
} from "../contracts";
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
import {
  createReferencesRefreshCoordinator,
  referenceRefreshHash,
  type ReferenceInput,
  type ReferenceJournal,
  type ReferenceJournalRecord,
  type ReferenceJournalWriter,
  type ReferencePlan,
  type ReferenceRefreshStore,
} from "../coordinators/references-refresh";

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

const fileErrorCode = (error: unknown): string | undefined =>
  error !== null && typeof error === "object" && "code" in error
    ? String(error.code)
    : undefined;

const referenceStore = (): ReferenceRefreshStore => {
  const resolvedRoot = (reportPath: string) => path.resolve(reportPath);
  const writeOnce = async (target: string, contents: string): Promise<void> => {
    const directory = path.dirname(target);
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = path.join(
      directory,
      `.references-refresh-${randomUUID()}`
    );
    const file = await fs.open(temporary, "wx", 0o600);
    let closed = false;
    try {
      await file.writeFile(contents, "utf8");
      await file.sync();
      await file.close();
      closed = true;
      await fs.link(temporary, target);
      const directoryHandle = await fs.open(directory, "r");
      try {
        await directoryHandle.sync();
      } finally {
        await directoryHandle.close();
      }
    } finally {
      if (!closed) await file.close().catch(() => {});
      await fs.unlink(temporary).catch(() => {});
    }
  };
  const identityFor = (
    input: ReferenceInput,
    requestHash: string,
    result: Record<string, unknown>,
    plan?: ReferencePlan
  ) => {
    const documents =
      plan?.documents ??
      (Array.isArray(result["documents"])
        ? (result["documents"] as ReferencePlan["documents"])
        : []);
    const root = documents.find((doc) => doc.fileId === input.root.fileId);
    return {
      runId: input.requestId,
      requestHash,
      commandId: `fmcad_references_${randomBytes(16).toString("hex")}`,
      backend: "unknown",
      sessionNonce: randomBytes(16).toString("hex"),
      documentIdentity: {
        expected: {
          projectId: input.root.projectId,
          fileId: input.root.fileId,
          version: input.root.version,
        },
        resolved: root
          ? {
              projectId: root.projectId,
              fileId: root.fileId,
              version: root.version,
              creationId: root.creationId ?? null,
            }
          : null,
      },
    };
  };
  const writeRecord = async (
    rootPath: string,
    requestId: string,
    identity: ReturnType<typeof identityFor>,
    sequence: number,
    value: Record<string, unknown>
  ): Promise<ReferenceJournalRecord> => {
    const directory = path.join(rootPath, "requests", requestId);
    const record = {
      version: 1,
      operation: "references.refresh",
      sequence,
      requestId,
      ...identity,
      at: new Date().toISOString(),
      ...JSON.parse(JSON.stringify(value)),
    } as ReferenceJournalRecord;
    await writeOnce(
      path.join(directory, `${String(sequence).padStart(8, "0")}.json`),
      JSON.stringify(record, null, 2) + "\n"
    );
    return record;
  };
  const loadJournal = async (
    reportPath: string,
    requestId: string
  ): Promise<ReferenceJournal> => {
    const directory = path.join(
      resolvedRoot(reportPath),
      "requests",
      requestId
    );
    let names: string[];
    try {
      names = (await fs.readdir(directory))
        .filter((name) => /^\d{8}\.json$/.test(name))
        .sort();
    } catch (error) {
      if (fileErrorCode(error) === "ENOENT") return { records: [] };
      throw error;
    }
    const journalRecords: ReferenceJournalRecord[] = [];
    for (let index = 0; index < names.length; index++) {
      const expected = `${String(index).padStart(8, "0")}.json`;
      if (names[index] !== expected)
        throw new Error(
          "Reference request journal has a sequence gap; inspect, do not replay"
        );
      const parsed = JSON.parse(
        await fs.readFile(path.join(directory, expected), "utf8")
      ) as ReferenceJournalRecord;
      if (
        parsed["version"] !== 1 ||
        parsed["operation"] !== "references.refresh" ||
        parsed["requestId"] !== requestId ||
        parsed["sequence"] !== index
      )
        throw new Error(
          "Reference request journal identity/sequence mismatch; outcome unknown"
        );
      const first = journalRecords[0];
      if (
        first &&
        (parsed["requestHash"] !== first["requestHash"] ||
          parsed["commandId"] !== first["commandId"] ||
          parsed["sessionNonce"] !== first["sessionNonce"] ||
          referenceRefreshHash(parsed["documentIdentity"]) !==
            referenceRefreshHash(first["documentIdentity"]))
      )
        throw new Error("Reference journal identity changed; outcome unknown");
      journalRecords.push(parsed);
    }
    let writerActive = false;
    try {
      await fs.lstat(path.join(directory, "run.lock"));
      writerActive = true;
    } catch (error) {
      if (fileErrorCode(error) !== "ENOENT") throw error;
    }
    const report = journalRecords.at(-1);
    return {
      records: journalRecords,
      ...(report === undefined ? {} : { report }),
      ...(writerActive ? { writerActive } : {}),
    };
  };
  const acquire = async (
    input: ReferenceInput,
    requestHash: string,
    result: Record<string, unknown>,
    plan?: ReferencePlan
  ): Promise<ReferenceJournalWriter | null> => {
    const rootPath = resolvedRoot(input.reportPath);
    const directory = path.join(rootPath, "requests", input.requestId);
    const lockPath = path.join(directory, "run.lock");
    const prior = await loadJournal(rootPath, input.requestId);
    if (prior.report) return null;
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    let lock: Awaited<ReturnType<typeof fs.open>>;
    try {
      lock = await fs.open(lockPath, "wx", 0o600);
    } catch (error) {
      if (fileErrorCode(error) === "EEXIST") return null;
      throw error;
    }
    const identity = identityFor(input, requestHash, result, plan);
    let sequence = 0;
    return {
      append: async (value) => {
        await writeRecord(
          rootPath,
          input.requestId,
          identity,
          sequence++,
          value
        );
      },
      release: async () => {
        await lock.close();
        await fs.unlink(lockPath).catch(() => {});
      },
    };
  };
  return {
    journal: (input) => loadJournal(input.reportPath, input.requestId),
    readPlan: async (input) => {
      if (!input.planId) throw new Error("A planId is required to read a plan");
      const plan = JSON.parse(
        await fs.readFile(
          path.join(
            resolvedRoot(input.reportPath),
            "plans",
            `${input.planId}.json`
          ),
          "utf8"
        )
      ) as ReferencePlan & { planId: string };
      const { planId, ...content } = plan;
      if (
        planId !== input.planId ||
        referenceRefreshHash(content) !== input.planId
      )
        throw new Error("Immutable reference plan checksum mismatch");
      return content;
    },
    publishPlan: async (_input, plan) => {
      const planId = referenceRefreshHash(plan);
      const directory = path.join(resolvedRoot(_input.reportPath), "plans");
      const target = path.join(directory, `${planId}.json`);
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      try {
        await writeOnce(
          target,
          JSON.stringify({ ...plan, planId }, null, 2) + "\n"
        );
      } catch (error) {
        if (fileErrorCode(error) !== "EEXIST") throw error;
        const existing = JSON.parse(
          await fs.readFile(target, "utf8")
        ) as Record<string, unknown>;
        const { planId: storedPlanId, ...content } = existing;
        if (storedPlanId !== planId || referenceRefreshHash(content) !== planId)
          throw new Error(
            "Immutable planId collision or corrupted existing plan",
            { cause: error }
          );
      }
      return planId;
    },
    acquireRead: async (input, requestHash, result) => {
      const writer = await acquire(input, requestHash, result);
      if (!writer)
        throw new Error(
          "request journal writer exists; inspect before retrying"
        );
      return writer;
    },
    acquireApply: async (input, plan, requestHash) =>
      acquire(input, requestHash, {}, plan),
  };
};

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
    "references.refresh": createReferencesRefreshCoordinator({
      store: referenceStore(),
      hash: referenceRefreshHash,
    }),
  });

export const createCoordinatorPort = (options: {
  readonly broker: BrokerPort;
  readonly clientId: string;
  readonly sourceRoot: string;
  readonly operations?: OperationPort;
}): CoordinatorPort => {
  const statusReadback = createDocumentStatusReadbackPort({
    broker: options.broker,
    clientId: options.clientId,
    sourceRoot: options.sourceRoot,
  });
  const referencesRefresh = createReferencesRefreshCoordinator({
    store: referenceStore(),
    hash: referenceRefreshHash,
    ...(options.operations === undefined
      ? {}
      : { operations: options.operations }),
    clientId: options.clientId,
    getOperation: (clientId, requestId) =>
      options.broker.get(clientId, requestId),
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
    "references.refresh": referencesRefresh,
  });
};
