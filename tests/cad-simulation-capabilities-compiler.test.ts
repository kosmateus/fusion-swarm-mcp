import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/simulation-capabilities";
import type { DocumentPin } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const runtime = createCadRuntime({
  sourceRoot: process.cwd(),
  methods: [cadMethod],
});

const document: DocumentPin = {
  name: "Simulation capability offline fixture",
  creationId: "simulation-capabilities-offline",
};

const input = {
  operation: "simulation.capabilities",
  data: {},
  document,
  requestId: "simulation-capabilities-offline-request",
};

const pythonHarness = `
import importlib, json, sys, types

request = json.load(sys.stdin)
import_calls = []

class Preview:
    """A preview-only class that must never be used to create or solve."""

    def __init__(self):
        raise AssertionError("No preview construction")

    @staticmethod
    def get(*args):
        raise AssertionError("No get-or-create product access")

    def solve(self):
        raise AssertionError("No solve")

def import_module(name):
    import_calls.append(name)
    if name != "adsk.sim":
        raise AssertionError("Unexpected module import: " + name)
    return types.SimpleNamespace(**{
        name: Preview for name in (
            "Simulations", "SimulationModel", "SimulationModels", "Studies", "Study"
        )
    })

importlib.import_module = import_module
exec(compile(request["code"], "<simulation-capabilities-payload>", "exec"), {"__name__": "__main__"})
assert import_calls == ["adsk.sim"], import_calls
`;

test("compiled operation selects no caller result capture", () => {
  const prepared = runtime.prepare(input);

  assert.equal(Reflect.get(prepared.request, "resultMode"), "none");
});

test("Native wrapper skips caller result lookup, retains its transport envelope, and passes strict admission", async () => {
  const prepared = runtime.prepare(input);
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode
  );

  assert.doesNotMatch(native.code, /_swarm_scope\.(?:get)|_swarm_scope\[/);
  assert.match(native.code, /"returnValue": None/);
  assert.match(native.code, /"swarmSourceHash":/);
  assert.match(native.code, /"pid": _swarm_os\.getpid\(\)/);
  assert.match(native.code, /"document": \{"name":/);

  const admission = createPythonAdmission({
    typingRoot: resolve(process.cwd(), "runtime/python/typing"),
  });
  await admission.check(admission.prepare(native.code));
});

test("compiled operation sends only its exact source closure and returns live-shaped metadata", () => {
  const first = runtime.prepare(input);
  const second = runtime.prepare(input);

  assert.equal(first.request.code, second.request.code);
  assert.equal(first.sourceHash, second.sourceHash);
  assert.equal(
    first.sourceHash,
    createHash("sha256").update(first.request.code).digest("hex")
  );
  assert.deepEqual(first.request.document, document);
  assert.match(first.request.code, /import importlib/);
  assert.match(first.request.code, /def _simulation_capabilities/);
  assert.doesNotMatch(first.request.code, /_cad_fields|CAD_HANDLERS|fmcad\//);
  assert.doesNotMatch(first.request.code, /adsk\.core|\.activate\(|\.solve\(/);

  const execution = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({ code: first.request.code }),
      encoding: "utf8",
    }
  );
  assert.equal(execution.status, 0, execution.stderr);
  const result = JSON.parse(execution.stdout) as Record<string, unknown>;
  const classes = result["classes"] as Record<string, unknown>[];
  assert.equal(result["moduleAvailable"], true);
  assert.equal(result["productAccessed"], false);
  assert.equal(result["entitlement"], "notChecked");
  assert.equal(
    (result["stableFEASolve"] as Record<string, unknown>)["available"],
    false
  );
  assert.deepEqual(
    classes.map((item) => item["name"]),
    ["Simulations", "SimulationModel", "SimulationModels", "Studies", "Study"]
  );
  assert.ok(
    classes.every(
      (item) =>
        item["available"] === true &&
        item["preview"] === true &&
        item["runtimeDocMarksPreview"] === true &&
        item["supported"] === false
    )
  );
});

test("non-empty or non-object data is rejected before payload preparation", () => {
  assert.throws(
    () => runtime.prepare({ ...input, data: { solve: true } }),
    /data must be an empty object/
  );
  assert.throws(
    () => runtime.prepare({ ...input, data: [] }),
    /data must be an empty object/
  );
  assert.throws(
    () => runtime.prepare({ ...input, data: null }),
    /data must be an empty object/
  );
});
