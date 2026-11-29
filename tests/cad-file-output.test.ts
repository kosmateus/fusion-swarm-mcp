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
  cadOutputFileDefinitions,
  cadOutputFileSources,
  cadOutputFilePlan,
} from "../src/cad/methods/shared/file-output";
import {
  cadReadOnlyFileDefinitions,
  cadReadOnlyFileSources,
} from "../src/cad/methods/shared/file-readonly";
import { createPythonAdmission } from "../src/python";

const directory = mkdtempSync(join(tmpdir(), "cad-file-output-"));
after(() => rmSync(directory, { recursive: true, force: true }));
const prepare = (path: string, flags: Record<string, unknown>) => {
  const plan = cadOutputFilePlan(flags);
  return createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.file-output",
        roots: [
          "_cad_readonly_input_path",
          "_cad_readonly_input_suffix_check",
          ...plan.roots,
        ],
        conditions: {},
        definitions: [
          ...cadReadOnlyFileDefinitions,
          ...cadOutputFileDefinitions,
        ],
        sources: [...cadReadOnlyFileSources, ...cadOutputFileSources],
        typingSources: [],
        buildWrapper: () =>
          [
            "import json",
            "try:",
            `    path = _cad_readonly_input_path(${JSON.stringify(path)}, "path")`,
            '    _cad_readonly_input_suffix_check(path, (".f3d",))',
            ...plan.guardLines().map((line) => `    ${line}`),
            "except ValueError as error:",
            "    print(json.dumps(str(error)))",
            "else:",
            "    print('null')",
            "",
          ].join("\n"),
      },
    ],
  }).prepare({
    operation: "fixture.file-output",
    data: {},
    document: { name: "Owned", creationId: "owned-output-fixture" },
  }).request.code;
};

const run = (code: string, input = "") => {
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", code], {
    input,
    encoding: "utf8",
    timeout: 5000,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

// Retained historical _io_path(output=True) semantics from io.py, including
// exact-True permission and guard ordering. This oracle does not use our plan.
const historical = `
import json, sys
from pathlib import Path
data = json.load(sys.stdin)
def historical():
    value = data['path']
    if not isinstance(value, str) or not value.strip():
        raise ValueError('path must be a nonempty absolute Fusion-machine path')
    path = Path(value)
    if not path.is_absolute():
        raise ValueError('Use an absolute path on the machine running Fusion; the integrator maps client paths')
    if path.suffix.lower() not in ('.f3d',):
        raise ValueError('Expected extension: .f3d')
    if not path.parent.is_dir():
        raise ValueError('Output parent directory must already exist on the Fusion machine')
    if path.is_symlink() or (path.exists() and not path.is_file()):
        raise ValueError('Output must be a regular file, not a directory or symbolic link')
    if path.exists():
        if data.get('overwrite') is not True:
            raise ValueError('Existing output requires overwrite: true and confirm: true')
        if data.get('confirm') is not True:
            raise ValueError('This operation requires confirm: true')
try:
    historical()
except ValueError as error:
    print(json.dumps(str(error)))
else:
    print('null')
`;

test("output guards preserve historical paths, exact-True permissions and error ordering", () => {
  const existing = join(directory, "existing.f3d");
  const folder = join(directory, "folder.f3d");
  const link = join(directory, "link.f3d");
  const dangling = join(directory, "dangling.f3d");
  writeFileSync(existing, "owned bytes");
  mkdirSync(folder);
  symlinkSync(existing, link);
  symlinkSync(join(directory, "absent-target"), dangling);
  const paths = [
    join(directory, "new.f3d"),
    existing,
    folder,
    link,
    dangling,
    join(directory, "absent-parent", "out.f3d"),
    join(directory, "wrong.step"),
    "relative.f3d",
    "",
  ];
  for (const flags of [
    {},
    { overwrite: false },
    { overwrite: 1 },
    { overwrite: "true" },
    { overwrite: true },
    { overwrite: true, confirm: 1 },
    { overwrite: true, confirm: true },
  ]) {
    for (const path of paths) {
      assert.deepEqual(
        run(prepare(path, flags)),
        run(historical, JSON.stringify({ path, ...flags })),
        JSON.stringify({ path, ...flags })
      );
    }
  }
  assert.equal(
    run(prepare(existing, { overwrite: true, confirm: true })),
    null
  );
});

test("a file appearing after the kind guard still requires overwrite permission", () => {
  const code = prepare(join(directory, "appears.f3d"), {});
  const helpers = code.slice(0, code.indexOf("import json\ntry:"));
  assert.ok(helpers.includes("def _cad_output_require_missing"));
  const result = run(
    [
      helpers,
      "import json",
      "calls = []",
      "class ChangingPath:",
      "    @property",
      "    def parent(self):",
      "        return self",
      "    def is_dir(self):",
      "        calls.append('parent')",
      "        return True",
      "    def is_symlink(self):",
      "        calls.append('symlink')",
      "        return False",
      "    def exists(self):",
      "        calls.append('exists')",
      "        return calls.count('exists') > 1",
      "    def is_file(self):",
      "        raise AssertionError('The initial missing path needs no kind read')",
      "path = ChangingPath()",
      "_cad_output_regular_target(path)",
      "try:",
      '    _cad_output_require_missing(path, "Existing output requires overwrite: true and confirm: true")',
      "except ValueError as error:",
      "    print(json.dumps({'error': str(error), 'calls': calls}))",
      "else:",
      "    raise AssertionError('The appearing file escaped the permission guard')",
    ].join("\n")
  );
  assert.deepEqual(result, {
    error: "Existing output requires overwrite: true and confirm: true",
    calls: ["parent", "symlink", "exists", "exists"],
  });
});

for (const [flags, message] of [
  [{}, "Existing output requires overwrite: true and confirm: true"],
  [{ overwrite: true }, "This operation requires confirm: true"],
  [{ overwrite: true, confirm: true }, null],
] as const) {
  test(`actual payload includes only the selected permission ${JSON.stringify(flags)}`, async () => {
    const code = prepare(join(directory, "minimal.f3d"), flags);
    assert.match(code, /def _cad_output_regular_target\(/);
    assert.doesNotMatch(
      code,
      /data\.get|if overwrite|if confirm|_cad_readonly_input_file|_cad_file_metadata|adsk|CadContext|Protocol|Callable/
    );
    if (message === null) {
      assert.doesNotMatch(
        code,
        /_cad_output_require_missing|requires overwrite|requires confirm/
      );
    } else {
      assert.match(code, /def _cad_output_require_missing\(/);
      assert.ok(code.includes(JSON.stringify(message)));
      assert.ok(
        !code.includes(
          message.startsWith("Existing")
            ? "This operation requires confirm"
            : "Existing output requires overwrite"
        )
      );
    }
    const admission = createPythonAdmission({
      typingRoot: resolve("runtime/python/typing"),
    });
    await admission.check(admission.prepare(code));
  });
}
