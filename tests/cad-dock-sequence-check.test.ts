import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/dock-sequence-check";
import type { DocumentPin, JsonValue } from "../src/contracts";

const sourceRoot = path.resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Dock sequence-check offline fixture",
  creationId: "dock-sequence-check-offline",
};

test("dock.sequence-check matches the frozen canonical GM15 oracle", () => {
  const fixture = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      path.resolve("tests/fixtures/dock-sequence-check-test.py"),
    ],
    { encoding: "utf8", timeout: 15_000 }
  );
  assert.equal(fixture.status, 0, fixture.stderr);
});

test("the input plan selects only the declared disconnect direction", () => {
  const rootSelector = cadMethod.roots;
  assert.equal(typeof rootSelector, "function");
  if (typeof rootSelector !== "function")
    throw new Error("expected an input-specific dock.sequence-check plan");

  const roots = (data: JsonValue) => rootSelector({ data, document });
  const defaultRoots = roots({
    schemaVersion: 1,
    frame: "component",
    connect: [],
  });
  assert.ok(defaultRoots.includes("_dock_sequence_default_disconnect"));
  assert.equal(
    defaultRoots.includes("_dock_sequence_explicit_disconnect"),
    false
  );
  const explicitRoots = roots({
    schemaVersion: 1,
    frame: "component",
    connect: [],
    disconnect: [],
  });
  assert.ok(explicitRoots.includes("_dock_sequence_explicit_disconnect"));
  assert.equal(
    explicitRoots.includes("_dock_sequence_default_disconnect"),
    false
  );
});

test("the wrapper specializes disconnect and retains document identity guards", () => {
  const defaultData: JsonValue = {
    schemaVersion: 1,
    frame: "component",
    connect: [],
  };
  const explicitData: JsonValue = {
    schemaVersion: 1,
    frame: "component",
    connect: [],
    disconnect: [],
  };
  const defaultWrapper = cadMethod.buildWrapper({
    data: defaultData,
    document,
  });
  const explicitWrapper = cadMethod.buildWrapper({
    data: explicitData,
    document,
  });

  assert.ok(
    defaultWrapper.includes(
      "result = _dock_sequence_check(ctx, data, _dock_sequence_default_disconnect)"
    )
  );
  assert.ok(
    explicitWrapper.includes(
      "result = _dock_sequence_check(ctx, data, _dock_sequence_explicit_disconnect)"
    )
  );
  assert.ok(defaultWrapper.includes("ctx.assert_identity()"));
  assert.ok(explicitWrapper.includes("ctx.assert_identity()"));
  assert.ok(defaultWrapper.includes("_cad_document_target_identity"));
  assert.ok(defaultWrapper.includes("cad_document_creation_id"));
  assert.equal(
    defaultWrapper.includes("_dock_sequence_explicit_disconnect"),
    false
  );
  assert.equal(
    explicitWrapper.includes("_dock_sequence_default_disconnect"),
    false
  );

  const parsed = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", "import ast, sys; ast.parse(sys.stdin.read())"],
    {
      encoding: "utf8",
      input: `${defaultWrapper}\n${explicitWrapper}`,
      timeout: 15_000,
    }
  );
  assert.equal(parsed.status, 0, parsed.stderr);
});

test("the CAD plan fails closed until shared context projection is available", () => {
  const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
  assert.throws(
    () =>
      runtime.prepare({
        operation: "dock.sequence-check",
        data: {
          schemaVersion: 1,
          frame: "component",
          connect: [
            { event: "seal-contact", at: "4 mm" },
            { event: "valve-open", at: "4.6 mm" },
            { event: "both-valve-open", at: "5 mm" },
          ],
        },
        document,
        requestId: "dock-sequence-check-offline",
      }),
    /Class initialization needs an explicit source plan/
  );
});
