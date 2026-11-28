import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";

export const MAX_JSON_RECORD_BYTES = 16 * 1024 * 1024;

export const failure = (code: string, message: string): never => {
  throw Object.assign(new Error(message), { code });
};

export const syncDirectory = (directory: string): void => {
  const fd = fs.openSync(directory, "r");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
};

/** Atomic replacement, or exclusive immutable creation when requested. */
export const durableBytes = (
  file: string,
  bytes: string | Uint8Array,
  exclusive = false
): void => {
  const temporary = `${file}.${randomUUID()}.tmp`;
  let created = false;
  let operationFailed = false;
  let operationError: unknown;
  try {
    const fd = fs.openSync(temporary, "wx", 0o600);
    created = true;
    try {
      fs.writeFileSync(fd, bytes);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (exclusive) fs.linkSync(temporary, file);
    else fs.renameSync(temporary, file);
    syncDirectory(path.dirname(file));
  } catch (error) {
    operationFailed = true;
    operationError = error;
  }

  let cleanupFailed = false;
  let cleanupError: unknown;
  if (created) {
    try {
      fs.unlinkSync(temporary);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        cleanupFailed = true;
        cleanupError = error;
      }
    }
  }

  if (cleanupFailed) {
    if (!operationError) throw cleanupError;
    const primary = operationError as Error & { cleanupErrors?: unknown[] };
    (primary.cleanupErrors ??= []).push(cleanupError);
  }
  if (operationFailed) throw operationError;
};

export const durable = (
  file: string,
  value: unknown,
  exclusive = false
): void => {
  durableBytes(file, JSON.stringify(value), exclusive);
};

export const readBytes = (
  file: string,
  maxBytes: number,
  expectedPath = file
): Buffer => {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
    failure("INVALID_LIMIT", "Read limit must be a positive safe integer");
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK
  );
  try {
    if (process.platform === "linux") {
      let openedPath: string;
      try {
        openedPath = fs.realpathSync(`/proc/self/fd/${fd}`);
      } catch (cause) {
        throw Object.assign(
          new Error("Cannot verify opened broker record path", { cause }),
          { code: "STORAGE_UNAVAILABLE" }
        );
      }
      if (openedPath !== expectedPath)
        failure(
          "INVALID_ARTIFACT",
          "Broker record escaped its verified directory"
        );
    }
    const stat = fs.fstatSync(fd);
    if (!stat.isFile())
      failure("CORRUPT_STATE", "Broker record must be a regular file");
    if (stat.size > maxBytes)
      failure("CORRUPT_STATE", "Broker record exceeds the supported size");
    const bytes = Buffer.alloc(Math.min(stat.size + 1, maxBytes + 1));
    let length = 0;
    while (length < bytes.length) {
      const count = fs.readSync(fd, bytes, length, bytes.length - length, null);
      if (!count) break;
      length += count;
    }
    if (length > maxBytes || length !== stat.size)
      failure("CORRUPT_STATE", "Broker record changed while reading");
    return bytes.subarray(0, length);
  } finally {
    fs.closeSync(fd);
  }
};

export const readJson = (
  file: string,
  maxBytes = MAX_JSON_RECORD_BYTES,
  expectedPath = file
): unknown => {
  return JSON.parse(
    readBytes(file, maxBytes, expectedPath).toString("utf8")
  ) as unknown;
};
