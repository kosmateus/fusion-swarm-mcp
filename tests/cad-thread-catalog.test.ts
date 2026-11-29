import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/thread-catalog";
import type { CadMethodModule } from "../src/cad/types";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Thread catalog fixture",
  creationId: "thread-catalog-creation",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

const expectedEntries = [
  ["M3", 3, 0.5, 2.6752405, 2.3865655],
  ["M4", 4, 0.7, 3.5453367, 3.1411917000000003],
  ["M5", 5, 0.8, 4.4803848, 4.0185048],
  ["M6", 6, 1, 5.350481, 4.773131],
  ["M8", 8, 1.25, 7.18810125, 6.46641375],
  ["M10", 10, 1.5, 9.0257215, 8.159696499999999],
  ["M12", 12, 1.75, 10.86334175, 9.85297925],
  ["M16", 16, 2, 14.700962, 13.546262],
  ["M20", 20, 2.5, 18.3762025, 16.932827500000002],
  ["M24", 24, 3, 22.051443, 20.319392999999998],
] as const;

const expectedEntry = (
  [
    designation,
    major,
    pitch,
    pitchDiameter,
    minorDiameter,
  ]: (typeof expectedEntries)[number],
  starts: number | boolean
) => ({
  designation,
  majorDiameter: { value: major, units: "mm" },
  pitch: { value: pitch, units: "mm" },
  pitchDiameter: { value: pitchDiameter, units: "mm" },
  minorDiameter: { value: minorDiameter, units: "mm" },
  starts,
  lead: { value: Number(starts) * pitch, units: "mm" },
  hand: "right",
});

const pythonHarness = String.raw`
import json, sys, types

request = json.load(sys.stdin)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")

class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

class Design:
    def __init__(self, document):
        self.parentDocument = document
        self.rootComponent = object()
    @staticmethod
    def cast(value):
        return value

class Document:
    def __init__(self, name, creation_id):
        self.name, self.creationId = name, creation_id
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.design = Design(self)
        self.products = types.SimpleNamespace(
            itemByProductType=lambda product_type: self.design
        )
        self.activateCalls = self.saveCalls = 0
    def activate(self):
        self.activateCalls += 1
        raise AssertionError("thread.catalog must not activate a document")
    def save(self):
        self.saveCalls += 1
        raise AssertionError("thread.catalog must not save a document")

peer = Document("Peer document", "peer-creation")
target = Document("Thread catalog fixture", "thread-catalog-creation")
app = types.SimpleNamespace(documents=Documents([peer, target]))
class Application:
    @staticmethod
    def get():
        return app

core.Application = Application
fusion.Design = Design
adsk.core, adsk.fusion = core, fusion
sys.modules.update({
    "adsk": adsk,
    "adsk.core": core,
    "adsk.fusion": fusion,
})

exec(compile(request["code"], "<thread-catalog-payload>", "exec"), {"__name__": "__main__"})
assert (peer.activateCalls, peer.saveCalls) == (0, 0)
assert (target.activateCalls, target.saveCalls) == (0, 0)
`;

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "thread.catalog",
    data,
    document,
    requestId: "thread-catalog-offline",
  });

const execute = (code: string) => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    { input: JSON.stringify({ code }), encoding: "utf8", timeout: 15_000 }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const expectedContract = (entries: readonly unknown[]) => ({
  schemaVersion: 1,
  operation: "thread.catalog",
  status: "pass",
  success: true,
  documentIdentity: {
    creationId: document.creationId,
    name: document.name,
  },
  units: { length: "cm", angle: "rad" },
  frame: {
    space: "component",
    component: { kind: "component", name: "root" },
  },
  associativity: "snapshot",
  warnings: [],
  method:
    "GM13 thread catalog, custom profile, pair check and recipe extension",
  limitations: [
    "Cosmetic/modeled/recipe are distinct; non-tabular threads are never texturized.",
    "Curated subset of ISO metric coarse; exact installed identifiers still need native discovery.",
  ],
  provenance: { requirement: "GM13", source: "docs/THREADS.md" },
  affected: [],
  system: "iso-metric-coarse",
  curated: true,
  entries,
  note: "Curated subset; not the full installed Fusion thread table.",
});

const emittedThreadFunctions = (source: string): string[] =>
  [...source.matchAll(/^def ([A-Za-z_][A-Za-z_0-9]*)\(/gm)]
    .map((match) => match[1] ?? "")
    .filter(
      (name) => name.startsWith("_thread_catalog") || name === "thread_catalog"
    )
    .sort();

const emittedThreadRows = (source: string): string[] =>
  [...source.matchAll(/^_THREAD_CATALOG_(M\d+):/gm)]
    .map((match) => match[1] ?? "")
    .sort();

const emittedFunctions = (source: string): string[] =>
  [...source.matchAll(/^def ([A-Za-z_][A-Za-z_0-9]*)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

const assertMinimalThreadPayload = (
  source: string,
  expectedDesignations: readonly string[]
): void => {
  assert.deepEqual(emittedFunctions(source), [
    "_cad_document_design",
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
    "_thread_catalog_entry",
    "thread_catalog",
  ]);
  assert.deepEqual(emittedThreadFunctions(source), [
    "_thread_catalog_entry",
    "thread_catalog",
  ]);
  assert.deepEqual(emittedThreadRows(source), [...expectedDesignations].sort());
  assert.doesNotMatch(
    source,
    /_ISO_METRIC_COARSE|thread_custom_profile|thread_pair_check|thread_feature|CAD_HANDLERS/
  );
  assert.doesNotMatch(source, /_cad_document_target\(/);
  assert.doesNotMatch(source, /def _cad_document_pin_names\(/);
  assert.doesNotMatch(
    source,
    /_CadPinFileDataFile|_CadPinVersion|_CadDocument|DesignProductType.*allComponents/
  );
  const start = source.indexOf("def thread_catalog(");
  const next = source.indexOf("\ndef ", start + 1);
  assert.notEqual(start, -1);
  assert.notEqual(next, -1);
  assert.doesNotMatch(source.slice(start, next), /^\s+(?:if|try|except)\b/m);
};

test("thread.catalog executes the frozen full curated table contract", () => {
  const prepared = prepare({
    schemaVersion: 1,
    frame: "component",
  });
  const result = execute(prepared.request.code);

  assert.deepEqual(
    result,
    expectedContract(expectedEntries.map((entry) => expectedEntry(entry, 1)))
  );
  assertMinimalThreadPayload(
    prepared.request.code,
    expectedEntries.map(([designation]) => designation)
  );
  assert.match(prepared.request.code, /def _cad_document_target_identity\(/);
  assert.match(prepared.request.code, /def _cad_document_design\(/);
  assert.match(prepared.request.code, /DesignProductType/);
  assert.doesNotMatch(prepared.request.code, /\.activate\(|\.save\(/);
});

test("thread.catalog specializes a known designation and start count", () => {
  const prepared = prepare({
    schemaVersion: 1,
    frame: "component",
    system: "iso-metric-coarse",
    query: "M10",
    starts: 2,
  });
  const result = execute(prepared.request.code);

  assert.deepEqual(
    result,
    expectedContract([expectedEntry(expectedEntries[5], 2)])
  );
  assertMinimalThreadPayload(prepared.request.code, ["M10"]);
  for (const [designation] of expectedEntries.filter(
    (entry) => entry[0] !== "M10"
  ))
    assert.doesNotMatch(
      prepared.request.code,
      new RegExp(`_THREAD_CATALOG_${designation}`)
    );
});

test("thread.catalog specializes every exact designation to one table row", () => {
  for (const entry of expectedEntries) {
    const [designation] = entry;
    const prepared = prepare({
      schemaVersion: 1,
      frame: "component",
      query: designation,
    });

    assert.deepEqual(
      execute(prepared.request.code),
      expectedContract([expectedEntry(entry, 1)])
    );
    assertMinimalThreadPayload(prepared.request.code, [designation]);
  }
});

test("thread.catalog preserves default starts and exact historical errors", () => {
  const m3 = prepare({
    schemaVersion: 1,
    frame: "component",
    query: "M3",
  });
  assert.deepEqual(
    execute(m3.request.code),
    expectedContract([expectedEntry(expectedEntries[0], 1)])
  );
  assertMinimalThreadPayload(m3.request.code, ["M3"]);

  assert.deepEqual(
    execute(
      prepare({
        schemaVersion: 1,
        frame: "component",
        query: "M3",
        starts: true,
      }).request.code
    ),
    expectedContract([expectedEntry(expectedEntries[0], true)])
  );

  assert.throws(
    () =>
      prepare({
        schemaVersion: 1,
        frame: "component",
        query: "M10x1.5",
      }),
    /Unknown designation in curated table: M10x1\.5/
  );
  assert.throws(
    () =>
      prepare({
        schemaVersion: 1,
        frame: "component",
        system: "iso-metric-fine",
      }),
    /Only the iso-metric-coarse curated table is available/
  );
  assert.throws(
    () =>
      prepare({
        schemaVersion: 1,
        frame: "component",
        starts: 0,
      }),
    /starts must be a positive integer/
  );
  assert.throws(
    () =>
      prepare({
        schemaVersion: 1,
        frame: "component",
        starts: false,
      }),
    /starts must be a positive integer/
  );
  for (const starts of [Number.MAX_SAFE_INTEGER + 1, 1e21])
    assert.throws(
      () =>
        prepare({
          schemaVersion: 1,
          frame: "component",
          starts,
        }),
      /starts must be a positive integer/
    );
  assert.throws(
    () =>
      prepare({
        schemaVersion: 1,
        frame: "component",
        query: ["M10"],
      }),
    /Unknown designation in curated table: \['M10'\]/
  );
  assert.throws(
    () => prepare({ schemaVersion: 1 }),
    /Missing inputs: \['frame'\]; unsupported inputs: \[\]/
  );
});

test("thread.catalog public payloads retain exact Native identity and pass admission", async () => {
  const candidates = [
    {
      data: { schemaVersion: 1, frame: "component", query: "M10" },
      designations: ["M10"],
    },
    {
      data: { schemaVersion: 1, frame: "component" },
      designations: expectedEntries.map(([designation]) => designation),
    },
    {
      data: {
        schemaVersion: 1,
        frame: "component",
        query: "M3",
        starts: true,
      },
      designations: ["M3"],
    },
  ] as const;
  for (const { data, designations } of candidates) {
    const prepared = prepare(data);
    assert.equal(prepared.request.resultMode, "none");
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(prepared.request.code).digest("hex")
    );
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode
    );
    assert.equal(
      native.sourceHash,
      createHash("sha256").update(prepared.request.code).digest("hex")
    );
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code).digest("hex")
    );
    assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
    assert.doesNotMatch(native.code, /_swarm_scope\.get/);
    assertMinimalThreadPayload(prepared.request.code, designations);
    await admission.check(admission.prepare(native.code));
  }
});

test("thread.catalog closure tests catch missing and unnecessary definitions", () => {
  const input = {
    operation: "thread.catalog",
    data: { schemaVersion: 1, frame: "component", query: "M10" },
    document,
    requestId: "thread-catalog-mutation",
  };
  const missingEntry: CadMethodModule = {
    ...cadMethod,
    definitions: cadMethod.definitions.filter(
      ({ symbol }) => symbol !== "_thread_catalog_entry"
    ),
  };
  assert.throws(
    () =>
      createCadRuntime({ sourceRoot, methods: [missingEntry] }).prepare(input),
    /Missing payload definition: _thread_catalog_entry/
  );

  const missingRow: CadMethodModule = {
    ...cadMethod,
    definitions: cadMethod.definitions.filter(
      ({ symbol }) => symbol !== "_THREAD_CATALOG_M10"
    ),
  };
  assert.throws(
    () =>
      createCadRuntime({ sourceRoot, methods: [missingRow] }).prepare(input),
    /Missing payload definition: _THREAD_CATALOG_M10/
  );

  const addUnusedRoot: CadMethodModule = {
    ...cadMethod,
    roots: (buildInput) => [
      ...(typeof cadMethod.roots === "function"
        ? cadMethod.roots(buildInput)
        : cadMethod.roots),
      "_cad_document_pin_names",
    ],
  };
  const mutated = createCadRuntime({
    sourceRoot,
    methods: [addUnusedRoot],
  }).prepare(input);
  assert.match(mutated.request.code, /def _cad_document_pin_names\(/);
  assert.throws(
    () => assertMinimalThreadPayload(mutated.request.code, ["M10"]),
    /_cad_document_pin_names/
  );
});
