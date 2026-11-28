import assert from "node:assert/strict";
import test from "node:test";
import { decodeExecuteRequest } from "../src/contracts";

const request = {
  requestId: "request",
  code: "print('hello')",
  document: { name: "Target", creationId: "creation" },
};

test("execution input is copied, frozen and contains no caller-supplied owner", () => {
  const accepted = decodeExecuteRequest(request);
  assert.deepEqual(accepted, request);
  assert.notEqual(accepted.document, request.document);
  assert.ok(Object.isFrozen(accepted));
  assert.ok(Object.isFrozen(accepted.document));
  assert.throws(() => decodeExecuteRequest({ ...request, clientId: "peer" }));
});

test("invalid or incomplete target pins and budgets are rejected", () => {
  for (const invalid of [
    { ...request, document: {} },
    { ...request, document: { name: "Target", creationId: "bad pin" } },
    {
      ...request,
      document: { name: "Target", creationId: "creation", version: 2 },
    },
    { ...request, timeoutMs: 0 },
    { ...request, timeoutMs: Infinity },
    { ...request, code: "" },
  ])
    assert.throws(() => decodeExecuteRequest(invalid));
});
