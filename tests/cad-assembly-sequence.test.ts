import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createNativeMcpClient } from "../src/native/mcp-client";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import type {
  ObjectValue,
  RequestOptions,
  Response,
  Server,
} from "../src/transport/contracts";

const methodDirectory = resolve(__dirname, "../src/cad/methods");
const methods = loadCadMethodModules(methodDirectory);
const assemblySequenceMethod = methods.find(
  (method) => method.operation === "assembly.sequence"
);
assert.ok(assemblySequenceMethod);

const document: DocumentPin = {
  name: "Assembly sequence offline fixture",
  creationId: "assembly-sequence-offline",
};

const runtime = createCadRuntime({
  sourceRoot: process.cwd(),
  methods: [assemblySequenceMethod],
});
const admission = createPythonAdmission({
  typingRoot: resolve(process.cwd(), "runtime/python/typing"),
});

const prepareSequence = (data: JsonValue, pin: DocumentPin = document) => {
  const prepared = runtime.prepare({
    operation: "assembly.sequence",
    data,
    document: pin,
    requestId: "assembly-sequence-offline-request",
  });
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  return { prepared, native };
};

const digest = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");

const pinnedOracleCommit = "d4d5b6d127a89b9b05b325f235b4a56e478176ab";

const pythonHarness = `
import contextlib, io, json, sys, types

request = json.load(sys.stdin)

class Design:
    def __init__(self):
        self.rootComponent = object()
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

class Products:
    def __init__(self, design):
        self.design = design
        self.item_calls = []
    def itemByProductType(self, product_type):
        self.item_calls.append(product_type)
        assert product_type == "DesignProductType"
        return self.design

class Document:
    def __init__(self, name, creation_id):
        self.name = name
        self.creationId = creation_id
        self.isValid = True
        self.isSaved = False
        self.dataFile = None
        self.products = Products(Design())
        self.close_calls = []
    def close(self, save_changes):
        self.close_calls.append(save_changes)
        self.isValid = False

class Documents:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
        self.item_calls = []
    def item(self, index):
        self.item_calls.append(index)
        return self.values[index]

target = Document(
    "Assembly sequence offline fixture",
    "assembly-sequence-offline",
)
peer = Document("Anchor document", "assembly-sequence-anchor")
class Application:
    def __init__(self):
        self.documents = Documents([peer, target])
        self.activeDocument = peer
    @staticmethod
    def get():
        return app
app = Application()

adsk = types.ModuleType("adsk")
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
core.Application = Application
fusion.Design = Design
adsk.core = core
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

def execute(code, scope):
    output = io.StringIO()
    try:
        with contextlib.redirect_stdout(output):
            exec(compile(code, "<assembly-sequence-offline>", "exec"), scope)
        return {"result": json.loads(output.getvalue())}
    except Exception as error:
        return {"errorType": type(error).__name__, "error": str(error)}

caller_scope = {
    "__name__": "__main__",
    "__swarm_document__": target,
}
caller = execute(request["caller"], caller_scope)
native_scope = {"__name__": "__main__"}
native_execution = execute(request["native"], native_scope)
receipt = (
    json.loads(native_scope["_mcp_result"])
    if "_mcp_result" in native_scope
    else None
)
print(json.dumps({
    "caller": caller,
    "native": native_execution,
    "receipt": receipt,
    "resolvedExactDocument": native_scope.get("_swarm_document") is target,
    "documentItemCalls": app.documents.item_calls,
    "designCalls": target.products.item_calls,
    "activeDocument": app.activeDocument.name,
    "targetCloseCalls": target.close_calls,
    "anchorCloseCalls": peer.close_calls,
    "targetIsValid": target.isValid,
}))
`;

const executeOffline = (caller: string, native: string) => {
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", pythonHarness], {
    input: JSON.stringify({ caller, native }),
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    caller:
      | { result: Record<string, JsonValue> }
      | { errorType: string; error: string };
    native:
      | { result: Record<string, JsonValue> }
      | { errorType: string; error: string };
    receipt: {
      swarmSourceHash: string;
      pid: number;
      document: { name: string; creationId: string };
      returnValue: string | null;
    } | null;
    resolvedExactDocument: boolean;
    documentItemCalls: number[];
    designCalls: string[];
    activeDocument: string;
    targetCloseCalls: boolean[];
    anchorCloseCalls: boolean[];
    targetIsValid: boolean;
  };
};

test("assembly.sequence is uniquely registered with its pinned non-activating contract", () => {
  assert.equal(
    methods.filter((method) => method.operation === "assembly.sequence").length,
    1
  );
  assert.equal(
    new Set(assemblySequenceMethod.definitions.map(({ symbol }) => symbol))
      .size,
    assemblySequenceMethod.definitions.length
  );

  const { prepared } = prepareSequence({ parts: ["base"] });
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.equal(prepared.sourceHash, digest(prepared.request.code));
});

test("each declared input variant emits only its exact helper closure and passes admission", async () => {
  const variants = [
    {
      data: { parts: ["base"] },
      expected: [],
      symbols: [],
    },
    {
      data: { parts: ["base", "cover"], dependencies: [["base", "cover"]] },
      expected: [
        "assembly.sequence.dependencies",
        "assembly.sequence.import.deque",
        "assembly.sequence.order",
      ],
      symbols: ["_assembly_sequence_dependencies", "_assembly_sequence_order"],
    },
    {
      data: {
        parts: ["base", "cover"],
        disconnectedMedia: [{ name: "cable", connects: ["base", "cover"] }],
      },
      expected: ["assembly.sequence.media"],
      symbols: ["_assembly_sequence_media"],
    },
    {
      data: {
        parts: ["base"],
        serviceStates: [{ part: "base", requires: [{ state: "isolated" }] }],
      },
      expected: ["assembly.sequence.service-states.validate"],
      symbols: ["_assembly_sequence_service_states_validate"],
    },
    {
      data: {
        parts: ["base"],
        phases: [{ name: "install", parts: ["base"] }],
      },
      expected: ["assembly.sequence.phases"],
      symbols: ["_assembly_sequence_phases"],
    },
    {
      data: { parts: ["base"], removedParts: ["base"] },
      expected: [],
      symbols: [],
    },
    {
      data: { parts: ["base"], frame: "assembly-root" },
      expected: [],
      symbols: [],
    },
  ] as const;

  for (const variant of variants) {
    const { prepared, native } = prepareSequence(variant.data);
    await admission.check(admission.prepare(native.code));
    const units = prepared.artifact.units.map(({ id }) => id);
    assert.deepEqual(
      units
        .filter(
          (id) =>
            id.startsWith("assembly.sequence.") ||
            id.startsWith("shared.document.") ||
            id === "cad.registered-types" ||
            id === "cad.wrapper"
        )
        .sort(),
      [
        ...variant.expected,
        "cad.registered-types",
        "cad.wrapper",
        "shared.document.cast",
        "shared.document.design",
        "shared.document.fusion",
      ].sort()
    );
    const callerSymbols = [
      ...prepared.request.code.matchAll(
        /^def (_assembly_sequence_[a-z_]+)\(/gm
      ),
    ]
      .map((match) => match[1])
      .sort();
    assert.deepEqual(callerSymbols, [...variant.symbols].sort());
    assert.ok(native.code.includes(JSON.stringify(prepared.request.code)));
    assert.equal(
      prepared.request.code.includes(
        "from collections import deque as _assembly_sequence_deque"
      ),
      variant.expected.some(
        (sourceId) => sourceId === "assembly.sequence.import.deque"
      )
    );
    assert.doesNotMatch(
      prepared.request.code,
      /service_path_check|tool_access|fixture_access|CAD_HANDLERS|assembly\.rigid_group/
    );
  }

  const removalOnly = prepareSequence({
    parts: ["base"],
    removedParts: ["base"],
  }).prepared.request.code;
  assert.match(removalOnly, /row\["removeBlockers"\] = \[\]/);
  assert.match(removalOnly, /row\["disconnections"\] = \[\]/);
  assert.match(removalOnly, /row\["servicePrerequisites"\] = \[\]/);
  assert.doesNotMatch(removalOnly, /service_by_part|media_items/);

  const serviceOnly = prepareSequence({
    parts: ["base"],
    serviceStates: [{ part: "base", requires: ["isolated"] }],
  }).prepared.request.code;
  assert.doesNotMatch(serviceOnly, /service_by_part/);

  const explicitDefaults = prepareSequence({
    parts: ["base"],
    dependencies: [],
    removedParts: [],
    disconnectedMedia: [],
    serviceStates: [],
    phases: [],
  }).prepared.artifact.units.map(({ id }) => id);
  assert.deepEqual(
    explicitDefaults.filter((id) => id.startsWith("assembly.sequence.")),
    []
  );
});

test("removing any helper needed by a declared input fails closed without a broader fallback", () => {
  const requiredByInput = [
    [
      { parts: ["base", "cover"], dependencies: [["base", "cover"]] },
      "_assembly_sequence_order",
    ],
    [
      { parts: ["base", "cover"], dependencies: [["base", "cover"]] },
      "_assembly_sequence_deque",
    ],
    [
      { parts: ["base", "cover"], dependencies: [["base", "cover"]] },
      "_assembly_sequence_dependencies",
    ],
    [
      {
        parts: ["base"],
        disconnectedMedia: [{ name: "wire", connects: ["base", "base"] }],
      },
      "_assembly_sequence_media",
    ],
    [
      { parts: ["base"], serviceStates: [{ part: "base", requires: ["off"] }] },
      "_assembly_sequence_service_states_validate",
    ],
    [
      {
        parts: ["base"],
        serviceStates: [{ part: "base", requires: ["off"] }],
        removedParts: ["base"],
      },
      "_assembly_sequence_service_states",
    ],
    [
      { parts: ["base"], phases: [{ name: "install", parts: ["base"] }] },
      "_assembly_sequence_phases",
    ],
    [{ parts: ["base"] }, "_cad_document_design"],
    [{ parts: ["base"] }, "_cad_document_cast"],
  ] as const;

  for (const [data, missingSymbol] of requiredByInput) {
    const method = {
      ...assemblySequenceMethod,
      definitions: assemblySequenceMethod.definitions.filter(
        ({ symbol }) => symbol !== missingSymbol
      ),
    };
    const incompleteRuntime = createCadRuntime({
      sourceRoot: process.cwd(),
      methods: [method],
    });
    assert.throws(
      () =>
        incompleteRuntime.prepare({
          operation: "assembly.sequence",
          data,
          document,
          requestId: "assembly-sequence-missing-dependency",
        }),
      new RegExp(`Missing payload definition: ${missingSymbol}`)
    );
  }
});

test(`the pinned GM27 oracle (${pinnedOracleCommit}) matches the exact Caller and Native result`, async () => {
  const data = {
    schemaVersion: 1,
    parts: ["base", "connector", "shaft", "housing"],
    dependencies: [
      ["base", "connector"],
      ["connector", "shaft"],
      ["shaft", "housing"],
    ],
    removedParts: ["connector"],
    disconnectedMedia: [
      { name: "PWR-cable", connects: ["connector", "shaft"] },
    ],
    serviceStates: [
      {
        part: "shaft",
        requires: [{ media: "PWR-cable", state: "disconnected" }],
      },
    ],
  };
  const { prepared, native } = prepareSequence(data);
  await admission.check(admission.prepare(native.code));

  assert.equal(prepared.sourceHash, digest(prepared.request.code));
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(native.wireHash, digest(native.code));
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.match(native.code, /swarmSourceHash/);
  assert.doesNotMatch(
    native.code,
    /activeDocument|\.activate\(|_swarm_app|_swarm_scope/
  );

  const output = executeOffline(prepared.request.code, native.code);
  assert.deepEqual(output.caller, output.native);
  assert.equal(output.resolvedExactDocument, true);
  assert.deepEqual(output.documentItemCalls, [0, 1]);
  assert.deepEqual(output.designCalls, [
    "DesignProductType",
    "DesignProductType",
  ]);
  assert.equal(output.activeDocument, "Anchor document");
  assert.deepEqual(output.targetCloseCalls, []);
  assert.deepEqual(output.anchorCloseCalls, []);
  assert.equal(output.targetIsValid, true);
  assert.equal(output.receipt?.swarmSourceHash, prepared.sourceHash);
  assert.deepEqual(output.receipt?.document, {
    name: document.name,
    creationId: document.creationId,
  });
  assert.equal(output.receipt?.returnValue, null);

  assert.deepEqual(output.caller, {
    result: {
      schemaVersion: 1,
      operation: "assembly.sequence",
      documentIdentity: { name: document.name },
      units: { length: "cm", angle: "rad" },
      frame: {
        space: "component",
        component: { kind: "component", name: "root" },
      },
      associativity: "snapshot",
      warnings: [],
      method:
        "GM27 local assembly-sequence/service/tool/fixture geometry recipe",
      limitations: [
        "An exploded endpoint is not a feasible insertion path; swept access is sampled along the withdrawal and reported as bounds, never a continuous proof.",
        "Flexible media (wires/hoses) are never rigidized into assembly joints; they are recorded as disconnection prerequisites only.",
        "A cylindrical tool envelope is a simplification, not a full fingers/grip model.",
      ],
      provenance: {
        requirement: "GM27",
        source: "docs/ASSEMBLY_SEQUENCE.md",
      },
      affected: [],
      order: ["base", "connector", "shaft", "housing"],
      disassemblyOrder: ["housing", "shaft", "connector", "base"],
      blockers: {
        base: [],
        connector: ["base"],
        shaft: ["connector"],
        housing: ["shaft"],
      },
      removals: [
        {
          part: "connector",
          removeBlockers: ["shaft"],
          disconnections: ["PWR-cable"],
          servicePrerequisites: [],
        },
      ],
      cycles: [],
      mediaRigidized: false,
      mediaDisconnections: [
        {
          name: "PWR-cable",
          connects: ["connector", "shaft"],
          rigid: false,
        },
      ],
      phaseAssignments: {},
      unphased: ["base", "connector", "shaft", "housing"],
      status: "pass",
      success: true,
    },
  });
});

test("phase assignments and removal prerequisites preserve the pinned semantics", async () => {
  const { prepared, native } = prepareSequence({
    parts: ["base", "cover"],
    dependencies: [["base", "cover"]],
    removedParts: ["cover"],
    disconnectedMedia: [{ name: "power-cable", connects: ["base", "cover"] }],
    serviceStates: [{ part: "cover", requires: [{ state: "powerOff" }] }],
    phases: [
      { name: "base-install", parts: ["base"] },
      { name: "cover-install", parts: ["cover"] },
    ],
  });
  await admission.check(admission.prepare(native.code));
  const output = executeOffline(prepared.request.code, native.code);
  assert.ok("result" in output.caller);
  assert.deepEqual(output.caller.result["phaseAssignments"], {
    base: "base-install",
    cover: "cover-install",
  });
  assert.deepEqual(output.caller.result["unphased"], []);
  assert.deepEqual(output.caller.result["removals"], [
    {
      part: "cover",
      removeBlockers: [],
      disconnections: ["power-cable"],
      servicePrerequisites: [{ state: "powerOff" }],
    },
  ]);
});

test("invalid method payload variants fail before document design access", async () => {
  const invalidCases: Array<[JsonValue, string]> = [
    [
      { parts: ["base"], dependencies: [["missing", "base"]] },
      "dependency references an unknown part: missing -> base",
    ],
    [
      {
        parts: ["base"],
        disconnectedMedia: [{ name: "cable", connects: ["base", "missing"] }],
      },
      "media connects must reference two known parts",
    ],
    [
      {
        parts: ["base"],
        serviceStates: [{ part: "missing", requires: [{ state: "off" }] }],
      },
      "serviceStates references unknown part: missing",
    ],
    [
      { parts: ["base"], phases: [{ name: "install", parts: ["missing"] }] },
      "phase references unknown part: missing",
    ],
    [
      { parts: ["base"], removedParts: ["missing"] },
      "removedParts must reference known parts",
    ],
  ];

  for (const [data, expectedError] of invalidCases) {
    const { prepared, native } = prepareSequence(data);
    await admission.check(admission.prepare(native.code));
    const output = executeOffline(prepared.request.code, native.code);
    assert.deepEqual(output.caller, {
      errorType: "ValueError",
      error: expectedError,
    });
    assert.deepEqual(output.native, output.caller);
    assert.deepEqual(output.designCalls, []);
    assert.equal(output.receipt, null);
  }
});

test("malformed sequence options fail in the method payload before a result is emitted", async () => {
  const { prepared, native } = prepareSequence({
    parts: ["base"],
    dependencies: "not-an-array",
  });
  await admission.check(admission.prepare(native.code));
  const output = executeOffline(prepared.request.code, native.code);
  assert.deepEqual(output.caller, {
    errorType: "ValueError",
    error: "dependencies must be an array of [prerequisite, dependent] pairs",
  });
  assert.deepEqual(output.native, output.caller);
  assert.equal(output.receipt, null);
  assert.deepEqual(output.designCalls, []);
});

test("cycles fail the sequence and flexible media remain disconnection-only", async () => {
  const cycle = prepareSequence({
    parts: ["a", "b", "loose"],
    dependencies: [
      ["a", "b"],
      ["b", "a"],
    ],
  });
  const rigidMedia = prepareSequence({
    parts: ["base", "cover"],
    disconnectedMedia: [
      { name: "test-cable", connects: ["base", "cover"], rigid: true },
    ],
  });
  await admission.check(admission.prepare(cycle.native.code));
  await admission.check(admission.prepare(rigidMedia.native.code));

  const cycleOutput = executeOffline(
    cycle.prepared.request.code,
    cycle.native.code
  );
  assert.ok("result" in cycleOutput.caller);
  assert.equal(cycleOutput.caller.result["status"], "fail");
  assert.equal(cycleOutput.caller.result["success"], false);
  assert.deepEqual(cycleOutput.caller.result["order"], ["loose"]);
  assert.deepEqual(cycleOutput.caller.result["cycles"], ["a", "b"]);
  assert.deepEqual(cycleOutput.caller.result["disassemblyOrder"], ["loose"]);

  const rigidMediaOutput = executeOffline(
    rigidMedia.prepared.request.code,
    rigidMedia.native.code
  );
  assert.ok("result" in rigidMediaOutput.caller);
  assert.equal(rigidMediaOutput.caller.result["mediaRigidized"], false);
  assert.deepEqual(rigidMediaOutput.caller.result["mediaDisconnections"], [
    {
      name: "test-cable",
      connects: ["base", "cover"],
      rigid: true,
    },
  ]);
  assert.match(
    rigidMedia.prepared.request.code,
    /bool\(media\.get\("rigid", False\)\)/
  );
});

test("offline Caller, Native and RPC hashes bind the exact code while grant approval stays false", async () => {
  const { prepared, native } = prepareSequence({ parts: ["base"] });
  const captured: Record<string, unknown>[] = [];
  const methods: string[] = [];
  const requestId = "assembly-sequence-rpc-offline";
  const client = createNativeMcpClient(
    {
      endpoint: "http://127.0.0.1:8765/mcp",
      transport: "node",
      authorize: () => ({}),
      assertOwner: () => {},
      capture: (payload) => captured.push(payload),
    },
    {
      post: async (
        _server: Server,
        payload: ObjectValue,
        options: RequestOptions
      ): Promise<Response> => {
        const method = payload["method"];
        if (typeof method !== "string")
          throw new TypeError("Expected a typed MCP method");
        methods.push(method);
        const id = payload["id"];
        if (method === "initialize") {
          assert.equal(options.sessionId, undefined);
          assert.equal(typeof id, "string");
          return {
            status: 200,
            sessionId: "assembly-sequence-offline-session",
            raw: JSON.stringify({
              jsonrpc: "2.0",
              id,
              result: {
                protocolVersion: "2025-03-26",
                capabilities: {},
                serverInfo: {},
              },
            }),
          };
        }
        assert.equal(options.sessionId, "assembly-sequence-offline-session");
        if (method === "notifications/initialized")
          return { status: 202, raw: "" };
        assert.equal(method, "tools/call");
        assert.equal(id, requestId);
        return {
          status: 200,
          raw: JSON.stringify({
            jsonrpc: "2.0",
            id,
            result: {
              content: [{ type: "text", text: "offline fixture only" }],
            },
          }),
        };
      },
    }
  );
  const response = await client.execute(requestId, native.code, 1000, () => {});
  assert.deepEqual(response["content"], [
    { type: "text", text: "offline fixture only" },
  ]);
  assert.deepEqual(methods, [
    "initialize",
    "notifications/initialized",
    "tools/call",
  ]);

  const [rpc] = captured;
  assert.ok(rpc);
  assert.deepEqual(rpc, {
    jsonrpc: "2.0",
    id: requestId,
    method: "tools/call",
    params: {
      name: "execute_python",
      arguments: { code: native.code, persistent: false },
    },
  });
  const hashes = {
    caller: prepared.sourceHash,
    native: native.wireHash,
    rpc: digest(JSON.stringify(rpc)),
  };
  assert.equal(hashes.caller, digest(prepared.request.code));
  assert.equal(hashes.native, digest(native.code));
  assert.equal(new Set(Object.values(hashes)).size, 3);
  const offlineGrantBinding = {
    approved: false,
    operation: prepared.operation,
    callerHash: hashes.caller,
    nativeHash: hashes.native,
    rpcHash: hashes.rpc,
  };
  assert.equal(offlineGrantBinding.approved, false);
  assert.equal(offlineGrantBinding.operation, "assembly.sequence");
  assert.equal(offlineGrantBinding.callerHash, prepared.sourceHash);
  assert.equal(offlineGrantBinding.nativeHash, native.wireHash);
  assert.equal(offlineGrantBinding.rpcHash, hashes.rpc);
});

test("the public contract rejects missing, unsupported and non-v1 inputs before payload generation", () => {
  assert.throws(
    () =>
      runtime.prepare({
        operation: "assembly.sequence",
        data: {},
        document,
        requestId: "assembly-sequence-missing-parts",
      }),
    /Missing inputs: \['parts'\]; unsupported inputs: \[\]/
  );
  assert.throws(
    () =>
      runtime.prepare({
        operation: "assembly.sequence",
        data: { parts: ["base"], unsupportedReviewFlag: true },
        document,
        requestId: "assembly-sequence-unsupported-field",
      }),
    /unsupported inputs: \['unsupportedReviewFlag'\]/
  );
  assert.throws(
    () =>
      runtime.prepare({
        operation: "assembly.sequence",
        data: { schemaVersion: 2, parts: ["base"] },
        document,
        requestId: "assembly-sequence-unsupported-schema",
      }),
    /assembly.sequence requires schemaVersion 1/
  );
  assert.throws(
    () =>
      runtime.prepare({
        operation: "assembly.sequence",
        data: { parts: [] },
        document,
        requestId: "assembly-sequence-empty-parts",
      }),
    /parts must be a nonempty array of names/
  );
  assert.throws(
    () =>
      runtime.prepare({
        operation: "assembly.sequence",
        data: { parts: ["base", "base"] },
        document,
        requestId: "assembly-sequence-duplicate-parts",
      }),
    /part names must be unique/
  );
});
