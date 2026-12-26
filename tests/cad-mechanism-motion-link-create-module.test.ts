import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/mechanism-motion-link-create";
import type { JsonValue } from "../src/contracts";
import { createNativeMcpClient } from "../src/native/mcp-client";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const document = {
  name: "MotionLink module fixture",
  creationId: "motion-link-module-fixture",
};
const input = (
  jointOne: JsonValue = { kind: "joint", token: "driver" },
  jointTwo: JsonValue = { kind: "joint", token: "follower" }
): JsonValue => ({
  schemaVersion: 1,
  frame: "component",
  confirm: true,
  jointOne,
  jointTwo,
  valueOne: "1 rad",
  valueTwo: "2 rad",
});
const runtime = createCadRuntime({
  sourceRoot: process.cwd(),
  methods: [cadMethod],
});
const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "mechanism.motion-link.create",
    data,
    document,
    requestId: "motion-link-offline-request",
  });

const functions = (code: string): string[] =>
  [...code.matchAll(/^def (_[A-Za-z_0-9]+)\(/gm)]
    .map((match) => match[1]!)
    .sort();

const commonFunctions = [
  "_cad_document_design",
  "_cad_joint_motion_type_name",
  "_motion_link_angle",
  "_motion_link_capture_ready",
  "_motion_link_create",
  "_motion_link_explicit_units",
  "_motion_link_guard",
  "_motion_link_number",
  "_motion_link_reference",
  "_motion_link_require_result",
  "_motion_link_unique",
  "_motion_link_validate_joint",
];
const tokenFunctions = [
  ...commonFunctions,
  "_motion_link_joint_token",
  "_motion_link_joint_token_candidates",
];
const componentTokenFunctions = [
  ...commonFunctions,
  "_motion_link_joint_token_candidates",
  "_motion_link_component_token",
  "_motion_link_joint_token_in_component",
];
const nameFunctions = [
  ...tokenFunctions,
  "_motion_link_aliases_current",
  "_motion_link_component_name",
  "_motion_link_component_token",
  "_motion_link_joint_name",
  "_motion_link_joint_token_in_component",
];

const sha256 = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

const captureNativeRpc = async (
  requestId: string,
  code: string
): Promise<Record<string, unknown>> => {
  let captured: Record<string, unknown> | undefined;
  const client = createNativeMcpClient(
    {
      endpoint: "http://127.0.0.1:8765/mcp",
      transport: "node",
      authorize: () => ({}),
      assertOwner: () => {},
      capture: (payload) => {
        captured = payload;
      },
    },
    {
      post: async (_server, payload) => {
        if (payload["method"] === "notifications/initialized")
          return { status: 204, raw: "" };
        const id = payload["id"];
        const result =
          payload["method"] === "initialize"
            ? { protocolVersion: "2025-03-26" }
            : { content: [{ type: "text", text: "{}" }] };
        return {
          status: 200,
          sessionId: "motion-link-offline-session",
          raw: JSON.stringify({ jsonrpc: "2.0", id, result }),
        };
      },
    }
  );
  await client.execute(requestId, code, 10_000, () => {});
  assert.ok(captured, "Native MCP client must create one tools/call payload");
  return captured;
};

test("token-only and component-scoped references emit independent exact helper closures", () => {
  const tokenOnly = prepare(input());
  const caller = tokenOnly.request.code;
  assert.deepEqual(functions(caller), [...tokenFunctions].sort());
  for (const required of [
    "import json as _motion_link_json",
    "import math as _motion_link_math",
    "import re as _motion_link_re",
    "import adsk.core as _motion_link_core",
    "import adsk.fusion as _motion_link_fusion",
    "def _motion_link_create(",
    "def _motion_link_joint_token(",
  ])
    assert.ok(caller.includes(required), `token input requires ${required}`);
  for (const unused of [
    "_motion_link_aliases_current",
    "_motion_link_component_name",
    "_motion_link_component_token",
    "_motion_link_joint_name",
    "_motion_link_joint_token_in_component",
    "_cad_entity_context",
    "_cad_basic_reference",
    "_CAD_KINDS",
    "_native_drive",
  ])
    assert.equal(caller.includes(unused), false, `token input omits ${unused}`);
  assert.match(
    caller,
    /motion_link_joint_one = _motion_link_joint_token\(design, "driver", "joint"\)/
  );
  assert.match(caller, /"1 rad", "2 rad", False/);
  assert.doesNotMatch(caller, /\bplan\b|_motion_link_json\.loads/);

  const componentScoped = prepare(
    input(
      {
        kind: "joint",
        token: "driver",
        component: { kind: "component", token: "native-component" },
      },
      {
        kind: "joint",
        token: "follower",
        component: { kind: "component", token: "native-component" },
      }
    )
  );
  assert.deepEqual(
    functions(componentScoped.request.code),
    [...componentTokenFunctions].sort()
  );
  assert.match(
    componentScoped.request.code,
    /_motion_link_component_token\(design, "native-component"\)/
  );
  assert.match(
    componentScoped.request.code,
    /_motion_link_joint_token_in_component\(design, "driver", "joint", motion_link_component_one\)/
  );
  assert.doesNotMatch(
    componentScoped.request.code,
    /def _motion_link_(?:aliases_current|component_name|joint_name)\(/
  );
});

test("name references retain alias resolution and alias-change guards only when needed", () => {
  const prepared = prepare(
    input(
      { kind: "joint", name: "Driver" },
      { kind: "joint", name: "Follower" }
    )
  );
  const caller = prepared.request.code;
  assert.deepEqual(functions(caller), [...nameFunctions].sort());
  assert.match(caller, /alias_snapshots: dict\[str, object\] = \{\}/);
  assert.match(caller, /_motion_link_aliases_current\(root, alias_snapshots\)/);
  assert.match(
    caller,
    /root\.attributes\.itemByName\("fmcad\.aliases", name\)/
  );
  assert.match(caller, /Entity alias changed after its reference snapshot/);
  assert.match(
    caller,
    /_motion_link_joint_name\(design, root, root, "Driver", "joint", alias_snapshots, set\(\)\)/
  );
});

test("each input-specific caller and Native payload passes pinned SDK admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const cases: readonly (readonly [string, JsonValue, JsonValue])[] = [
    [
      "token",
      { kind: "joint", token: "driver" },
      { kind: "joint", token: "follower" },
    ],
    [
      "component token",
      {
        kind: "joint",
        token: "driver",
        component: { kind: "component", token: "assembly" },
      },
      {
        kind: "joint",
        token: "follower",
        component: { kind: "component", token: "assembly" },
      },
    ],
    [
      "name",
      { kind: "joint", name: "Driver" },
      { kind: "joint", name: "Follower" },
    ],
    ["string names", "Driver", "Follower"],
    [
      "component name",
      {
        kind: "joint",
        token: "driver",
        component: { kind: "component", name: "Assembly" },
      },
      {
        kind: "joint",
        token: "follower",
        component: { kind: "component", name: "Assembly" },
      },
    ],
    [
      "component string",
      { kind: "joint", token: "driver", component: "Assembly" },
      { kind: "joint", token: "follower", component: "Assembly" },
    ],
  ];

  for (const [label, jointOne, jointTwo] of cases) {
    const prepared = prepare(input(jointOne, jointTwo));
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    for (const [layer, code] of [
      ["caller", prepared.request.code],
      ["Native", native.admissionCode],
    ] as const) {
      const checked = await admission.check(admission.prepare(code));
      assert.equal(
        checked.report.status,
        "passed",
        `${label} ${layer}: ${JSON.stringify(checked.report.diagnostics)}`
      );
      assert.deepEqual(checked.report.diagnostics, []);
    }
    const rpc = await captureNativeRpc(
      `${prepared.request.requestId}-${label}`,
      native.code
    );
    const expectedRpc = {
      jsonrpc: "2.0",
      id: `${prepared.request.requestId}-${label}`,
      method: "tools/call",
      params: {
        name: "execute_python",
        arguments: { code: native.code, persistent: false },
      },
    };
    assert.deepEqual(rpc, expectedRpc);
    assert.equal(
      sha256(JSON.stringify(rpc)),
      sha256(JSON.stringify(expectedRpc))
    );
  }
});

test("the public caller and Native wrapper retain matching hashes", () => {
  const prepared = prepare(input());
  const caller = prepared.request.code;
  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.sourceHash, sha256(caller));

  const native = preparePinnedPython(
    caller,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(native.wireHash, sha256(native.code));
  assert.ok(native.code.includes(JSON.stringify(caller)));
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
});

test("input validation preserves pinned ordering and rejects before payload preparation", () => {
  assert.throws(
    () =>
      prepare({
        schemaVersion: 1,
        frame: "component",
        confirm: true,
        jointOne: { kind: "joint", token: "same" },
        jointTwo: { token: "same", kind: "joint" },
        valueOne: "",
        valueTwo: "1 rad",
      }),
    /motion-link requires two distinct joints/
  );
  assert.throws(
    () =>
      prepare({
        schemaVersion: 1,
        frame: "component",
        confirm: true,
        jointOne: null,
        jointTwo: { kind: "joint", token: "two" },
        valueOne: "",
        valueTwo: "1 rad",
      }),
    /jointOne must be a nonempty native joint reference/
  );
  assert.throws(
    () =>
      prepare({
        schemaVersion: 1,
        frame: "component",
        confirm: true,
        jointOne: { kind: "joint", token: "one" },
        jointTwo: { kind: "joint", token: "two" },
        valueOne: " ",
        valueTwo: "1 rad",
      }),
    /valueOne must be a bounded angle expression/
  );
  assert.throws(
    () => prepare({ ...(input() as object), unexpected: true } as JsonValue),
    /unsupported \["unexpected"\]/
  );
  assert.throws(
    () =>
      createCadRuntime({
        sourceRoot: path.resolve(process.cwd()),
        methods: [
          {
            ...cadMethod,
            definitions: cadMethod.definitions.filter(
              ({ symbol }) => symbol !== "_motion_link_joint_token_candidates"
            ),
          },
        ],
      }).prepare({
        operation: "mechanism.motion-link.create",
        data: input(),
        document,
      }),
    /Missing payload definition: _motion_link_joint_token_candidates/
  );
});
