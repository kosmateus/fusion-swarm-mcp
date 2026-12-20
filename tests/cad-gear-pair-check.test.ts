import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/gear-pair-check";
import {
  decodeOperationRequest,
  type DocumentPin,
  type JsonValue,
} from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import {
  createCallerIpcCapture,
  createWireCapture,
} from "../src/runtime/wire-capture";

const sourceRoot = resolve(__dirname, "../..");
const fixture = resolve(sourceRoot, "tests/fixtures/gear-pair-check-python.py");
const document = {
  name: "Gear pair check offline fixture",
  creationId: "gear-pair-check-offline",
} satisfies DocumentPin;
const runtime = createCadRuntime({
  sourceRoot,
  methods: [cadMethod],
});

const input = {
  operation: "gear.pair-check",
  data: {
    gear1: { module: "2 mm", teeth: 20, pressureAngle: "20 deg" },
    gear2: { module: "2 mm", teeth: 40, pressureAngle: "20 deg" },
    external: true,
    phase: 0,
  } satisfies JsonValue,
  document,
  requestId: "gear-pair-check-offline-request",
};

const prepare = (data: JsonValue = input.data, pin: DocumentPin = document) =>
  runtime.prepare({
    ...input,
    data,
    document: pin,
  });

const nativeCode = (code: string, pin: DocumentPin = document) =>
  preparePinnedPython(code, pin, "none", false, "__swarm_document__");

const executeFixture = (
  code: string,
  pin: DocumentPin = document,
  mutateIdentityAfterEvaluations?: number
) => {
  const execution = spawnSync("python3", ["-I", "-S", "-B", fixture], {
    input: JSON.stringify({
      code,
      document: pin,
      ...(mutateIdentityAfterEvaluations === undefined
        ? {}
        : { mutateIdentityAfterEvaluations }),
    }),
    encoding: "utf8",
  });
  assert.equal(execution.status, 0, execution.stderr);
  return JSON.parse(execution.stdout) as {
    calls: string[];
    result: Record<string, unknown>;
    readback: {
      before: Record<string, unknown>;
      after: Record<string, unknown>;
    };
    cleanup: {
      nativeFeaturesCreated: number;
      fixtureArtifactsRemaining: number;
      required: boolean;
    };
  };
};

const inspectPayload = (code: string) => {
  const inspection = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast, json, sys
tree = ast.parse(sys.stdin.read())
print(json.dumps({
    "classes": sorted(node.name for node in ast.walk(tree)
                      if isinstance(node, ast.ClassDef)),
    "functions": sorted(node.name for node in ast.walk(tree)
                         if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))),
}))
`,
    ],
    { input: code, encoding: "utf8" }
  );
  assert.equal(inspection.status, 0, inspection.stderr);
  return JSON.parse(inspection.stdout) as {
    classes: string[];
    functions: string[];
  };
};

test("gear.pair-check is discoverable and checks an external pair through its pinned read-only document", () => {
  const methods = loadCadMethodModules(
    resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "gear.pair-check").length,
    1
  );

  const prepared = prepare();
  const repeated = prepare();
  assert.equal(prepared.request.code, repeated.request.code);
  assert.equal(prepared.sourceHash, repeated.sourceHash);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(prepared.request.code).digest("hex")
  );
  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");

  const native = nativeCode(prepared.request.code, prepared.request.document);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code).digest("hex")
  );
  assert.match(native.code, /_swarm_assert_target\(\)/);

  const { result, readback, cleanup } = executeFixture(native.code);
  assert.equal(result["status"], "pass");
  assert.equal(result["ratio"], 2);
  assert.equal(result["sign"], 1);
  assert.equal(result["centerDistance"], 6);
  assert.deepEqual(result["teeth"], [20, 40]);
  assert.equal(result["backlash"], 0);
  assert.equal(result["phase"], 0);
  assert.equal(result["frame"], "component");
  assert.equal(result["associativity"], "snapshot");
  assert.deepEqual(readback.before, readback.after);
  assert.equal(readback.after["documentName"], document.name);
  assert.equal(readback.after["creationId"], document.creationId);
  assert.equal(readback.after["designBelongsToDocument"], true);
  assert.equal(readback.after["documentReferenceCount"], 0);
  assert.equal(readback.after["nativeFeatureCount"], 0);
  assert.equal(readback.after["activeDocumentUnchanged"], true);
  assert.deepEqual(cleanup, {
    nativeFeaturesCreated: 0,
    fixtureArtifactsRemaining: 0,
    required: false,
  });
});

test("gear.pair-check preserves internal ratio, summed backlash, undercut, and module mismatch behavior", () => {
  const internal = executeFixture(
    nativeCode(
      prepare({
        gear1: { module: "2 mm", teeth: 40, pressureAngle: "20 deg" },
        gear2: { module: "2 mm", teeth: 20, pressureAngle: "20 deg" },
        external: false,
      }).request.code
    ).code
  ).result;
  assert.equal(internal["ratio"], -0.5);
  assert.equal(internal["sign"], -1);

  const backlash = executeFixture(
    nativeCode(
      prepare({
        gear1: {
          module: "2 mm",
          teeth: 20,
          backlashAllocation: "0.05 mm",
        },
        gear2: {
          module: "2 mm",
          teeth: 20,
          backlashAllocation: "0.03 mm",
        },
      }).request.code
    ).code
  ).result;
  assert.equal(backlash["backlash"], 0.008);

  const operatingDistance = executeFixture(
    nativeCode(
      prepare({
        gear1: { module: "2 mm", teeth: 20, pressureAngle: "20 deg" },
        gear2: { module: "2 mm", teeth: 40, pressureAngle: "20 deg" },
        centerDistance: "7 cm",
      }).request.code
    ).code
  ).result;
  assert.equal(operatingDistance["centerDistance"], 7);
  assert.equal(operatingDistance["nominalCenterDistance"], 6);
  assert.ok(
    Math.abs(
      Number(operatingDistance["workingAngle"]) -
        Math.acos((12 * Math.cos((20 * Math.PI) / 180)) / 14)
    ) < 1e-12
  );

  const shortSystem = executeFixture(
    nativeCode(
      prepare({
        gear1: {
          module: "2 mm",
          teeth: 20,
          system: "short",
          profileShift: 0.2,
        },
        gear2: { module: "2 mm", teeth: 40, system: "short" },
      }).request.code
    ).code
  ).result;
  const shortDiameters = shortSystem["diameters"] as Record<
    string,
    Record<string, number>
  >;
  assert.ok(
    Math.abs(Number(shortDiameters["gear1"]?.["addendum"]) - 4.4) < 1e-12
  );
  assert.ok(Math.abs(Number(shortDiameters["gear1"]?.["root"]) - 3.68) < 1e-12);
  assert.ok(
    Math.abs(Number(shortDiameters["gear2"]?.["addendum"]) - 8.32) < 1e-12
  );
  assert.ok(Math.abs(Number(shortDiameters["gear2"]?.["root"]) - 7.6) < 1e-12);

  const explicitCoefficients = executeFixture(
    nativeCode(
      prepare({
        gear1: {
          module: "2 mm",
          teeth: 40,
          addendumCoefficient: 1.5,
          dedendumCoefficient: 1.1,
          profileShift: 0.1,
        },
        gear2: { module: "2 mm", teeth: 60 },
      }).request.code
    ).code
  ).result;
  const explicitDiameters = explicitCoefficients["diameters"] as Record<
    string,
    Record<string, number>
  >;
  assert.ok(
    Math.abs(Number(explicitDiameters["gear1"]?.["addendum"]) - 8.64) < 1e-12
  );
  assert.ok(
    Math.abs(Number(explicitDiameters["gear1"]?.["root"]) - 7.6) < 1e-12
  );

  const undercut = executeFixture(
    nativeCode(
      prepare({
        gear1: { module: "2 mm", teeth: 10, pressureAngle: "20 deg" },
        gear2: { module: "2 mm", teeth: 20, pressureAngle: "20 deg" },
      }).request.code
    ).code
  ).result;
  assert.equal(undercut["status"], "fail");
  assert.deepEqual(
    (undercut["undercut"] as Record<string, Record<string, unknown>>)["gear1"],
    { undercut: true, minimumTeeth: 18 }
  );

  const mismatchCode = nativeCode(
    prepare({
      gear1: { module: "2 mm", teeth: 20 },
      gear2: { module: "3 mm", teeth: 20 },
    }).request.code
  ).code;
  const mismatch = spawnSync("python3", ["-I", "-S", "-B", fixture], {
    input: JSON.stringify({ code: mismatchCode, document }),
    encoding: "utf8",
  });
  assert.notEqual(mismatch.status, 0);
  assert.match(mismatch.stderr, /Pair gears must share one module/);

  const changedIdentity = spawnSync("python3", ["-I", "-S", "-B", fixture], {
    input: JSON.stringify({
      code: nativeCode(prepare().request.code).code,
      document,
      mutateIdentityAfterEvaluations: 1,
    }),
    encoding: "utf8",
  });
  assert.notEqual(changedIdentity.status, 0);
  assert.match(
    changedIdentity.stderr,
    /Pinned document identity changed during gear pair evaluation/
  );
});

test("gear.pair-check rejects malformed and undeclared input before payload preparation", () => {
  const validGear = { module: "2 mm", teeth: 20 };
  const validPair = { gear1: validGear, gear2: validGear };
  for (const data of [
    { gear1: validGear },
    { ...validPair, external: "true" },
    { ...validPair, phase: Number.NaN },
    { ...validPair, schemaVersion: 2 },
    { gear1: { ...validGear, teeth: 20.5 }, gear2: validGear },
    { gear1: { ...validGear, flankTolerance: "0.001 mm" }, gear2: validGear },
    { ...validPair, unexpected: true },
  ]) {
    assert.throws(() => prepare(data));
  }
});

test("gear.pair-check emits only its input's helper closure in caller and Native payloads", () => {
  const prepared = prepare();
  const code = prepared.request.code;
  const native = nativeCode(code);

  for (const required of [
    "def _gear_pair_expression(",
    "def _gear_pair_diameters(",
    "def _gear_pair_undercut(",
    "def gear_pair_check(",
    "def _gear_pair_assert_identity(",
    "def _cad_document_design(",
    'document_creation_id = _cad_document_cast("str", getattr(document, "creationId"))',
    "design.parentDocument != document",
    "manager.isValidExpression(expression, dimensionless)",
    'globals()["__swarm_document__"]',
  ]) {
    assert.ok(code.includes(required), required);
  }
  assert.ok(native.code.includes('globals()[\\"__swarm_document__\\"]'));
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.ok(native.code.includes("adsk.core.Application.get().documents"));

  for (const unnecessary of [
    "def shape_gear(",
    "_gear_tooth_geometry(",
    "_gear_sample(",
    "_gear_flank_points(",
    "def _cad_document_target(",
    "def _cad_document_target_identity(",
    "def _cad_document_pin_names(",
    "def _cad_document_pin_identity(",
    "app.documents",
    "Application.get",
    "class CadContext(",
    "def _cad_entity_context(",
    "def _cad_entity_query_context(",
    "_cad_basic_reference",
    "def _expression(",
    "def _expression_dimensional(",
    "def _gear_pair_unused",
    "_CadPinDocument",
    "_CadPinDocumentReferences",
    "allDocumentReferences",
  ]) {
    assert.ok(!code.includes(unnecessary), unnecessary);
  }
  assert.ok(!native.code.includes("def shape_gear("));
  assert.ok(!native.code.includes("def _cad_document_target("));
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(code).digest("hex")
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code).digest("hex")
  );

  const minimum = {
    classes: ["_CadProducts"],
    functions: [
      "_cad_document_design",
      "_gear_pair_assert_identity",
      "_gear_pair_diameters",
      "_gear_pair_expression",
      "_gear_pair_undercut",
      "gear_pair_check",
      "itemByProductType",
    ],
  };
  assert.deepEqual(inspectPayload(code), minimum);

  const variants = [
    {
      data: {
        gear1: { module: "2 mm", teeth: 40 },
        gear2: { module: "2 mm", teeth: 20 },
        external: false,
      },
      required: [
        'working_cosine = (gear1["base"] - gear2["base"]) / (2.0 * center)',
        "False, 0.0, backlash, -20 / 40, -1",
      ],
      absent: [
        'working_cosine = (gear1["base"] + gear2["base"])',
        "if abs(gear1['module'] - gear2['module'])",
      ],
    },
    {
      data: {
        gear1: {
          module: "2 mm",
          teeth: 20,
          backlashAllocation: "0.05 mm",
        },
        gear2: {
          module: "2 mm",
          teeth: 40,
          toothThicknessReduction: "0.02 mm",
        },
        centerDistance: "7 cm",
      },
      required: [
        '_gear_pair_expression(design, "7 cm", "cm")',
        '_gear_pair_expression(design, "0.05 mm", "cm")',
        '_gear_pair_expression(design, "0.02 mm", "cm")',
      ],
      absent: ["backlash = 0.0"],
    },
    {
      data: {
        gear1: { module: "2 mm", teeth: 20 },
        gear2: { module: "3 mm", teeth: 40 },
      },
      required: ["if abs(gear1['module'] - gear2['module']) > 1e-12:"],
      absent: ['_gear_pair_expression(design, "3 mm", "cm")'],
    },
  ] satisfies {
    data: JsonValue;
    required: string[];
    absent: string[];
  }[];
  for (const variant of variants) {
    const variantCode = prepare(variant.data).request.code;
    assert.deepEqual(inspectPayload(variantCode), minimum);
    for (const fragment of variant.required)
      assert.ok(variantCode.includes(fragment), fragment);
    for (const fragment of variant.absent)
      assert.ok(!variantCode.includes(fragment), fragment);
  }
});

test("gear.pair-check caller and Native payloads pass strict SDK Python admission", async () => {
  const prepared = prepare();
  const native = nativeCode(prepared.request.code, prepared.request.document);
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
  await admission.check(admission.prepare(native.code));
});

test("gear.pair-check builds an offline typed-IPC, capture, and no-grant packet", () => {
  const captureDirectory = fs.mkdtempSync(
    resolve(tmpdir(), "gear-pair-check-packet-")
  );
  try {
    const operation = decodeOperationRequest({
      requestId: "gear-pair-check-packet-request",
      operation: "gear.pair-check",
      data: input.data,
      document,
    });
    const callerFrame = Buffer.from(
      JSON.stringify({
        version: 1,
        method: "cad-submit",
        clientId: "gear-pair-check-offline",
        input: operation,
      })
    );
    const callerCapture = createCallerIpcCapture(captureDirectory);
    assert.ok(callerCapture);
    callerCapture(callerFrame);

    const prepared = runtime.prepare(operation);
    const native = nativeCode(prepared.request.code, prepared.request.document);
    const rpc = {
      jsonrpc: "2.0",
      id: "gear-pair-check-offline",
      method: "tools/call",
      params: {
        name: "execute_python",
        arguments: { code: native.code, persistent: false },
      },
    };
    const wireCapture = createWireCapture(captureDirectory);
    assert.ok(wireCapture);
    wireCapture(rpc);

    const files = fs.readdirSync(captureDirectory);
    const callerFile = files.find((file) => file.endsWith(".caller-ipc"));
    const rpcFile = files.find((file) => file.endsWith(".rpc.json"));
    const pythonFile = files.find((file) => file.endsWith(".py"));
    assert.ok(callerFile && rpcFile && pythonFile);

    const capturedFrame = fs.readFileSync(
      resolve(captureDirectory, callerFile)
    );
    const capturedRpc = fs.readFileSync(resolve(captureDirectory, rpcFile));
    const capturedPython = fs.readFileSync(
      resolve(captureDirectory, pythonFile)
    );
    assert.deepEqual(capturedFrame, callerFrame);
    assert.equal(capturedPython.toString("utf8"), native.code);
    assert.deepEqual(JSON.parse(capturedRpc.toString("utf8")), rpc);
    assert.equal(
      createHash("sha256").update(capturedPython).digest("hex"),
      native.wireHash
    );

    const fixture = executeFixture(native.code);
    const packet = {
      qualification: "NOT_QUALIFIED",
      liveGrant: "NOT_ISSUED_OFFLINE",
      operation: operation.operation,
      document: operation.document,
      callerSourceHash: prepared.sourceHash,
      nativePythonHash: native.wireHash,
      callerIpcHash: createHash("sha256").update(capturedFrame).digest("hex"),
      nativeRpcHash: createHash("sha256").update(capturedRpc).digest("hex"),
      readback: fixture.readback,
      cleanup: fixture.cleanup,
    };
    assert.equal(packet.operation, "gear.pair-check");
    assert.equal(packet.qualification, "NOT_QUALIFIED");
    assert.equal(packet.liveGrant, "NOT_ISSUED_OFFLINE");
    assert.doesNotMatch(JSON.stringify(packet), /grant-token|private-fixture/i);
  } finally {
    fs.rmSync(captureDirectory, { recursive: true, force: true });
  }
  assert.equal(fs.existsSync(captureDirectory), false);
});
