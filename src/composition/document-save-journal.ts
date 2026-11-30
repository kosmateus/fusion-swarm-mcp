import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type {
  DocumentSaveOnceRequest,
  SaveBinding,
  SaveEvidence,
  SaveJournal,
  SaveRecord,
  SaveStatus,
} from "../coordinators/document-save-once";

const MAX_RECORD_BYTES = 16 * 1024 * 1024;
const statuses = new Set<SaveStatus>([
  "submit_uncertain",
  "accepted",
  "pending",
  "complete",
  "failed",
  "blocked",
  "unknown",
  "noop",
]);

interface OperationRecord extends SaveRecord {
  readonly operation: "document.save.once";
  readonly state: SaveStatus;
  readonly sequence: number;
  readonly binding: SaveBinding;
  readonly at: string;
}

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const errorCode = (error: unknown): string | undefined =>
  error !== null && typeof error === "object" && "code" in error
    ? String(error.code)
    : undefined;

const canonical = (value: unknown, stack = new Set<object>()): string => {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean")
    return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value))
    return JSON.stringify(value);
  if (typeof value !== "object" || stack.has(value))
    throw new Error("Expected acyclic JSON data");
  if (
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== null
  )
    throw new Error("Expected plain JSON objects");
  stack.add(value);
  const result = Array.isArray(value)
    ? "[" + value.map((item) => canonical(item, stack)).join(",") + "]"
    : "{" +
      Object.keys(value)
        .sort()
        .map(
          (key) =>
            JSON.stringify(key) +
            ":" +
            canonical((value as Record<string, unknown>)[key], stack)
        )
        .join(",") +
      "}";
  stack.delete(value);
  return result;
};

const hash = (value: unknown): string =>
  createHash("sha256").update(canonical(value)).digest("hex");

const directoryFor = (
  request: DocumentSaveOnceRequest,
  binding: SaveBinding
): string => {
  const identityHash = createHash("sha256")
    .update(JSON.stringify([binding.requestId, binding.operationId]), "utf8")
    .digest("hex");
  return path.resolve(request.reportPath, "document-save", identityHash);
};

const ensureDirectory = async (directory: string): Promise<void> => {
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw new Error("document save receipt path must contain real directories");
  if ((await fs.realpath(directory)) !== directory)
    throw new Error("document save receipt path must not traverse symlinks");
};

const createDirectories = async (directory: string): Promise<void> => {
  const reportDirectory = path.resolve(path.dirname(path.dirname(directory)));
  const saveDirectory = path.dirname(directory);
  await fs.mkdir(reportDirectory, { recursive: true, mode: 0o700 });
  await ensureDirectory(reportDirectory);
  await fs.mkdir(saveDirectory, { recursive: true, mode: 0o700 });
  await ensureDirectory(saveDirectory);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await ensureDirectory(directory);
};

const directoryExists = async (directory: string): Promise<boolean> => {
  try {
    await ensureDirectory(directory);
    return true;
  } catch (error) {
    if (errorCode(error) === "ENOENT") return false;
    throw error;
  }
};

const readRecord = async (filename: string): Promise<unknown> => {
  const handle = await fs.open(
    filename,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK
  );
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size > MAX_RECORD_BYTES)
      throw new Error("document save receipt record is not a bounded file");
    const text = await handle.readFile({ encoding: "utf8" });
    const after = await handle.stat();
    if (
      Buffer.byteLength(text, "utf8") !== before.size ||
      before.size !== after.size ||
      before.mtimeMs !== after.mtimeMs
    )
      throw new Error("document save receipt changed while reading");
    return JSON.parse(text) as unknown;
  } finally {
    await handle.close();
  }
};

const parseBinding = (value: unknown): SaveBinding => {
  if (
    !object(value) ||
    Object.keys(value).some(
      (key) =>
        ![
          "operation",
          "requestId",
          "operationId",
          "requestHash",
          "target",
        ].includes(key)
    )
  )
    throw new Error("Operation journal identity mismatch; no replay");
  const target = value["target"];
  if (
    !object(target) ||
    Object.keys(target).some(
      (key) => !["creationId", "fileId", "projectId", "version"].includes(key)
    ) ||
    typeof target["creationId"] !== "string" ||
    typeof target["fileId"] !== "string" ||
    typeof target["projectId"] !== "string" ||
    !Number.isSafeInteger(target["version"]) ||
    Number(target["version"]) <= 0 ||
    value["operation"] !== "document.save.once" ||
    typeof value["requestId"] !== "string" ||
    typeof value["operationId"] !== "string" ||
    typeof value["requestHash"] !== "string" ||
    !/^[a-f0-9]{64}$/.test(value["requestHash"])
  )
    throw new Error("Operation journal identity mismatch; no replay");
  const binding = value as unknown as SaveBinding;
  if (
    binding.requestHash !==
    hash({
      requestId: binding.requestId,
      operationId: binding.operationId,
      target: binding.target,
    })
  )
    throw new Error("Operation journal identity mismatch; no replay");
  return binding;
};

const sameBinding = (left: SaveBinding, right: SaveBinding): boolean =>
  left.operation === right.operation &&
  left.requestId === right.requestId &&
  left.operationId === right.operationId &&
  left.requestHash === right.requestHash &&
  left.target.creationId === right.target.creationId &&
  left.target.fileId === right.target.fileId &&
  left.target.projectId === right.target.projectId &&
  left.target.version === right.target.version;

const parseRecord = (value: unknown, sequence: number): OperationRecord => {
  if (
    !object(value) ||
    value["sequence"] !== sequence ||
    value["operation"] !== "document.save.once" ||
    typeof value["state"] !== "string" ||
    !statuses.has(value["state"] as SaveStatus) ||
    typeof value["at"] !== "string" ||
    !object(value["result"]) ||
    typeof value["result"]["status"] !== "string" ||
    !statuses.has(value["result"]["status"] as SaveStatus)
  )
    throw new Error(
      "document save receipt state is corrupt or belongs to another operation"
    );
  return {
    ...(value as unknown as OperationRecord),
    binding: parseBinding(value["binding"]),
  };
};

const readJournal = async (
  directory: string,
  expected: SaveBinding
): Promise<{ records: OperationRecord[]; binding: SaveBinding }> => {
  if (!(await directoryExists(directory)))
    return { records: [], binding: expected };
  const names = (await fs.readdir(directory))
    .filter((name) => /^\d{8}\.json$/.test(name))
    .sort();
  const records: OperationRecord[] = [];
  for (const [sequence, name] of names.entries()) {
    if (name !== String(sequence).padStart(8, "0") + ".json")
      throw new Error("Operation journal sequence gap; outcome unknown");
    records.push(
      parseRecord(await readRecord(path.join(directory, name)), sequence)
    );
  }
  if (records.length === 0) return { records: [], binding: expected };
  const binding = records[0]!.binding;
  if (
    !sameBinding(binding, expected) ||
    records.some((record) => !sameBinding(record.binding, binding))
  )
    throw new Error("Operation journal identity mismatch; no replay");
  return { records, binding };
};

const publishRecord = async (
  directory: string,
  sequence: number,
  value: {
    readonly operation: "document.save.once";
    readonly state: SaveStatus;
    readonly result: SaveEvidence;
  },
  binding: SaveBinding
): Promise<OperationRecord> => {
  const filename = path.join(
    directory,
    String(sequence).padStart(8, "0") + ".json"
  );
  const temporary = path.join(directory, `.save-once-${randomUUID()}.tmp`);
  const handle = await fs.open(temporary, "wx", 0o600);
  const record: OperationRecord = {
    ...value,
    sequence,
    binding,
    at: new Date().toISOString(),
  };
  try {
    await handle.writeFile(JSON.stringify(record) + "\n", "utf8");
    await handle.sync();
    await handle.close();
    await fs.link(temporary, filename);
    const directoryHandle = await fs.open(directory, "r");
    try {
      await directoryHandle.sync();
    } finally {
      await directoryHandle.close();
    }
  } finally {
    await handle.close().catch(() => {});
    await fs.unlink(temporary).catch((error: unknown) => {
      if (errorCode(error) !== "ENOENT") throw error;
    });
  }
  return record;
};

const removeOwnedLock = async (
  filename: string,
  handle: Awaited<ReturnType<typeof fs.open>>
): Promise<void> => {
  const owned = await handle.stat();
  await handle.close();
  try {
    const current = await fs.lstat(filename);
    if (current.dev === owned.dev && current.ino === owned.ino)
      await fs.unlink(filename);
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
  }
};

export const openDocumentSaveOnceJournal = async (
  request: DocumentSaveOnceRequest,
  binding: SaveBinding,
  create: true
): Promise<SaveJournal> => {
  if (create !== true)
    throw new Error("document.save.once must create its durable receipt");
  const directory = directoryFor(request, binding);
  await createDirectories(directory);
  const submitLock = path.join(directory, "submit.lock");
  return {
    load: async () => {
      const loaded = await readJournal(directory, binding);
      return loaded;
    },
    submissionExists: async () => {
      try {
        await fs.lstat(submitLock);
        return true;
      } catch (error) {
        if (errorCode(error) === "ENOENT") return false;
        throw error;
      }
    },
    acquireSubmission: async () => {
      let handle: Awaited<ReturnType<typeof fs.open>>;
      try {
        handle = await fs.open(
          submitLock,
          fs.constants.O_WRONLY |
            fs.constants.O_CREAT |
            fs.constants.O_EXCL |
            fs.constants.O_NOFOLLOW,
          0o600
        );
      } catch (error) {
        if (errorCode(error) === "EEXIST") return null;
        throw error;
      }
      try {
        await handle.sync();
        const directoryHandle = await fs.open(directory, "r");
        try {
          await directoryHandle.sync();
        } finally {
          await directoryHandle.close();
        }
      } catch (error) {
        await handle.close().catch(() => {});
        throw error;
      }
      return () => removeOwnedLock(submitLock, handle);
    },
    append: async (recordBinding, records, evidence) => {
      if (!(await directoryExists(directory)))
        throw new Error("original document save receipt directory disappeared");
      if (!sameBinding(recordBinding, binding))
        throw new Error("Operation journal identity mismatch; no replay");
      const journalLock = path.join(directory, "journal.lock");
      let lock: Awaited<ReturnType<typeof fs.open>>;
      try {
        lock = await fs.open(
          journalLock,
          fs.constants.O_WRONLY |
            fs.constants.O_CREAT |
            fs.constants.O_EXCL |
            fs.constants.O_NOFOLLOW,
          0o600
        );
      } catch (error) {
        if (errorCode(error) === "EEXIST")
          throw new Error(
            "document save receipt writer is active; observe the original request",
            { cause: error }
          );
        throw error;
      }
      try {
        const current = await readJournal(directory, recordBinding);
        if (
          !sameBinding(current.binding, recordBinding) ||
          JSON.stringify(current.records) !== JSON.stringify(records)
        )
          throw new Error(
            "document save receipt changed concurrently; do not resubmit"
          );
        const record = await publishRecord(
          directory,
          records.length,
          {
            operation: "document.save.once",
            state: evidence.status,
            result: evidence,
          },
          recordBinding
        );
        records.push(record);
      } finally {
        await removeOwnedLock(journalLock, lock);
      }
    },
  };
};
