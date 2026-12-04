import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createPythonAdmission } from "../src/python";

const sourceRoot = resolve(__dirname, "../..");
const candidateSource = readFileSync(
  resolve(sourceRoot, "src/cad/methods/seal-evaluate.py"),
  "utf8"
);
const oracleSource = readFileSync(
  resolve(sourceRoot, "tests/fixtures/seal-evaluate-oracle.py"),
  "utf8"
);
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

const cases = [
  {
    name: "catalog-example",
    input: {
      schemaVersion: 1,
      frame: "component",
      oRing: { id: "10 mm", cs: "2 mm" },
      gland: { depth: "1.6 mm", width: "2.4 mm" },
      type: "radial",
    },
  },
  {
    name: "gap-with-limit-and-hard-stop",
    input: {
      schemaVersion: 1,
      frame: "component",
      type: "dynamic",
      oRing: { id: "10 mm", cs: "2 mm" },
      gland: { depth: "1.7 mm", width: "2.4 mm" },
      gap: "0.1 mm",
      extrusionGapLimit: "0.2 mm",
      hardStop: { clearance: "0.05 mm" },
    },
  },
  {
    name: "gap-without-limit",
    input: {
      schemaVersion: 1,
      frame: "component",
      oRing: { id: "10 mm", cs: "2 mm" },
      gland: { depth: "1.7 mm", width: "2.4 mm" },
      gap: "0.1 mm",
    },
  },
  {
    name: "gap-failure-precedes-hard-stop-failure",
    input: {
      schemaVersion: 1,
      frame: "component",
      oRing: { id: "10 mm", cs: "2 mm" },
      gland: { depth: "1.7 mm", width: "2.4 mm" },
      gap: "0.11 mm",
      extrusionGapLimit: "0.1 mm",
      hardStop: { clearance: "-0.05 mm" },
    },
  },
  {
    name: "swell-and-unused-stretch",
    input: {
      schemaVersion: 1,
      frame: "component",
      oRing: { id: "10 mm", cs: "2 mm" },
      gland: { depth: "2.2 mm", width: "2.2 mm" },
      swell: 0.21,
      stretch: 7,
      gap: "0.1 mm",
      extrusionGapLimit: "0.1 mm",
      hardStop: { clearance: "0 mm" },
    },
  },
  {
    name: "gland-volume-failure",
    input: {
      schemaVersion: 1,
      frame: "component",
      oRing: { id: "10 mm", cs: "2 mm" },
      gland: { depth: "1.4 mm", width: "1.5 mm" },
    },
  },
  {
    name: "schema-version-failure",
    input: {
      schemaVersion: 2,
      frame: "component",
      oRing: { id: "10 mm", cs: "2 mm" },
      gland: { depth: "1.6 mm", width: "2.4 mm" },
    },
  },
  {
    name: "outer-validation-precedes-schema-validation",
    input: {
      schemaVersion: 2,
      frame: "component",
      oRing: { id: "10 mm", cs: "2 mm" },
    },
  },
  {
    name: "oring-validation-precedes-gland-validation",
    input: {
      schemaVersion: 1,
      frame: "component",
      oRing: { id: "10 mm", cs: "11 mm" },
      gland: "invalid",
    },
  },
  {
    name: "positive-gland-dimensions-precede-swell",
    input: {
      schemaVersion: 1,
      frame: "component",
      oRing: { id: "10 mm", cs: "2 mm" },
      gland: { depth: "0 mm", width: "1 mm" },
      swell: -1,
    },
  },
  {
    name: "swell-validation-precedes-gap",
    input: {
      schemaVersion: 1,
      frame: "component",
      oRing: { id: "10 mm", cs: "2 mm" },
      gland: { depth: "1 mm", width: "2 mm" },
      swell: true,
      gap: "bad",
    },
  },
  {
    name: "gap-validation-precedes-hard-stop",
    input: {
      schemaVersion: 1,
      frame: "component",
      oRing: { id: "10 mm", cs: "2 mm" },
      gland: { depth: "1 mm", width: "2 mm" },
      gap: "bad",
      hardStop: {},
    },
  },
  {
    name: "hard-stop-validation-follows-gap",
    input: {
      schemaVersion: 1,
      frame: "component",
      oRing: { id: "10 mm", cs: "2 mm" },
      gland: { depth: "1 mm", width: "2 mm" },
      gap: "0.1 mm",
      hardStop: {},
    },
  },
];

const harness = String.raw`
import json
import sys
import typing

request = json.load(sys.stdin)
candidate = {}
oracle = {}
candidate["_cad_cast"] = typing.cast
exec(compile(request["candidate"], "<seal-evaluate-candidate>", "exec"), candidate)
exec(compile(request["oracle"], "<seal-evaluate-oracle>", "exec"), oracle)

results = []
for case in request["cases"]:
    outcomes = []
    for module, name in ((candidate, "seal_evaluate"), (oracle, "canonical_oracle")):
        try:
            value = module[name](oracle["Context"](), case["input"])
            outcomes.append({"result": value})
        except Exception as error:
            outcomes.append({"error": type(error).__name__, "message": str(error)})
    results.append({"name": case["name"], "candidate": outcomes[0], "oracle": outcomes[1]})

print(json.dumps(results, allow_nan=False))
`;

const evaluate = () => {
  const python =
    process.env["REFERENCE_TEST_PYTHON"] ??
    process.env["FMCAD_REFERENCE_PYTHON"] ??
    process.env["FMCAD_PYTHON"] ??
    process.env["PYTHON"] ??
    "python3";
  const run = spawnSync(python, ["-I", "-S", "-B", "-c", harness], {
    input: JSON.stringify({
      candidate: candidateSource,
      oracle: oracleSource,
      cases,
    }),
    encoding: "utf8",
    timeout: 15_000,
  });
  assert.equal(run.error, undefined, run.error?.message);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return JSON.parse(run.stdout) as {
    readonly name: string;
    readonly candidate: unknown;
    readonly oracle: unknown;
  }[];
};

test("seal.evaluate matches the pinned canonical handler and error order", () => {
  for (const outcome of evaluate())
    assert.deepEqual(outcome.candidate, outcome.oracle, outcome.name);
});

test("seal.evaluate oracle fixture remains pinned to the reviewed source copy", () => {
  assert.equal(
    createHash("sha256").update(oracleSource).digest("hex"),
    "7c10e98663d3c6667483228d01ce0a015b917f7ad1c6bdcb7c08d02e189b5ec7"
  );
});

test("seal.evaluate accepts only its declared optional fields", () => {
  const run = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["FMCAD_REFERENCE_PYTHON"] ??
      process.env["FMCAD_PYTHON"] ??
      process.env["PYTHON"] ??
      "python3",
    ["-I", "-S", "-B", "-c", harness],
    {
      input: JSON.stringify({
        candidate: candidateSource,
        oracle: oracleSource,
        cases: [
          {
            name: "undeclared-pressure-field",
            input: {
              schemaVersion: 1,
              frame: "component",
              oRing: { id: "10 mm", cs: "2 mm" },
              gland: { depth: "1.6 mm", width: "2.4 mm" },
              pressure: "1 MPa",
            },
          },
        ],
      }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(run.error, undefined, run.error?.message);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const [outcome] = JSON.parse(run.stdout) as {
    readonly candidate: { readonly error: string; readonly message: string };
    readonly oracle: { readonly result: unknown };
  }[];
  assert.deepEqual(outcome?.candidate, {
    error: "ValueError",
    message: "Missing inputs: []; unsupported inputs: ['pressure']",
  });
  assert.ok(outcome?.oracle && "result" in outcome.oracle);
});

test("seal.evaluate module contains only operation-specific helpers", () => {
  const functions = [
    ...candidateSource.matchAll(/^def ([A-Za-z_][A-Za-z_0-9]*)\(/gm),
  ]
    .map((match) => match[1] ?? "")
    .sort();
  assert.deepEqual(functions, [
    "_seal_evaluate_contract",
    "_seal_evaluate_fields",
    "_seal_evaluate_fraction",
    "_seal_evaluate_gap_with_limit",
    "_seal_evaluate_gap_without_limit",
    "_seal_evaluate_hard_stop",
    "_seal_evaluate_mm",
    "_seal_evaluate_no_gap",
    "_seal_evaluate_o_ring_dimensions",
    "_seal_evaluate_result",
    "_seal_evaluate_state",
    "_seal_evaluate_swell",
    "seal_evaluate",
  ]);
  assert.doesNotMatch(
    candidateSource,
    /def _model_fields\(|def _seal_contract\(/
  );
  assert.doesNotMatch(candidateSource, /['"]pressure['"]/);
  assert.doesNotMatch(candidateSource, /['"]hardness['"]/);
});

test("seal.evaluate handler passes strict offline Python admission", async () => {
  const contextTyping = `from typing import Protocol, cast as _cad_cast

class _SealEvaluateDocument(Protocol):
    name: str
    creationId: str

class CadContext(Protocol):
    doc: _SealEvaluateDocument
    component: object
    def length(self, expression: object) -> float: ...
    def ref(self, entity: object) -> dict[str, object]: ...

class CadRootExpressionContext(Protocol):
    def length(self, expression: object) -> float: ...

JsonRecord = dict[str, object]
`;
  await admission.check(admission.prepare(contextTyping + candidateSource));
});
