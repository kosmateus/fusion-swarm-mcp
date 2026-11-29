import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { after } from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadReadOnlyFileDefinitions,
  cadReadOnlyFileSources,
} from "../src/cad/methods/shared/file-readonly";
import {
  cadFileStatDefinitions,
  cadFileStatSources,
} from "../src/cad/methods/shared/file-stat";
import { createPythonAdmission } from "../src/python";

const directory = mkdtempSync(join(tmpdir(), "cad-file-stat-"));
after(() => rmSync(directory, { recursive: true, force: true }));
const prepare = (required: boolean, body: string) =>
  createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.file-stat",
        roots: [
          required ? "_cad_readonly_input_stat" : "_cad_regular_file_stat",
        ],
        conditions: {},
        definitions: [...cadReadOnlyFileDefinitions, ...cadFileStatDefinitions],
        sources: [...cadReadOnlyFileSources, ...cadFileStatSources],
        typingSources: [],
        buildWrapper: () => body,
      },
    ],
  }).prepare({
    operation: "fixture.file-stat",
    data: {},
    document: { name: "Owned", creationId: "stat-fixture" },
  }).request.code;
const run = (code: string) => {
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", code], {
    encoding: "utf8",
    timeout: 5000,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

test("one underlying stat supplies regular-file validation, size and timestamp", () => {
  for (const required of [false, true]) {
    const fn = required ? "_cad_readonly_input_stat" : "_cad_regular_file_stat";
    const code = prepare(
      required,
      `
import json
from unittest.mock import patch
from os import stat_result as Result
calls = []
first = Result((0o100644, 0, 0, 1, 0, 0, 47, 0, 1234, 0))
second = Result((0o040755, 0, 0, 1, 0, 0, 999, 0, 5678, 0))
def changing_stat(self, *, follow_symlinks=True):
    calls.append(str(self))
    return first if len(calls) == 1 else second
with patch.object(Path, "stat", changing_stat):
    result = ${fn}(Path("/owned.f3d"))
print(json.dumps([calls, result.st_size, result.st_mtime]))
`
    );
    assert.deepEqual(run(code), [["/owned.f3d"], 47, 1234]);
  }
});

test("regular, missing, directory and symlink outcomes retain Path.is_file semantics", () => {
  const file = join(directory, "owned.f3d");
  const folder = join(directory, "folder");
  const link = join(directory, "link");
  const missing = join(directory, "missing");
  const broken = join(directory, "broken");
  writeFileSync(file, "owned");
  mkdirSync(folder);
  symlinkSync(file, link);
  symlinkSync(missing, broken);
  for (const path of [
    file,
    folder,
    link,
    missing,
    broken,
    join(file, "child"),
    "bad\u0000path",
  ]) {
    const code = prepare(
      false,
      `
import json
path = Path(${JSON.stringify(path)})
print(json.dumps([_cad_regular_file_stat(path) is not None, path.is_file()]))
`
    );
    const [actual, historical] = run(code);
    assert.equal(actual, historical, path);
  }
});

test("the required wrapper rejects a non-regular snapshot without a second stat", () => {
  const code = prepare(
    true,
    `
import json
from unittest.mock import patch
from os import stat_result as Result
calls = []
def changing_stat(self, *, follow_symlinks=True):
    calls.append(str(self))
    return Result((0o040755, 0, 0, 1, 0, 0, 77, 0, 1234, 0))
with patch.object(Path, "stat", changing_stat):
    try:
        _cad_readonly_input_stat(Path("/folder.f3d"))
    except ValueError as error:
        print(json.dumps([calls, str(error)]))
`
  );
  assert.deepEqual(run(code), [
    ["/folder.f3d"],
    "Input file does not exist on the machine running Fusion: /folder.f3d",
  ]);
});

test("missing-path errors match the historical predicate; real failures propagate", () => {
  const code = prepare(
    false,
    `
import json
from unittest.mock import patch
# Frozen Python 3.11/3.12 Path.is_file oracle used by the historical Fusion
# helper. Python 3.14 suppresses every OSError instead, including real failures.
def historical_is_file(path):
    import stat
    try:
        return stat.S_ISREG(path.stat().st_mode)
    except OSError as error:
        if error.errno not in (2, 20, 9, 40) and getattr(error, "winerror", None) not in (21, 123, 1921):
            raise
        return False
    except ValueError:
        return False
cases = [(2, None), (20, None), (9, None), (40, None), (13, None), (5, None),
         (13, 21), (5, 123), (5, 1921), (13, 5)]
outcomes = []
for number, windows_error in cases:
    error = OSError(number, "owned failure")
    if windows_error is not None:
        error.winerror = windows_error
    with patch.object(Path, "stat", side_effect=error):
        values = []
        for check in (lambda: _cad_regular_file_stat(Path("/owned")) is not None,
                      lambda: historical_is_file(Path("/owned"))):
            try:
                values.append(check())
            except OSError as failure:
                values.append(failure.errno)
        outcomes.append(values)
print(json.dumps(outcomes))
`
  );
  assert.deepEqual(run(code), [
    [false, false],
    [false, false],
    [false, false],
    [false, false],
    [13, 13],
    [5, 5],
    [false, false],
    [false, false],
    [false, false],
    [13, 13],
  ]);
});

test("optional snapshot excludes the required-input wrapper and all metadata/SDK baggage", async () => {
  for (const required of [false, true]) {
    const code = prepare(required, "pass\n");
    assert.equal(code.includes("def _cad_readonly_input_stat"), required);
    assert.ok(code.includes("def _cad_regular_file_stat"));
    for (const absent of [
      "def _cad_readonly_input_file",
      "def _cad_file_metadata",
      "st_size",
      "st_mtime",
      "import adsk",
      "is_file(",
      "json.loads",
      "typing.cast",
    ]) {
      assert.ok(!code.includes(absent), absent);
    }
    const admission = createPythonAdmission({
      typingRoot: resolve("runtime/python/typing"),
    });
    await admission.check(admission.prepare(code));
  }
});
