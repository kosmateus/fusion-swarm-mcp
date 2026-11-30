import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createCadObservationJournal } from "../src/cad/observed-journal";

test("rejects runtimes without POSIX ownership before creating the journal directory", () => {
  const directory = join(
    mkdtempSync(join(tmpdir(), "cad-observed-journal-platform-")),
    "journal"
  );
  const getuid = process.getuid;
  try {
    Object.defineProperty(process, "getuid", {
      configurable: true,
      value: undefined,
    });
    assert.throws(
      () => createCadObservationJournal(directory),
      /requires a POSIX runtime with private ownership support/
    );
    assert.equal(existsSync(directory), false);
  } finally {
    Object.defineProperty(process, "getuid", {
      configurable: true,
      value: getuid,
    });
    rmSync(directory, { recursive: true, force: true });
  }
});
