import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = path.resolve(__dirname, "../..");
const method = loadCadMethodModules(
  path.resolve(__dirname, "../src/cad/methods")
).find(({ operation }) => operation === "tool.access");
assert.ok(method);

const document: DocumentPin = {
  name: "Tool access fixture",
  creationId: "tool-access-owned",
};
const baseInput = {
  schemaVersion: 1,
  tool: { diameter: "6 mm", length: "40 mm" },
  target: {
    origin: ["0 mm", "0 mm", "0 mm"],
    axis: [0, 0, 1],
    engagementDepth: "4 mm",
  },
  entry: { origin: ["0 mm", "0 mm", "30 mm"], direction: [0, 0, -1] },
};
const pointObstacle = {
  name: "rib",
  point: ["6 mm", "0 mm", "15 mm"],
  radius: "2 mm",
};
const boxObstacle = {
  name: "wall",
  box: {
    min: ["5 mm", "-2 mm", "10 mm"],
    max: ["7 mm", "2 mm", "20 mm"],
  },
};

const runtime = createCadRuntime({ sourceRoot, methods: [method] });
const prepare = (data: JsonValue, pin: DocumentPin = document) =>
  runtime.prepare({
    operation: "tool.access",
    data,
    document: pin,
    requestId: "tool-access-offline",
  });

const runPython = (
  code: string,
  actualDocument: { readonly name?: string; readonly creationId?: string } = {}
) =>
  spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import contextlib, io, json, math, re, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

class UnitsManager:
    pattern = re.compile(r"^\\s*(-?(?:\\d+(?:\\.\\d*)?|\\.\\d+))\\s*(mm|cm|m|in)\\s*$", re.I)
    factors = {"mm": 0.1, "cm": 1.0, "m": 100.0, "in": 2.54}
    def isValidExpression(self, expression, units):
        return units != "cm/cm" and isinstance(expression, str) and self.pattern.fullmatch(expression) is not None
    def evaluateExpression(self, expression, units):
        match = self.pattern.fullmatch(expression)
        if match is None:
            raise ValueError("invalid test expression")
        return float(match.group(1)) * self.factors[match.group(2).lower()]

design = types.SimpleNamespace(unitsManager=UnitsManager())
class Design:
    @staticmethod
    def cast(value):
        return value if value is design else None
adsk.fusion.Design = Design

save_calls = []
doc = types.SimpleNamespace(
    name=${JSON.stringify(actualDocument.name ?? document.name)},
    creationId=${JSON.stringify(actualDocument.creationId ?? document.creationId)},
    allDocumentReferences=types.SimpleNamespace(count=0),
    products=types.SimpleNamespace(
        itemByProductType=lambda product_type: design if product_type == "DesignProductType" else None
    ),
    save=lambda: save_calls.append(True),
)
peer = types.SimpleNamespace(
    name="Active peer",
    creationId="peer-document",
    allDocumentReferences=types.SimpleNamespace(count=0),
    products=types.SimpleNamespace(itemByProductType=lambda product_type: None),
)
documents = [doc, peer]
app = types.SimpleNamespace(
    documents=types.SimpleNamespace(count=len(documents), item=lambda index: documents[index]),
    activeDocument=peer,
)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
active_before = app.activeDocument

source = ${JSON.stringify(code)}
output = io.StringIO()
try:
    with contextlib.redirect_stdout(output):
        exec(compile(source, "<compiled-tool-access>", "exec"), {})
    response = {"result": json.loads(output.getvalue())}
except Exception as error:
    response = {"errorType": type(error).__name__, "error": str(error)}
response["activeIsPeer"] = app.activeDocument is active_before
response["saveCalls"] = save_calls
print(json.dumps(response, allow_nan=False))
`,
    ],
    { encoding: "utf8" }
  );

const execute = (
  data: JsonValue,
  actualDocument?: {
    readonly name?: string;
    readonly creationId?: string;
  }
) => {
  const prepared = prepare(data);
  const run = runPython(prepared.request.code, actualDocument);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return JSON.parse(run.stdout) as {
    readonly result?: Record<string, unknown>;
    readonly error?: string;
    readonly errorType?: string;
    readonly activeIsPeer: boolean;
    readonly saveCalls: unknown[];
  };
};

test("tool.access matches independent reach and sampled-clearance expectations", () => {
  const noObstacles = execute(baseInput);
  assert.equal(noObstacles.result?.["status"], "pass");
  assert.equal(noObstacles.result?.["success"], true);
  assert.equal(noObstacles.result?.["operation"], "tool.access");
  assert.deepEqual(noObstacles.result?.["documentIdentity"], {
    name: document.name,
  });
  assert.deepEqual(noObstacles.result?.["frame"], {
    space: "component",
    component: { kind: "component", name: "root" },
  });
  assert.equal(noObstacles.result?.["reachable"], true);
  assert.equal(noObstacles.result?.["lengthSufficient"], true);
  assert.equal(noObstacles.result?.["axisAligned"], true);
  assert.equal(noObstacles.result?.["reach"], 2.6);
  assert.deepEqual(noObstacles.result?.["clearances"], []);
  assert.equal(noObstacles.result?.["minClearance"], null);

  const scaledAxes = execute({
    ...baseInput,
    target: { ...baseInput.target, axis: [0, 0, 8] },
    entry: { ...baseInput.entry, direction: [0, 0, -3] },
  });
  assert.equal(scaledAxes.result?.["axisAligned"], true);
  assert.equal(scaledAxes.result?.["reach"], 2.6);

  const point = execute({ ...baseInput, obstacles: [pointObstacle] });
  assert.equal(point.result?.["status"], "pass");
  assert.equal(point.result?.["reach"], 2.6);
  assert.deepEqual(point.result?.["blockers"], []);
  const expectedPointClearance =
    Math.min(
      ...Array.from({ length: 21 }, (_, index) =>
        Math.hypot(0.6, 3 - (2.6 * index) / 20 - 1.5)
      )
    ) -
    0.2 -
    0.3;
  assert.ok(
    Math.abs(
      (point.result?.["minClearance"] as number) - expectedPointClearance
    ) < 1e-12
  );

  const sparseSweep = execute({
    ...baseInput,
    minimumClearance: "0.8 cm",
    samples: 1,
    obstacles: [pointObstacle],
  });
  assert.equal(sparseSweep.result?.["clearances"] instanceof Array, true);
  assert.equal(
    (sparseSweep.result?.["clearances"] as { blocks: boolean }[])[0]?.blocks,
    true
  );
  assert.ok(
    Math.abs(
      (sparseSweep.result?.["minClearance"] as number) -
        (Math.hypot(0.6, 1.1) - 0.2 - 0.3)
    ) < 1e-12
  );

  const box = execute({ ...baseInput, obstacles: [boxObstacle] });
  assert.equal(box.result?.["status"], "pass");
  assert.ok(Math.abs((box.result?.["minClearance"] as number) - 0.2) < 1e-12);

  const mixed = execute({
    ...baseInput,
    obstacles: [pointObstacle, boxObstacle],
  });
  assert.deepEqual(
    (mixed.result?.["clearances"] as { obstacle: string }[]).map(
      ({ obstacle }) => obstacle
    ),
    ["rib", "wall"]
  );
  assert.equal(mixed.activeIsPeer, true);
  assert.deepEqual(mixed.saveCalls, []);
});

test("tool.access reports blocked, short, and misaligned approaches", () => {
  const blocked = execute({
    ...baseInput,
    obstacles: [
      {
        name: "boss",
        point: ["1 mm", "0 mm", "10 mm"],
        radius: "2 mm",
      },
    ],
  });
  assert.equal(blocked.result?.["status"], "fail");
  assert.equal(blocked.result?.["reachable"], false);
  assert.deepEqual(blocked.result?.["blockers"], ["boss"]);

  const short = execute({
    ...baseInput,
    tool: { diameter: "6 mm", length: "20 mm" },
  });
  assert.equal(short.result?.["lengthSufficient"], false);
  assert.equal(short.result?.["reachable"], false);

  const misaligned = execute({
    ...baseInput,
    entry: { origin: ["0 mm", "0 mm", "30 mm"], direction: [1, 0, 0] },
  });
  assert.equal(misaligned.result?.["axisAligned"], false);
  assert.equal(misaligned.result?.["reachable"], false);
});

test("tool.access rejects malformed data and mismatched document pins", () => {
  assert.throws(
    () =>
      prepare({
        target: baseInput.target,
        entry: baseInput.entry,
      }),
    /Missing inputs: \['tool'\]/
  );
  assert.throws(
    () => prepare({ ...baseInput, samples: 0 }),
    /positive integer/
  );
  assert.throws(
    () => prepare({ ...baseInput, samples: true }),
    /positive integer/
  );
  assert.throws(
    () =>
      prepare({
        ...baseInput,
        target: { ...baseInput.target, axis: [0, 0, 0] },
      }),
    /Direction cannot be zero/
  );
  assert.throws(
    () =>
      prepare({
        ...baseInput,
        entry: { ...baseInput.entry, direction: [0, 1] },
      }),
    /three finite unitless numbers/
  );
  assert.throws(
    () =>
      prepare({
        ...baseInput,
        target: { ...baseInput.target, origin: ["0 mm", "0 mm"] },
      }),
    /Point requires three length expressions/
  );
  assert.throws(
    () => prepare({ ...baseInput, tool: { diameter: 6, length: "40 mm" } }),
    /Dimension expressions must be nonempty strings/
  );
  assert.throws(
    () => prepare({ ...baseInput, obstacles: null }),
    /obstacles must be an array/
  );
  assert.throws(
    () => prepare({ ...baseInput, obstacles: [{ box: { min: [] } }] }),
    /box obstacle requires min and max/
  );
  assert.throws(
    () => prepare({ ...baseInput, unexpected: true }),
    /unsupported inputs/
  );
  assert.throws(
    () => prepare({ ...baseInput, schemaVersion: 2 }),
    /schemaVersion 1 is required/
  );

  const invalidDimension = execute({
    ...baseInput,
    tool: { diameter: "6", length: "40 mm" },
  });
  assert.equal(invalidDimension.errorType, "ValueError");
  assert.match(invalidDimension.error ?? "", /Explicit units/);

  const negativeClearance = execute({
    ...baseInput,
    minimumClearance: "-1 mm",
  });
  assert.equal(negativeClearance.errorType, "ValueError");
  assert.match(negativeClearance.error ?? "", /nonnegative/);

  const wrongDocument = execute(baseInput, {
    creationId: "different-owned-document",
  });
  assert.equal(wrongDocument.errorType, "ValueError");
  assert.match(wrongDocument.error ?? "", /doc-id mismatch/);
  assert.equal(wrongDocument.activeIsPeer, true);
  assert.deepEqual(wrongDocument.saveCalls, []);
});

test("tool.access caller and Native wrapper pass strict SDK admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  const variants = [
    baseInput,
    { ...baseInput, obstacles: [pointObstacle] },
    { ...baseInput, obstacles: [boxObstacle] },
    { ...baseInput, obstacles: [pointObstacle, boxObstacle] },
  ];

  for (const data of variants) {
    const prepared = prepare(data);
    const callerBytes = Buffer.from(prepared.request.code, "utf8");
    const callerHash = createHash("sha256").update(callerBytes).digest("hex");
    assert.equal(prepared.sourceHash, callerHash);
    await admission.check(admission.prepare(prepared.request.code));

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      false,
      prepared.request.documentBinding
    );
    const nativeBytes = Buffer.from(native.code, "utf8");
    assert.equal(native.sourceHash, callerHash);
    assert.equal(
      native.wireHash,
      createHash("sha256").update(nativeBytes).digest("hex")
    );
    assert.ok(nativeBytes.length > callerBytes.length);
    await admission.check(admission.prepare(native.code));
  }
});
