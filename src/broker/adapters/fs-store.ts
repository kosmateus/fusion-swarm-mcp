import * as fs from "node:fs";
import * as path from "node:path";
import { durableBytes, failure, readBytes, syncDirectory } from "./records";
import type { BrokerEvidenceStore, SnapshotStorePort } from "../persistence";

const MAX_SNAPSHOT_BYTES = 128 * 1024 * 1024;
const MAX_RECORD_BYTES = 16 * 1024 * 1024;

function mkdirOwned(directory: string): void {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(directory);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    (process.getuid && stat.uid !== process.getuid())
  )
    failure("UNSAFE_DIRECTORY", "Broker store requires owned directories");
  fs.chmodSync(directory, 0o700);
}

export function createBrokerEvidenceStore(directory: string): BrokerEvidenceStore {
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
      failure("UNSAFE_DIRECTORY", "Broker evidence requires owned job directories");
    return dir;
  };
  const create = (file: string, value: object) =>
    durableBytes(file, JSON.stringify(value), true);
  const optional = <T>(file: string): T | null => {
    try {
      return JSON.parse(
        readBytes(file, MAX_RECORD_BYTES, file).toString("utf8"),
      ) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  };

  return Object.freeze({
    createRequest(jobId: string, value: object) {
      create(path.join(jobDir(jobId, true), "request.json"), value);
    },
    readRequest<T>(jobId: string): T {
      const value = optional<T>(path.join(jobDir(jobId), "request.json"));
      if (value === null) failure("CORRUPT_STATE", "Accepted request evidence is missing");
      return value;
    },
    createDispatch(jobId: string, sequence: number, value: object) {
      create(
        path.join(jobDir(jobId, true), `dispatch-${sequence}.json`),
        value,
      );
    },
    hasDispatch(jobId: string, sequence: number) {
      return (
        optional(path.join(jobDir(jobId), `dispatch-${sequence}.json`)) !== null
      );
    },
    createResponse(jobId: string, sequence: number, value: object) {
      if (!Number.isSafeInteger(sequence) || sequence < 0)
        failure("INVALID_ID", "Invalid response evidence sequence");
      create(
        path.join(jobDir(jobId, true), `response-${sequence}.json`),
        value,
      );
    },
    readResponse<T>(jobId: string, sequence: number): T | null {
      return optional(
        path.join(jobDir(jobId), `response-${sequence}.json`),
      );
    },
    createEvent(jobId: string, sequence: number, value: object) {
      create(
        path.join(jobDir(jobId, true), `event-${sequence}.json`),
        value,
      );
    },
    createReconciliation(jobId: string, sequence: number, value: object) {
      create(
        path.join(jobDir(jobId, true), `reconciliation-${sequence}.json`),
        value,
      );
    },
  });
}

/** Atomically replaces snapshots and refuses restart after ambiguous commits. */
export function createSnapshotStore(directory: string): SnapshotStorePort {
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
    restore() {
      if (hasPending())
        failure(
          "STORAGE_UNAVAILABLE",
          "Snapshot durability is uncertain; reconcile the pending journal",
        );
      try {
        return readBytes(file, MAX_SNAPSHOT_BYTES, file).toString("utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        failure(
          "CORRUPT_STATE",
          `Cannot restore broker snapshot: ${(error as Error).message}`,
        );
      }
    },
    commit(serialized: string) {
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
          true,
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
              true,
            );
        } catch {
          // Preserve the original durability failure.
        }
        failure(
          "STORAGE_UNAVAILABLE",
          `Snapshot durability is uncertain: ${(error as Error).message}`,
        );
      }
    },
  });
}
