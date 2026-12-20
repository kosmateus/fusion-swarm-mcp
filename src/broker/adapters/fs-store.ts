import * as fs from "node:fs";
import * as path from "node:path";
import { durableBytes, failure, readBytes, syncDirectory } from "./records";
import type {
  ApplicationOperationRequestEvidence,
  BrokerEvidenceStore,
  DispatchEvidence,
  EventEvidence,
  ReconciliationEvidence,
  RequestEvidence,
  ResponseEvidence,
  SnapshotStorePort,
} from "../persistence";

const MAX_SNAPSHOT_BYTES = 128 * 1024 * 1024;
const MAX_RECORD_BYTES = 16 * 1024 * 1024;

const mkdirOwned = (directory: string): void => {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(directory);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    (process.getuid && stat.uid !== process.getuid())
  )
    failure("UNSAFE_DIRECTORY", "Broker store requires owned directories");
  fs.chmodSync(directory, 0o700);
};

export const createBrokerEvidenceStore = (
  directory: string
): BrokerEvidenceStore => {
  const jobs = path.join(fs.realpathSync(directory), "jobs");
  mkdirOwned(jobs);
  const segment = (value: string) => {
    if (!/^[a-zA-Z0-9_-]+$/.test(value))
      failure("INVALID_ID", "Invalid broker evidence identity");
    return value;
  };
  const jobDir = (jobId: string, create = false) => {
    const dir = path.join(jobs, segment(jobId));
    if (create) mkdirOwned(dir);
    const stat = fs.lstatSync(dir);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      (process.getuid && stat.uid !== process.getuid())
    )
      failure(
        "UNSAFE_DIRECTORY",
        "Broker evidence requires owned job directories"
      );
    return dir;
  };
  const create = (file: string, value: object) =>
    durableBytes(file, JSON.stringify(value), true);
  const validAttemptId = (value: unknown) =>
    typeof value === "string" &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
  const optional = <T>(file: string): T | null => {
    try {
      return JSON.parse(
        readBytes(file, MAX_RECORD_BYTES, file).toString("utf8")
      ) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  };

  return Object.freeze({
    createRequest: (jobId: string, value: RequestEvidence) => {
      create(path.join(jobDir(jobId, true), "request.json"), value);
    },
    readRequest: <T>(jobId: string): T => {
      const value = optional<T>(path.join(jobDir(jobId), "request.json"));
      if (value === null)
        return failure("CORRUPT_STATE", "Accepted request evidence is missing");
      return value;
    },
    createApplicationOperationRequest: (
      evidenceId: string,
      value: ApplicationOperationRequestEvidence
    ) => {
      create(
        path.join(jobDir(evidenceId, true), "application-request.json"),
        value
      );
    },
    readApplicationOperationRequest: <T>(evidenceId: string): T | null => {
      try {
        return optional(
          path.join(jobDir(evidenceId), "application-request.json")
        );
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    createDispatch: (
      jobId: string,
      sequence: number,
      value: DispatchEvidence
    ) => {
      if (
        !Number.isSafeInteger(sequence) ||
        sequence < 1 ||
        value.attempt !== sequence ||
        !validAttemptId(value.attemptId)
      )
        failure(
          "INVALID_ID",
          "Dispatch evidence has an invalid attempt identity"
        );
      create(
        path.join(jobDir(jobId, true), `dispatch-${sequence}.json`),
        value
      );
    },
    hasDispatch: (jobId: string, sequence: number) => {
      const file = path.join(jobDir(jobId), `dispatch-${sequence}.json`);
      try {
        fs.lstatSync(file);
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
        throw error;
      }
    },
    createResponse: (
      jobId: string,
      sequence: number,
      value: ResponseEvidence
    ) => {
      const outcomeKind =
        value.outcome && typeof value.outcome === "object"
          ? (value.outcome as { readonly kind?: unknown }).kind
          : undefined;
      const preDispatchOutcome =
        outcomeKind === "cancelled" || outcomeKind === "not-started";
      if (
        !Number.isSafeInteger(sequence) ||
        sequence < 0 ||
        value.attempt !== sequence ||
        (sequence === 0
          ? value.attemptId !== null
          : value.attemptId === null
            ? !preDispatchOutcome
            : !validAttemptId(value.attemptId))
      )
        failure("INVALID_ID", "Invalid response evidence sequence");
      create(
        path.join(jobDir(jobId, true), `response-${sequence}.json`),
        value
      );
    },
    readResponse: <T>(jobId: string, sequence: number): T | null =>
      optional(path.join(jobDir(jobId), `response-${sequence}.json`)),
    createEvent: (jobId: string, sequence: number, value: EventEvidence) => {
      if (
        !Number.isSafeInteger(sequence) ||
        sequence < 1 ||
        (value.attemptId !== null && !validAttemptId(value.attemptId))
      )
        failure("INVALID_ID", "Event evidence has an invalid attempt identity");
      create(path.join(jobDir(jobId, true), `event-${sequence}.json`), value);
    },
    createReconciliation: (
      jobId: string,
      sequence: number,
      value: ReconciliationEvidence
    ) => {
      if (
        !Number.isSafeInteger(sequence) ||
        sequence < 1 ||
        value.sequence !== sequence ||
        value.attempt !== value.result.attempt ||
        value.attemptId !== value.result.attemptId ||
        !validAttemptId(value.attemptId)
      )
        failure("INVALID_ID", "Invalid reconciliation evidence sequence");
      create(
        path.join(jobDir(jobId, true), `reconciliation-${sequence}.json`),
        value
      );
    },
    listReconciliations: (jobId: string) => {
      const dir = jobDir(jobId);
      const sequences = fs
        .readdirSync(dir)
        .filter((name) => name.startsWith("reconciliation-"))
        .map((name) => {
          const match = /^reconciliation-(\d+)\.json$/.exec(name);
          const sequence = match ? Number(match[1]) : NaN;
          if (!Number.isSafeInteger(sequence) || sequence < 1)
            failure(
              "CORRUPT_STATE",
              "Invalid reconciliation evidence filename"
            );
          return { sequence, file: path.join(dir, name) };
        })
        .sort((left, right) => left.sequence - right.sequence);
      if (
        new Set(sequences.map(({ sequence }) => sequence)).size !==
        sequences.length
      )
        failure("CORRUPT_STATE", "Duplicate reconciliation evidence sequence");
      return sequences.map(({ sequence, file }) => {
        const value = optional<ReconciliationEvidence>(file);
        if (value === null)
          return failure("CORRUPT_STATE", "Reconciliation evidence is missing");
        return { sequence, value };
      });
    },
  });
};

/** Atomically replaces snapshots and refuses restart after ambiguous commits. */
export const createSnapshotStore = (directory: string): SnapshotStorePort => {
  directory = path.resolve(directory);
  const created = fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (fs.lstatSync(directory).isSymbolicLink())
    failure("CORRUPT_STATE", "Queue directory must not be a symlink");
  fs.chmodSync(directory, 0o700);
  if (created) {
    for (let current = directory; ; current = path.dirname(current)) {
      syncDirectory(path.dirname(current));
      if (current === created || current === path.dirname(current)) break;
    }
  }
  const file = path.join(directory, "queue-state.json");
  const pending = path.join(directory, "queue-state.pending.json");
  const hasPending = () => {
    try {
      fs.lstatSync(pending);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  };
  let fault = false;
  return Object.freeze({
    restore: () => {
      if (hasPending())
        return failure(
          "STORAGE_UNAVAILABLE",
          "Snapshot durability is uncertain; reconcile the pending journal"
        );
      try {
        return readBytes(file, MAX_SNAPSHOT_BYTES, file).toString("utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        return failure(
          "CORRUPT_STATE",
          `Cannot restore broker snapshot: ${(error as Error).message}`
        );
      }
    },
    commit: (serialized: string) => {
      if (fault || hasPending())
        failure("STORAGE_UNAVAILABLE", "Snapshot store requires recovery");
      if (Buffer.byteLength(serialized, "utf8") > MAX_SNAPSHOT_BYTES)
        failure("SNAPSHOT_TOO_LARGE", "Broker snapshot exceeds size limit");
      try {
        durableBytes(
          pending,
          JSON.stringify({
            version: 1,
            snapshot: "queue-state.json",
            recoveryRequired: true,
          }),
          true
        );
        durableBytes(file, serialized);
        fs.unlinkSync(pending);
        syncDirectory(directory);
      } catch (error) {
        fault = true;
        try {
          if (!hasPending())
            durableBytes(
              pending,
              JSON.stringify({
                version: 1,
                snapshot: "queue-state.json",
                recoveryRequired: true,
              }),
              true
            );
        } catch {
          // Preserve the original durability failure.
        }
        failure(
          "STORAGE_UNAVAILABLE",
          `Snapshot durability is uncertain: ${(error as Error).message}`
        );
      }
    },
  });
};
