import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadPackagedCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/check-set";
import type { BrokerPort, DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const oracle = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/check-set-oracle.json"),
    "utf8"
  )
) as CheckSetOracle;
const typingRoot =
  process.env["FMCAD_TYPING_ROOT"] ??
  resolve(sourceRoot, "runtime/python/typing");
const admission = createPythonAdmission({
  typingRoot,
  pythonExecutable:
    process.env["REFERENCE_TEST_PYTHON"] ??
    process.env["FMCAD_REFERENCE_PYTHON"] ??
    "python3",
});

interface CheckSetOracleCase {
  readonly id: string;
  readonly data: JsonValue;
  readonly result: Readonly<Record<string, JsonValue>>;
  readonly requiredDefinitions: readonly string[];
  readonly forbiddenDefinitions: readonly string[];
  readonly forbiddenCode?: readonly string[];
}

interface CheckSetOracle {
  readonly runtimeSourceSHA: string;
  readonly oraclePaths: readonly string[];
  readonly cases: readonly CheckSetOracleCase[];
  readonly qualification: {
    readonly state: string;
    readonly qualified: boolean;
    readonly rootGrant: string;
    readonly grantBoundTo: string;
    readonly liveFusion: {
      readonly attempted: boolean;
      readonly status: string;
      readonly requestId: string;
      readonly runtimeSourceSHA: string;
      readonly payloadSHA256: string;
    };
    readonly ownedFixture: {
      readonly kind: string;
      readonly created: boolean;
      readonly documentName: string;
      readonly creationId: string;
      readonly saved: boolean;
    };
    readonly exactTargetReadback: {
      readonly performed: boolean;
      readonly independent: boolean;
      readonly documentIdentity: string;
      readonly operationResult: string;
    };
    readonly guardedCleanup: {
      readonly required: boolean;
      readonly performed: boolean;
      readonly identityGuarded: boolean;
      readonly status: string;
    };
    readonly forbiddenActions: Readonly<
      Record<string, { readonly attempted: boolean; readonly status: string }>
    >;
    readonly captures: {
      readonly caller: { readonly captured: boolean; readonly sha256: string };
      readonly native: { readonly captured: boolean; readonly sha256: string };
      readonly rpc: { readonly captured: boolean; readonly sha256: string };
      readonly matchingPayloadHashes: boolean;
    };
    readonly independentMinimumReview: {
      readonly sessionId: string;
      readonly sourceSHA: string;
      readonly payloadSHA256: string;
      readonly result: string;
    };
  };
}

const document: DocumentPin = {
  name: "check.set offline target",
  creationId: "check-set-offline-creation",
};

const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue, documentPin = document) =>
  runtime.prepare({
    operation: "check.set",
    data,
    document: documentPin,
    requestId: "check-set-offline",
  });

test("check.set is registered once in the packaged public CAD method registry", () => {
  const methods = loadPackagedCadMethodModules();
  const checkSet = methods.filter((method) => method.operation === "check.set");
  assert.equal(checkSet.length, 1);
  assert.equal(checkSet[0]?.resultMode, "none");
  assert.equal(checkSet[0]?.activateDocument, false);
});

const definitionPattern = (symbol: string) =>
  new RegExp(
    `(?:^def ${symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\(|^from typing import cast as ${symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$)`,
    "m"
  );

const runCaller = (source: string) => {
  const harness = String.raw`
import contextlib, io, json, sys, types

request = json.load(sys.stdin)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")

class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

class Document:
    def __init__(self, name, creation_id):
        self.name, self.creationId = name, creation_id
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.activateCalls = self.saveCalls = 0
    def activate(self):
        self.activateCalls += 1
        raise AssertionError("check.set must not activate a document")
    def save(self):
        self.saveCalls += 1
        raise AssertionError("check.set must not save a document")

peer = Document("Peer", "peer-creation")
target = Document("check.set offline target", "check-set-offline-creation")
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

caller_output = io.StringIO()
with contextlib.redirect_stdout(caller_output):
    exec(compile(request["source"], "<prepared-check-set>", "exec"), {"__name__": "__main__"})
print(json.dumps({
    "result": json.loads(caller_output.getvalue()),
    "activeDocument": app.activeDocument.name,
    "targetActivateCalls": target.activateCalls,
    "targetSaveCalls": target.saveCalls,
}))
`;
  const execution = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["FMCAD_PYTHON"] ??
      "python3",
    ["-I", "-S", "-B", "-c", harness],
    {
      encoding: "utf8",
      input: JSON.stringify({ source }),
      timeout: 30_000,
      maxBuffer: 4 * 1024 * 1024,
    }
  );
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  return JSON.parse(execution.stdout) as {
    readonly result: Record<string, JsonValue>;
    readonly activeDocument: string;
    readonly targetActivateCalls: number;
    readonly targetSaveCalls: number;
  };
};

test("check.set payload, behavior and strict admission match the pinned oracle cases", async () => {
  assert.equal(
    oracle.runtimeSourceSHA,
    "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
  );
  assert.ok(oracle.oraclePaths.includes("tests/checking_test.py"));
  assert.ok(oracle.oraclePaths.includes("tests/scenarios/gm37-cases.ts"));

  for (const oracleCase of oracle.cases) {
    const prepared = prepare(oracleCase.data);
    const source = prepared.request.code;
    for (const symbol of oracleCase.requiredDefinitions)
      assert.match(
        source,
        definitionPattern(symbol),
        `${oracleCase.id}: ${symbol}`
      );
    for (const symbol of oracleCase.forbiddenDefinitions)
      assert.doesNotMatch(
        source,
        definitionPattern(symbol),
        `${oracleCase.id}: unexpected ${symbol}`
      );
    for (const fragment of oracleCase.forbiddenCode ?? [])
      assert.equal(
        source.includes(fragment),
        false,
        `${oracleCase.id}: unexpected ${fragment}`
      );

    assert.match(source, /if document\.creationId != creation_id:/);
    assert.match(source, definitionPattern("_check_set_cast"));
    const hasEvaluator = oracleCase.requiredDefinitions.some((symbol) =>
      [
        "_check_set_scalar",
        "_check_set_vector",
        "_check_set_count",
        "_check_set_boolean",
      ].includes(symbol)
    );
    assert.equal(
      source.includes("_CheckSetCallable"),
      hasEvaluator,
      `${oracleCase.id}: callable type closure`
    );
    for (const unnecessaryType of [
      "_CheckSetEvaluator",
      "_CheckSetEvaluators",
      "_CheckSetDependencyGate",
      "_CheckSetRowEffect",
    ])
      assert.equal(
        source.includes(unnecessaryType),
        false,
        `${oracleCase.id}: unexpected ${unnecessaryType}`
      );
    assert.doesNotMatch(
      source,
      /import adsk\.fusion|DesignProductType|checking_evidence_package|checking_deliver|ctx\.call\(['"]check['"]/
    );
    const execution = runCaller(source);
    const result = execution.result;
    for (const [key, expected] of Object.entries(oracleCase.result)) {
      if (key === "outcomes") {
        assert.deepEqual(
          (result["items"] as readonly Record<string, JsonValue>[]).map(
            (item) => item["outcome"]
          ),
          expected,
          oracleCase.id
        );
      } else if (key === "method") {
        const items = result["items"] as readonly Record<string, JsonValue>[];
        assert.equal(
          items.find((item) => item["method"] !== undefined)?.["method"],
          expected,
          oracleCase.id
        );
      } else {
        assert.deepEqual(result[key], expected, `${oracleCase.id}: ${key}`);
      }
    }
    assert.deepEqual(result["documentIdentity"], {
      name: document.name,
    });
    assert.equal(execution.activeDocument, "Peer");
    assert.equal(execution.targetActivateCalls, 0);
    assert.equal(execution.targetSaveCalls, 0);
    const native = preparePinnedPython(
      source,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    await admission.check(admission.prepare(native.admissionCode));
  }
});

test("check.set keeps the exact document, RPC request and Native payload hashes bound", async () => {
  const data = {
    schemaVersion: 1,
    checks: [
      {
        id: "sealed",
        predicate: {
          kind: "boolean",
          actual: { value: true },
          expected: true,
        },
      },
    ],
  } satisfies JsonValue;
  const input = {
    operation: "check.set",
    data,
    document,
    requestId: "check-set-wire-proof",
  };
  const prepared = runtime.prepare(input);
  const callerSource = prepared.request.code;
  const native = preparePinnedPython(
    callerSource,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const rpcPayload = JSON.stringify(prepared.request);
  const sha256 = (value: string) =>
    createHash("sha256").update(value, "utf8").digest("hex");

  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.requestId, input.requestId);
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.sourceHash, sha256(callerSource));
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(native.wireHash, sha256(native.code));
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.doesNotMatch(native.code, /\.save\(|\.activate\(/);
  assert.equal(
    sha256(rpcPayload),
    sha256(JSON.stringify({ ...prepared.request }))
  );
  await admission.check(admission.prepare(native.admissionCode));
});

test("check.set rejects the historical scalar measurement alias before broker submission", async () => {
  const submits: string[] = [];
  const broker: BrokerPort = {
    submit: async (_clientId, request) => {
      submits.push(request.code);
      return {
        id: "offline-job",
        requestId: request.requestId,
        state: "succeeded",
        sourceHash: createHash("sha256").update(request.code).digest("hex"),
      };
    },
    get: async () => {
      throw new Error("not used");
    },
    cancel: async () => {
      throw new Error("not used");
    },
    status: async () => ({
      instanceId: "offline",
      generation: 0,
      paused: false,
      active: null,
      unresolved: 0,
    }),
    control: async () => {
      throw new Error("not used");
    },
  };
  const unsupported: readonly {
    readonly data: JsonValue;
    readonly requestId: string;
    readonly message: RegExp;
  }[] = [
    {
      data: {
        schemaVersion: 1,
        checks: [
          {
            id: "volume",
            predicate: {
              kind: "scalar",
              measurement: {
                operation: "measure.volume",
                data: { ref: "body-token" },
              },
              expected: { min: "1 cm^3" },
            },
          },
        ],
      },
      requestId: "check-set-measurement-missing-seam",
      message: /missing check engine seam.*ctx\.call\('check'\)/,
    },
    {
      data: {
        schemaVersion: 1,
        checks: [
          {
            id: "external",
            predicate: {
              kind: "boolean",
              actual: { value: true },
              expected: true,
            },
            externalResult: {
              operation: "measure.volume",
              data: { ref: "body-token" },
            },
          },
        ],
      },
      requestId: "check-set-external-result-missing-seam",
      message: /externalResult has no pinned runtime consumer/,
    },
    {
      data: {
        schemaVersion: 1,
        checks: [
          {
            id: "unknown-external",
            predicate: { kind: "unregistered-predicate" },
            externalResult: {
              operation: "measure.volume",
              data: { ref: "body-token" },
            },
          },
        ],
      },
      requestId: "check-set-unknown-external-result",
      message: /externalResult has no pinned runtime consumer/,
    },
  ];

  for (const candidate of unsupported) {
    await assert.rejects(
      () =>
        runtime.execute(broker, "check-set-test", {
          operation: "check.set",
          data: candidate.data,
          document,
          requestId: candidate.requestId,
        }),
      candidate.message
    );
  }
  assert.deepEqual(submits, []);
});

test("qualification kit stays pending and cannot claim live, cleanup, review or grant evidence", () => {
  const pending = oracle.qualification;
  assert.equal(pending.state, "DRAFT_NOT_QUALIFIED");
  assert.equal(pending.qualified, false);
  assert.equal(pending.rootGrant, "PENDING");
  assert.equal(pending.grantBoundTo, "PENDING");
  assert.equal(pending.liveFusion.attempted, false);
  assert.equal(pending.liveFusion.status, "PENDING");
  assert.equal(pending.ownedFixture.kind, "UNSAVED");
  assert.equal(pending.ownedFixture.created, false);
  assert.equal(pending.ownedFixture.saved, false);
  assert.equal(pending.ownedFixture.documentName, "PENDING");
  assert.equal(pending.ownedFixture.creationId, "PENDING");
  assert.equal(pending.exactTargetReadback.performed, false);
  assert.equal(pending.exactTargetReadback.independent, false);
  assert.equal(pending.exactTargetReadback.documentIdentity, "PENDING");
  assert.equal(pending.exactTargetReadback.operationResult, "PENDING");
  assert.equal(pending.guardedCleanup.required, true);
  assert.equal(pending.guardedCleanup.performed, false);
  assert.equal(pending.guardedCleanup.identityGuarded, false);
  assert.equal(pending.guardedCleanup.status, "PENDING");
  assert.equal(pending.captures.caller.captured, false);
  assert.equal(pending.captures.native.captured, false);
  assert.equal(pending.captures.rpc.captured, false);
  assert.equal(pending.captures.matchingPayloadHashes, false);
  assert.equal(pending.captures.caller.sha256, "PENDING");
  assert.equal(pending.captures.native.sha256, "PENDING");
  assert.equal(pending.captures.rpc.sha256, "PENDING");
  assert.equal(pending.independentMinimumReview.sessionId, "PENDING");
  assert.equal(pending.independentMinimumReview.sourceSHA, "PENDING");
  assert.equal(pending.independentMinimumReview.payloadSHA256, "PENDING");
  assert.equal(pending.independentMinimumReview.result, "PENDING");
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(pending.forbiddenActions).map(([name, value]) => [
        name,
        [value.attempted, value.status],
      ])
    ),
    Object.fromEntries(
      Object.keys(pending.forbiddenActions).map((name) => [
        name,
        [false, "PENDING"],
      ])
    )
  );
});
