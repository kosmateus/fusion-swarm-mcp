import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { prepareObservedBodyProof } from "./cad-observed-body-proof-support";
import { preparePinnedPython } from "../src/runtime/python";
import { createPythonAdmission } from "../src/python";

test("concrete body consumer cannot ignore changed hidden query capabilities", () => {
  const root = {
    clientId: "proof-client",
    requestId: "proof-root",
    buildId: "proof-build",
    input: {
      operation: "fixture.observed-alias",
      document: { name: "Owned", creationId: "owned" },
      data: {},
    },
  };
  const snapshot = {
    outer: JSON.stringify({ name: "inner" }),
    inner: JSON.stringify({ query: { kind: "body", name: "body" } }),
  };
  const names = { outer: "outer", inner: "inner", body: "body" };
  for (const changed of [
    {
      ...snapshot,
      inner: JSON.stringify({ query: { kind: "body", name: "other" } }),
    },
    {
      ...snapshot,
      inner: JSON.stringify({ query: { kind: "body", radius: 1 } }),
    },
    { ...snapshot, outer: JSON.stringify({ name: "unobserved" }) },
    { ...snapshot, outer: null },
    { ...snapshot, unused: JSON.stringify({ query: { kind: "face" } }) },
  ]) {
    assert.throws(
      () => prepareObservedBodyProof(resolve("."), root, changed, names),
      /differs from its concrete source plan/
    );
  }
  assert.throws(
    () =>
      prepareObservedBodyProof(resolve("."), root, snapshot, {
        ...names,
        body: "other",
      }),
    /differs from its concrete source plan/
  );
  const prepared = prepareObservedBodyProof(
    resolve("."),
    root,
    {
      ...snapshot,
      inner: '{"query": {"name":"body", "kind":"body"}}',
    },
    names
  );
  assert.match(prepared.request.code, /body\.name == "body"/);
});

test("actual observed body consumer has one import per type and no generic item", async () => {
  const { request } = prepareObservedBodyProof(
    resolve("."),
    {
      clientId: "proof-client",
      requestId: "proof-root",
      buildId: "proof-build",
      input: {
        operation: "fixture.observed-alias",
        document: { name: "Owned", creationId: "owned" },
        data: {},
      },
    },
    {
      outer: JSON.stringify({ name: "inner" }),
      inner: JSON.stringify({ query: { kind: "body", name: "body" } }),
    },
    { outer: "outer", inner: "inner", body: "body" }
  );
  assert.equal(
    (request.code.match(/from collections.abc import Callable/g) ?? []).length,
    1
  );
  assert.equal(
    (request.code.match(/ {4}import adsk.fusion\n/g) ?? []).length,
    1
  );
  assert.equal((request.code.match(/ {4}import adsk.core\n/g) ?? []).length, 1);
  assert.doesNotMatch(request.code, /^import adsk.core$/m);
  assert.doesNotMatch(request.code, /Application\.get|_cad_document_pin_/);
  assert.equal(request.activateDocument, false);
  assert.equal(request.documentBinding, "__swarm_document__");
  assert.doesNotMatch(request.code, /_CadItem|TypeVar/);
  assert.match(request.code, /def _cad_unique\(/);
  assert.match(request.code, /adsk\.fusion\.BRepBody/);
  const native = preparePinnedPython(
    request.code,
    request.document,
    request.resultMode,
    request.activateDocument,
    request.documentBinding
  );
  assert.doesNotMatch(native.code, /_swarm_scope\.get/);
  const admission = createPythonAdmission({
    typingRoot: resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(request.code));
  await admission.check(admission.prepare(native.code));
  await assert.rejects(
    admission.check(
      admission.prepare(request.code.replace("    import adsk.fusion\n", ""))
    ),
    (error: unknown) => {
      assert.ok(error && typeof error === "object" && "pythonCheck" in error);
      const report = error.pythonCheck;
      assert.ok(report && typeof report === "object" && "status" in report);
      assert.equal(report.status, "failed");
      return true;
    }
  );
});
