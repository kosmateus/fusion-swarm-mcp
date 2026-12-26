import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, planPayloadDependencies } from "../src/cad";
import { cadMethod } from "../src/cad/methods/measure-corridor";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";

const sourceRoot = resolve(__dirname, "../..");
const oracle = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/measure-corridor/oracle.json"),
    "utf8"
  )
) as {
  readonly sourceCommit: string;
  readonly sourceContract: {
    readonly declaration: { readonly path: string; readonly gitBlob: string };
    readonly handler: {
      readonly path: string;
      readonly gitBlob: string;
      readonly rule: string;
    };
    readonly historicalLiveAssertion: {
      readonly path: string;
      readonly scenario: string;
      readonly assertionLine: number;
      readonly assertedClearanceCm: number;
      readonly gitBlob: string;
    };
    readonly sourceDerivedMinimalExample: {
      readonly input: JsonValue;
      readonly expected: Readonly<Record<string, unknown>>;
    };
  };
  readonly cases: Readonly<
    Record<
      string,
      {
        readonly input: JsonValue;
        readonly expected: Readonly<Record<string, unknown>>;
      }
    >
  >;
};
const document: DocumentPin = {
  name: "Corridor offline fixture",
  creationId: "measure-corridor-offline",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "measure.corridor",
    data,
    document,
    requestId: "measure-corridor-offline",
  });

const offlineOwnerId = "offline-test-only:measure-corridor-176";

const pythonHarness = String.raw`
import contextlib, io, json, math, sys, types

request = json.load(sys.stdin)
trace = {"productLookups": [], "callerMutations": []}

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({
    "adsk": adsk,
    "adsk.core": adsk.core,
    "adsk.fusion": adsk.fusion
})

class UnitsManager:
    def isValidExpression(self, expression, units):
        parts = expression.strip().split()
        if len(parts) != 2:
            return False
        try:
            float(parts[0])
        except ValueError:
            return False
        return (units == "cm" and parts[1] in ("cm", "mm", "m")) or (
            units == "cm/cm" and parts[1] == "cm/cm"
        )
    def evaluateExpression(self, expression, units):
        parts = expression.strip().split()
        value, unit = float(parts[0]), parts[1]
        if unit == "mm":
            return value * 0.1
        if unit == "m":
            return value * 100.0
        return value

design = types.SimpleNamespace(unitsManager=UnitsManager())
class Design:
    @staticmethod
    def cast(value):
        return design if value is design else None
adsk.fusion.Design = Design

class Products:
    def __init__(self, document):
        self.document = document
    def itemByProductType(self, product_type):
        trace["productLookups"].append({
            "name": self.document.name,
            "creationId": self.document.creationId,
            "productType": product_type
        })
        return design if product_type == "DesignProductType" else None

class Document:
    def __init__(self, spec):
        self.name = spec["name"]
        self.creationId = spec["creationId"]
        self.ownerId = spec.get("ownerId")
        self.saved = spec.get("saved", False)
        file_id = spec.get("fileId")
        self.dataFile = (
            None if file_id is None else
            types.SimpleNamespace(id=file_id, versionNumber=spec.get("version", 1))
        )
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.products = Products(self)
    def save(self, *args):
        trace["callerMutations"].append("save")
        raise AssertionError("offline caller attempted document save")
    def close(self, *args):
        trace["callerMutations"].append("close")
        raise AssertionError("offline caller attempted document close")
    def activate(self):
        trace["callerMutations"].append("activate")
        app.activeDocument = self
        return True

class Documents:
    def __init__(self, values):
        self.values = values
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]
    def remove(self, document):
        trace["callerMutations"].append("remove")
        self.values.remove(document)
    def add(self, *args):
        trace["callerMutations"].append("add")
        raise AssertionError("offline caller attempted document creation")

expected = request["expectedDocument"]
documents = Documents([Document(item) for item in request["actualDocuments"]])
peer = documents.item(0)
app = types.SimpleNamespace(documents=documents, activeDocument=peer)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
def exact_target(document):
    return (
        document.name == expected["name"]
        and document.creationId == expected["creationId"]
    )
def identity_snapshot(document):
    return {
        "name": document.name,
        "creationId": document.creationId,
        "ownerId": document.ownerId,
        "saved": document.saved,
        "fileId": document.dataFile.id if document.dataFile else None
    }
anchor_before = [
    identity_snapshot(item) for item in documents.values
    if not exact_target(item)
]
captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(request["code"], "<measure-corridor-payload>", "exec"), globals())
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
targets = [item for item in documents.values if exact_target(item)]
outcome["activeIsPeer"] = app.activeDocument is peer
outcome["trace"] = trace
outcome["readback"] = {
    "exactTargetCount": len(targets),
    "target": identity_snapshot(targets[0]) if len(targets) == 1 else None,
    "anchorBefore": anchor_before,
    "anchorAfter": [
        identity_snapshot(item) for item in documents.values
        if not exact_target(item)
    ]
}
cleanup_owner = request.get("cleanupOwnerId")
if cleanup_owner is None:
    outcome["offlineCleanup"] = None
else:
    owned_unsaved = [
        item for item in documents.values
        if exact_target(item)
        and item.ownerId == cleanup_owner
        and not item.saved
        and item.dataFile is None
    ]
    if len(owned_unsaved) == 1:
        removed = identity_snapshot(owned_unsaved[0])
        documents.values.remove(owned_unsaved[0])
        outcome["offlineCleanup"] = {
            "performed": True,
            "removed": removed,
            "remaining": [identity_snapshot(item) for item in documents.values]
        }
    else:
        outcome["offlineCleanup"] = {
            "performed": False,
            "candidateCount": len(owned_unsaved),
            "remaining": [identity_snapshot(item) for item in documents.values]
        }
outcome["exactTargetsAfterOfflineCleanup"] = sum(
    1 for item in documents.values if exact_target(item)
)
print(json.dumps(outcome))
`;

type OfflineDocument = {
  readonly name: string;
  readonly creationId: string;
  readonly ownerId: string;
  readonly saved: boolean;
  readonly fileId: string | null;
};

const runPython = (
  code: string,
  options: {
    readonly actualDocuments?: readonly OfflineDocument[];
    readonly expectedDocument?: DocumentPin;
    readonly cleanupOwnerId?: string;
  } = {}
): Record<string, unknown> => {
  const actualDocuments = options.actualDocuments ?? [
    {
      name: "Peer",
      creationId: "measure-corridor-peer",
      ownerId: "offline-test-only:anchor",
      saved: false,
      fileId: null,
    },
    {
      name: document.name,
      creationId: document.creationId,
      ownerId: offlineOwnerId,
      saved: false,
      fileId: null,
    },
  ];
  const result = spawnSync(
    process.env["FMCAD_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({
        code,
        expectedDocument: options.expectedDocument ?? document,
        actualDocuments,
        ...(options.cleanupOwnerId === undefined
          ? {}
          : { cleanupOwnerId: options.cleanupOwnerId }),
      }),
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const functions = (source: string): string[] =>
  [...source.matchAll(/^def (_measure_corridor_[A-Za-z_0-9]+)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

const assertOracleValue = (
  actual: unknown,
  expected: unknown,
  subject: string
): void => {
  if (typeof expected === "number") {
    assert.equal(typeof actual, "number", subject);
    if (typeof actual === "number")
      assert.ok(Math.abs(actual - expected) <= 1e-12, subject);
    return;
  }
  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual), subject);
    if (!Array.isArray(actual)) return;
    assert.equal(actual.length, expected.length, subject);
    for (const [index, value] of expected.entries())
      assertOracleValue(actual[index], value, `${subject}[${index}]`);
    return;
  }
  if (
    expected !== null &&
    typeof expected === "object" &&
    !Array.isArray(expected)
  ) {
    assert.ok(
      actual !== null && typeof actual === "object" && !Array.isArray(actual),
      subject
    );
    if (actual === null || typeof actual !== "object" || Array.isArray(actual))
      return;
    for (const [key, value] of Object.entries(expected))
      assertOracleValue(
        (actual as Record<string, unknown>)[key],
        value,
        `${subject}.${key}`
      );
    return;
  }
  assert.deepEqual(actual, expected, subject);
};

const rootsFor = (data: JsonValue): readonly string[] => {
  const input = { data, document };
  return typeof cadMethod.roots === "function"
    ? cadMethod.roots(input)
    : cadMethod.roots;
};

const conditionsFor = (): Readonly<Record<string, boolean>> =>
  typeof cadMethod.conditions === "function"
    ? cadMethod.conditions({ data: {}, document })
    : cadMethod.conditions;

const symbolsFor = (data: JsonValue): readonly string[] =>
  planPayloadDependencies(
    cadMethod.definitions,
    rootsFor(data),
    conditionsFor()
  );

const checkAdmission = async (code: string): Promise<void> => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  try {
    await admission.check(admission.prepare(code));
  } catch (error: unknown) {
    const detail =
      error instanceof Error && "pythonCheck" in error
        ? error.pythonCheck
        : error;
    throw new Error(JSON.stringify(detail, null, 2), { cause: error });
  }
};

const expectedFunctions = {
  empty: [
    "_measure_corridor_distance",
    "_measure_corridor_length",
    "_measure_corridor_point",
  ],
  obstacles: [
    "_measure_corridor_distance",
    "_measure_corridor_dot",
    "_measure_corridor_length",
    "_measure_corridor_obstacle_point",
    "_measure_corridor_point",
    "_measure_corridor_polyline_distance",
  ],
  sections: [
    "_measure_corridor_distance",
    "_measure_corridor_length",
    "_measure_corridor_point",
    "_measure_corridor_point_at_station",
  ],
  both: [
    "_measure_corridor_distance",
    "_measure_corridor_dot",
    "_measure_corridor_length",
    "_measure_corridor_obstacle_point",
    "_measure_corridor_point",
    "_measure_corridor_point_at_station",
    "_measure_corridor_polyline_distance",
  ],
} as const;

test("measure.corridor preserves the pinned clearance oracle", async () => {
  const fixture = oracle.cases["clearance"];
  assert.ok(fixture);
  const prepared = prepare(fixture.input);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.equal(prepared.request.code, prepared.artifact.script);
  assert.equal(prepared.sourceHash, prepared.artifact.sha256);
  assert.equal(
    createHash("sha256").update(prepared.request.code, "utf8").digest("hex"),
    prepared.artifact.sha256
  );
  assert.deepEqual(
    functions(prepared.artifact.script),
    expectedFunctions.obstacles
  );
  await checkAdmission(prepared.artifact.script);

  const outcome = runPython(prepared.artifact.script);
  assert.equal("error" in outcome, false, JSON.stringify(outcome));
  const result = outcome["result"] as Record<string, unknown>;
  for (const [key, value] of Object.entries(fixture.expected))
    assertOracleValue(result[key], value, key);
  assert.equal(result["operation"], "measure.corridor");
  assert.deepEqual(result["documentIdentity"], { name: document.name });
  assert.equal(result["success"], true);
  assert.equal(result["status"], "pass");
  assert.equal(outcome["activeIsPeer"], true);
});

test("the pinned handler and historical live assertion discrepancy is recorded without changing the source oracle", async () => {
  assert.equal(oracle.sourceCommit, "d4d5b6d127a89b9b05b325f235b4a56e478176ab");
  assert.equal(
    oracle.sourceContract.handler.path,
    "runtime/python/fmcad/adapters/fusion/containment.py#_measure_corridor"
  );
  assert.equal(
    oracle.sourceContract.historicalLiveAssertion.path,
    "tests/live-engineering-analytics.js"
  );
  assert.equal(
    oracle.sourceContract.historicalLiveAssertion.assertionLine,
    409
  );
  assert.equal(
    oracle.sourceContract.historicalLiveAssertion.assertedClearanceCm,
    0.1
  );
  const fixture = oracle.sourceContract.sourceDerivedMinimalExample;
  const prepared = prepare(fixture.input);
  const outcome = runPython(prepared.artifact.script);
  assert.equal("errorType" in outcome, false, JSON.stringify(outcome));
  const result = outcome["result"] as Record<string, unknown>;
  for (const [key, value] of Object.entries(fixture.expected))
    assertOracleValue(result[key], value, key);
  const occupancy = result["occupancy"] as Record<string, unknown>[];
  assert.equal(occupancy[0]?.["distanceToCenterline"], 0);
  assert.equal(occupancy[0]?.["clearance"], -0.2);
  assert.equal(occupancy[0]?.["intrudes"], true);

  const nativeMetadataInput = {
    ...(fixture.input as Record<string, JsonValue>),
    method: "native",
  };
  const nativeMetadataOutcome = runPython(
    prepare(nativeMetadataInput).artifact.script
  );
  assert.equal("errorType" in nativeMetadataOutcome, false);
  const nativeMetadataResult = nativeMetadataOutcome["result"] as Record<
    string,
    unknown
  >;
  assertOracleValue(
    nativeMetadataResult["occupancy"],
    fixture.expected["occupancy"],
    "native metadata retains pinned point-obstacle behavior"
  );
});

test("measure.corridor reports normal-section station interpolation", async () => {
  const fixture = oracle.cases["sections"];
  assert.ok(fixture);
  const prepared = prepare(fixture.input);
  assert.deepEqual(functions(prepared.artifact.script), expectedFunctions.both);
  await checkAdmission(prepared.artifact.script);
  const outcome = runPython(prepared.artifact.script);
  assert.equal("error" in outcome, false, JSON.stringify(outcome));
  const result = outcome["result"] as Record<string, unknown>;
  for (const [key, value] of Object.entries(fixture.expected))
    assertOracleValue(result[key], value, key);
});

test("empty optional inputs omit obstacle and section code from the actual payload", async () => {
  const fixture = oracle.cases["empty"];
  assert.ok(fixture);
  const prepared = prepare(fixture.input);
  assert.deepEqual(
    functions(prepared.artifact.script),
    expectedFunctions.empty
  );
  assert.doesNotMatch(
    prepared.artifact.script,
    /polyline_distance|point_at_station|TemporaryBRepManager|PointContainment|clearances|minimum_clearance|intrusion_count|for obstacle in |for section_value in /
  );
  await checkAdmission(prepared.artifact.script);
  const outcome = runPython(prepared.artifact.script);
  assert.equal("error" in outcome, false, JSON.stringify(outcome));
  const result = outcome["result"] as Record<string, unknown>;
  for (const [key, value] of Object.entries(fixture.expected))
    assertOracleValue(result[key], value, key);
});

test("sections without obstacles omit the polyline clearance closure", async () => {
  const fixture = oracle.cases["sections"];
  assert.ok(fixture);
  const prepared = prepare({
    path: [
      ["0 mm", "0 mm", "0 mm"],
      ["20 mm", "0 mm", "0 mm"],
    ],
    radius: "2 mm",
    sections: [{ station: "10 mm" }],
  });
  assert.deepEqual(
    functions(prepared.artifact.script),
    expectedFunctions.sections
  );
  assert.doesNotMatch(
    prepared.artifact.script,
    /polyline_distance|_measure_corridor_dot|clearances|minimum_clearance|intrusion_count|for obstacle in /
  );
  await checkAdmission(prepared.artifact.script);
  const outcome = runPython(prepared.artifact.script);
  assert.equal("error" in outcome, false, JSON.stringify(outcome));
  const result = outcome["result"] as Record<string, unknown>;
  assert.deepEqual(result["sections"], fixture.expected["sections"]);
  assert.deepEqual(result["occupancy"], []);
});

test("minimum clearance without obstacles keeps only its required scalar calculation", async () => {
  const prepared = prepare({
    path: [
      ["0 mm", "0 mm", "0 mm"],
      ["20 mm", "0 mm", "0 mm"],
    ],
    radius: "2 mm",
    minimumClearance: "1.5 mm",
  });
  assert.deepEqual(
    functions(prepared.artifact.script),
    expectedFunctions.empty
  );
  assert.doesNotMatch(
    prepared.artifact.script,
    /minimum_clearance|intrusion_count|for obstacle in /
  );
  await checkAdmission(prepared.artifact.script);
  const outcome = runPython(prepared.artifact.script);
  assert.equal("error" in outcome, false, JSON.stringify(outcome));
  const result = outcome["result"] as Record<string, unknown>;
  assert.ok(Math.abs(Number(result["minimumClearance"]) - 0.15) <= 1e-12);
  assert.equal(result["minClearance"], null);
  assert.equal(result["intrusions"], 0);
});

test("the input-specific closure excludes containment-family and native helpers", () => {
  const fixture = oracle.cases["clearance"];
  assert.ok(fixture);
  const symbols = symbolsFor(fixture.input);
  assert.ok(symbols.includes("_measure_corridor_polyline_distance"));
  assert.ok(symbols.includes("_measure_corridor_dot"));
  assert.ok(!symbols.includes("_measure_corridor_point_at_station"));
  assert.ok(!symbols.some((symbol) => /contains|region|native/i.test(symbol)));

  const prepared = prepare(fixture.input);
  assert.doesNotMatch(
    prepared.artifact.script,
    /_measure_contains|_measure_region|adsk\.fusion\.(?:BRep|PointContainment|TemporaryBRepManager)/
  );

  assert.throws(
    () =>
      planPayloadDependencies(
        cadMethod.definitions.filter(
          ({ symbol }) => symbol !== "_measure_corridor_dot"
        ),
        rootsFor(fixture.input),
        conditionsFor()
      ),
    /Missing payload definition: _measure_corridor_dot/
  );
});

test("measure.corridor rejects unsupported fields and invalid required geometry before preparation", () => {
  assert.throws(
    () => prepare({ path: [], radius: "2 mm", extra: true }),
    /unsupported inputs/
  );
  assert.throws(
    () => prepare({ path: [["0 mm", "0 mm", "0 mm"]], radius: "2 mm" }),
    /at least two waypoints/
  );
  const zeroRadius = prepare({
    path: [
      ["0 mm", "0 mm", "0 mm"],
      ["10 mm", "0 mm", "0 mm"],
    ],
    radius: "0 mm",
  });
  const zeroRadiusOutcome = runPython(zeroRadius.artifact.script);
  assert.equal(zeroRadiusOutcome["errorType"], "ValueError");
  assert.match(String(zeroRadiusOutcome["error"]), /radius must be positive/);
});

test("section range and malformed obstacle errors execute in the admitted payload", () => {
  const fixture = oracle.cases["sections"];
  assert.ok(fixture);
  const tooFar = {
    ...(fixture.input as Record<string, JsonValue>),
    sections: [{ station: "21 mm" }],
  };
  const tooFarOutcome = runPython(prepare(tooFar).artifact.script);
  assert.equal(tooFarOutcome["errorType"], "ValueError");
  assert.match(
    String(tooFarOutcome["error"]),
    /section station out of route range/
  );

  const malformedObstacle = {
    path: [
      ["0 mm", "0 mm", "0 mm"],
      ["10 mm", "0 mm", "0 mm"],
    ],
    radius: "2 mm",
    obstacles: [{ point: ["1 mm", "2 mm"] }],
  };
  const malformedOutcome = runPython(
    prepare(malformedObstacle).artifact.script
  );
  assert.equal(malformedOutcome["errorType"], "ValueError");
  assert.match(String(malformedOutcome["error"]), /three length expressions/);
});

test("the public document pin rejects a same-name document with another creation ID", () => {
  const fixture = oracle.cases["empty"];
  assert.ok(fixture);
  const outcome = runPython(prepare(fixture.input).artifact.script, {
    actualDocuments: [
      {
        name: document.name,
        creationId: "different-corridor-document",
        ownerId: offlineOwnerId,
        saved: false,
        fileId: null,
      },
    ],
  });
  assert.equal(outcome["errorType"], "ValueError");
  assert.match(String(outcome["error"]), /doc-id mismatch/);
});

test("owned unsaved offline readback and guarded cleanup preserve anchors", () => {
  const prepared = prepare(oracle.cases["empty"]!.input);
  const anchors: OfflineDocument[] = [
    {
      name: "Peer anchor",
      creationId: "measure-corridor-peer",
      ownerId: "offline-test-only:peer-anchor",
      saved: false,
      fileId: null,
    },
    {
      name: "Saved lookalike anchor",
      creationId: "measure-corridor-lookalike",
      ownerId: "offline-test-only:lookalike-anchor",
      saved: true,
      fileId: "offline-anchor-file",
    },
  ];
  const target: OfflineDocument = {
    name: document.name,
    creationId: document.creationId,
    ownerId: offlineOwnerId,
    saved: false,
    fileId: null,
  };
  const outcome = runPython(prepared.artifact.script, {
    actualDocuments: [...anchors, target],
    cleanupOwnerId: offlineOwnerId,
  });
  assert.equal("errorType" in outcome, false, JSON.stringify(outcome));
  assert.deepEqual(outcome["readback"], {
    exactTargetCount: 1,
    target,
    anchorBefore: anchors,
    anchorAfter: anchors,
  });
  assert.equal(outcome["activeIsPeer"], true);
  assert.deepEqual(outcome["trace"], {
    productLookups: [
      {
        name: target.name,
        creationId: target.creationId,
        productType: "DesignProductType",
      },
    ],
    callerMutations: [],
  });
  assert.deepEqual(outcome["offlineCleanup"], {
    performed: true,
    removed: target,
    remaining: anchors,
  });
  assert.equal(outcome["exactTargetsAfterOfflineCleanup"], 0);
  assert.doesNotMatch(
    prepared.request.code,
    /\.save(?:As)?\s*\(|\.close\s*\(|\.deleteMe\s*\(|documents\.(?:add|remove)\s*\(|cloudSave/i
  );
});

test("offline cleanup guard refuses foreign or saved targets", () => {
  const code = prepare(oracle.cases["empty"]!.input).artifact.script;
  for (const target of [
    {
      name: document.name,
      creationId: document.creationId,
      ownerId: "offline-test-only:foreign-owner",
      saved: false,
      fileId: null,
    },
    {
      name: document.name,
      creationId: document.creationId,
      ownerId: offlineOwnerId,
      saved: true,
      fileId: "offline-saved-target",
    },
  ]) {
    const outcome = runPython(code, {
      actualDocuments: [
        {
          name: "Peer anchor",
          creationId: "measure-corridor-peer",
          ownerId: "offline-test-only:peer-anchor",
          saved: false,
          fileId: null,
        },
        target,
      ],
      cleanupOwnerId: offlineOwnerId,
    });
    assert.deepEqual(outcome["offlineCleanup"], {
      performed: false,
      candidateCount: 0,
      remaining: [
        {
          name: "Peer anchor",
          creationId: "measure-corridor-peer",
          ownerId: "offline-test-only:peer-anchor",
          saved: false,
          fileId: null,
        },
        target,
      ],
    });
    assert.equal(outcome["exactTargetsAfterOfflineCleanup"], 1);
  }
});
