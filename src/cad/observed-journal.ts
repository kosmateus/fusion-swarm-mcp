import * as fs from "node:fs";
import * as path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { JsonValue } from "../contracts";
import type { CadObservationJournal } from "./observed-advance";

const MAX_RECORD_BYTES = 16 * 1024 * 1024;

/** An immutable, host-private journal. No stale-lock recovery or replay exists. */
export const createCadObservationJournal = (
  directory: string
): CadObservationJournal => {
  if (typeof process.getuid !== "function")
    throw new Error(
      "CAD observation journal requires a POSIX runtime with private ownership support."
    );
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const checkDirectory = (): void => {
    const stat = fs.lstatSync(directory);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      stat.uid !== process.getuid?.() ||
      (stat.mode & 0o077) !== 0
    )
      throw new Error(
        "CAD observation journal must be a private owned directory."
      );
  };
  checkDirectory();
  const filename = (key: string): string =>
    path.join(
      directory,
      `${createHash("sha256").update(key).digest("hex")}.json`
    );
  const syncDirectory = (): void => {
    const fd = fs.openSync(directory, fs.constants.O_RDONLY);
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  };
  return {
    read: async (key) => {
      checkDirectory();
      let fd: number;
      try {
        fd = fs.openSync(
          filename(key),
          fs.constants.O_RDONLY |
            fs.constants.O_NOFOLLOW |
            fs.constants.O_NONBLOCK
        );
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT")
          return undefined;
        throw error;
      }
      try {
        const stat = fs.fstatSync(fd);
        if (
          !stat.isFile() ||
          stat.uid !== process.getuid?.() ||
          (stat.mode & 0o077) !== 0 ||
          stat.size > MAX_RECORD_BYTES
        )
          throw new Error("Invalid CAD observation record.");
        const record = JSON.parse(fs.readFileSync(fd, "utf8")) as {
          key: string;
          value: JsonValue;
        };
        if (record.key !== key || !Object.hasOwn(record, "value"))
          throw new Error("CAD observation record key mismatch.");
        return record.value;
      } finally {
        fs.closeSync(fd);
      }
    },
    create: async (key, value) => {
      checkDirectory();
      const bytes = JSON.stringify({ key, value });
      if (Buffer.byteLength(bytes) > MAX_RECORD_BYTES)
        throw new Error("CAD observation record exceeds its byte limit.");
      const temporary = path.join(directory, `${randomUUID()}.tmp`);
      const fd = fs.openSync(temporary, "wx", 0o600);
      try {
        fs.writeFileSync(fd, bytes);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      try {
        try {
          fs.linkSync(temporary, filename(key));
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
          throw error;
        }
        // A successful return means both the bytes and their name are durable.
        syncDirectory();
        return true;
      } finally {
        fs.unlinkSync(temporary);
      }
    },
  };
};
