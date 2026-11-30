import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeUiInspectRequest,
  uiInspectLeaseIsLive,
} from "../src/coordinators/ui-inspect";

// Independent transcription of the legacy INPUTS/validate contract.
const history = {
  required: ["requestId", "lease", "target"],
  accepted: ["requestId", "lease", "target", "intent", "maxControls"],
  target: ["name", "creationId", "fileId", "commandId"],
  lease: ["id", "requestId", "operationId", "expiresAt", "target"],
  intents: [
    "confirmRequestedUpdate",
    "confirmRequestedSave",
    "cancelUncommittedCommand",
    "dismissKnownInfo",
  ],
  maxControls: { min: 1, max: 512 },
} as const;

const pinnedTarget = {
  name: "Model",
  creationId: "CREATION_ID",
  fileId: "FILE_ID",
};
const request = {
  requestId: "request-001",
  lease: {
    id: "LEASE_TOKEN",
    requestId: "request-001",
    operationId: "authorized-operation-1",
    expiresAt: 1_893_456_000_000,
    target: pinnedTarget,
  },
  target: pinnedTarget,
  intent: "confirmRequestedUpdate",
};

test("ui.inspect decodes the independently transcribed historical input contract", () => {
  assert.deepEqual(
    Object.keys(request).sort(),
    [...history.accepted].filter((key) => Object.hasOwn(request, key)).sort()
  );
  assert.deepEqual(
    Object.keys(decodeUiInspectRequest(request)).sort(),
    Object.keys(request).sort()
  );
  assert.deepEqual(
    Object.keys(decodeUiInspectRequest(request).target).sort(),
    [...history.target].filter((key) => Object.hasOwn(pinnedTarget, key)).sort()
  );
  assert.deepEqual(
    Object.keys(decodeUiInspectRequest(request).lease).sort(),
    [...history.lease].sort()
  );
});

test("ui.inspect accepts the historical unpinned inspect-only target without inventing identity", () => {
  const unpinned = {
    ...request,
    target: { name: "Model" },
    lease: { ...request.lease, target: { name: "Model" } },
  };
  const decoded = decodeUiInspectRequest(unpinned);
  assert.deepEqual(decoded.target, { name: "Model" });
  assert.deepEqual(decoded.lease.target, { name: "Model" });
  assert.equal("creationId" in decoded.target, false);
  assert.equal("fileId" in decoded.target, false);
});

test("ui.inspect lease liveness is only the historical expiry and request binding", () => {
  const decoded = decodeUiInspectRequest(request);
  assert.equal(
    uiInspectLeaseIsLive(decoded.lease, decoded.requestId, 1_893_455_999_999),
    true
  );
  assert.equal(
    uiInspectLeaseIsLive(
      decoded.lease,
      decoded.requestId,
      request.lease.expiresAt
    ),
    false
  );
  assert.equal(
    uiInspectLeaseIsLive(decoded.lease, "other-request", 1_893_455_999_999),
    false
  );
});

test("ui.inspect rejects unknown fields and malformed request, lease, target, intent, or budget", () => {
  const invalidInputs: unknown[] = [
    { ...request, action: "confirm" },
    { ...request, expectedCommandId: "SaveCommand" },
    { ...request, requestId: "bad request" },
    { ...request, lease: { ...request.lease, requestId: "other" } },
    {
      ...request,
      lease: {
        ...request.lease,
        target: { ...request.lease.target, fileId: "different-file" },
      },
    },
    {
      ...request,
      lease: { ...request.lease, extra: true },
    },
    { ...request, target: { name: "Model", creationId: "" } },
    { ...request, intent: "inventedIntent" },
    { ...request, maxControls: history.maxControls.min - 1 },
    { ...request, maxControls: history.maxControls.max + 1 },
    { ...request, maxControls: 1.5 },
  ];
  for (const input of invalidInputs)
    assert.throws(() => decodeUiInspectRequest(input));
});

test("ui.inspect accepts each historical intent and the inclusive control bounds", () => {
  for (const intent of history.intents)
    assert.equal(decodeUiInspectRequest({ ...request, intent }).intent, intent);
  for (const maxControls of [history.maxControls.min, history.maxControls.max])
    assert.equal(
      decodeUiInspectRequest({ ...request, maxControls }).maxControls,
      maxControls
    );
});
