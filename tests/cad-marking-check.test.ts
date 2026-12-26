import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/marking-check";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Marking check target",
  creationId: "marking-check-target-creation",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "marking.check",
    data,
    document,
    requestId: "marking-check-offline",
  });

const runPython = (code: string) =>
  spawnSync("python3", ["-I", "-S", "-B", "-c", code], {
    encoding: "utf8",
    timeout: 15_000,
    maxBuffer: 1024 * 1024,
  });

const nativeSdk = `
import re, sys, types

class UnitsManager:
    def isValidExpression(self, expression, units):
        return bool(re.fullmatch(r"-?(?:\\d+(?:\\.\\d*)?|\\.\\d+)\\s*(?:mm|cm)", expression)) and units == "cm"
    def evaluateExpression(self, expression, units):
        value, unit = re.fullmatch(r"(-?(?:\\d+(?:\\.\\d*)?|\\.\\d+))\\s*(mm|cm)", expression).groups()
        return float(value) * (0.1 if unit == "mm" else 1.0)

class Design:
    @staticmethod
    def cast(value):
        return value
    def __init__(self, document):
        self.parentDocument = document
        self.unitsManager = UnitsManager()

class Products:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, product_type):
        assert product_type == "DesignProductType"
        return self.design

class Document:
    isValid = True
    name = ${JSON.stringify(document.name)}
    creationId = ${JSON.stringify(document.creationId)}
    def __init__(self):
        self.products = Products(Design(self))

adsk = types.ModuleType("adsk")
fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
adsk.fusion = fusion
sys.modules["adsk"] = adsk
sys.modules["adsk.fusion"] = fusion
__swarm_document__ = Document()
`;

const runPayload = (data: JsonValue) => {
  const prepared = prepare(data);
  const execution = runPython(`${nativeSdk}\n${prepared.request.code}`);
  assert.equal(execution.status, 0, execution.stderr);
  return JSON.parse(execution.stdout) as Record<string, unknown>;
};

const pythonAdmission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});
const assertStrictAdmission = async (code: string) => {
  const checked = await pythonAdmission.check(pythonAdmission.prepare(code));
  assert.equal(
    checked.report.status,
    "passed",
    JSON.stringify(checked.report, null, 2)
  );
  assert.deepEqual(checked.report.diagnostics, []);
  return checked.report;
};

const inspectPayload = (
  code: string,
  expected: readonly string[],
  expectedClasses: readonly string[],
  expectedImports: readonly string[],
  excluded: readonly string[]
) =>
  runPython(`
import ast
tree = ast.parse(${JSON.stringify(code)})
functions = {node.name for node in tree.body if isinstance(node, ast.FunctionDef)}
expected = set(${JSON.stringify(expected)})
assert functions == expected, (functions, expected)
classes = {node.name for node in ast.walk(tree) if isinstance(node, ast.ClassDef)}
expected_classes = set(${JSON.stringify(expectedClasses)})
assert classes == expected_classes, (classes, expected_classes)
imports = {ast.unparse(node) for node in ast.walk(tree) if isinstance(node, (ast.Import, ast.ImportFrom))}
expected_imports = set(${JSON.stringify(expectedImports)})
assert imports == expected_imports, (imports, expected_imports)
source = ${JSON.stringify(code)}
for forbidden in ${JSON.stringify(excluded)}:
    assert forbidden not in source, forbidden
`);

test("marking.check emits only the helpers needed for a text annotation", async () => {
  const prepared = prepare({
    marks: [
      {
        id: "level-max",
        kind: "text",
        representation: "annotation",
        content: "MAX",
        position: ["0 mm", "20 mm", "0 mm"],
        dimensions: { height: "3 mm" },
        font: "unused-font-resource",
        source: { status: "CONFIRMED", item: "unused-source-item" },
      },
    ],
    frame: "unused-frame",
  });
  const code = prepared.request.code;

  assert.equal(prepared.operation, "marking.check");
  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.requestId, "marking-check-offline");
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(code).digest("hex")
  );
  assert.match(code, /Pinned document identity changed/);
  assert.match(code, /Design no longer belongs to the pinned document/);
  assert.doesNotMatch(
    code,
    /unused-font-resource|unused-source-item|unused-frame/
  );
  assert.doesNotMatch(code, /_cad_direction|_marking_check_flow_match/);

  const registered = createCadRuntime({
    sourceRoot,
    methods: loadCadMethodModules(
      resolve(sourceRoot, ".test-build/src/cad/methods")
    ),
  }).prepare({
    operation: "marking.check",
    data: {
      marks: [
        {
          id: "level-max",
          kind: "text",
          representation: "annotation",
          content: "MAX",
          position: ["0 mm", "20 mm", "0 mm"],
          dimensions: { height: "3 mm" },
          font: "unused-font-resource",
          source: { status: "CONFIRMED", item: "unused-source-item" },
        },
      ],
      frame: "unused-frame",
    },
    document,
    requestId: "marking-check-offline",
  });
  assert.equal(registered.sourceHash, prepared.sourceHash);

  const minimum = inspectPayload(
    code,
    [
      "_cad_document_design",
      "_marking_check_assert_identity",
      "_marking_check_length",
      "_marking_check_point3",
      "_marking_check_text_content",
      "_marking_check_dimensions",
      "_marking_check_occupancy",
      "_marking_check_mark_result",
      "_marking_check",
    ],
    ["_CadProducts"],
    [
      "from collections.abc import Callable",
      "from typing import Protocol as _CAD_PROTOCOL",
      "from typing import TYPE_CHECKING",
      "from typing import cast as _cad_document_cast",
      "import adsk.fusion as _cad_document_fusion",
      "import json",
      "import math",
      "import re",
    ],
    [
      "def _marking_check_depth",
      "def _marking_check_region",
      "def _marking_check_level_compare",
      "def _marking_check_unevaluable",
      "def _marking_check_flow_match",
      "def _marking_check_protected_zone",
      "def _marking_check_keepout",
      "def _marking_check_image_substitution",
      "def _cad_direction",
    ]
  );
  assert.equal(minimum.status, 0, minimum.stdout + minimum.stderr);

  await assertStrictAdmission(code);

  const native = preparePinnedPython(
    code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code).digest("hex")
  );
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.match(native.code, /__swarm_document__/);
});

test("MIN/MAX checks preserve pass, fail, and unevaluable statuses", async () => {
  const commonMark = {
    id: "level-max",
    kind: "text",
    representation: "annotation",
    content: "MAX",
    position: ["0 mm", "20 mm", "0 mm"],
    dimensions: { height: "3 mm" },
    reference: { kind: "liquid-level", bound: "max" },
  };
  const passInput = {
    marks: [{ ...commonMark, levelValue: "20 mm" }],
    levels: { min: "0 mm", max: "20 mm" },
  };
  await assertStrictAdmission(prepare(passInput).request.code);
  const pass = runPayload(passInput);
  assert.equal(pass["status"], "pass");
  assert.equal(
    (pass["marks"] as Array<Record<string, unknown>>)[0]?.["passed"],
    true
  );
  assert.equal(
    (
      (pass["marks"] as Array<Record<string, unknown>>)[0]?.["checks"] as Array<
        Record<string, unknown>
      >
    )[0]?.["passed"],
    true
  );

  const fail = runPayload({
    marks: [{ ...commonMark, levelValue: "15 mm" }],
    levels: { min: "0 mm", max: "20 mm" },
  });
  assert.equal(fail["status"], "fail");
  assert.equal(
    (fail["violations"] as Array<Record<string, unknown>>)[0]?.["kind"],
    "level"
  );

  const unknownInput = { marks: [commonMark] };
  await assertStrictAdmission(prepare(unknownInput).request.code);
  const unknown = runPayload(unknownInput);
  assert.equal(unknown["status"], "unknown");
  assert.equal("passed" in unknown, false);
  assert.equal((unknown["unevaluable"] as unknown[]).length, 1);
});

test("arrow, protected-zone, keepout, and substitution rules are independently observable", async () => {
  const arrow = {
    id: "flow-arrow",
    kind: "arrow",
    representation: "annotation",
    position: ["0 mm", "0 mm", "0 mm"],
    dimensions: { height: "5 mm" },
    direction: [1, 0, 0],
  };
  const matchedInput = {
    marks: [arrow],
    flows: [{ id: "pump-out", direction: [1, 0, 0] }],
  };
  await assertStrictAdmission(prepare(matchedInput).request.code);
  const matched = runPayload(matchedInput);
  assert.equal(matched["status"], "pass");
  assert.equal(
    (
      (matched["marks"] as Array<Record<string, unknown>>)[0]?.[
        "checks"
      ] as Array<Record<string, unknown>>
    )[0]?.["matched"],
    "pump-out"
  );

  const failedInput = {
    marks: [
      {
        ...arrow,
        representation: "emboss",
        depth: "0.5 mm",
        resolvedRepresentation: "image",
      },
    ],
    flows: [{ id: "pump-out", direction: [0, 1, 0] }],
    zones: [
      {
        name: "lens",
        kind: "optical",
        region: {
          min: ["-5 mm", "-5 mm", "-5 mm"],
          max: ["5 mm", "5 mm", "5 mm"],
        },
      },
    ],
    keepouts: [
      {
        name: "connector",
        region: {
          min: ["-5 mm", "-5 mm", "-5 mm"],
          max: ["5 mm", "5 mm", "5 mm"],
        },
      },
    ],
  };
  const failedCode = prepare(failedInput).request.code;
  await assertStrictAdmission(failedCode);
  const combinedMinimum = inspectPayload(
    failedCode,
    [
      "_cad_document_design",
      "_marking_check_assert_identity",
      "_marking_check_length",
      "_marking_check_point3",
      "_marking_check_dimensions",
      "_marking_check_depth",
      "_marking_check_region",
      "_marking_check_occupancy",
      "_marking_check_box_overlap",
      "_marking_check_flow_match",
      "_marking_check_protected_zone",
      "_marking_check_keepout",
      "_marking_check_image_substitution",
      "_marking_check_mark_result",
      "_marking_check",
      "_cad_direction",
      "_cad_direction_values",
    ],
    ["_CadProducts"],
    [
      "from collections.abc import Callable",
      "from collections.abc import Sequence",
      "from typing import Protocol as _CAD_PROTOCOL",
      "from typing import TYPE_CHECKING",
      "from typing import cast as _cad_cast",
      "from typing import cast as _cad_document_cast",
      "import adsk.fusion as _cad_document_fusion",
      "import json",
      "import math",
      "import re",
    ],
    [
      "def _marking_check_text_content",
      "def _marking_check_level_compare",
      "def _marking_check_unevaluable",
      "class _CadQueryContext",
      "def _entity_query",
    ]
  );
  assert.equal(
    combinedMinimum.status,
    0,
    combinedMinimum.stdout + combinedMinimum.stderr
  );
  const failed = runPayload(failedInput);
  assert.equal(failed["status"], "fail");
  assert.deepEqual(
    (failed["violations"] as Array<Record<string, unknown>>).map(
      (violation) => violation["kind"]
    ),
    ["flow", "zone", "keepout", "substitution"]
  );
  assert.equal(
    (failed["marks"] as Array<Record<string, unknown>>)[0]?.["passed"],
    false
  );

  const unevaluableArrowInput = { marks: [arrow] };
  await assertStrictAdmission(prepare(unevaluableArrowInput).request.code);
  const unevaluableArrow = runPayload(unevaluableArrowInput);
  assert.equal(unevaluableArrow["status"], "unknown");
});

test("source selection excludes unrelated helpers for an arrow-only flow input", async () => {
  const input = {
    marks: [
      {
        id: "flow-arrow",
        kind: "arrow",
        representation: "annotation",
        position: ["0 mm", "0 mm", "0 mm"],
        dimensions: { height: "5 mm" },
        direction: [1, 0, 0],
      },
    ],
    flows: [{ id: "pump-out", direction: [1, 0, 0] }],
  };
  const code = prepare(input).request.code;
  await assertStrictAdmission(code);
  const minimum = inspectPayload(
    code,
    [
      "_cad_document_design",
      "_marking_check_assert_identity",
      "_marking_check_length",
      "_marking_check_point3",
      "_marking_check_dimensions",
      "_marking_check_occupancy",
      "_marking_check_flow_match",
      "_marking_check_mark_result",
      "_marking_check",
      "_cad_direction",
      "_cad_direction_values",
    ],
    ["_CadProducts"],
    [
      "from collections.abc import Callable",
      "from collections.abc import Sequence",
      "from typing import Protocol as _CAD_PROTOCOL",
      "from typing import TYPE_CHECKING",
      "from typing import cast as _cad_cast",
      "from typing import cast as _cad_document_cast",
      "import adsk.fusion as _cad_document_fusion",
      "import json",
      "import math",
      "import re",
    ],
    [
      "def _marking_check_text_content",
      "def _marking_check_depth",
      "def _marking_check_region",
      "def _marking_check_level_compare",
      "def _marking_check_unevaluable",
      "def _marking_check_protected_zone",
      "def _marking_check_keepout",
      "def _marking_check_image_substitution",
      "class _CadQueryContext",
      "def _entity_query",
    ]
  );
  assert.equal(minimum.status, 0, minimum.stdout + minimum.stderr);
});

test("host validation rejects unsupported and invalid marking contracts", () => {
  assert.throws(
    () => prepare({ marks: [], extra: true }),
    /unsupported inputs: extra/
  );
  assert.throws(
    () => prepare({ schemaVersion: 2, marks: [] }),
    /schemaVersion 1/
  );
  assert.throws(() => prepare({ schemaVersion: 2 }), /schemaVersion 1/);
  assert.throws(() => prepare({ marks: [] }), /nonempty array/);
  assert.throws(
    () =>
      runPayload({
        marks: [
          {
            id: "level-max",
            kind: "text",
            representation: "annotation",
            content: "MAX",
            position: ["0 mm", "20 mm", "0 mm"],
            dimensions: { height: "3 mm" },
          },
        ],
        tolerance: "-1 mm",
      }),
    /tolerance must be nonnegative/
  );
  assert.throws(
    () =>
      prepare({
        marks: [
          {
            id: "logo",
            kind: "text",
            representation: "emboss",
            content: "LOGO",
            position: ["0 mm", "0 mm", "0 mm"],
            dimensions: { height: "5 mm" },
            source: { status: "UNKNOWN" },
          },
        ],
      }),
    /unsupported source status/
  );
});
