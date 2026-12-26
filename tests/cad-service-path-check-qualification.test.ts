import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/service-path-check";
import { decodeOperationRequest } from "../src/contracts";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { decodeBrokerIpcRequest } from "../src/ipc/protocol";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

type ClearanceExpectation =
  | { readonly all: number | null; readonly length: number }
  | { readonly values: readonly (number | null)[] };

interface QualificationCase {
  readonly id: string;
  readonly input: JsonValue;
  readonly expected: {
    readonly status: "pass" | "fail";
    readonly success: boolean;
    readonly feasible: boolean;
    readonly blocked: boolean;
    readonly minClearance: number | null;
    readonly blockers: readonly string[];
    readonly samples: number;
    readonly clearanceAtStations: ClearanceExpectation;
    readonly sweptBounds: {
      readonly min: readonly [number, number];
      readonly max: readonly [number, number];
    };
    readonly withdrawalDistance: number;
  };
}

interface CapturePin {
  readonly caseId: string;
  readonly callerSource: string;
  readonly nativeWire: string;
  readonly publicIpcFrame: string;
  readonly rpcBody: string;
}

interface QualificationPacket {
  readonly schema: "service-path-check.offline-qualification.v1";
  readonly qualification: "OFFLINE_ONLY_NOT_QUALIFIED";
  readonly document: {
    readonly name: string;
    readonly creationId: string;
    readonly ownerId: string;
    readonly saved: false;
    readonly fileId: null;
  };
  readonly protectedAnchor: {
    readonly name: string;
    readonly creationId: string;
    readonly marker: string;
  };
  readonly oracle: {
    readonly notDerivedFromGeneratedPayload: boolean;
    readonly liveFusionReadback: string;
  };
  readonly commonResult: Record<string, unknown>;
  readonly cases: readonly QualificationCase[];
  readonly offlineCaptures: {
    readonly kind: string;
    readonly sha256Pins: readonly CapturePin[];
    readonly actualTransportProof: false;
  };
}

const sourceRoot = resolve(__dirname, "../..");
const packet = JSON.parse(
  readFileSync(
    resolve(
      sourceRoot,
      "tests/fixtures/service-path-check/offline-qualification.json"
    ),
    "utf8"
  )
) as QualificationPacket;
const document: DocumentPin = {
  name: packet.document.name,
  creationId: packet.document.creationId,
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const digest = (value: string | Buffer): string =>
  createHash("sha256").update(value).digest("hex");

const expectedResult = (item: QualificationCase): Record<string, unknown> => {
  const clearanceAtStations = item.expected.clearanceAtStations;
  const expandedClearances =
    "values" in clearanceAtStations
      ? [...clearanceAtStations.values]
      : Array.from(
          { length: clearanceAtStations.length },
          () => clearanceAtStations.all
        );
  return {
    ...packet.commonResult,
    ...item.expected,
    clearanceAtStations: expandedClearances,
  };
};

const assertOracleValue = (
  actual: unknown,
  expected: unknown,
  path = "$"
): void => {
  if (typeof actual === "number" && typeof expected === "number") {
    assert.ok(
      Math.abs(actual - expected) <= 1e-12,
      `${path}: expected ${expected}, received ${actual}`
    );
    return;
  }
  if (Array.isArray(actual) && Array.isArray(expected)) {
    assert.equal(actual.length, expected.length, `${path}.length`);
    actual.forEach((value, index) =>
      assertOracleValue(value, expected[index], `${path}[${index}]`)
    );
    return;
  }
  if (
    actual !== null &&
    expected !== null &&
    typeof actual === "object" &&
    typeof expected === "object"
  ) {
    const actualRecord = actual as Record<string, unknown>;
    const expectedRecord = expected as Record<string, unknown>;
    assert.deepEqual(
      Object.keys(actualRecord).sort(),
      Object.keys(expectedRecord).sort(),
      `${path} keys`
    );
    for (const key of Object.keys(expectedRecord))
      assertOracleValue(
        actualRecord[key],
        expectedRecord[key],
        `${path}.${key}`
      );
    return;
  }
  assert.deepEqual(actual, expected, path);
};

const pythonHarness = String.raw`
import contextlib, io, json, sys, types

code = json.loads(sys.argv[1])
settings = json.loads(sys.argv[2])

class UnitsManager:
    def __init__(self):
        self.expression_calls = 0
        self.target = None
    def isValidExpression(self, expression, units):
        parts = expression.strip().split()
        if len(parts) not in (1, 2):
            return False
        try:
            float(parts[0])
        except ValueError:
            return False
        if len(parts) == 1:
            return units == "cm/cm"
        return (units == "cm" and parts[1] in ("cm", "mm", "m")) or (
            units == "cm/cm" and parts[1] == "cm/cm"
        )
    def evaluateExpression(self, expression, units):
        self.expression_calls += 1
        parts = expression.strip().split()
        value = float(parts[0])
        unit = parts[1] if len(parts) == 2 else None
        if unit == "mm":
            value *= 0.1
        elif unit == "m":
            value *= 100.0
        if settings.get("mutateIdentity") and self.expression_calls == 1:
            self.target.creationId = "offline-service-path-check-mutated"
        return value

class Document:
    def __init__(self, name, creation_id, marker, design):
        self.name = name
        self.creationId = creation_id
        self.marker = marker
        self.products = types.SimpleNamespace(
            itemByProductType=lambda kind: design if kind == "DesignProductType" else None
        )
        self.isValid = True
        self.saved = False
        self.dataFile = None
        self.close_calls = []
        self.save_calls = 0
        self.activate_calls = 0
    def close(self, do_save):
        self.close_calls.append(do_save)
        self.isValid = False
        return True
    def save(self, *args):
        self.save_calls += 1
    def activate(self):
        self.activate_calls += 1
        return True
    def snapshot(self):
        return {
            "name": self.name,
            "creationId": self.creationId,
            "marker": self.marker,
            "saved": self.saved,
            "hasDataFile": self.dataFile is not None,
            "closeCalls": list(self.close_calls),
            "saveCalls": self.save_calls,
            "activateCalls": self.activate_calls,
        }

units_manager = UnitsManager()
design = types.SimpleNamespace(unitsManager=units_manager, rootComponent=object())
target = Document(
    settings["document"]["name"],
    settings["document"]["creationId"],
    "owned-unsaved-fixture",
    design,
)
units_manager.target = target
anchor = Document(
    settings["protectedAnchor"]["name"],
    settings["protectedAnchor"]["creationId"],
    settings["protectedAnchor"]["marker"],
    design,
)
documents = [target, anchor]
if settings.get("duplicateTarget"):
    documents.append(
        Document(
            settings["document"]["name"],
            settings["document"]["creationId"],
            "duplicate-target",
            design,
        )
    )
app = types.SimpleNamespace(
    documents=types.SimpleNamespace(
        count=len(documents),
        item=lambda index: documents[index],
    ),
    activeDocument=anchor,
)

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
adsk.fusion.Design = types.SimpleNamespace(
    cast=lambda value: design if value is design else None
)
sys.modules.update(
    {"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion}
)

anchor_before = anchor.snapshot()
scope = {}
outcome = {}
if settings["ownerId"] != settings["expectedOwnerId"]:
    outcome = {"errorType": "FIXTURE_OWNER_MISMATCH"}
else:
    captured = io.StringIO()
    try:
        with contextlib.redirect_stdout(captured):
            exec(compile(code, "<service-path-check-offline-native>", "exec"), scope)
        outcome["result"] = json.loads(captured.getvalue())
    except Exception as error:
        outcome["errorType"] = type(error).__name__
        outcome["error"] = str(error)

selected = scope.get("_swarm_document")
matches = [
    doc for doc in documents
    if doc.name == settings["document"]["name"]
    and doc.creationId == settings["document"]["creationId"]
]
cleanup_allowed = (
    settings["ownerId"] == settings["expectedOwnerId"]
    and selected is target
    and len(matches) == 1
    and target.isValid
    and not target.saved
    and target.dataFile is None
)
target_before_cleanup = {
    "name": target.name,
    "creationId": target.creationId,
    "isValid": target.isValid,
    "saved": target.saved,
    "hasDataFile": target.dataFile is not None,
}
active_creation_id_before_cleanup = app.activeDocument.creationId
if cleanup_allowed:
    target.close(False)

receipt = None
if isinstance(scope.get("_mcp_result"), str):
    try:
        receipt = json.loads(scope["_mcp_result"])
    except Exception:
        pass
outcome["receipt"] = receipt
outcome["readback"] = {
    "selectedIsOwnedTarget": selected is target,
    "targetBeforeCleanup": target_before_cleanup,
    "targetAfterCleanup": {
        "name": target.name,
        "creationId": target.creationId,
        "isValid": target.isValid,
        "saved": target.saved,
        "hasDataFile": target.dataFile is not None,
    },
    "activeCreationId": active_creation_id_before_cleanup,
    "fixtureOwnerAccepted": settings["ownerId"] == settings["expectedOwnerId"],
    "cleanupGuardAccepted": cleanup_allowed,
    "targetCloseCalls": list(target.close_calls),
    "targetSaveCalls": target.save_calls,
    "targetActivateCalls": target.activate_calls,
    "protectedAnchorBefore": anchor_before,
    "protectedAnchorAfter": anchor.snapshot(),
    "expressionCalls": units_manager.expression_calls,
}
print(json.dumps(outcome))
`;

const runNative = (
  code: string,
  overrides: {
    readonly ownerId?: string;
    readonly expectedOwnerId?: string;
    readonly duplicateTarget?: boolean;
    readonly mutateIdentity?: boolean;
  } = {}
): Record<string, unknown> => {
  const settings = {
    document: packet.document,
    protectedAnchor: packet.protectedAnchor,
    ownerId: overrides.ownerId ?? packet.document.ownerId,
    expectedOwnerId: overrides.expectedOwnerId ?? packet.document.ownerId,
    duplicateTarget: overrides.duplicateTarget ?? false,
    mutateIdentity: overrides.mutateIdentity ?? false,
  };
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      pythonHarness,
      JSON.stringify(code),
      JSON.stringify(settings),
    ],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1_048_576 }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const prepare = (item: QualificationCase) =>
  runtime.prepare({
    operation: "service.path-check",
    data: item.input,
    document,
    requestId: `offline-${item.id}`,
  });

const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

for (const item of packet.cases) {
  test(`offline qualification: ${item.id}`, async (t: TestContext) => {
    const prepared = prepare(item);
    const caller = prepared.request.code;
    const native = preparePinnedPython(
      caller,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );

    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.equal(native.sourceHash, prepared.sourceHash);
    assert.equal(native.sourceHash, digest(caller));
    assert.equal(native.wireHash, digest(native.code));
    assert.doesNotMatch(caller, /\.close\s*\(|\.save\s*\(/);
    assert.doesNotMatch(native.code, /\.close\s*\(|\.save\s*\(/);
    await admission.check(admission.prepare(native.admissionCode));

    const outcome = runNative(native.code);
    assert.equal(outcome["errorType"], undefined, String(outcome["error"]));
    assertOracleValue(outcome["result"], expectedResult(item));
    const receipt = outcome["receipt"] as Record<string, unknown>;
    assert.equal(receipt["swarmSourceHash"], native.sourceHash);
    assert.ok(Number.isSafeInteger(receipt["pid"]));
    assert.deepEqual(receipt["document"], {
      name: packet.document.name,
      creationId: packet.document.creationId,
    });
    assert.equal(receipt["returnValue"], null);

    const readback = outcome["readback"] as Record<string, unknown>;
    assert.equal(readback["selectedIsOwnedTarget"], true);
    assert.deepEqual(readback["targetBeforeCleanup"], {
      name: packet.document.name,
      creationId: packet.document.creationId,
      isValid: true,
      saved: false,
      hasDataFile: false,
    });
    assert.deepEqual(readback["targetAfterCleanup"], {
      name: packet.document.name,
      creationId: packet.document.creationId,
      isValid: false,
      saved: false,
      hasDataFile: false,
    });
    assert.equal(
      readback["activeCreationId"],
      packet.protectedAnchor.creationId
    );
    assert.equal(readback["fixtureOwnerAccepted"], true);
    assert.equal(readback["cleanupGuardAccepted"], true);
    assert.deepEqual(readback["targetCloseCalls"], [false]);
    assert.equal(readback["targetSaveCalls"], 0);
    assert.equal(readback["targetActivateCalls"], 0);
    assert.deepEqual(
      readback["protectedAnchorAfter"],
      readback["protectedAnchorBefore"]
    );
    assert.deepEqual(readback["protectedAnchorAfter"], {
      name: packet.protectedAnchor.name,
      creationId: packet.protectedAnchor.creationId,
      marker: packet.protectedAnchor.marker,
      saved: false,
      hasDataFile: false,
      closeCalls: [],
      saveCalls: 0,
      activateCalls: 0,
    });

    const operation = decodeOperationRequest({
      requestId: `offline-${item.id}`,
      operation: "service.path-check",
      data: item.input,
      document,
    });
    const publicFrame = {
      version: 1,
      method: "cad-submit",
      clientId: "offline-service-path-check-client",
      input: operation,
    } as const;
    assert.deepEqual(decodeBrokerIpcRequest(publicFrame), publicFrame);
    assert.equal("code" in publicFrame.input, false);
    assert.equal("sourceHash" in publicFrame.input, false);
    const publicIpcBytes = Buffer.from(`${JSON.stringify(publicFrame)}\n`);
    const rpcPayload = {
      jsonrpc: "2.0",
      id: `offline-${item.id}`,
      method: "tools/call",
      params: {
        name: "execute_python",
        arguments: { code: native.code, persistent: false },
      },
    };
    const rpcBytes = Buffer.from(JSON.stringify(rpcPayload));
    const captureHashes = {
      caseId: item.id,
      callerSource: digest(caller),
      nativeWire: digest(native.code),
      publicIpcFrame: digest(publicIpcBytes),
      rpcBody: digest(rpcBytes),
    };
    const capturePin = packet.offlineCaptures.sha256Pins.find(
      ({ caseId }) => caseId === item.id
    );
    assert.ok(capturePin, `missing capture pins for ${item.id}`);
    assert.deepEqual(captureHashes, capturePin);
    assert.equal(captureHashes.callerSource, prepared.sourceHash);
    assert.equal(captureHashes.nativeWire, native.wireHash);
    t.diagnostic(JSON.stringify(captureHashes));
  });
}

test("offline qualification input validation covers rejected and nonpositive values", async () => {
  const base = packet.cases[0]!.input;
  assert.ok(base !== null && typeof base === "object" && !Array.isArray(base));
  const input = base as Record<string, JsonValue>;
  const rejected: readonly {
    readonly id: string;
    readonly data: JsonValue;
    readonly message: RegExp;
  }[] = [
    {
      id: "zero direction",
      data: { ...input, direction: [0, 0] },
      message: /direction cannot be zero/,
    },
    {
      id: "zero samples",
      data: { ...input, samples: 0 },
      message: /samples must be a positive integer/,
    },
    {
      id: "unsupported input",
      data: { ...input, unsupported: true },
      message: /unsupported inputs/,
    },
    {
      id: "unsupported schema version",
      data: { ...input, schemaVersion: 2 },
      message: /schemaVersion 1 is required/,
    },
  ];
  for (const invalid of rejected)
    assert.throws(
      () =>
        runtime.prepare({
          operation: "service.path-check",
          data: invalid.data,
          document,
          requestId: `offline-reject-${invalid.id}`,
        }),
      invalid.message,
      invalid.id
    );

  const zeroDistance = runtime.prepare({
    operation: "service.path-check",
    data: { ...input, distance: "0 mm" },
    document,
    requestId: "offline-zero-distance",
  });
  const native = preparePinnedPython(
    zeroDistance.request.code,
    zeroDistance.request.document,
    zeroDistance.request.resultMode,
    zeroDistance.request.activateDocument,
    zeroDistance.request.documentBinding,
    [],
    zeroDistance.typeCheckPrelude
  );
  await admission.check(admission.prepare(native.admissionCode));
  const outcome = runNative(native.code);
  assert.equal(outcome["errorType"], "ValueError");
  assert.equal(outcome["error"], "distance must be positive");
  const readback = outcome["readback"] as Record<string, unknown>;
  assert.equal(readback["selectedIsOwnedTarget"], true);
  assert.equal(readback["cleanupGuardAccepted"], true);
  assert.deepEqual(readback["targetCloseCalls"], [false]);
  assert.equal(readback["targetSaveCalls"], 0);
});

test("offline fixture owner mismatch prevents execution and guarded close", () => {
  const prepared = prepare(packet.cases[0]!);
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const outcome = runNative(native.code, {
    ownerId: "offline-unowned-fixture",
  });
  assert.equal(outcome["errorType"], "FIXTURE_OWNER_MISMATCH");
  const readback = outcome["readback"] as Record<string, unknown>;
  assert.equal(readback["fixtureOwnerAccepted"], false);
  assert.equal(readback["cleanupGuardAccepted"], false);
  assert.deepEqual(readback["targetCloseCalls"], []);
  assert.equal(readback["targetSaveCalls"], 0);
  assert.equal(readback["expressionCalls"], 0);
});

test("offline exact-target guard refuses a changed or ambiguous target", () => {
  const prepared = prepare(packet.cases[0]!);
  const wrongPin = preparePinnedPython(
    prepared.request.code,
    { name: packet.document.name, creationId: "offline-wrong-target" },
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const wrongTarget = runNative(wrongPin.code);
  assert.equal(wrongTarget["errorType"], "ValueError");
  assert.equal(wrongTarget["error"], "DOCUMENT_IDENTITY_MISMATCH");
  assert.equal(
    (wrongTarget["readback"] as Record<string, unknown>)[
      "selectedIsOwnedTarget"
    ],
    false
  );
  assert.equal(
    (wrongTarget["readback"] as Record<string, unknown>)[
      "cleanupGuardAccepted"
    ],
    false
  );
  assert.deepEqual(
    (wrongTarget["readback"] as Record<string, unknown>)["targetCloseCalls"],
    []
  );
  assert.equal(
    (wrongTarget["readback"] as Record<string, unknown>)["expressionCalls"],
    0
  );

  const ambiguous = runNative(
    preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    ).code,
    { duplicateTarget: true }
  );
  assert.equal(ambiguous["errorType"], "ValueError");
  assert.equal(ambiguous["error"], "DOCUMENT_IDENTITY_MISMATCH");
  assert.equal(
    (ambiguous["readback"] as Record<string, unknown>)["cleanupGuardAccepted"],
    false
  );
  assert.deepEqual(
    (ambiguous["readback"] as Record<string, unknown>)["targetCloseCalls"],
    []
  );
  assert.equal(
    (ambiguous["readback"] as Record<string, unknown>)["expressionCalls"],
    0
  );
});

test("offline post-execution identity change fails readback without cleanup", () => {
  const prepared = prepare(packet.cases[0]!);
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const outcome = runNative(native.code, { mutateIdentity: true });
  assert.equal(outcome["errorType"], "ValueError");
  assert.equal(outcome["error"], "DOCUMENT_IDENTITY_MISMATCH");
  const readback = outcome["readback"] as Record<string, unknown>;
  assert.equal(readback["selectedIsOwnedTarget"], true);
  assert.notEqual(
    (readback["targetBeforeCleanup"] as Record<string, unknown>)["creationId"],
    packet.document.creationId
  );
  assert.equal(readback["cleanupGuardAccepted"], false);
  assert.deepEqual(readback["targetCloseCalls"], []);
  assert.equal(readback["targetSaveCalls"], 0);
});

test("offline packet leaves every live grant and delivery claim pending", () => {
  const liveEvidence = JSON.parse(
    readFileSync(
      resolve(
        sourceRoot,
        "tests/fixtures/service-path-check/offline-qualification.json"
      ),
      "utf8"
    )
  )["liveEvidence"] as Record<string, unknown>;
  assert.ok(Object.keys(liveEvidence).length > 0);
  assert.ok(Object.values(liveEvidence).every((value) => value === "PENDING"));
  assert.equal(packet.qualification, "OFFLINE_ONLY_NOT_QUALIFIED");
  assert.equal(packet.document.saved, false);
  assert.equal(packet.document.fileId, null);
  assert.equal(packet.oracle.notDerivedFromGeneratedPayload, true);
  assert.equal(packet.oracle.liveFusionReadback, "PENDING");
  assert.equal(packet.offlineCaptures.actualTransportProof, false);
});
