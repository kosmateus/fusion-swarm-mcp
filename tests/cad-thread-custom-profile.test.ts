import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import {
  createCadRuntime,
  loadCadMethodModules,
  planPayloadDependencies,
} from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

type ProfileData = Record<string, JsonValue>;

const sourceRoot = process.cwd();
const methods = loadCadMethodModules(resolve(__dirname, "../src/cad/methods"));
const method = methods.find(
  (candidate) => candidate.operation === "thread.custom-profile"
);
assert.ok(method);
assert.equal(
  methods.filter((candidate) => candidate.operation === "thread.custom-profile")
    .length,
  1
);
const runtime = createCadRuntime({ sourceRoot, methods: [method] });
const document: DocumentPin = {
  name: "Thread custom profile fixture",
  creationId: "thread-custom-profile-creation",
};
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

const prepare = (
  data: ProfileData,
  pin: DocumentPin = document,
  requestId = "thread-custom-profile-test"
) =>
  runtime.prepare({
    operation: "thread.custom-profile",
    data,
    document: pin,
    requestId,
  });

const prepareNative = (code: string, pin: DocumentPin = document) =>
  preparePinnedPython(code, pin, "none", false);

const basic: ProfileData = {
  schemaVersion: 1,
  frame: "component",
  majorDiameter: "10 mm",
  pitch: "1.5 mm",
};

const runPython = (code: string, target: DocumentPin = document) => {
  const encoded = Buffer.from(code, "utf8").toString("base64");
  return spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(encoded, target)],
    { encoding: "utf8" }
  );
};

const pythonHarness = (encoded: string, target: DocumentPin) => `
import base64, math, re, sys, types

class UnitsManager:
    def isValidExpression(self, expression, units):
        if units == "cm/cm":
            return expression == "dimensionless_parameter"
        if expression in ("thread_major", "dimensionless_parameter"):
            return units == "cm"
        match = re.fullmatch(r"\\s*\\d+(?:\\.\\d+)?\\s*(mm|cm|deg)\\s*", expression)
        return match is not None and (
            units == "cm" and match.group(1) in ("mm", "cm")
            or units == "rad" and match.group(1) == "deg"
        )
    def evaluateExpression(self, expression, units):
        if expression == "thread_major":
            return 1.0
        match = re.fullmatch(r"\\s*(\\d+(?:\\.\\d+)?)\\s*(mm|cm|deg)\\s*", expression)
        if match is None:
            raise ValueError("unsupported fixture expression")
        value, unit = float(match.group(1)), match.group(2)
        if unit == "mm":
            return value / 10.0
        if unit == "cm":
            return value
        if unit == "deg":
            return math.radians(value)

class Design:
    unitsManager = UnitsManager()
    rootComp = object()
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

class DataFile:
    id = ${JSON.stringify(target.fileId ?? "thread-custom-profile-file")}
    versionNumber = ${Number.isInteger(target.version) ? target.version : 7}

class Products:
    def itemByProductType(self, product_type):
        return design

class Document:
    name = ${JSON.stringify(document.name)}
    creationId = ${JSON.stringify(document.creationId)}
    allDocumentReferences = types.SimpleNamespace(count=0)
    products = Products()
    dataFile = DataFile()

class Documents:
    count = 1
    def item(self, index):
        return doc

class Application:
    documents = Documents()
    @staticmethod
    def get():
        return app

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.core.Application = Application
adsk.fusion = types.ModuleType("adsk.fusion")
adsk.fusion.Design = Design
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})
design = Design()
doc = Document()
app = Application()
try:
    exec(compile(base64.b64decode(${JSON.stringify(encoded)}), "<thread-custom-profile>", "exec"), {})
except Exception as error:
    import json
    print(json.dumps({"errorType": type(error).__name__, "error": str(error)}))
`;

test("thread.custom-profile rejects invalid contract fields before payload creation", () => {
  for (const invalid of [
    { ...basic, minorDiameter: "8 mm", pitchDiameter: "9 mm" },
    { ...basic, starts: 0 },
    { ...basic, starts: true },
    { ...basic, hand: "clockwise" },
    { ...basic, rootShape: "pointed" },
    { ...basic, extra: "not in the public contract" },
  ]) {
    assert.throws(() => prepare(invalid), Error);
  }
  assert.throws(
    () => prepare({ ...basic, majorDiameter: "0 mm" }),
    /majorDiameter and pitch must be positive/
  );
  assert.throws(
    () => prepare({ ...basic, minorDiameter: "11 mm" }),
    /minor < pitchDiameter < major/
  );
  assert.throws(
    () => prepare({ ...basic, schemaVersion: 2 }),
    /schemaVersion:1 and frame:component/
  );
});

test("base profile emits only the required expressions and preserves unresolved lead", async () => {
  const prepared = prepare(basic);
  const code = prepared.request.code;
  assert.equal(
    prepared.artifact.sha256,
    createHash("sha256").update(code).digest("hex")
  );
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  for (const required of [
    "def _cad_document_pin_fields(",
    "def _cad_document_target_identity(",
    "def _cad_document_design(",
    'itemByProductType("DesignProductType")',
    "major = 10.0",
    "pitch = 1.5",
    "minor = major - 1.226869 * pitch",
    "pitch_diameter = major - 0.649519 * pitch",
    "starts = None",
    "lead_quantity = None",
    "turns_quantity = None",
    '"status": "unknown"',
    '"representation": "recipe"',
    '"leadDefinition": "lead = starts * pitch; turns-per-length is a separate quantity (1/lead)"',
  ])
    assert.ok(code.includes(required), required);
  assert.ok(!code.includes("request = _cad_document_cast"));

  for (const unnecessary of [
    "def _thread_expression(",
    "def _thread_starts(",
    "design = _cad_document_design(doc)",
    "import re as _thread_re",
    "_thread_re.",
    "import math as _thread_math",
    "_thread_math.isfinite",
    'request["majorDiameter"]',
    'request["pitch"]',
    'request["minorDiameter"]',
    'request["pitchDiameter"]',
    'request["flankAngle"]',
    'request["length"]',
    'request["runout"]',
    'request["clearance"]',
    "if major <= 0",
    "if pitch <= 0",
    "if minor <= 0",
    "thread_catalog",
    "thread_pair_check",
    "_ISO_METRIC_COARSE",
    "class CadContext",
    "_cad_entity_query",
    "_thread_profile_out",
    'if "length" in request',
  ])
    assert.ok(!code.includes(unnecessary), unnecessary);

  const native = prepareNative(code, prepared.request.document);
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.doesNotMatch(
    native.code,
    /_swarm_app\.activeDocument|_swarm_document\.activate\(\)/
  );
  assert.match(native.code, /thread\.custom-profile/);
  assert.doesNotMatch(native.code, /_swarm_scope\.get\("_mcp_result"\)/);
  assert.doesNotMatch(
    native.code,
    /thread_catalog|thread_pair_check|class CadContext|_thread_expression|_thread_starts|_thread_math|_thread_re/
  );
  await admission.check(admission.prepare(native.code));

  const execution = runPython(code);
  assert.equal(execution.status, 0, execution.stderr);
  const result = JSON.parse(execution.stdout) as {
    operation: string;
    status: string;
    success: boolean;
    documentIdentity: { name: string; creationId: string };
    frame: { space: string; component: { kind: string; name: string } };
    profile: Record<string, unknown>;
    representation: string;
  };
  assert.equal(result.operation, "thread.custom-profile");
  assert.equal(result.status, "unknown");
  assert.equal(result.success, false);
  assert.deepEqual(result.documentIdentity, {
    name: document.name,
    creationId: document.creationId,
  });
  assert.deepEqual(result.frame, {
    space: "component",
    component: { kind: "component", name: "root" },
  });
  assert.equal(result.representation, "recipe");
  assert.deepEqual(result.profile, {
    majorDiameter: { value: 10, units: "mm" },
    minorDiameter: { value: 8.159696499999999, units: "mm" },
    pitchDiameter: { value: 9.0257215, units: "mm" },
    pitch: { value: 1.5, units: "mm" },
    starts: null,
    lead: null,
    hand: "right",
    depth: { value: 0.9201517500000005, units: "mm" },
    turnsPerLength: null,
    flankAngle: { value: 1.0471975511965976, units: "rad" },
    rootShape: "flat",
    length: null,
    runout: { value: 0, units: "mm" },
    clearance: { value: 0, units: "mm" },
  });
});

test("parameter expressions retain only SDK unit and finite-value checks", async () => {
  const data = { ...basic, majorDiameter: "thread_major" };
  const code = prepare(data).request.code;
  for (const required of [
    "def _thread_expression(",
    'major = _thread_expression(design, request["majorDiameter"], "cm") * 10.0',
    "manager.isValidExpression(expression, units)",
    'manager.isValidExpression(expression, "cm/cm")',
    "_thread_math.isfinite(value)",
    "if major <= 0:",
    "if minor <= 0 or minor >= major",
  ])
    assert.ok(code.includes(required), required);
  assert.doesNotMatch(code, /if pitch <= 0:/);
  for (const unnecessary of [
    "import re as _thread_re",
    "_thread_re.",
    "constants = {",
    "def _thread_starts(",
    'request["pitch"]',
    'request["starts"]',
  ])
    assert.ok(!code.includes(unnecessary), unnecessary);

  await admission.check(admission.prepare(prepareNative(code).code));
  const native = prepareNative(code).code;
  assert.match(native, /manager\.isValidExpression\(expression, units\)/);
  assert.doesNotMatch(native, /_thread_re|constants = \{|_thread_starts/);
  const execution = runPython(code);
  assert.equal(execution.status, 0, execution.stderr);
  const result = JSON.parse(execution.stdout) as {
    profile: { majorDiameter: { value: number }; pitch: { value: number } };
  };
  assert.equal(result.profile.majorDiameter.value, 10);
  assert.equal(result.profile.pitch.value, 1.5);

  const dimensionless = runPython(
    prepare({ ...basic, majorDiameter: "dimensionless_parameter" }).request.code
  );
  assert.match(
    dimensionless.stdout,
    /Dimensionless expression cannot implicitly acquire units/
  );
});

test("each profile option includes only its selected calculation", async () => {
  const variants: Array<{
    data: ProfileData;
    present: string[];
    absent: string[];
  }> = [
    {
      data: { ...basic, minorDiameter: "8.2 mm", starts: 2 },
      present: [
        "minor = 8.2",
        "pitch_diameter = (major + minor) / 2.0",
        "lead = starts * pitch",
        '"status": "pass"',
      ],
      absent: [
        "def _thread_expression(",
        "def _thread_starts(",
        'request["minorDiameter"]',
        'request["pitchDiameter"]',
        "0.649519 * pitch",
        'request["flankAngle"]',
        'request["length"]',
      ],
    },
    {
      data: {
        ...basic,
        pitchDiameter: "9.1 mm",
        flankAngle: "45 deg",
        length: "20 mm",
      },
      present: [
        "pitch_diameter = 9.1",
        "minor = 2.0 * pitch_diameter - major",
        "flank_angle = 0.7853981633974483",
        'length = {"value": 20.0, "units": "mm"}',
      ],
      absent: [
        "def _thread_expression(",
        'request["minorDiameter"]',
        "1.226869 * pitch",
        "def _thread_starts(",
        'request["pitchDiameter"]',
        'request["flankAngle"]',
        'request["length"]',
        'request["runout"]',
        'request["clearance"]',
      ],
    },
    {
      data: {
        ...basic,
        starts: 3,
        hand: "left",
        rootShape: "rounded",
        runout: "1 mm",
        clearance: "0.2 mm",
      },
      present: [
        "starts = 3",
        "lead = starts * pitch",
        'hand = "left"',
        'root_shape = "rounded"',
        "runout = 1.0",
        "clearance = 0.2",
      ],
      absent: [
        "def _thread_expression(",
        "def _thread_starts(",
        'request["minorDiameter"]',
        'request["pitchDiameter"]',
        'request["flankAngle"]',
        'request["length"]',
        'request["runout"]',
        'request["clearance"]',
      ],
    },
    {
      data: {
        ...basic,
        minorDiameter: "8.16 mm",
        starts: 2,
        hand: "left",
        flankAngle: "60 deg",
        rootShape: "rounded",
        length: "12 mm",
        runout: "0.5 mm",
        clearance: "0.1 mm",
      },
      present: [
        "minor = 8.16",
        "starts = 2",
        "flank_angle = 1.0471975511965976",
        'length = {"value": 12.0, "units": "mm"}',
        "runout = 0.5",
        "clearance = 0.1",
        'hand = "left"',
        'root_shape = "rounded"',
      ],
      absent: [
        "def _thread_expression(",
        "def _thread_starts(",
        'request["minorDiameter"]',
        'request["flankAngle"]',
        'request["length"]',
        'request["runout"]',
        'request["clearance"]',
        'request["pitchDiameter"]',
        "1.226869 * pitch",
        "0.649519 * pitch",
      ],
    },
  ];

  for (const [index, variant] of variants.entries()) {
    const code = prepare(
      variant.data,
      document,
      `thread-custom-profile-${index}`
    ).request.code;
    for (const source of variant.present)
      assert.ok(code.includes(source), source);
    for (const source of variant.absent)
      assert.ok(!code.includes(source), source);
    assert.doesNotMatch(code, /if major <= 0|if pitch <= 0|if minor <= 0/);
    const native = prepareNative(code).code;
    assert.doesNotMatch(
      native,
      /def _thread_expression|_thread_starts|_thread_math|_thread_re/
    );
    await admission.check(admission.prepare(native));
  }

  const example = variants[0]!;
  const execution = runPython(prepare(example.data).request.code);
  assert.equal(execution.status, 0, execution.stderr);
  const result = JSON.parse(execution.stdout) as {
    status: string;
    profile: {
      majorDiameter: { value: number };
      minorDiameter: { value: number };
      pitchDiameter: { value: number };
      starts: number;
      lead: { value: number };
      turnsPerLength: { value: number };
    };
  };
  assert.equal(result.status, "pass");
  assert.deepEqual(result.profile, {
    majorDiameter: { value: 10, units: "mm" },
    minorDiameter: { value: 8.2, units: "mm" },
    pitchDiameter: { value: 9.1, units: "mm" },
    pitch: { value: 1.5, units: "mm" },
    starts: 2,
    lead: { value: 3, units: "mm" },
    hand: "right",
    depth: { value: 0.9000000000000004, units: "mm" },
    turnsPerLength: { value: 1 / 3, units: "1/mm" },
    flankAngle: { value: 1.0471975511965976, units: "rad" },
    rootShape: "flat",
    length: null,
    runout: { value: 0, units: "mm" },
    clearance: { value: 0, units: "mm" },
  });

  const pitchDiameterData = variants[1]!;
  const pitchDiameterResult = JSON.parse(
    runPython(prepare(pitchDiameterData.data).request.code).stdout
  ) as {
    profile: {
      minorDiameter: { value: number };
      pitchDiameter: { value: number };
      flankAngle: { value: number };
      length: { value: number; units: string } | null;
    };
  };
  assert.equal(pitchDiameterResult.profile.minorDiameter.value, 8.2);
  assert.equal(pitchDiameterResult.profile.pitchDiameter.value, 9.1);
  assert.equal(
    pitchDiameterResult.profile.flankAngle.value,
    (45 * Math.PI) / 180
  );
  assert.deepEqual(pitchDiameterResult.profile.length, {
    value: 20,
    units: "mm",
  });

  const defaultsAndRunout = variants[2]!;
  const runoutResult = JSON.parse(
    runPython(prepare(defaultsAndRunout.data).request.code).stdout
  ) as {
    status: string;
    profile: {
      starts: number;
      lead: { value: number };
      hand: string;
      rootShape: string;
      runout: { value: number };
      clearance: { value: number };
    };
  };
  assert.equal(runoutResult.status, "pass");
  assert.equal(runoutResult.profile.starts, 3);
  assert.equal(runoutResult.profile.lead.value, 4.5);
  assert.equal(runoutResult.profile.hand, "left");
  assert.equal(runoutResult.profile.rootShape, "rounded");
  assert.equal(runoutResult.profile.runout.value, 1);
  assert.equal(runoutResult.profile.clearance.value, 0.2);

  const frozenExample = variants[3]!;
  const frozenResult = JSON.parse(
    runPython(prepare(frozenExample.data).request.code).stdout
  ) as {
    status: string;
    profile: {
      majorDiameter: { value: number };
      minorDiameter: { value: number };
      pitchDiameter: { value: number };
      starts: number;
      lead: { value: number };
      depth: { value: number };
      turnsPerLength: { value: number };
      hand: string;
      flankAngle: { value: number };
      rootShape: string;
      length: { value: number };
      runout: { value: number };
      clearance: { value: number };
    };
  };
  assert.equal(frozenResult.status, "pass");
  assert.equal(frozenResult.profile.majorDiameter.value, 10);
  assert.equal(frozenResult.profile.minorDiameter.value, 8.16);
  assert.equal(frozenResult.profile.pitchDiameter.value, 9.08);
  assert.equal(frozenResult.profile.starts, 2);
  assert.equal(frozenResult.profile.lead.value, 3);
  assert.ok(Math.abs(frozenResult.profile.depth.value - 0.92) < 1e-9);
  assert.equal(frozenResult.profile.turnsPerLength.value, 1 / 3);
  assert.equal(frozenResult.profile.hand, "left");
  assert.equal(frozenResult.profile.flankAngle.value, (60 * Math.PI) / 180);
  assert.equal(frozenResult.profile.rootShape, "rounded");
  assert.equal(frozenResult.profile.length.value, 12);
  assert.equal(frozenResult.profile.runout.value, 0.5);
  assert.equal(frozenResult.profile.clearance.value, 0.1);
});

test("dimension expressions and exact pinned document identity fail closed", async () => {
  assert.throws(
    () => prepare({ ...basic, majorDiameter: "10" }),
    /Explicit units or a parameter reference are required/
  );
  assert.throws(
    () => prepare({ ...basic, majorDiameter: "pi" }),
    /Explicit units or a parameter reference are required/
  );

  const wrongPin: DocumentPin = {
    ...document,
    creationId: "another-document",
  };
  const wrongCreationId = runPython(
    prepare(basic, wrongPin).request.code,
    document
  );
  assert.equal(wrongCreationId.status, 0, wrongCreationId.stderr);
  assert.match(wrongCreationId.stdout, /doc-id mismatch/);

  const filePin: DocumentPin = {
    ...document,
    fileId: "thread-custom-profile-file",
  };
  const filePinnedCode = prepare(basic, filePin).request.code;
  assert.match(filePinnedCode, /doc-file-id mismatch/);
  assert.match(filePinnedCode, /_cad_document_pin_verify_file_id/);
  assert.doesNotMatch(
    filePinnedCode,
    /versionNumber|_cad_document_pin_verify_version/
  );
  await admission.check(
    admission.prepare(prepareNative(filePinnedCode, filePin).code)
  );
  const verifiedFile = runPython(filePinnedCode, filePin);
  assert.equal(verifiedFile.status, 0, verifiedFile.stderr);
  assert.doesNotMatch(verifiedFile.stdout, /doc-file-id mismatch/);

  const versionPin: DocumentPin = {
    ...filePin,
    version: 7,
  };
  const versionPinnedCode = prepare(basic, versionPin).request.code;
  assert.match(versionPinnedCode, /document\.version mismatch/);
  assert.match(versionPinnedCode, /versionNumber/);
  await admission.check(
    admission.prepare(prepareNative(versionPinnedCode, versionPin).code)
  );
  const verifiedVersion = runPython(versionPinnedCode, versionPin);
  assert.equal(verifiedVersion.status, 0, verifiedVersion.stderr);
  assert.doesNotMatch(verifiedVersion.stdout, /document\.version mismatch/);
});

test("selected source roots are independent of the registry's transitive closure", () => {
  const input = { data: basic, document };
  const symbols = planPayloadDependencies(
    method.definitions,
    typeof method.roots === "function" ? method.roots(input) : method.roots,
    typeof method.conditions === "function"
      ? method.conditions(input)
      : method.conditions
  );
  assert.deepEqual(symbols, [
    "_cad_document_cast",
    "_cad_document_fusion",
    "_cad_document_design",
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
    "adsk",
  ]);
});
