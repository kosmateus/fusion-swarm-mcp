import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import type { BrokerLifetimeStore } from "../src/lifecycle/broker-lifetime";

const syncDirectory = (directory: string): void => {
  const fd = fs.openSync(directory, "r");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
};

/** Test adapter matching the shared atomic-store contract used by lifecycle. */
export const lifecycleStore: BrokerLifetimeStore = Object.freeze({
  durable: (file: string, value: object, exclusive: true): void => {
    if (!exclusive)
      throw new Error("lifecycle locks must be exclusively created");
    const temporary = `${file}.${randomUUID()}.tmp`;
    const fd = fs.openSync(temporary, "wx", 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(value));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      fs.linkSync(temporary, file);
      syncDirectory(path.dirname(file));
    } finally {
      fs.unlinkSync(temporary);
    }
  },
  readJson: (file: string, maxBytes: number): unknown => {
    const fd = fs.openSync(
      file,
      fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK
    );
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile() || stat.size > maxBytes)
        throw Object.assign(new Error("invalid lock"), {
          code: "INVALID_LOCK",
        });
      const bytes = Buffer.alloc(stat.size + 1);
      const count = fs.readSync(fd, bytes, 0, bytes.length, null);
      if (count !== stat.size)
        throw Object.assign(new Error("changed lock"), {
          code: "INVALID_LOCK",
        });
      return JSON.parse(bytes.subarray(0, count).toString("utf8")) as unknown;
    } finally {
      fs.closeSync(fd);
    }
  },
  syncDirectory,
});
