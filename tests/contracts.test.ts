import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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

test("result mode is validated, hash-bound, and absent requests retain legacy bytes", () => {
  const legacy = decodeExecuteRequest(request);
  assert.equal(JSON.stringify(legacy), JSON.stringify(request));
  assert.equal(
    createHash("sha256").update(JSON.stringify(legacy)).digest("hex"),
    "fe62c058359cccccc461b12a1b57a1bee1f6be459c9d3dcfa9d81a0e04fbb2d0"
  );

  const capture = decodeExecuteRequest({ ...request, resultMode: "capture" });
  const none = decodeExecuteRequest({ ...request, resultMode: "none" });
  assert.equal(Reflect.get(capture, "resultMode"), "capture");
  assert.equal(Reflect.get(none, "resultMode"), "none");
  assert.notEqual(JSON.stringify(capture), JSON.stringify(none));
  assert.notEqual(
    createHash("sha256").update(JSON.stringify(capture)).digest("hex"),
    createHash("sha256").update(JSON.stringify(none)).digest("hex")
  );
  assert.ok(Object.isFrozen(none));
  assert.throws(() => decodeExecuteRequest({ ...request, resultMode: "omit" }));
  assert.throws(() => decodeExecuteRequest({ ...request, resultMode: null }));
});

test("internal type-check context is bounded and retained for admission", () => {
  const typeCheckPrelude =
    "from typing import TYPE_CHECKING\nif TYPE_CHECKING:\n    class _PayloadType: ...\n";
  const accepted = decodeExecuteRequest({ ...request, typeCheckPrelude });
  assert.equal(accepted.typeCheckPrelude, typeCheckPrelude);
  assert.throws(() =>
    decodeExecuteRequest({ ...request, typeCheckPrelude: "  " })
  );
  assert.throws(() =>
    decodeExecuteRequest({
      ...request,
      typeCheckPrelude: "x".repeat(1_048_577),
    })
  );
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
