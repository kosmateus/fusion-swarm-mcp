import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeApplicationDocumentsDiscoveryInput,
  decodeApplicationDocumentsDiscoveryResult,
} from "../src/contracts";
import { prepareApplicationDocumentsDiscovery } from "../src/cad/application-documents-discovery";
import { createHash } from "node:crypto";
import { decodeNativeApplicationDocuments } from "../src/runtime/execution-result";
import { spawnSync } from "node:child_process";

for (const requestId of [
  "__FMCAD_DISCOVERY_REQUEST_ID__",
  "__FMCAD_DISCOVERY_SOURCE_HASH__",
  "$$",
  "$&",
  "$`",
  "$'",
  'quoted "name" and \\path',
  "line\nbreak\ttab",
  "Zażółć 😀",
]) {
  test(`application discovery preserves literal request ID ${JSON.stringify(requestId)}`, () => {
    const prepared = prepareApplicationDocumentsDiscovery(
      decodeApplicationDocumentsDiscoveryInput({ requestId })
    );
    assert.doesNotMatch(
      prepared.code,
      /^\s*_discovery_(?:rows|row):\s*(?:list|dict)\[.*\]\s*=/m
    );
    // Parse the actual generated Python; do not execute imports or SDK calls.
    const parsed = spawnSync(
      "python3",
      [
        "-I",
        "-S",
        "-B",
        "-c",
        [
          "import ast, json, sys",
          "tree = ast.parse(sys.stdin.read())",
          "values = {node.targets[0].id: ast.literal_eval(node.value)",
          "          for node in tree.body if isinstance(node, ast.Assign)",
          "          and isinstance(node.targets[0], ast.Name)",
          "          and node.targets[0].id in ('_discovery_request_id', '_discovery_source_hash')}",
          "print(json.dumps(values))",
        ].join("\n"),
      ],
      { input: prepared.code, encoding: "utf8" }
    );
    assert.equal(parsed.status, 0, parsed.stderr);
    assert.deepEqual(JSON.parse(parsed.stdout), {
      _discovery_request_id: requestId,
      _discovery_source_hash: prepared.sourceHash,
    });
    assert.equal(
      prepared.wireHash,
      createHash("sha256").update(prepared.code, "utf8").digest("hex")
    );
  });
}

test("minimal discovery payload has stable ordinary wire bytes", () => {
  const prepared = prepareApplicationDocumentsDiscovery({
    requestId: "application-documents-live-capture-20261203",
  });
  assert.equal(
    prepared.sourceHash,
    "031c6fa61e238d57ed5b619486d07baa0b0adb4b7a040858bfcaa00734aedba3"
  );
  assert.equal(
    prepared.wireHash,
    "c267432b737bbdcb368721f90e4699a86f8c9747bdb9ed1e6f2480fd0521f778"
  );
});

test("application document discovery accepts only a fixed request ID", () => {
  const request = decodeApplicationDocumentsDiscoveryInput({
    requestId: "document-discovery-1",
  });
  assert.deepEqual(request, { requestId: "document-discovery-1" });
  assert.ok(Object.isFrozen(request));

  for (const input of [
    {},
    { requestId: "" },
    { requestId: "x".repeat(257) },
    { requestId: "request-1", code: "print('arbitrary')" },
    { requestId: "request-1", scope: "application" },
    { requestId: "request-1", document: { name: "un-pinned" } },
    { requestId: "request-1", operation: "execute_python" },
  ]) {
    assert.throws(() => decodeApplicationDocumentsDiscoveryInput(input));
  }
});

test("application discovery readback returns only exact document metadata", () => {
  const result = decodeApplicationDocumentsDiscoveryResult(
    {
      requestId: "document-discovery-1",
      documents: [
        {
          name: "Unsaved design",
          creationId: "creation-1",
        },
        {
          name: "Saved design",
          creationId: "creation-2",
          fileId: "file-2",
          version: 7,
        },
      ],
    },
    "document-discovery-1"
  );
  assert.deepEqual(result, {
    requestId: "document-discovery-1",
    documents: [
      { name: "Unsaved design", creationId: "creation-1" },
      {
        name: "Saved design",
        creationId: "creation-2",
        fileId: "file-2",
        version: 7,
      },
    ],
  });
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.documents));
  assert.ok(Object.isFrozen(result.documents[0]));

  for (const invalid of [
    {
      requestId: "other-request",
      documents: [],
    },
    {
      requestId: "document-discovery-1",
      documents: [{ name: "missing identity" }],
    },
    {
      requestId: "document-discovery-1",
      documents: [{ name: "bad", creationId: "creation-1", version: 7 }],
    },
    {
      requestId: "document-discovery-1",
      documents: [
        {
          name: "bad",
          creationId: "creation-1",
          fileId: "file-1",
          extra: true,
        },
      ],
    },
  ]) {
    assert.throws(() =>
      decodeApplicationDocumentsDiscoveryResult(invalid, "document-discovery-1")
    );
  }
});

test("application discovery compiles one fixed minimal read with stable source identity", () => {
  const first = prepareApplicationDocumentsDiscovery({
    requestId: "document-discovery-1",
  });
  const second = prepareApplicationDocumentsDiscovery({
    requestId: "document-discovery-2",
  });
  const digest = (value: string) =>
    createHash("sha256").update(value, "utf8").digest("hex");

  assert.equal(first.sourceHash, second.sourceHash);
  assert.equal(first.wireHash, digest(first.code));
  assert.notEqual(first.wireHash, second.wireHash);
  assert.match(first.code, /Application\.get\(\)/);
  assert.match(first.code, /documents\.count/);
  assert.match(first.code, /creationId/);
  assert.match(first.code, /dataFile/);
  assert.match(first.code, /versionNumber/);
  assert.match(first.code, /globals\(\)\["_mcp_result"\]/);
  assert.doesNotMatch(
    first.code,
    /\bexec\s*\(|\bcompile\s*\(|\.activate\s*\(|documents\.add|\.save\s*\(|\.close\s*\(/
  );
  assert.doesNotMatch(first.code, /caller|operationId|documentBinding/);
});

test("Native application discovery receipt is bound to the exact source, request and runtime", () => {
  const prepared = prepareApplicationDocumentsDiscovery({
    requestId: "document-discovery-1",
  });
  const nativeResponse = (receipt: Record<string, unknown>) => ({
    content: [
      {
        type: "text",
        text: JSON.stringify({
          success: true,
          stdout: "",
          stderr: "",
          return_value: JSON.stringify(receipt),
        }),
      },
    ],
    isError: false,
  });
  const receipt = {
    schema: "fmcad.application-documents.v1",
    requestId: "document-discovery-1",
    sourceHash: prepared.sourceHash,
    pid: 34276,
    documents: [
      {
        name: "Saved design",
        creationId: "creation-1",
        fileId: "file-1",
        version: 3,
      },
    ],
  };
  assert.deepEqual(
    decodeNativeApplicationDocuments(nativeResponse(receipt), {
      requestId: receipt.requestId,
      sourceHash: prepared.sourceHash,
      pid: 34276,
    }),
    {
      kind: "completed",
      result: {
        requestId: receipt.requestId,
        documents: [
          {
            name: "Saved design",
            creationId: "creation-1",
            fileId: "file-1",
            version: 3,
          },
        ],
      },
    }
  );
  assert.throws(() =>
    decodeNativeApplicationDocuments(
      nativeResponse({ ...receipt, pid: 34277 }),
      {
        requestId: receipt.requestId,
        sourceHash: prepared.sourceHash,
        pid: 34276,
      }
    )
  );
  assert.throws(() =>
    decodeNativeApplicationDocuments(
      nativeResponse({ ...receipt, sourceHash: "0".repeat(64) }),
      {
        requestId: receipt.requestId,
        sourceHash: prepared.sourceHash,
        pid: 34276,
      }
    )
  );
  assert.throws(() =>
    decodeNativeApplicationDocuments(
      nativeResponse({ ...receipt, scope: "document" }),
      {
        requestId: receipt.requestId,
        sourceHash: prepared.sourceHash,
        pid: 34276,
      }
    )
  );
});
