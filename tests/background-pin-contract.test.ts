import assert from "node:assert/strict";
import test from "node:test";
import { decodeExecuteRequest } from "../src/contracts";

const request = {
  requestId: "background-pin",
  code: "print('owned')",
  document: { name: "Owned", creationId: "owned" },
};

test("explicit background pin is preserved and frozen by the public request decoder", () => {
  for (const activateDocument of [false, true]) {
    const input = { ...request, activateDocument };
    const decoded = decodeExecuteRequest(input);
    assert.deepEqual(decoded, input);
    assert.ok(Object.isFrozen(decoded));
  }
  assert.deepEqual(decodeExecuteRequest(request), request);
});

test("background pin accepts only explicit boolean values", () => {
  for (const activateDocument of [null, 0, 1, "false", {}, []]) {
    assert.throws(
      () => decodeExecuteRequest({ ...request, activateDocument }),
      /activateDocument must be boolean/
    );
  }
});

test("document handle binding requires the explicit nonactivating policy", () => {
  const input = {
    ...request,
    activateDocument: false,
    documentBinding: "__swarm_document__",
  };
  assert.deepEqual(decodeExecuteRequest(input), input);
  for (const documentBinding of [null, false, "doc", {}, []]) {
    assert.throws(
      () => decodeExecuteRequest({ ...input, documentBinding }),
      /documentBinding/
    );
  }
  for (const activateDocument of [undefined, true]) {
    assert.throws(
      () => decodeExecuteRequest({ ...input, activateDocument }),
      /documentBinding requires activateDocument: false/
    );
  }
});
