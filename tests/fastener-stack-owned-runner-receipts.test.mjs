import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { sdkReturnValue } from "../scripts/fastener-stack-owned-runner/receipt.mjs";

const receiptDirectory = process.env.FASTENER_STACK_RECEIPTS_DIRECTORY;
if (!receiptDirectory)
  throw new Error(
    "Set FASTENER_STACK_RECEIPTS_DIRECTORY to the saved run's steps directory"
  );

const loadReceipt = (name) =>
  JSON.parse(fs.readFileSync(path.join(receiptDirectory, name), "utf8"));

test("the saved setup receipt returns its SDK JSON from result.returnValue", () => {
  const job = loadReceipt("01-owned-design-setup.terminal.json");
  const result = sdkReturnValue(job, "saved setup");

  assert.equal(job.state, "succeeded");
  assert.equal(job.result.stdout, "");
  assert.equal(result.phase, "owned-design-setup");
  assert.equal(result.documentCreatedExactlyOnce, true);
  assert.equal(result.noFixtureGeometryCreated, true);
  assert.equal(result.fixture.ownerGroup, "fusion-swarm-qualification");
  assert.equal(result.fixture.ownerName, "owner");
  assert.equal(result.fixture.isSaved, false);
  assert.equal(result.fixture.isModified, true);
  assert.deepEqual(result.fixture.geometryCounts, {
    bodies: 0,
    sketches: 0,
    features: 0,
  });
  assert.deepEqual(result.inventoryAfter, [
    ...result.baselineDocuments.map(({ name, creationId }) => ({
      name,
      creationId,
    })),
    {
      name: result.fixture.name,
      creationId: result.fixture.creationId,
    },
  ]);
});

test("the saved recovery receipt returns its exact target readback", () => {
  const setupJob = loadReceipt("01-owned-design-setup.terminal.json");
  const setup = sdkReturnValue(setupJob, "saved setup");
  const job = loadReceipt("90-setup-failure-owned-readback.terminal.json");

  assert.equal(job.state, "succeeded");
  assert.equal(job.result.stdout, "");
  const result = sdkReturnValue(job, "saved recovery readback");

  assert.equal(result.phase, "failure-recovery-readback");
  assert.equal(result.status, "pass");
  assert.equal(result.fixture.creationId, setup.fixture.creationId);
  assert.equal(result.fixture.ownerValue, setup.fixture.ownerValue);
  assert.equal(result.fixture.rootToken, setup.fixture.rootToken);
  assert.deepEqual(result.fixture.geometryCounts, {
    bodies: 0,
    sketches: 0,
    features: 0,
  });
  assert.deepEqual(result.baselineStates, setup.baselineDocuments);
});

test("the saved failed close receipt is not mistaken for an SDK return value", () => {
  const job = loadReceipt("../cleanup-continuation/01-close.terminal.json");

  assert.equal(job.state, "failed");
  assert.equal(job.result, undefined);
  assert.throws(
    () => sdkReturnValue(job, "saved failed close"),
    /no string returnValue/
  );
});
