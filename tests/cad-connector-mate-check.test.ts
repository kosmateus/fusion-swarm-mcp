import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/connector-mate-check";
import type { CadMethodModule } from "../src/cad/types";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const oracle = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/connector-mate-check/oracle.json"),
    "utf8"
  )
) as {
  readonly source: string;
  readonly cases: readonly {
    readonly name: string;
    readonly input: JsonValue;
    readonly expected: Readonly<Record<string, unknown>>;
    readonly methodFunctions: readonly string[];
  }[];
};
const document: DocumentPin = {
  name: "Connector mate-check fixture",
  creationId: "connector-mate-check-creation",
  fileId: "connector-mate-check-file",
  version: 7,
};
const runtime = createCadRuntime({
  sourceRoot,
  methods: [cadMethod],
  detachTypeCheckSources: true,
});
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "connector.mate-check",
    data,
    document,
    requestId: "connector-mate-check-offline",
  });

const assertAdmission = async (prepared: ReturnType<typeof prepare>) => {
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  await admission.check(admission.prepare(native.admissionCode));
};

const pythonHarness = String.raw`
import contextlib, io, json, sys, types

request = json.load(sys.stdin)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
core.DataFile = object

class Document:
    def __init__(self, name, creation_id, file_id, version):
        self.name, self.creationId = name, creation_id
        self.file_id, self.version = file_id, version
        self.isValid = True
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.activeCalls = self.saveCalls = self.closeCalls = self.deleteCalls = 0
        self.dataFileReads = 0
    @property
    def dataFile(self):
        self.dataFileReads += 1
        if self.file_id is None:
            return None
        return types.SimpleNamespace(id=self.file_id, versionNumber=self.version)
    def activate(self):
        self.activeCalls += 1
        raise AssertionError("connector.mate-check must not activate a document")
    def save(self):
        self.saveCalls += 1
        raise AssertionError("connector.mate-check must not save a document")
    def close(self, *args):
        self.closeCalls += 1
        raise AssertionError("connector.mate-check must not close a document")
    def delete(self):
        self.deleteCalls += 1
        raise AssertionError("connector.mate-check must not delete a document")

class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

pin = request["document"]
peer = Document("Peer", "peer-creation", "peer-file", 2)
target = Document(pin["name"], pin["creationId"], pin.get("fileId"), pin.get("version"))
app = types.SimpleNamespace(
    documents=Documents([peer, target]),
    activeDocument=peer,
)
class Application:
    @staticmethod
    def get():
        return app
core.Application = Application
adsk.core = core
sys.modules.update({"adsk": adsk, "adsk.core": core})

namespace = {"__name__": "__main__"}
captured = io.StringIO()
with contextlib.redirect_stdout(captured):
    exec(compile(request["code"], "<connector-mate-check-payload>", "exec"), namespace)
result = json.loads(captured.getvalue())
receipt = namespace.get("_mcp_result")
print(json.dumps({
    "result": result,
    "receipt": json.loads(receipt) if receipt is not None else None,
    "activeIsPeer": app.activeDocument is peer,
    "peerEffects": [peer.activeCalls, peer.saveCalls, peer.closeCalls, peer.deleteCalls, peer.dataFileReads],
    "targetEffects": [target.activeCalls, target.saveCalls, target.closeCalls, target.deleteCalls],
}))
`;

const runPython = (code: string) => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({ code, document }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as {
    readonly result: Readonly<Record<string, unknown>>;
    readonly receipt: Readonly<Record<string, unknown>> | null;
    readonly activeIsPeer: boolean;
    readonly peerEffects: readonly number[];
    readonly targetEffects: readonly number[];
  };
};

const functionNames = (source: string): string[] =>
  [...source.matchAll(/^def ([A-Za-z_][A-Za-z_0-9]*)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

const methodFunctionNames = (source: string): string[] =>
  functionNames(source)
    .filter(
      (name) =>
        name.startsWith("_connector") ||
        name === "_can_seat" ||
        name === "connector_mate_check"
    )
    .sort();

const functionBody = (source: string, name: string): string => {
  const lines = source.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`def ${name}(`));
  if (start < 0) return "";
  let end = start + 1;
  while (end < lines.length) {
    const line = lines[end] ?? "";
    if (line.length > 0 && !/^\s/.test(line)) break;
    end += 1;
  }
  return lines.slice(start, end).join("\n");
};

test("connector.mate-check is discovered as one public CAD method", () => {
  const methods = loadCadMethodModules(
    resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "connector.mate-check")
      .length,
    1
  );
});

test("the public method prepares the exact pinned Caller/Native payload and passes the independent oracle cases", async () => {
  assert.equal(oracle.source, "fmcad/tests/fpc_pcb_test.py");

  for (const { name, input, expected, methodFunctions } of oracle.cases) {
    const prepared = prepare(input);
    const caller = prepared.request.code;
    assert.equal(prepared.request.resultMode, "none", `${name} result mode`);
    assert.equal(
      prepared.request.activateDocument,
      false,
      `${name} must not activate the pinned document`
    );
    assert.deepEqual(
      prepared.request.document,
      document,
      `${name} document pin`
    );
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(caller).digest("hex"),
      `${name} Caller hash`
    );

    const callerOutcome = runPython(caller);
    assert.deepEqual(
      callerOutcome.result,
      expected,
      `${name} historical result`
    );

    const native = preparePinnedPython(
      caller,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    assert.equal(
      native.sourceHash,
      prepared.sourceHash,
      `${name} Native source`
    );
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code).digest("hex"),
      `${name} Native wire hash`
    );
    assert.match(
      native.code,
      /DOCUMENT_IDENTITY_MISMATCH/,
      `${name} exact pin`
    );
    assert.match(native.code, /DOCUMENT_FILE_MISMATCH/, `${name} file pin`);
    assert.match(
      native.code,
      /DOCUMENT_VERSION_MISMATCH/,
      `${name} version pin`
    );
    assert.doesNotMatch(
      native.code,
      /_swarm_scope\.get|_swarm_scope\["_mcp_result"\]/
    );

    const nativeOutcome = runPython(native.code);
    assert.deepEqual(
      nativeOutcome.result,
      callerOutcome.result,
      `${name} readback`
    );
    assert.deepEqual(
      nativeOutcome.receipt?.["document"],
      { name: document.name, creationId: document.creationId },
      `${name} receipt identity`
    );
    assert.equal(
      nativeOutcome.receipt?.["swarmSourceHash"],
      prepared.sourceHash,
      `${name} receipt source hash`
    );
    assert.equal(
      nativeOutcome.receipt?.["returnValue"],
      null,
      `${name} no-result receipt`
    );
    assert.equal(
      nativeOutcome.activeIsPeer,
      true,
      `${name} leaves the active peer alone`
    );
    assert.deepEqual(
      nativeOutcome.peerEffects,
      [0, 0, 0, 0, 0],
      `${name} peer remains untouched`
    );
    assert.deepEqual(
      nativeOutcome.targetEffects,
      [0, 0, 0, 0],
      `${name} target remains read-only`
    );

    assert.deepEqual(
      methodFunctionNames(caller),
      methodFunctions,
      `${name} minimum closure`
    );
    assert.doesNotMatch(
      caller,
      /_fpc_|fpc\.fold|fpc\.flatten|pcb\.check|port\.define|pack\.cross_section|keepout\.check|adsk\.fusion|import math/
    );
    assert.match(
      functionBody(caller, "_can_seat"),
      /pinCount[\s\S]*key[\s\S]*shroud[\s\S]*gender/
    );
    assert.doesNotMatch(
      functionBody(caller, "connector_mate_check"),
      /forbiddenPairs|insertionOrientations\.get/
    );

    const typeCheckPrelude = prepared.typeCheckPrelude;
    assert.ok(typeCheckPrelude, `${name} detached pin type prelude`);
    assert.match(typeCheckPrelude, /class _CadPinDocument/);
    assert.doesNotMatch(caller, /class _CadPinDocument|if TYPE_CHECKING/);
    await admission.check(admission.prepare(native.admissionCode));
  }
});

test("optional connector fields are normalized before code generation and omitted branches stay out of the payload", async () => {
  const prepared = prepare({
    connectors: [
      { name: "A", gender: "male", pinCount: 2 },
      { name: "B", gender: "female", pinCount: 2 },
    ],
    intendedPairs: [["A", "B"]],
  });

  assert.deepEqual(methodFunctionNames(prepared.request.code), [
    "_can_seat",
    "_connector_mate_intended_aligned",
    "connector_mate_check",
  ]);
  assert.doesNotMatch(
    prepared.request.code,
    /_connector_mate_forbidden|forbidden_pairs|insertionOrientations\.get/
  );
  assert.match(prepared.request.code, /"key": "unkeyed"/);
  assert.match(prepared.request.code, /"shroud": "unkeyed"/);
  assert.doesNotMatch(prepared.request.code, /json\.loads/);

  const result = runPython(prepared.request.code).result;
  assert.equal(result["passed"], true);
  assert.deepEqual(result["forbidden"], []);
  assert.equal(result["pokaYokeViolation"], false);
  await assertAdmission(prepared);
});

test("declared insertion orientations select only the oriented intended-pair helper", async () => {
  const prepared = prepare({
    connectors: [
      { name: "A", gender: "male", pinCount: 2, key: "key" },
      { name: "B", gender: "female", pinCount: 2, key: "key" },
    ],
    intendedPairs: [["A", "B"]],
    insertionOrientations: { "A-B": "rotated-180" },
  });

  assert.deepEqual(methodFunctionNames(prepared.request.code), [
    "_can_seat",
    "_connector_mate_intended_oriented",
    "connector_mate_check",
  ]);
  assert.doesNotMatch(
    prepared.request.code,
    /_connector_mate_intended_aligned/
  );
  assert.equal(
    (
      runPython(prepared.request.code).result["intended"] as Array<
        Record<string, unknown>
      >
    )[0]?.["witnessPose"],
    "rotated-180"
  );
  await assertAdmission(prepared);
});

test("full check scope is echoed without expanding the declared pairs", async () => {
  const prepared = prepare({
    connectors: [
      { name: "A", gender: "male", pinCount: 2, key: "shared" },
      { name: "B", gender: "female", pinCount: 2, key: "shared" },
      { name: "C", gender: "female", pinCount: 2, key: "shared" },
    ],
    intendedPairs: [["A", "B"]],
    checkScope: "full",
  });
  const result = runPython(prepared.request.code).result;

  assert.equal(result["checkScope"], "full");
  assert.deepEqual(result["intended"], [
    { pair: ["A", "B"], mates: true, witnessPose: "aligned" },
  ]);
  assert.deepEqual(result["forbidden"], []);
  await assertAdmission(prepared);
});

test("bad connector inputs fail during preparation before any broker exists", () => {
  const valid = oracle.cases[0]!.input;
  assert.ok(
    valid !== null && typeof valid === "object" && !Array.isArray(valid)
  );
  const record = valid as Record<string, JsonValue>;
  const invalidCases: readonly [JsonValue, RegExp][] = [
    [{ ...record, unsupported: true }, /unsupported inputs/],
    [{ ...record, schemaVersion: true }, /schemaVersion 1/],
    [{ ...record, checkScope: "unknown" }, /checkScope/],
    [{ ...record, insertionOrientations: [] }, /insertionOrientations/],
    [
      { ...record, connectors: [{ name: "A", gender: "other", pinCount: 1 }] },
      /connector gender/,
    ],
    [
      {
        ...record,
        connectors: [{ name: "A", gender: "male", pinCount: true }],
      },
      /positive integer/,
    ],
    [
      { ...record, intendedPairs: [["MISSING", "POWER_F"]] },
      /unknown connector/,
    ],
  ];

  for (const [data, error] of invalidCases)
    assert.throws(() => prepare(data), error, JSON.stringify(data));
});

test("the registered dependency closure rejects a missing seating predicate", () => {
  const missingPredicate: CadMethodModule = {
    ...cadMethod,
    definitions: cadMethod.definitions.filter(
      ({ symbol }) => symbol !== "_can_seat"
    ),
  };

  assert.throws(
    () =>
      createCadRuntime({ sourceRoot, methods: [missingPredicate] }).prepare({
        operation: "connector.mate-check",
        data: oracle.cases[0]!.input,
        document,
      }),
    /Missing payload definition: _can_seat/
  );
});
