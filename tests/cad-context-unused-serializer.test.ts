import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve, join, dirname } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadEntityContextMethodProjection } from "../src/cad/methods/shared/entity-context";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const withoutSerializer = {
  basic_reference_serializer: null,
  basic_reference_aliases: null,
  track_profile_selections: null,
  track_reference_scope: null,
};

test("omits an unused serializer from actual Caller, Native and host typing", async () => {
  const projection = cadEntityContextMethodProjection(
    ["assert_identity"],
    withoutSerializer
  );
  const operation = "test.context-without-reference-callbacks";
  const prepared = createCadRuntime({
    sourceRoot,
    methods: [
      {
        operation,
        ...projection,
        buildWrapper: () =>
          [
            "def _no_ref_probe(doc: 'adsk.core.Document', design: 'adsk.fusion.Design') -> 'adsk.fusion.Component':",
            "    ctx = CadContext(doc, design)",
            "    ctx.assert_identity()",
            "    return ctx.root",
            "",
          ].join("\n"),
      },
    ],
    detachTypeCheckSources: true,
  }).prepare({
    operation,
    data: {},
    document: { name: "No serializer", creationId: "no-serializer" },
  });
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  for (const code of [
    prepared.request.code,
    native.code,
    prepared.typeCheckPrelude ?? "",
  ]) {
    assert.doesNotMatch(
      code,
      /basic_reference_(?:resolver|serializer|aliases)/
    );
    assert.doesNotMatch(code, /track_profile_selections|_profile_selections/);
    assert.doesNotMatch(code, /track_reference_scope/);
    assert.doesNotMatch(code, /lambda/);
  }
  assert.match(
    prepared.request.code,
    /self\._document_creation_id = doc\.creationId/
  );
  assert.match(
    prepared.request.code,
    /self\.design\.parentDocument != self\.doc/
  );
  const admission = createPythonAdmission({
    typingRoot: join(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
  const run = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? "python3",
    [
      "-c",
      [
        "import json, sys, types",
        "adsk = types.ModuleType('adsk')",
        "adsk.core = types.ModuleType('adsk.core')",
        "adsk.fusion = types.ModuleType('adsk.fusion')",
        "sys.modules.update({'adsk': adsk, 'adsk.core': adsk.core, 'adsk.fusion': adsk.fusion})",
        "namespace = {}",
        "exec(json.load(sys.stdin), namespace)",
        "doc = types.SimpleNamespace(isValid=True, creationId='owned')",
        "root = object()",
        "design = types.SimpleNamespace(rootComponent=root, parentDocument=doc)",
        "assert namespace['_no_ref_probe'](doc, design) is root",
        "ctx = namespace['CadContext'](doc, design)",
        "assert not hasattr(ctx, '_basic_reference_serializer')",
        "doc.creationId = 'changed'",
        "try:",
        "    ctx.assert_identity()",
        "except RuntimeError:",
        "    pass",
        "else:",
        "    raise AssertionError('Identity guard was removed')",
      ].join("\n"),
    ],
    {
      input: JSON.stringify(prepared.request.code),
      encoding: "utf8",
    }
  );
  assert.equal(run.status, 0, run.stderr);
});

test("ref contexts cannot drop their required serializer", () => {
  for (const members of [["ref"], ["ref", "length"]]) {
    assert.throws(
      () => cadEntityContextMethodProjection(members, withoutSerializer),
      /serializer.*required.*ref/i
    );
  }
});

test("serializer omission refuses changed assignment or new callback uses", () => {
  const filename = "src/cad/methods/shared/entity-context.py";
  const original = readFileSync(join(sourceRoot, filename), "utf8");
  const assignment =
    "        self._basic_reference_serializer = basic_reference_serializer\n";
  const cases: readonly [string, RegExp][] = [
    [
      original.replace(assignment, ""),
      /serializer assignment needs an explicit source plan/,
    ],
    [
      original.replace(
        assignment,
        assignment + "        print(basic_reference_serializer)\n"
      ),
      /Pinned serializer argument is still used/,
    ],
    [
      original.replace(
        "    def assert_identity(self) -> None:\n",
        "    def assert_identity(self) -> None:\n        print(self._basic_reference_serializer)\n"
      ),
      /serializer is required by a selected method/,
    ],
  ];
  for (const [source, expected] of cases) {
    assert.notEqual(source, original);
    const root = mkdtempSync(join(tmpdir(), "cad-unused-serializer-"));
    try {
      mkdirSync(dirname(join(root, filename)), { recursive: true });
      writeFileSync(join(root, filename), source);
      copyFileSync(
        join(sourceRoot, "src/cad/payload_definitions.py"),
        join(root, "src/cad/payload_definitions.py")
      );
      const projection = cadEntityContextMethodProjection(
        ["assert_identity"],
        withoutSerializer
      );
      const operation = "test.serializer-source-drift";
      assert.throws(
        () =>
          createCadRuntime({
            sourceRoot: root,
            methods: [
              { operation, ...projection, buildWrapper: () => "pass\n" },
            ],
          }).prepare({
            operation,
            data: {},
            document: { name: "Drift", creationId: "drift" },
          }),
        expected
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});
