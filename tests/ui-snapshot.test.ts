import assert from "node:assert/strict";
import test from "node:test";
import { createUiSnapshotPort } from "../src/composition/ui-snapshot";
import { uiSnapshotScript } from "../src/composition/ui-snapshot-script";
import type { UiSnapshotRequest } from "../src/coordinators/ui-snapshot";

const request: UiSnapshotRequest = {
  requestId: "ui-snapshot-own-42",
  documentCreationId: "creation-42",
  processId: 42,
  processStartTicks: "638000000000000000",
  mainWindowHandle: "123456",
  maxControls: 8,
  maxDepth: 2,
  timeoutMs: 1000,
};

const control = {
  parent: null,
  runtimeId: ["42"],
  name: "Fusion",
  automationId: "",
  className: "Qt",
  controlType: "ControlType.Window",
  enabled: true,
  offscreen: false,
  invokeAvailable: false,
  isPassword: false,
  isModal: false,
};

const window = {
  handle: request.mainWindowHandle,
  root: 0,
  isMain: true,
  className: "Qt",
  title: "Fusion",
  isModal: false,
  ownerHandle: "0",
};

const response = (changes: Record<string, unknown> = {}) => ({
  status: "ready",
  unavailableEvidence: [],
  requestId: request.requestId,
  documentCreationId: request.documentCreationId,
  processId: request.processId,
  processStartTicks: request.processStartTicks,
  mainWindowHandle: request.mainWindowHandle,
  osBuild: "10.0.26100.0",
  locale: "en-US",
  windows: [window],
  controls: [control],
  truncated: false,
  ...changes,
});

test("UI snapshot binds every host identity field and exposes truncation", async () => {
  const port = createUiSnapshotPort(async (input, timeout) => {
    assert.deepEqual(JSON.parse(input), request);
    assert.equal(timeout, request.timeoutMs);
    return JSON.stringify(response({ truncated: true }));
  });
  assert.deepEqual(await port.inspect(request), response({ truncated: true }));
});

test("invalid UI snapshot requests never invoke the host", async () => {
  let calls = 0;
  const port = createUiSnapshotPort(async () => {
    calls++;
    return JSON.stringify(response());
  });
  for (const change of [
    { processId: 0 },
    { processStartTicks: "" },
    { mainWindowHandle: "0" },
    { documentCreationId: "" },
    { requestId: "a\n" },
    { maxControls: 513 },
    { maxDepth: 33 },
    { timeoutMs: 10_001 },
    { maxControls: 1.5 },
  ])
    await assert.rejects(port.inspect({ ...request, ...change }), TypeError);
  assert.equal(calls, 0);
});

test("UI snapshot rejects mismatched or malformed host observations", async () => {
  for (const change of [
    { requestId: "other" },
    { documentCreationId: "other" },
    { processId: 43 },
    { processStartTicks: "638000000000000001" },
    { mainWindowHandle: "123457" },
    { truncated: "false" },
    { windows: [] },
    { windows: [{ handle: request.mainWindowHandle, root: 0, isMain: false }] },
    { windows: [{ handle: "987", root: 0, isMain: true }] },
    { windows: [{ handle: request.mainWindowHandle, root: 1, isMain: true }] },
    { controls: [] },
    { controls: Array.from({ length: 9 }, () => control) },
    { controls: [{ ...control, name: "x".repeat(1025) }] },
    { controls: [{ ...control, parent: 0 }] },
    { controls: [{ ...control, runtimeId: [] }] },
    { controls: [{ ...control, runtimeId: ["invalid"] }] },
    { controls: [{ ...control, isPassword: true, name: "secret" }] },
    { controls: [control, { ...control, parent: 1 }] },
    { controls: [control, { ...control, parent: null }] },
  ]) {
    const port = createUiSnapshotPort(async () =>
      JSON.stringify(response(change))
    );
    await assert.rejects(port.inspect(request));
  }
});

test("UI snapshot includes separate same-process modal window roots", async () => {
  const output = response({
    windows: [
      window,
      { ...window, handle: "987", root: 1, isMain: false, title: "Dialog" },
    ],
    controls: [control, { ...control, name: "Dialog", runtimeId: ["43"] }],
  });
  const port = createUiSnapshotPort(async () => JSON.stringify(output));
  assert.deepEqual(await port.inspect(request), output);
});

test("UI snapshot verifies depth independently of the host", async () => {
  const port = createUiSnapshotPort(async () =>
    JSON.stringify(
      response({
        controls: [
          control,
          { ...control, parent: 0, runtimeId: ["43"] },
          { ...control, parent: 1, runtimeId: ["44"] },
        ],
      })
    )
  );
  await assert.rejects(
    port.inspect({ ...request, maxDepth: 1 }),
    /depth bound/
  );
});

test("password names are redacted in both control and window observations", async () => {
  const output = response({
    windows: [{ ...window, title: "[redacted]" }],
    controls: [{ ...control, isPassword: true, name: "[redacted]" }],
  });
  const port = createUiSnapshotPort(async () => JSON.stringify(output));
  assert.deepEqual(await port.inspect(request), output);
  const leaked = createUiSnapshotPort(async () =>
    JSON.stringify({ ...output, windows: [{ ...window, title: "secret" }] })
  );
  await assert.rejects(leaked.inspect(request), /observations disagree/);
});

test("unsupported window modal evidence remains unknown and cannot report ready", async () => {
  const output = response({
    windows: [{ ...window, isModal: null }],
    controls: [{ ...control, isModal: null }],
  });
  const port = createUiSnapshotPort(async () => JSON.stringify(output));
  const actual = await port.inspect(request);
  assert.equal(actual.status, "partial");
  assert.equal(actual.windows[0]?.isModal, null);
  assert.equal(actual.controls[0]?.isModal, null);
  assert.deepEqual(actual.unavailableEvidence, [
    "UIAutomation does not expose modal-state evidence for a window",
  ]);
  assert.match(
    uiSnapshotScript,
    /AutomationElement\]::NotSupported\) \{\s+return \$null/
  );
});

test("UI snapshot rejects oversized output and propagates host failure without retry", async () => {
  const port = createUiSnapshotPort(async () => " ".repeat(1_048_577));
  await assert.rejects(port.inspect(request), /output bound/);
  let calls = 0;
  const failed = createUiSnapshotPort(async () => {
    calls++;
    throw new Error("host deadline exceeded");
  });
  await assert.rejects(failed.inspect(request), /deadline/);
  assert.equal(calls, 1);
});

test("caller mutation cannot alter pins while host observation is pending", async () => {
  const mutable = { ...request };
  const port = createUiSnapshotPort(async () => {
    mutable.processId = 43;
    return JSON.stringify(response());
  });
  assert.equal((await port.inspect(mutable)).processId, 42);
});

test("UI host source is bounded and read-only with before/after identity guards", () => {
  assert.equal(uiSnapshotScript.match(/^Assert-ProcessIdentity$/gm)?.length, 2);
  for (const required of [
    "processStartTicks",
    "mainWindowHandle",
    "maxControls",
    "maxDepth",
    "ProcessId",
    "text.Length -gt 1024",
  ])
    assert.ok(uiSnapshotScript.includes(required), required);
  assert.doesNotMatch(
    uiSnapshotScript,
    /SetFocus|\.Invoke\(|SelectionItemPattern|ValuePattern|SendKeys|SetForegroundWindow|Start-Process/
  );
  assert.ok(uiSnapshotScript.includes("'[redacted]'"));
});
