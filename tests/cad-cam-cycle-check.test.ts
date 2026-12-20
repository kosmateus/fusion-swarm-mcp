import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime, loadPackagedCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/cam-cycle-check";
import type { CadMethodModule } from "../src/cad/types";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

interface OracleCase {
  readonly input: JsonValue;
  readonly expected: {
    readonly resolvedIntervals: readonly string[];
    readonly unresolvedIntervals: readonly {
      readonly interval: string;
      readonly reason: string;
    }[];
    readonly cycleStatus: string;
    readonly status: string;
    readonly success: boolean;
    readonly followerCoupling: string | null;
  };
}

const sourceRoot = resolve(__dirname, "../..");
// Independent expectations are transcribed from the pinned legacy
// fmcad/tests/cam_test.py cases at runtime source d4d5b6d1, not from cadMethod.
const oracle = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/cam-cycle-check/oracle.json"),
    "utf8"
  )
) as { readonly cases: Readonly<Record<string, OracleCase>> };
const document: DocumentPin = {
  name: "Cam cycle check oracle fixture",
  creationId: "cam-cycle-check-oracle",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

const pythonHarness = String.raw`
import json, sys, types

request = json.load(sys.stdin)

class Document:
    def __init__(self, value):
        self.name = value["name"]
        self.creationId = value["creationId"]
        self.isValid = True

class Documents:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

document = Document(request["document"])
app = types.SimpleNamespace(documents=Documents([document]))
core = types.ModuleType("adsk.core")
class Application:
    @staticmethod
    def get():
        return app
core.Application = Application
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = core
sys.modules.update({"adsk": adsk, "adsk.core": core})
exec(compile(request["code"], "<cam-cycle-check-native>", "exec"), {"__name__": "__main__"})
assert app.documents.count == 1
assert app.documents.item(0) is document
`;

const prepare = (data: JsonValue, requestId = "cam-cycle-check-offline") =>
  runtime.prepare({
    operation: "cam.cycle-check",
    data,
    document,
    requestId,
  });

const selectedNative = (prepared: ReturnType<typeof prepare>) =>
  preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );

const runPython = (
  code: string,
  target: DocumentPin = document
): Record<string, unknown> => {
  const result = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["FMCAD_PYTHON"] ??
      "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({ code, document: target }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const runPythonFailure = (
  code: string,
  target: DocumentPin,
  message: RegExp
): void => {
  const result = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["FMCAD_PYTHON"] ??
      "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({ code, document: target }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, message);
};

const checkAdmission = async (code: string): Promise<void> => {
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

const hasDefinition = (
  prepared: ReturnType<typeof prepare>,
  symbol: string
): boolean => new RegExp(`^def ${symbol}\\(`, "m").test(prepared.request.code);

test("cam.cycle-check is available through the packaged document-method registry", () => {
  assert.ok(
    loadPackagedCadMethodModules().some(
      ({ operation }) => operation === "cam.cycle-check"
    )
  );
});

test("cam.cycle-check matches the independent pinned legacy cases with a minimal payload", async () => {
  for (const [name, oracleCase] of Object.entries(oracle.cases)) {
    const prepared = prepare(oracleCase.input, `cam-cycle-check-${name}`);
    const caller = prepared.request.code;
    const native = selectedNative(prepared);
    const result = runPython(native.code);

    for (const [key, expected] of Object.entries(oracleCase.expected))
      assert.deepEqual(result[key], expected, `${name}: ${key}`);
    assert.equal(result["schemaVersion"], 1, name);
    assert.equal(result["operation"], "cam.cycle-check", name);
    assert.deepEqual(result["documentIdentity"], {
      creationId: document.creationId,
      name: document.name,
    });
    assert.deepEqual(result["frame"], {
      space: "component",
      component: null,
    });
    assert.deepEqual(
      result["affected"],
      [],
      `${name}: read-only/no cleanup targets`
    );
    assert.equal(
      result["dropEdgeDynamics"],
      "blocked (no proper definition or evidence)"
    );
    assert.equal(
      result["closure"],
      "open rise flank preserved; no chord closure or eccentric substitution"
    );

    assert.equal(hasDefinition(prepared, "_cam_cycle_check_contract"), true);
    assert.deepEqual(
      [...caller.matchAll(/^def ([A-Za-z_]\w*)\(/gmu)].map(
        ([, symbol]) => symbol
      ),
      ["_cam_cycle_check_contract"],
      `${name}: only the contract definition is emitted`
    );
    assert.deepEqual(
      [...caller.matchAll(/^(?:from|import) .+$/gmu)].map(([statement]) =>
        statement.trim()
      ),
      ["from typing import cast as _cam_cycle_check_cast", "import json"],
      `${name}: only the required runtime imports are emitted`
    );
    assert.doesNotMatch(
      caller,
      /^\s*(?:if|elif|else|for|while|try|with|class)\b/gmu,
      `${name}: no unnecessary statement branches or classes`
    );
    assert.doesNotMatch(
      caller,
      /\b(?:cam_profile|cam_evaluate|_cam_compute|_cam_rise|_cam_normal|_interpolate|_cam_adapter_math)\b/
    );
    assert.doesNotMatch(
      caller,
      /\b(?:pitchPoints|workingPoints|minimumCurvatureRadius|maximumPressureAngle|followerLine|baseRadius|rollerRadius)\b/
    );
    assert.doesNotMatch(caller, /returnLaw|cam\.profile|cam\.evaluate/);

    const hasRise = oracleCase.expected.resolvedIntervals.includes("rise");
    const hasDwell = oracleCase.expected.resolvedIntervals.includes("dwell");
    const hasRelease =
      oracleCase.expected.resolvedIntervals.includes("release");
    assert.equal(
      caller.includes('resolved_intervals.append("rise")'),
      hasRise,
      `${name}: only emit the rise statement when declared`
    );
    assert.equal(
      caller.includes('resolved_intervals.append("dwell")'),
      hasDwell,
      `${name}: only emit the dwell statement when declared`
    );
    assert.equal(
      caller.includes('resolved_intervals.append("release")'),
      hasRelease,
      `${name}: only emit the release statement when declared`
    );

    assert.equal(prepared.request.resultMode, "none");
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(caller, "utf8").digest("hex"),
      `${name}: caller source hash`
    );
    assert.equal(
      native.sourceHash,
      prepared.sourceHash,
      `${name}: Native source hash`
    );
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code, "utf8").digest("hex"),
      `${name}: Native wire hash`
    );
    assert.ok(
      native.code.includes(JSON.stringify(caller)),
      `${name}: caller is embedded`
    );
    assert.ok(
      native.code.includes(`"swarmSourceHash": "${prepared.sourceHash}"`),
      `${name}: receipt pins caller hash`
    );
    assert.ok(
      native.code.includes(
        `"document": {"name": "${document.name}", "creationId": "${document.creationId}"}`
      ),
      `${name}: receipt pins document identity`
    );
    assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
    assert.match(native.code, /_swarm_assert_target\(\)/);
    assert.match(native.code, /"returnValue": None/);
    assert.doesNotMatch(native.code, /_swarm_scope(?:\.get|\["_mcp_result"\])/);

    await checkAdmission(caller);
    await checkAdmission(native.admissionCode);
  }
});

test("cam.cycle-check refuses a changed document identity before executing the caller", () => {
  const prepared = prepare(oracle.cases["legacy_rise_only"]!.input);
  const native = selectedNative(prepared);

  runPythonFailure(
    native.code,
    { ...document, creationId: "different-document" },
    /DOCUMENT_IDENTITY_MISMATCH/
  );
});

test("cam.cycle-check rejects invalid contract fields before preparing a payload", () => {
  assert.throws(() => prepare(null), /Command data must be an object/);
  assert.throws(() => prepare({ schemaVersion: 1 }), /Missing inputs/);
  assert.throws(
    () => prepare({ schemaVersion: 2, frame: "component" }),
    /requires schemaVersion:1 and frame:component/
  );
  assert.throws(
    () => prepare({ schemaVersion: 1, frame: "world" }),
    /requires schemaVersion:1 and frame:component/
  );
  assert.throws(
    () => prepare({ schemaVersion: 1, frame: "component", extra: true }),
    /unsupported inputs.*extra/
  );
  assert.throws(
    () =>
      prepare({
        schemaVersion: 1,
        frame: "component",
        // These are shared descriptor inputs, but the pinned handler only
        // accepts them for cam.evaluate.
        minimumCurvatureRadius: "10 mm",
      }),
    /unsupported inputs.*minimumCurvatureRadius/
  );
  assert.throws(
    () =>
      prepare({
        schemaVersion: 1,
        frame: "component",
        followerCoupling: "gravity",
      }),
    /followerCoupling must be spring-return, force-closed or form-closed/
  );
  assert.throws(
    () =>
      prepare({
        schemaVersion: 1,
        frame: "component",
        followerCoupling: null,
      }),
    /followerCoupling must be spring-return, force-closed or form-closed/
  );
});

test("cam.cycle-check fails closed for a missing handler definition and detects an overbuilt root", () => {
  const missingDefinition: CadMethodModule = {
    ...cadMethod,
    definitions: [],
    sources: [],
  };
  assert.throws(
    () =>
      createCadRuntime({
        sourceRoot,
        methods: [missingDefinition],
      }).prepare({
        operation: "cam.cycle-check",
        data: oracle.cases["legacy_rise_only"]!.input,
        document,
      }),
    /Missing payload definition: _cam_cycle_check_contract/
  );

  const overbuilt: CadMethodModule = {
    ...cadMethod,
    roots: (input) => [
      ...(typeof cadMethod.roots === "function"
        ? cadMethod.roots(input)
        : cadMethod.roots),
      "_cam_cycle_check_unnecessary_test_helper",
    ],
    definitions: [
      ...cadMethod.definitions,
      {
        symbol: "_cam_cycle_check_unnecessary_test_helper",
        sourceId: "cam.cycle-check.test-unnecessary",
        dependencies: [],
      },
    ],
    sources: [
      ...cadMethod.sources,
      {
        id: "cam.cycle-check.test-unnecessary",
        filename: "tests/fixtures/cam-cycle-check/overbuilt.py",
        symbol: "_cam_cycle_check_unnecessary_test_helper",
      },
    ],
  };
  const overbuiltCode = createCadRuntime({
    sourceRoot,
    methods: [overbuilt],
  }).prepare({
    operation: "cam.cycle-check",
    data: oracle.cases["legacy_rise_only"]!.input,
    document,
  }).request.code;
  assert.match(overbuiltCode, /def _cam_cycle_check_unnecessary_test_helper/);
  assert.doesNotMatch(
    prepare(oracle.cases["legacy_rise_only"]!.input).request.code,
    /_cam_cycle_check_unnecessary_test_helper/
  );
});
