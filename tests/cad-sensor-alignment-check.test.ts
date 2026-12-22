import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { decodeBrokerIpcRequest } from "../src/ipc/protocol";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/sensor-alignment-check";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document = {
  name: "Sensor alignment offline fixture",
  creationId: "sensor-alignment-offline",
} satisfies DocumentPin;
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const python =
  process.env["REFERENCE_TEST_PYTHON"] ??
  process.env["FMCAD_PYTHON"] ??
  process.env["FMCAD_REFERENCE_PYTHON"] ??
  "python3";

const alignedData: JsonValue = {
  schemaVersion: 1,
  sensor: {
    name: "ir",
    origin: ["0 mm", "0 mm", "0 mm"],
    axis: [0, 0, 1],
  },
  reference: {
    name: "magnet",
    origin: ["0 mm", "0 mm", "0 mm"],
    axis: [0, 0, 1],
  },
  limits: { angle: "5 deg", offset: "0.5 mm" },
};

const prepare = (data: JsonValue = alignedData, pin: DocumentPin = document) =>
  runtime.prepare({
    operation: "sensor.alignment-check",
    data,
    document: pin,
    requestId: "sensor-alignment-offline-request",
  });

const pythonHarness = `
import contextlib, io, json, math, re, sys, types

request = json.load(sys.stdin)

class UnitsManager:
    def _value(self, expression):
        match = re.fullmatch(r"\\s*([-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+))\\s*(mm|cm|m|in|deg|rad)\\s*", expression)
        if match is None:
            return None, None
        value = float(match.group(1))
        unit = match.group(2)
        if unit in {"mm", "cm", "m", "in"}:
            return value, "cm"
        return value, "rad"

    def isValidExpression(self, expression, units):
        value, dimension = self._value(expression)
        if dimension is None:
            return units == "cm/cm"
        return dimension == units

    def evaluateExpression(self, expression, units):
        value, dimension = self._value(expression)
        if value is None:
            raise ValueError("fixture cannot evaluate expression")
        unit = re.search(r"(mm|cm|m|in|deg|rad)\\s*$", expression).group(1)
        if units == "cm":
            return value * {"mm": 0.1, "cm": 1.0, "m": 100.0, "in": 2.54}[unit]
        if units == "rad":
            return value * (math.pi / 180.0 if unit == "deg" else 1.0)
        raise ValueError("unexpected units " + units)

class Design:
    unitsManager = UnitsManager()

    @staticmethod
    def cast(value):
        return value

class Products:
    @staticmethod
    def itemByProductType(product_type):
        assert product_type == "DesignProductType"
        return design

class References:
    count = 1

class Document:
    def __init__(self, name):
        self.name = name
        self.creationId = "sensor-alignment-offline"
        self.products = Products()
        self.allDocumentReferences = References()

design = Design()
fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.fusion": fusion})

output = io.StringIO()
with contextlib.redirect_stdout(output):
    exec(
        compile(request["code"], "<sensor-alignment-check>", "exec"),
        {
            "__name__": "__main__",
            "__swarm_document__": Document(request["document"]["name"]),
        },
    )
print(output.getvalue(), end="")
`;

const executeCaller = (code: string, pin: DocumentPin = document) => {
  const execution = spawnSync(python, ["-I", "-S", "-B", "-c", pythonHarness], {
    input: JSON.stringify({ code, document: pin }),
    encoding: "utf8",
  });
  assert.equal(execution.status, 0, execution.stderr);
  return JSON.parse(execution.stdout) as Record<string, unknown>;
};

test("sensor.alignment-check is discovered from its independent method module", () => {
  const methods = loadCadMethodModules(
    resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "sensor.alignment-check")
      .length,
    1
  );
});

test("the no-gap, no-zone caller contains only the required geometry and contract", () => {
  const prepared = prepare();
  const repeat = prepare();
  const code = prepared.request.code;

  assert.equal(code, repeat.request.code);
  assert.equal(
    code,
    prepare({ ...alignedData, frame: "accepted-but-not-applied" }).request.code
  );
  assert.equal(prepared.sourceHash, repeat.sourceHash);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(code).digest("hex")
  );
  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  for (const required of [
    "def _sensor_alignment_expression(",
    "def _sensor_alignment_point(",
    "def _sensor_alignment_unit(",
    "def _sensor_alignment_axis_metrics(",
    "doc.allDocumentReferences.count",
    'return globals()["__swarm_document__"]',
    "angleDeviationDegrees",
    "forbiddenZoneIntersections",
    "'documentIdentity': {'name': doc.name}",
    "'frame': {'space': 'component', 'component': {'kind': 'component', 'name': 'root'}}",
    "_sensor_alignment_math.acos(cos_angle)",
  ])
    assert.ok(code.includes(required), required);
  for (const unnecessary of [
    "def _sensor_alignment_line_box_intersects(",
    "axial gap below minimum",
    "axial gap above maximum",
    "for zone in",
    "_cad_document_target(",
    "Application.get",
    "adsk.core.Point3D",
    "_optics_",
    "optics.frustum",
    "optics.coverage",
    "optics.occlusion",
    "samplingBudget",
    "transmittance",
    "transparency policy",
    "frustum",
    "occlusion",
    "coverage",
  ])
    assert.ok(!code.includes(unnecessary), unnecessary);

  const native = preparePinnedPython(
    code,
    document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  assert.equal(
    native.sourceHash,
    createHash("sha256").update(code, "utf8").digest("hex")
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.match(native.code, /_swarm_document\.creationId/);
  assert.match(native.code, /"pid": _swarm_os\.getpid\(\)/);
  assert.ok(
    native.code.includes(
      `"swarmSourceHash": ${JSON.stringify(prepared.sourceHash)}`
    )
  );

  const pinnedDocuments: readonly DocumentPin[] = [
    { ...document, fileId: "sensor-alignment-file" },
    { ...document, fileId: "sensor-alignment-file", version: 3 },
  ];
  for (const pin of pinnedDocuments) {
    const pinned = prepare(alignedData, pin);
    assert.equal(pinned.request.code, code);
    const pinnedNative = preparePinnedPython(
      pinned.request.code,
      pin,
      pinned.request.resultMode,
      pinned.request.activateDocument,
      pinned.request.documentBinding
    );
    assert.match(pinnedNative.code, /_swarm_assert_target\(\)/);
    assert.ok(
      pinnedNative.code.includes(
        `_swarm_file.id != ${JSON.stringify(pin.fileId)}`
      )
    );
    if (pin.version !== undefined)
      assert.ok(
        pinnedNative.code.includes(
          `_swarm_file.versionNumber != ${pin.version}`
        )
      );
  }
});

test("compiled output matches the legacy aligned, angle, offset, gap and box cases", () => {
  const aligned = executeCaller(prepare().request.code);
  assert.equal(aligned["operation"], "sensor.alignment-check");
  assert.deepEqual(aligned["documentIdentity"], { name: document.name });
  assert.deepEqual(aligned["units"], { length: "cm", angle: "rad" });
  assert.deepEqual(aligned["frame"], {
    space: "component",
    component: { kind: "component", name: "root" },
  });
  assert.equal(aligned["associativity"], "snapshot");
  assert.deepEqual(aligned["warnings"], []);
  assert.equal(aligned["method"], "GM28 local geometric-optics recipe");
  assert.deepEqual(aligned["limitations"], [
    "Alignment is a geometric axis comparison; no magnetic-field, RF or electrical property is computed or claimed.",
  ]);
  assert.deepEqual(aligned["provenance"], {
    requirement: "GM28",
    source: "docs/OPTICS.md",
  });
  assert.deepEqual(aligned["affected"], []);
  assert.equal(aligned["status"], "pass");
  assert.equal(aligned["success"], true);
  assert.equal(aligned["aligned"], true);
  assert.equal(aligned["angleDeviation"], 0);
  assert.equal(aligned["angleDeviationDegrees"], 0);
  assert.equal(aligned["lateralOffset"], 0);
  assert.equal(aligned["axialGap"], 0);
  assert.deepEqual(aligned["violations"], []);
  assert.deepEqual(aligned["forbiddenZoneIntersections"], []);

  const angleData = {
    schemaVersion: 1,
    sensor: {
      name: "ir",
      origin: ["0 mm", "0 mm", "0 mm"],
      axis: [0, Math.sin((10 * Math.PI) / 180), Math.cos((10 * Math.PI) / 180)],
    },
    reference: {
      name: "magnet",
      origin: ["0 mm", "0 mm", "0 mm"],
      axis: [0, 0, 1],
    },
    limits: { angle: "5 deg", offset: "0.5 mm" },
  } satisfies JsonValue;
  const angle = executeCaller(prepare(angleData).request.code);
  assert.equal(angle["status"], "fail");
  assert.equal(angle["aligned"], false);
  assert.ok(Math.abs(Number(angle["angleDeviationDegrees"]) - 10) < 1e-8);
  assert.deepEqual(angle["violations"], ["angle deviation exceeds limit"]);

  const offsetData = {
    schemaVersion: 1,
    sensor: {
      name: "ir",
      origin: ["1 mm", "0 mm", "0 mm"],
      axis: [0, 0, 1],
    },
    reference: {
      name: "magnet",
      origin: ["0 mm", "0 mm", "0 mm"],
      axis: [0, 0, 1],
    },
    limits: { angle: "5 deg", offset: "0.5 mm" },
  } satisfies JsonValue;
  const offset = executeCaller(prepare(offsetData).request.code);
  assert.equal(offset["status"], "fail");
  assert.ok(Math.abs(Number(offset["lateralOffset"]) - 0.1) < 1e-12);
  assert.deepEqual(offset["violations"], ["lateral offset exceeds limit"]);

  const gapData = {
    schemaVersion: 1,
    sensor: {
      origin: ["0 mm", "0 mm", "10 mm"],
      axis: [0, 0, 1],
    },
    reference: {
      origin: ["0 mm", "0 mm", "0 mm"],
      axis: [0, 0, 1],
    },
    limits: {
      angle: "5 deg",
      offset: "0.5 mm",
      gap: { min: "0 mm", max: "2 cm" },
    },
  } satisfies JsonValue;
  const gap = executeCaller(prepare(gapData).request.code);
  assert.equal(gap["status"], "pass");
  assert.equal(gap["axialGap"], 1);
  assert.deepEqual(gap["violations"], []);

  const gapMaximumData = {
    ...gapData,
    limits: {
      angle: "5 deg",
      offset: "0.5 mm",
      gap: { max: "5 mm" },
    },
  } satisfies JsonValue;
  const gapMaximumPrepared = prepare(gapMaximumData);
  assert.ok(
    gapMaximumPrepared.request.code.includes("axial gap above maximum")
  );
  assert.ok(
    !gapMaximumPrepared.request.code.includes("axial gap below minimum")
  );
  const gapMaximum = executeCaller(gapMaximumPrepared.request.code);
  assert.equal(gapMaximum["status"], "fail");
  assert.deepEqual(gapMaximum["violations"], ["axial gap above maximum"]);

  const gapMinimumData = {
    ...gapData,
    limits: {
      angle: "5 deg",
      offset: "0.5 mm",
      gap: { min: "20 mm" },
    },
  } satisfies JsonValue;
  const gapMinimumPrepared = prepare(gapMinimumData);
  assert.ok(
    gapMinimumPrepared.request.code.includes("axial gap below minimum")
  );
  assert.ok(
    !gapMinimumPrepared.request.code.includes("axial gap above maximum")
  );
  const gapMinimum = executeCaller(gapMinimumPrepared.request.code);
  assert.equal(gapMinimum["status"], "fail");
  assert.deepEqual(gapMinimum["violations"], ["axial gap below minimum"]);

  const zoneData = {
    ...alignedData,
    forbiddenZones: [
      {
        name: "magnet-zone",
        type: "box",
        min: ["0 mm", "0 mm", "0 mm"],
        max: ["10 mm", "10 mm", "10 mm"],
      },
    ],
  } satisfies JsonValue;
  const zonePrepared = prepare(zoneData);
  const zoneCode = zonePrepared.request.code;
  assert.ok(zoneCode.includes("def _sensor_alignment_line_box_intersects("));
  assert.ok(zoneCode.includes("zone_min_0 = _sensor_alignment_point("));
  assert.ok(!zoneCode.includes("for zone in"));
  const zone = executeCaller(zoneCode);
  assert.equal(zone["status"], "fail");
  assert.deepEqual(zone["forbiddenZoneIntersections"], ["magnet-zone"]);
  assert.deepEqual(zone["violations"], [
    "sensor axis intersects a forbidden-material zone",
  ]);

  const clearZone = {
    ...alignedData,
    forbiddenZones: [
      {
        type: "box",
        min: ["1 mm", "0 mm", "0 mm"],
        max: ["2 mm", "10 mm", "10 mm"],
      },
    ],
  } satisfies JsonValue;
  const clearZoneResult = executeCaller(prepare(clearZone).request.code);
  assert.equal(clearZoneResult["status"], "pass");
  assert.deepEqual(clearZoneResult["forbiddenZoneIntersections"], []);
});

test("every declared extra dependency is input-selected and required", () => {
  const minimum = prepare();
  assert.ok(
    !minimum.request.code.includes("_sensor_alignment_line_box_intersects")
  );
  assert.ok(!minimum.request.code.includes("axial gap below minimum"));

  const withZone = {
    ...alignedData,
    forbiddenZones: [
      {
        type: "box",
        min: ["0 mm", "0 mm", "0 mm"],
        max: ["1 mm", "1 mm", "1 mm"],
      },
    ],
  } satisfies JsonValue;
  const brokenMethod = {
    ...cadMethod,
    definitions: cadMethod.definitions.filter(
      ({ symbol }) => symbol !== "_sensor_alignment_line_box_intersects"
    ),
  };
  assert.throws(
    () =>
      createCadRuntime({ sourceRoot, methods: [brokenMethod] }).prepare({
        operation: "sensor.alignment-check",
        data: withZone,
        document,
        requestId: "sensor-alignment-missing-helper",
      }),
    /Missing payload definition: _sensor_alignment_line_box_intersects/
  );
});

test("invalid inputs fail before a Python payload can be submitted", () => {
  assert.throws(
    () => prepare({ ...alignedData, schemaVersion: 2 }),
    /schemaVersion 1 is required/
  );
  assert.throws(
    () => prepare({ ...alignedData, extra: true }),
    /unsupported inputs/
  );
  assert.throws(
    () =>
      prepare({
        ...alignedData,
        sensor: { origin: ["0 mm", "0 mm", "0 mm"], axis: [0, 0, 0] },
      }),
    /cannot be zero/
  );
  assert.throws(
    () =>
      prepare({
        ...alignedData,
        forbiddenZones: [
          {
            type: "cylinder",
            min: ["0 mm", "0 mm", "0 mm"],
            max: ["1 mm", "1 mm", "1 mm"],
          },
        ],
      }),
    /must be a box/
  );
});

test("typed public and compiled IPC payloads preserve caller, Native and RPC hashes", () => {
  const publicInput = {
    requestId: "sensor-alignment-public-request",
    operation: "sensor.alignment-check",
    data: alignedData,
    document,
  };
  const publicFrame = Buffer.from(
    `${JSON.stringify({
      version: 1,
      method: "cad-submit",
      clientId: "sensor-alignment-offline-client",
      input: publicInput,
    })}\n`,
    "utf8"
  );
  const decodedPublic = decodeBrokerIpcRequest(
    JSON.parse(publicFrame.toString("utf8"))
  );
  assert.equal(decodedPublic.method, "cad-submit");
  if (decodedPublic.method !== "cad-submit")
    throw new Error("Expected source-free CAD IPC request");
  assert.equal(decodedPublic.input.operation, "sensor.alignment-check");

  const prepared = prepare();
  const native = preparePinnedPython(
    prepared.request.code,
    document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  const compiledFrame = Buffer.from(
    `${JSON.stringify({
      version: 1,
      method: "submit",
      clientId: "sensor-alignment-offline-client",
      input: prepared.request,
    })}\n`,
    "utf8"
  );
  const decodedCompiled = decodeBrokerIpcRequest(
    JSON.parse(compiledFrame.toString("utf8"))
  );
  assert.equal(decodedCompiled.method, "submit");
  if (decodedCompiled.method !== "submit")
    throw new Error("Expected compiled CAD IPC request");
  assert.deepEqual(decodedCompiled.input, prepared.request);

  const rpcHash = createHash("sha256").update(compiledFrame).digest("hex");
  assert.equal(
    createHash("sha256").update(native.code, "utf8").digest("hex"),
    native.wireHash
  );
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.ok(rpcHash.length === 64);
});

test("strict Python admission accepts caller and Native payloads", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
    pythonExecutable: python,
  });
  const variants: readonly JsonValue[] = [
    alignedData,
    {
      ...alignedData,
      limits: { angle: "5 deg", offset: "0.5 mm", gap: { max: "2 mm" } },
    },
    {
      ...alignedData,
      forbiddenZones: [
        {
          name: "typed-zone",
          type: "box",
          min: ["0 mm", "0 mm", "0 mm"],
          max: ["1 mm", "1 mm", "1 mm"],
        },
      ],
    },
  ];
  for (const data of variants) {
    const prepared = prepare(data);
    await admission.check(admission.prepare(prepared.request.code));

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding
    );
    await admission.check(admission.prepare(native.code));
  }
});
