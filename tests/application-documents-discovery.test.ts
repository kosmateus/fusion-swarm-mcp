import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeApplicationDocumentsDiscoveryInput,
  decodeApplicationDocumentsDiscoveryResult,
} from "../src/contracts";
import { prepareApplicationDocumentsDiscovery } from "../src/cad/application-documents-discovery";
import { createHash } from "node:crypto";
import { decodeNativeApplicationDocuments } from "../src/runtime/execution-result";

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
