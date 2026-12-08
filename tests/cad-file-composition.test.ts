import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import {
  createCadRuntime,
  loadPackagedCadMethodModules,
} from "../src/cad/compiler";
import { cadFileHelperRegistry } from "../src/cad/file-helper-registry";
import { createPythonAdmission } from "../src/python";
import type { CadMethodModule } from "../src/cad/types";

const sourceRoot = path.resolve(__dirname, "../..");
const document = {
  name: "CAD file fixture",
  creationId: "12345678-1234-4234-8234-123456789abc",
} as const;

const echoMethod: CadMethodModule = {
  operation: "test.echo",
  resultMode: "capture",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ["_fixture_file_echo"],
  conditions: {},
  definitions: [
    {
      symbol: "_fixture_file_echo",
      sourceId: "test.cad-file.echo",
      dependencies: [],
    },
    {
      symbol: "_fixture_file_unused",
      sourceId: "test.cad-file.unused",
      dependencies: [],
    },
  ],
  sources: [
    {
      id: "test.cad-file.echo",
      filename: "tests/fixtures/cad-file-operation.py",
      symbol: "_fixture_file_echo",
    },
    {
      id: "test.cad-file.unused",
      filename: "tests/fixtures/cad-file-operation.py",
      symbol: "_fixture_file_unused",
    },
  ],
  buildWrapper: ({ data }) =>
    [
      "import json",
      `print(json.dumps(_fixture_file_echo(${JSON.stringify(data)}), allow_nan=False))`,
      "",
    ].join("\n"),
};

const doubleMethod: CadMethodModule = {
  operation: "test.double",
  resultMode: "capture",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ["_fixture_file_double"],
  conditions: {},
  definitions: [
    {
      symbol: "_fixture_file_double",
      sourceId: "test.cad-file.double",
      dependencies: [],
    },
  ],
  sources: [
    {
      id: "test.cad-file.double",
      filename: "tests/fixtures/cad-file-operation.py",
      symbol: "_fixture_file_double",
    },
  ],
  buildWrapper: ({ data }) =>
    [
      "import json",
      `print(json.dumps(_fixture_file_double(${JSON.stringify(data)}), allow_nan=False))`,
      "",
    ].join("\n"),
};

const runPreparedSource = (code: string) => {
  const runner = [
    "class _Document:",
    "    pass",
    "__swarm_document__ = _Document()",
    `exec(compile(${JSON.stringify(code)}, "<cad-file-test>", "exec"), globals())`,
  ].join("\n");
  return spawnSync("python3", ["-I", "-S", "-c", runner], {
    encoding: "utf8",
  });
};

test("CAD file composition preserves caller code and emits only selected method/helper sources", async () => {
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [echoMethod, doubleMethod],
  });
  const prepared = runtime.prepareScript({
    source: [
      '"""File description."""',
      "from __future__ import annotations",
      "from typing import Protocol, cast",
      "import fmcad as cad",
      "",
      "class _HasName(Protocol):",
      "    @property",
      "    def name(self) -> str: ...",
      "",
      "def raw_sdk_fields(obj: _HasName) -> str:",
      '    return cast(str, getattr(obj, "name"))',
      "",
      "def run(context: object) -> None:",
      "    assert cad.doc is FMCAD.doc",
      '    result = cad.call("test.echo", {"value": 7})',
      '    repeated = FMCAD.call("test.echo", {"value": 7})',
      '    doubled = FMCAD.call("test.double", 4)',
      '    FMCAD.emit({"result": result, "repeated": repeated, "doubled": doubled})',
      "",
    ].join("\n"),
    filename: "fixture.py",
    document,
    requestId: "cad-file-fixture",
  });

  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.sourceHash, prepared.artifact.sha256);
  assert.equal(prepared.request.code, prepared.artifact.script);
  assert.match(prepared.artifact.script, /cad = FMCAD/);
  assert.match(
    prepared.artifact.script,
    /def raw_sdk_fields\(obj: _HasName\) -> str:/
  );
  assert.match(prepared.artifact.script, /cast\(str, getattr\(obj, "name"\)\)/);
  assert.match(
    prepared.artifact.script,
    /def _swarm_file_call_0000\(\) -> object:/
  );
  assert.match(
    prepared.artifact.script,
    /def _swarm_file_call_0001\(\) -> object:/
  );
  assert.match(prepared.artifact.script, /_fixture_file_echo/);
  assert.match(prepared.artifact.script, /_fixture_file_double/);
  assert.doesNotMatch(prepared.artifact.script, /_fixture_file_unused/);
  assert.match(prepared.artifact.script, /_cad_file_emit/);
  assert.doesNotMatch(prepared.artifact.script, /_cad_file_design/);
  assert.doesNotMatch(prepared.artifact.script, /_cad_file_root/);
  assert.doesNotMatch(prepared.artifact.script, /_cad_file_fusion/);
  assert.doesNotMatch(prepared.artifact.script, /_cad_file_type_fusion/);
  assert.equal(
    prepared.artifact.sourceMap.find(
      (item) => item.unitId === "cad.file.source"
    )?.sourceStartLine,
    3
  );
  assert.deepEqual(
    prepared.callPlans.map(({ operation, callSiteCount }) => [
      operation,
      callSiteCount,
    ]),
    [
      ["test.echo", 2],
      ["test.double", 1],
    ]
  );

  const executed = runPreparedSource(prepared.request.code);
  assert.equal(executed.status, 0, executed.stderr);
  assert.equal(
    executed.stdout,
    '{"result": {"echo": {"value": 7}}, "repeated": {"echo": {"value": 7}}, "doubled": 8}\n'
  );

  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});

test("a registry-only helper is available without builder changes or unrelated helper payload", () => {
  const registry = {
    ...cadFileHelperRegistry,
    definitions: [
      ...cadFileHelperRegistry.definitions,
      {
        symbol: "_fixture_file_name",
        sourceId: "test.cad-file.fixture-name",
        dependencies: [],
      },
    ],
    sources: [
      ...cadFileHelperRegistry.sources,
      {
        id: "test.cad-file.fixture-name",
        filename: "tests/fixtures/cad-file-helper.py",
        symbol: "_fixture_file_name",
      },
    ],
    helpers: [
      ...cadFileHelperRegistry.helpers,
      {
        name: "fixtureName",
        kind: "property" as const,
        expression: "_fixture_file_name()",
        typeAnnotation: "str",
        roots: ["_fixture_file_name"],
      },
    ],
  };
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [],
    fileHelperRegistry: registry,
  });
  const prepared = runtime.prepareScript({
    source: [
      "def run(context):",
      '    assert FMCAD.fixtureName == "registry-only"',
      "",
    ].join("\n"),
    filename: "registry-fixture.py",
    document,
    requestId: "cad-file-registry-fixture",
  });

  assert.match(
    prepared.artifact.script,
    /fixtureName\(self\) -> "str":\n {8}return _fixture_file_name\(\)/
  );
  assert.match(prepared.artifact.script, /def _fixture_file_name\(\) -> str:/);
  assert.doesNotMatch(prepared.artifact.script, /_cad_file_emit/);
  assert.doesNotMatch(prepared.artifact.script, /_cad_file_design/);
  const executed = runPreparedSource(prepared.request.code);
  assert.equal(executed.status, 0, executed.stderr);
  assert.equal(executed.stdout, "");
});

test("registered operation data drops its now-unused local literal binding", async () => {
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [echoMethod],
  });
  const prepared = runtime.prepareScript({
    source: [
      "def run(context: object) -> None:",
      '    pose_data = {"value": 7}; preserved = True',
      '    result = FMCAD.call("test.echo", pose_data)',
      "    FMCAD.emit(result)",
      "",
    ].join("\n"),
    filename: "literal-binding.py",
    document,
    requestId: "cad-file-literal-binding",
  });

  assert.deepEqual(prepared.callPlans[0]?.data, { value: 7 });
  assert.doesNotMatch(prepared.request.code, /pose_data\s*=/);
  assert.match(prepared.request.code, /preserved = True/);
  const executed = runPreparedSource(prepared.request.code);
  assert.equal(executed.status, 0, executed.stderr);
  assert.equal(executed.stdout, '{"echo": {"value": 7}}\n');

  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});

test("dispatch-only scripts omit the runtime facade and replaced imports", () => {
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [echoMethod],
  });
  const prepared = runtime.prepareScript({
    source: [
      "import fmcad as cad",
      "",
      "def run(context: object) -> None:",
      '    result = cad.call("test.echo", {"value": 7})',
      '    assert result == {"echo": {"value": 7}}',
      "",
    ].join("\n"),
    filename: "dispatch-only.py",
    document,
    requestId: "cad-file-dispatch-only",
  });

  assert.doesNotMatch(prepared.artifact.script, /_swarm_cad_file_facade/);
  assert.doesNotMatch(prepared.artifact.script, /FMCAD =/);
  assert.doesNotMatch(prepared.artifact.script, /cad = FMCAD/);
  const executed = runPreparedSource(prepared.request.code);
  assert.equal(executed.status, 0, executed.stderr);
  assert.equal(executed.stdout, "");
});

test("a registered history operation composes through its existing minimal source plan", () => {
  const methods = loadPackagedCadMethodModules();
  const runtime = createCadRuntime({ sourceRoot, methods });
  const prepared = runtime.prepareScript({
    source: [
      "import adsk.core",
      "",
      "def run(context):",
      '    result = FMCAD.call("history.recompute", {})',
      "    FMCAD.emit(result)",
      "",
    ].join("\n"),
    filename: "history-check.py",
    document,
    requestId: "cad-file-history-fixture",
  });

  assert.deepEqual(
    prepared.callPlans.map(({ operation }) => operation),
    ["history.recompute"]
  );
  assert.equal(prepared.request.activateDocument, false);
  assert.match(prepared.artifact.script, /_history_recompute/);
  assert.match(prepared.artifact.script, /_cad_root_history_health_report/);
  assert.doesNotMatch(prepared.artifact.script, /_cad_document_pin_names/);
  assert.doesNotMatch(prepared.artifact.script, /_cad_file_design/);
});

test("multiple registered methods merge their required typing and wrapper imports", async () => {
  const methods = loadPackagedCadMethodModules();
  const runtime = createCadRuntime({ sourceRoot, methods });
  const prepared = runtime.prepareScript({
    source: [
      "import adsk.core",
      "",
      "def run(context: object) -> None:",
      '    FMCAD.call("history.recompute", {})',
      '    FMCAD.call("pose.list", {"schemaVersion": 1, "frame": "component"})',
      '    FMCAD.emit({"status": "complete"})',
      "",
    ].join("\n"),
    filename: "multi-method.py",
    document,
    requestId: "cad-file-multi-method-fixture",
  });

  assert.deepEqual(
    prepared.callPlans.map(({ operation }) => operation),
    ["history.recompute", "pose.list"]
  );
  assert.equal(
    [...prepared.artifact.script.matchAll(/from typing import TYPE_CHECKING/g)]
      .length,
    1
  );
  assert.equal(
    [...prepared.artifact.script.matchAll(/class _CadProducts\b/g)].length,
    1
  );
  assert.equal(
    [...prepared.artifact.script.matchAll(/^import adsk\.core$/gm)].length,
    1
  );

  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});

test("registered document helpers retain identity guards with only the requested helper closure", async () => {
  const runtime = createCadRuntime({ sourceRoot, methods: [] });
  const prepared = runtime.prepareScript({
    source: [
      "def run(context: object) -> None:",
      "    root = FMCAD.root",
      "    assert root is not None",
      "",
    ].join("\n"),
    filename: "root-helper.py",
    document,
    requestId: "cad-file-root-helper",
  });

  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.equal(prepared.request.activateDocument, false);
  assert.match(prepared.artifact.script, /def _cad_file_document\(/);
  assert.match(prepared.artifact.script, /globals\(\)\["__swarm_document__"\]/);
  assert.match(prepared.artifact.script, /def _cad_file_design\(/);
  assert.match(prepared.artifact.script, /design\.parentDocument != doc/);
  assert.match(prepared.artifact.script, /def _cad_file_root\(/);
  assert.doesNotMatch(prepared.artifact.script, /def _cad_file_emit\(/);
  assert.doesNotMatch(prepared.artifact.script, /_fixture_file/);

  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});

test("unsupported aliases, dynamic calls, unknown operations, and missing host context fail closed", () => {
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [echoMethod],
  });
  const prepare = (source: string) =>
    runtime.prepareScript({
      source,
      filename: "unsupported.py",
      document,
      requestId: "cad-file-unsupported",
    });

  assert.throws(
    () =>
      prepare(
        [
          "def run(context):",
          '    operation = "test.echo"',
          "    FMCAD.call(operation, {})",
          "",
        ].join("\n")
      ),
    /literal registered name/
  );
  assert.throws(
    () =>
      prepare(
        ["def run(context):", '    FMCAD.call("test.echo", data)', ""].join(
          "\n"
        )
      ),
    /direct local JSON assignment/
  );
  assert.throws(
    () =>
      prepare(
        [
          "def run(context):",
          "    data = get_data()",
          '    FMCAD.call("test.echo", data)',
          "",
        ].join("\n")
      ),
    /literal JSON/
  );
  assert.throws(
    () =>
      prepare(
        [
          "def run(context):",
          '    data = {"value": 7}',
          '    FMCAD.call("test.echo", data)',
          '    data = {"value": 8}',
          "",
        ].join("\n")
      ),
    /reassigned or deleted/
  );
  assert.throws(
    () =>
      prepare(
        [
          "def run(context):",
          '    data = {"value": 7}',
          "    print(data)",
          '    FMCAD.call("test.echo", data)',
          "",
        ].join("\n")
      ),
    /only be used as registered call data/
  );
  assert.throws(
    () =>
      prepare(
        ["def run(context):", '    FMCAD.call("history.check", {})', ""].join(
          "\n"
        )
      ),
    /Unknown CAD file operation: history.check/
  );
  assert.throws(
    () => prepare(["def run(context):", "    facade = FMCAD", ""].join("\n")),
    /aliases and dynamic lookup/
  );
  assert.throws(
    () => prepare(["def run(context):", "    return context", ""].join("\n")),
    /unavailable host context/
  );
});
