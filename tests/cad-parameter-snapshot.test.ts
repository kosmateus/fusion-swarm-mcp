import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
} from "../src/cad/methods/shared/entity-context";
import {
  cadEntityParameterSnapshotTypingSources,
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
} from "../src/cad/methods/shared/entity-query";
import { createPythonAdmission } from "../src/python";

test("parameter snapshot preserves numeric, text, and metadata readback", () => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      path.resolve("tests/fixtures/cad-parameter-snapshot-test.py"),
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
});

test("canonical snapshot compiles without query or context-handler payload", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.parameter-snapshot",
        roots: ["_cad_parameter_snapshot"],
        conditions: {},
        definitions: [
          ...cadEntityContextDefinitions,
          ...cadEntityQueryDefinitions,
        ],
        sources: [...cadEntityContextSources, ...cadEntityQuerySources],
        typingSources: [
          ...cadEntityContextTypingSources.filter(({ symbol }) =>
            [
              "JsonValue",
              "JsonRecord",
              "Mapping",
              "Sequence",
              "TypeAlias",
            ].includes(symbol)
          ),
          ...cadEntityParameterSnapshotTypingSources,
        ],
        buildWrapper: () => 'print("PARAMETER_SNAPSHOT_COMPILED")\n',
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.parameter-snapshot",
    data: {},
    document: { name: "Owned", creationId: "offline-owned" },
  });
  assert.match(
    prepared.request.code,
    /def _cad_parameter_snapshot\(parameter:/
  );
  assert.match(prepared.request.code, /def _cad_parameter_snapshot_record\(/);
  assert.match(prepared.request.code, /import adsk\.core as _EntityCoreTypes/);
  assert.match(
    prepared.request.code,
    /import adsk\.fusion as _EntityFusionTypes/
  );
  for (const unused of [
    "CadContext",
    "_cad_parameter_info",
    "_cad_entity_context",
    "_entity_query",
    "_entity_candidates",
    "_CadQueryContext",
    "_ENTITY_TYPES",
    "_EntityGeometry",
    "_EntityAdjacency",
    "Callable",
    "Iterable",
    "Literal",
    "Protocol",
    "TypeVar",
    "import enum",
    "import math",
    "import re",
    "allOccurrences",
  ]) {
    assert.equal(prepared.request.code.includes(unused), false, unused);
  }
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});

test("numeric snapshot prepares only numeric code and its required SDK types", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.parameter-numeric-snapshot",
        roots: ["_cad_parameter_numeric_snapshot"],
        conditions: {},
        definitions: [
          ...cadEntityContextDefinitions,
          ...cadEntityQueryDefinitions,
        ],
        sources: [...cadEntityContextSources, ...cadEntityQuerySources],
        typingSources: [
          ...cadEntityContextTypingSources.filter(({ symbol }) =>
            [
              "JsonValue",
              "JsonRecord",
              "Mapping",
              "Sequence",
              "TypeAlias",
            ].includes(symbol)
          ),
          ...cadEntityParameterSnapshotTypingSources,
        ],
        buildWrapper: () => 'print("PARAMETER_NUMERIC_SNAPSHOT_COMPILED")\n',
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.parameter-numeric-snapshot",
    data: {},
    document: { name: "Owned", creationId: "offline-owned" },
  });
  const code = prepared.request.code;
  assert.match(code, /def _cad_parameter_numeric_snapshot\(parameter:/);
  assert.doesNotMatch(code, /_cad_parameter_snapshot_record/);
  assert.doesNotMatch(code, /\bvalue_type\b/);
  assert.doesNotMatch(code, /\bvalue_units\b/);
  assert.match(code, /'valueType': 'numeric'/);
  assert.match(
    code,
    /'valueUnits': 'Fusion internal units \(cm, rad, kg, s\)'/
  );
  assert.match(code, /import adsk\.core as _EntityCoreTypes/);
  assert.match(code, /import adsk\.fusion as _EntityFusionTypes/);
  for (const unused of [
    "_cad_parameter_snapshot(",
    "_cad_parameter_info",
    "textValue",
    "is_text",
    "'text'",
    '"text"',
    "CadContext",
    "_cad_entity_context",
    "_entity_query",
    "_entity_candidates",
    "_EntityGeometry",
    "_EntityAdjacency",
    "import enum",
    "import math",
    "import re",
  ]) {
    assert.equal(code.includes(unused), false, unused);
  }
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
});
