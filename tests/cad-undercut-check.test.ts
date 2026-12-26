import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/undercut-check";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Undercut offline fixture",
  creationId: "undercut-offline",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue, pin: DocumentPin = document) =>
  runtime.prepare({
    operation: "undercut.check",
    data,
    document: pin,
    requestId: "undercut-check-offline",
  });

const pythonHarness = (nativeCode: string, targetCreationId: string) => `
import contextlib, io, json, math, re, sys, types

class UnitsManager:
    def isValidExpression(self, expression, units):
        if expression == "draft_limit":
            return units == "rad"
        match = re.fullmatch(r"\\s*([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+))\\s*(mm|cm|m|in|deg|rad)\\s*", expression)
        if match is None:
            return False
        unit = match.group(2)
        return (
            units == "cm" and unit in ("mm", "cm", "m", "in")
            or units == "rad" and unit in ("deg", "rad")
        )
    def evaluateExpression(self, expression, units):
        if expression == "draft_limit":
            return math.radians(4)
        match = re.fullmatch(r"\\s*([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+))\\s*(mm|cm|m|in|deg|rad)\\s*", expression)
        if match is None:
            raise ValueError("fixture expression rejected")
        value, unit = float(match.group(1)), match.group(2)
        if unit == "mm":
            return value / 10
        if unit == "cm":
            return value
        if unit == "m":
            return value * 100
        if unit == "in":
            return value * 2.54
        if unit == "deg":
            return math.radians(value)
        return value

class Point3D:
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z
    @staticmethod
    def create(x, y, z):
        return Point3D(x, y, z)

class Component:
    entityToken = "undercut-root-token"
    objectType = "adsk::fusion::Component"
    name = "Root"

class Design:
    def __init__(self):
        self.unitsManager = UnitsManager()
        self.rootComponent = Component()
    @staticmethod
    def cast(value):
        return design if value is product else None

class Products:
    def itemByProductType(self, product_type):
        return product if product_type == "DesignProductType" else None

class References:
    count = 0

class Document:
    def __init__(self, name, creation_id):
        self.name = name
        self.creationId = creation_id
        self.products = Products()
        self.allDocumentReferences = References()
        self.isValid = True
        self.activations = 0
    def activate(self):
        self.activations += 1
        return True

class Documents:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

design = Design()
product = object()
target = Document("Undercut offline fixture", ${JSON.stringify(targetCreationId)})
peer = Document("Peer", "peer-document")
app = types.SimpleNamespace(
    documents=Documents([peer, target]),
    activeDocument=peer,
)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.core.Document = Document
adsk.core.Point3D = Point3D
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
adsk.fusion = types.ModuleType("adsk.fusion")
adsk.fusion.Design = Design
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(${JSON.stringify(nativeCode)}, "<undercut-native-offline>", "exec"), {})
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["activeIsPeer"] = app.activeDocument is peer
outcome["documentActivations"] = target.activations
print(json.dumps(outcome))
`;

const run = (
  data: JsonValue,
  pin: DocumentPin = document,
  actualCreationId = document.creationId
) => {
  const prepared = prepare(data, pin);
  const native = preparePinnedPython(
    prepared.request.code,
    pin,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(native.code, actualCreationId)],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const record = (value: unknown): Record<string, unknown> => {
  assert.ok(
    value !== null && typeof value === "object" && !Array.isArray(value)
  );
  return value as Record<string, unknown>;
};

const expectSuccess = (outcome: Record<string, unknown>) => {
  assert.equal(outcome["activeIsPeer"], true);
  assert.equal(outcome["documentActivations"], 0);
  assert.ok("result" in outcome, JSON.stringify(outcome));
  return record(outcome["result"]);
};

const assertEnvelope = (result: Record<string, unknown>) => {
  assert.deepEqual(
    Object.keys(result).sort(),
    [
      "affected",
      "associativity",
      "demoldable",
      "demoldableIsNotDraftAlone",
      "documentIdentity",
      "frame",
      "method",
      "operation",
      "provenance",
      "passed",
      "schemaVersion",
      "status",
      "success",
      "undercutCount",
      "undercutThreshold",
      "undercuts",
      "units",
      "warnings",
      "limitations",
    ].sort()
  );
  assert.equal(result["schemaVersion"], 1);
  assert.deepEqual(result["documentIdentity"], {
    name: document.name,
  });
  assert.deepEqual(result["units"], { length: "cm", angle: "deg" });
  assert.deepEqual(result["frame"], {
    space: "component",
    component: {
      token: "undercut-root-token",
      kind: "Component",
      name: "Root",
    },
  });
  assert.equal(result["associativity"], "snapshot");
  assert.deepEqual(result["warnings"], []);
  assert.deepEqual(result["provenance"], {
    requirement: "GM31",
    source: "docs/DFM.md",
  });
  assert.deepEqual(result["affected"], []);
  assert.deepEqual(result["limitations"], [
    "Draft/undercut/wall-thickness are computed from declared face and wall samples; native B-Rep ray sampling is a separate gated path.",
    "A positive draft alone never proves demoldability; parting lines, slides and mold flow are not solved.",
    "Wall thickness behind a void is reported as void-backed, not as material thickness.",
    "No mold-flow, thermal or CAE result is claimed.",
    "Declared face refs are snapshots; native refs must be revalidated after any topology change.",
  ]);
};

test("pinned directional undercut oracle detects negative signed draft", () => {
  // Expected direction/sign behavior comes from dfm_test.py at the pinned runtime SHA.
  const result = expectSuccess(
    run({
      faces: [
        {
          name: "lip",
          point: ["0 mm", "0 mm", "5 mm"],
          normal: [0, 0, -1],
        },
      ],
      pullDirections: [{ name: "eject", axis: [0, 0, 1] }],
      frame: "accepted-but-not-applied",
    })
  );

  assertEnvelope(result);
  assert.equal(result["operation"], "undercut.check");
  assert.equal(result["status"], "fail");
  assert.equal(result["success"], false);
  assert.equal(result["passed"], false);
  assert.equal(result["demoldable"], false);
  assert.equal(result["demoldableIsNotDraftAlone"], true);
  assert.equal(result["undercutCount"], 1);
  const undercuts = result["undercuts"];
  assert.ok(Array.isArray(undercuts));
  assert.equal(undercuts.length, 1);
  const undercut = record(undercuts[0]);
  assert.equal(undercut["face"], "lip");
  assert.equal(undercut["pull"], "eject");
  assert.equal(undercut["signedDraftUnits"], "deg");
  assert.equal(undercut["undercut"], true);
  assert.ok(Math.abs(Number(undercut["signedDraft"]) + 90) < 1e-12);
  const threshold = record(result["undercutThreshold"]);
  assert.equal(threshold["units"], "deg");
  assert.ok(Math.abs(Number(threshold["value"]) - 3) < 1e-12);
});

test("declared samples, bare pull axes and exact threshold boundary preserve oracle behavior", () => {
  const result = expectSuccess(
    run({
      schemaVersion: 1,
      faces: [
        {
          name: "boundary",
          point: ["0 mm", "0 mm", "5 mm"],
          normal: [0, 0, -2],
        },
      ],
      pullDirections: [[0, 0, 3]],
      undercutThreshold: "90 deg",
      frame: { label: "unused" },
    })
  );

  assertEnvelope(result);
  assert.equal(result["status"], "pass");
  assert.equal(result["passed"], true);
  assert.equal(result["undercutCount"], 0);
  assert.deepEqual(result["undercuts"], []);
  assert.equal(
    result["undercutThreshold"] && record(result["undercutThreshold"])["units"],
    "deg"
  );
  assert.ok(
    Math.abs(Number(record(result["undercutThreshold"])["value"]) - 90) < 1e-12
  );
});

test("named parameter angle expressions and pull-major ordering remain supported", () => {
  const result = expectSuccess(
    run({
      faces: [
        {
          name: "one",
          point: ["0 mm", "0 mm", "5 mm"],
          normal: [0, 0, -1],
        },
        {
          name: "two",
          point: ["1 mm", "0 mm", "5 mm"],
          normal: [0, 0, -1],
        },
      ],
      pullDirections: [
        { name: "first", axis: [0, 0, 1] },
        { name: "second", axis: [0, 0, 1] },
      ],
      undercutThreshold: "draft_limit",
    })
  );

  assertEnvelope(result);
  assert.equal(result["undercutCount"], 4);
  const undercuts = result["undercuts"];
  assert.ok(Array.isArray(undercuts));
  assert.deepEqual(
    undercuts.map((item) => {
      const row = record(item);
      return [row["pull"], row["face"]];
    }),
    [
      ["first", "one"],
      ["first", "two"],
      ["second", "one"],
      ["second", "two"],
    ]
  );
  assert.ok(
    Math.abs(Number(record(result["undercutThreshold"])["value"]) - 4) < 1e-12
  );
});

test("invalid inputs fail in the pinned validation order", () => {
  const badThresholdBeforeBadFace = run({
    faces: [{ normal: false }],
    pullDirections: [[0, 0, 1]],
    undercutThreshold: "-1 deg",
  });
  assert.match(String(badThresholdBeforeBadFace["error"]), /nonnegative/);

  const badFaceBeforeBadPull = run({
    faces: [{ point: ["bad length", "0 mm", "0 mm"], normal: false }],
    pullDirections: [{ axis: [0, 0, 0] }],
  });
  assert.match(
    String(badFaceBeforeBadPull["error"]),
    /Invalid or incompatible expression/
  );

  const badPointBeforeBadNormal = run({
    faces: [{ point: ["bad length", "0 mm", "0 mm"], normal: false }],
    pullDirections: [[0, 0, 1]],
  });
  assert.match(
    String(badPointBeforeBadNormal["error"]),
    /Invalid or incompatible expression/
  );
});

test("contract rejects missing, unsupported and malformed fields", () => {
  const invalidCases: Array<[JsonValue, RegExp]> = [
    [null, /Operation data must be an object/],
    [[], /Operation data must be an object/],
    [{ faces: [] }, /Missing inputs/],
    [
      {
        faces: [],
        pullDirections: [],
        method: "anything",
      },
      /unsupported inputs/,
    ],
    [
      {
        schemaVersion: 2,
        faces: [{ point: ["0 mm", "0 mm", "0 mm"], normal: [0, 0, 1] }],
        pullDirections: [[0, 0, 1]],
      },
      /schemaVersion 1/,
    ],
    [
      {
        faces: [],
        pullDirections: [[0, 0, 1]],
      },
      /faces must be a nonempty array/,
    ],
    [
      {
        faces: [{ point: ["0 mm", "0 mm", "0 mm"] }],
        pullDirections: [[0, 0, 1]],
      },
      /face 0 requires point and normal/,
    ],
    [
      {
        faces: [{ point: ["0 mm", "0 mm", "0 mm"], normal: [0, 0, 1] }],
        pullDirections: [],
      },
      /pullDirections must be a nonempty array/,
    ],
    [
      {
        faces: [{ point: ["0 mm", "0 mm", "0 mm"], normal: [0, 0, 1] }],
        pullDirections: [{}],
      },
      /pullDirection 0 requires an axis/,
    ],
    [
      {
        faces: [{ point: ["0 mm", "0 mm", "0 mm"], normal: [0, 0, 1] }],
        pullDirections: [[0, 0, 1]],
        undercutThreshold: -1,
      },
      /Dimension expressions must be nonempty strings/,
    ],
    [
      {
        faces: [{ point: ["0 mm", "0 mm", "0 mm"], normal: [0, 0, 1] }],
        pullDirections: [[0, 0, 1]],
        undercutThreshold: "-1 deg",
      },
      /undercutThreshold must be nonnegative/,
    ],
    [
      {
        faces: [{ point: ["0 mm", "0 mm", "0 mm"], normal: [true, 0, 1] }],
        pullDirections: [[0, 0, 1]],
      },
      /Direction must be three finite unitless numbers/,
    ],
    [
      {
        faces: [{ point: ["0 mm", "0 mm", "0 mm"], normal: [0, 0, 1] }],
        pullDirections: [[0, 0, 0]],
      },
      /Direction cannot be zero/,
    ],
  ];

  for (const [data, expected] of invalidCases) {
    const outcome = run(data);
    assert.match(String(outcome["error"]), expected);
    assert.equal(outcome["activeIsPeer"], true);
    assert.equal(outcome["documentActivations"], 0);
  }
});

test("Native exact-target guard rejects a changed document identity before execution", () => {
  const result = run(
    {
      faces: [
        {
          point: ["0 mm", "0 mm", "5 mm"],
          normal: [0, 0, -1],
        },
      ],
      pullDirections: [[0, 0, 1]],
    },
    document,
    "changed-target"
  );
  assert.match(String(result["error"]), /DOCUMENT_IDENTITY_MISMATCH/);
  assert.equal(result["activeIsPeer"], true);
  assert.equal(result["documentActivations"], 0);
});
