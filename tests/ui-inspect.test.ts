import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import type {
  BrokerPort,
  BrokerSnapshot,
  ExecuteRequest,
  JobView,
  JsonValue,
} from "../src/contracts";
import { createCadRuntime } from "../src/cad/compiler";
import { cadMethod } from "../src/cad/methods/ui-inspect-probe";
import { createCoordinatorPort } from "../src/composition/coordinators";
import { createUiInspectPort } from "../src/composition/ui-inspect";
import type {
  UiInspectProbe,
  UiInspectRequest,
} from "../src/coordinators/ui-inspect";
import { executeUiInspect } from "../src/coordinators/ui-inspect";
import type { UiProcessPinPort } from "../src/coordinators/ui-process-pin";
import type {
  UiSnapshot,
  UiSnapshotPort,
  UiSnapshotRequest,
} from "../src/coordinators/ui-snapshot";
import { createMcpDispatcher } from "../src/mcp/dispatcher";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const NOW = 1_893_455_999_000;
const pinnedTarget = {
  name: "Model",
  creationId: "CREATION_ID",
  fileId: "FILE_ID",
};
const request: UiInspectRequest = {
  requestId: "request-ui-inspect-42",
  lease: {
    id: "LEASE_TOKEN",
    requestId: "request-ui-inspect-42",
    operationId: "authorized-operation-42",
    expiresAt: NOW + 30_000,
    target: pinnedTarget,
  },
  target: pinnedTarget,
  intent: "confirmRequestedUpdate",
};
const publicInput: JsonValue = {
  requestId: request.requestId,
  lease: {
    id: request.lease.id,
    requestId: request.lease.requestId,
    operationId: request.lease.operationId,
    expiresAt: request.lease.expiresAt,
    target: { ...pinnedTarget },
  },
  target: { ...pinnedTarget },
  intent: "confirmRequestedUpdate",
};

const jsonRecord = (
  value: JsonValue
): { readonly [key: string]: JsonValue } => {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError("Expected JSON object");
  return value as { readonly [key: string]: JsonValue };
};
const probe: UiInspectProbe = {
  status: "resolved",
  processId: 400,
  identityPinned: true,
  identity: {
    ...pinnedTarget,
    isSaved: true,
    isModified: false,
    isActive: true,
  },
  activeCommand: {
    id: "UpdateAllLatestCmd",
    isNative: true,
    name: "Update all latest",
  },
  fusionVersion: "2705.1.25",
};
const rootControl = {
  parent: null,
  runtimeId: ["10"],
  name: "Fusion",
  automationId: "",
  className: "QtMainWindow",
  controlType: "ControlType.Window",
  enabled: true,
  offscreen: false,
  invokeAvailable: false,
  isPassword: false,
  isModal: false,
};
const titleControl = {
  ...rootControl,
  parent: 0,
  runtimeId: ["10", "1"],
  name: "Aktualizuj wszystko do najnowszej wersji",
  automationId: "QTApplication.Nu::QTMessageBox.titleLabel",
  className: "QLabel",
  controlType: "ControlType.Text",
};
const messageControl = {
  ...titleControl,
  runtimeId: ["10", "2"],
  name: "Spowoduje to zaktualizowanie wszystkich komponent",
  automationId: "QTApplication.Nu::QTMessageBox.messageLabel",
};
const buttonControl = {
  ...titleControl,
  runtimeId: ["10", "3"],
  name: "Uaktualnij wszystko",
  automationId:
    "QTApplication.Nu::QTMessageBox.standardActions.qt_msgbox_buttonbox.QPushButton",
  controlType: "ControlType.Button",
  invokeAvailable: true,
};

const snapshotFor = (
  changes: Partial<UiSnapshot> = {},
  controls: UiSnapshot["controls"] = [
    rootControl,
    titleControl,
    messageControl,
    buttonControl,
  ]
): UiSnapshot => ({
  status: "ready",
  unavailableEvidence: [],
  requestId: request.requestId,
  documentCreationId: pinnedTarget.creationId,
  processId: 400,
  processStartTicks: "638000000000000000",
  mainWindowHandle: "123456",
  osBuild: "10.0.26200.0",
  locale: "pl-PL",
  windows: [
    {
      handle: "123456",
      root: 0,
      isMain: true,
      className: "QtMainWindow",
      title: "Fusion",
      isModal: false,
      ownerHandle: "0",
    },
  ],
  controls,
  truncated: false,
  ...changes,
});

const readyPin = {
  status: "ready" as const,
  processId: 400,
  processStartTicks: "638000000000000000",
  mainWindowHandle: "123456",
};
const brokerState: BrokerSnapshot = {
  instanceId: "ui-inspect-probe-test",
  generation: 1,
  paused: false,
  active: null,
  unresolved: 0,
};
const probeOutput = JSON.stringify({
  status: "resolved",
  unavailableEvidence: [],
  identity: probe.identity,
  processId: probe.processId,
  activeCommand: probe.activeCommand,
  fusionVersion: probe.fusionVersion,
});
const hash = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

const dependencies = (
  options: {
    probe?: UiInspectProbe;
    snapshot?: UiSnapshot;
    processPin?: Awaited<ReturnType<UiProcessPinPort["pin"]>>;
  } = {}
) => {
  const calls: string[] = [];
  const observations: unknown[] = [];
  const deps = {
    probe: async () => {
      calls.push("probe");
      return options.probe ?? probe;
    },
    pinProcess: async () => {
      calls.push("pin");
      return options.processPin ?? readyPin;
    },
    snapshot: async (input: UiSnapshotRequest) => {
      calls.push("snapshot");
      assert.equal(input.requestId, request.requestId);
      assert.equal(input.documentCreationId, pinnedTarget.creationId);
      assert.equal(input.processId, 400);
      assert.equal(input.processStartTicks, readyPin.processStartTicks);
      assert.equal(input.mainWindowHandle, readyPin.mainWindowHandle);
      return options.snapshot ?? snapshotFor();
    },
    saveObservation: async (record: unknown) => {
      calls.push("save");
      observations.push(record);
      return { observationId: "observation-42", expiresAt: NOW + 30_000 };
    },
    now: () => NOW,
  };
  return { deps, calls, observations };
};

test("inspect returns bounded, redacted evidence and an exact qualified candidate without action", async () => {
  const { deps, calls, observations } = dependencies();
  const result = await executeUiInspect(request, deps);

  assert.equal(result.status, "ready");
  assert.equal(result.identityVerified, true);
  assert.equal(result.operationOutcome, "notEvaluated");
  assert.equal(result.observationId, "observation-42");
  assert.equal(result.target.isActive, true);
  assert.equal(result.profiles.length, 1);
  assert.equal(result.profiles[0]?.profileId, "update-all-latest");
  assert.equal(result.profiles[0]?.qualified, true);
  assert.equal(result.profiles[0]?.controlName, "Uaktualnij wszystko");
  assert.equal(result.windows[0]?.controls[0]?.parentPath.length, 1);
  assert.equal(result.windows[0]?.controls[0]?.name, titleControl.name);
  assert.equal(result.matchingMethods[0], "localizedProfile");
  assert.deepEqual(calls, ["probe", "pin", "snapshot", "save"]);
  assert.equal(observations.length, 1);
});

test("unknown modal state remains partial and never mints a verified observation", async () => {
  const controls = [
    { ...rootControl, isModal: null },
    titleControl,
    messageControl,
    buttonControl,
  ];
  const snapshot = snapshotFor(
    {
      status: "partial",
      unavailableEvidence: [
        "UIAutomation does not expose modal-state evidence for a window",
      ],
      windows: [
        {
          handle: "123456",
          root: 0,
          isMain: true,
          className: "QtMainWindow",
          title: "Fusion",
          isModal: null,
          ownerHandle: "0",
        },
      ],
    },
    controls
  );
  const { deps, calls, observations } = dependencies({ snapshot });
  const result = await executeUiInspect(request, deps);

  assert.equal(result.status, "partial");
  assert.equal(result.identityVerified, true);
  assert.equal(result.windows[0]?.isModal, null);
  assert.equal(result.observationId, null);
  assert.deepEqual(result.unavailableEvidence, snapshot.unavailableEvidence);
  assert.deepEqual(calls, ["probe", "pin", "snapshot"]);
  assert.equal(observations.length, 0);
});

test("a modal window without a qualified candidate is partial, not idle", async () => {
  const snapshot = snapshotFor(
    {
      windows: [
        {
          handle: "123456",
          root: 0,
          isMain: true,
          className: "QtMainWindow",
          title: "Fusion",
          isModal: true,
          ownerHandle: "0",
        },
      ],
    },
    [rootControl]
  );
  const { deps } = dependencies({
    probe: { ...probe, activeCommand: { id: "SelectCommand" } },
    snapshot,
  });
  const result = await executeUiInspect(
    { ...request, intent: undefined },
    deps
  );
  assert.equal(result.status, "partial");
  assert.equal(result.profiles.length, 0);
});

test("profile controls from separate nested dialogs are not combined", async () => {
  const dialogA = {
    ...rootControl,
    parent: 0,
    runtimeId: ["10", "dialog-a"],
    name: "Dialog A",
    className: "QDialog",
    controlType: "ControlType.Window",
    isModal: true,
  };
  const dialogB = {
    ...dialogA,
    runtimeId: ["10", "dialog-b"],
    name: "Dialog B",
  };
  const title = { ...titleControl, parent: 1, runtimeId: ["10", "a", "1"] };
  const message = {
    ...messageControl,
    parent: 1,
    runtimeId: ["10", "a", "2"],
  };
  const button = {
    ...buttonControl,
    parent: 4,
    runtimeId: ["10", "b", "1"],
  };
  const snapshot = snapshotFor(
    {
      windows: [
        {
          handle: "123456",
          root: 0,
          isMain: true,
          className: "QtMainWindow",
          title: "Fusion",
          isModal: false,
          ownerHandle: "0",
        },
      ],
    },
    [rootControl, dialogA, title, message, dialogB, button]
  );
  const { deps } = dependencies({ snapshot });
  const result = await executeUiInspect(request, deps);
  const titleRef = result.windows[0]?.controls.find(
    (control) => control.name === title.name
  )?.containerRef;
  const buttonRef = result.windows[0]?.controls.find(
    (control) => control.name === button.name
  )?.containerRef;

  assert.notEqual(titleRef, buttonRef);
  assert.equal(result.profiles.length, 0);
  assert.equal(result.status, "partial");
});

test("lease, identity, process and snapshot mismatches stop before unsafe evidence is used", async () => {
  const expiredDeps = dependencies();
  const expired = await executeUiInspect(
    {
      ...request,
      lease: { ...request.lease, expiresAt: NOW },
    },
    expiredDeps.deps
  );
  assert.equal(expired.status, "blocked");
  assert.deepEqual(expiredDeps.calls, []);

  const mismatchDeps = dependencies({
    probe: {
      ...probe,
      identity: { ...probe.identity!, creationId: "OTHER_CREATION" },
    },
  });
  const mismatch = await executeUiInspect(request, mismatchDeps.deps);
  assert.equal(mismatch.status, "blocked");
  assert.deepEqual(mismatchDeps.calls, ["probe"]);

  const pinFailure = dependencies({
    processPin: {
      status: "blocked",
      unavailableEvidence: ["SDK PID did not match the verified Native PID"],
    },
  });
  const blocked = await executeUiInspect(request, pinFailure.deps);
  assert.equal(blocked.status, "blocked");
  assert.deepEqual(pinFailure.calls, ["probe", "pin"]);

  const wrongSnapshot = dependencies({
    snapshot: snapshotFor({ processStartTicks: "638000000000000001" }),
  });
  const uncertain = await executeUiInspect(request, wrongSnapshot.deps);
  assert.equal(uncertain.status, "unknown");
  assert.equal(uncertain.observationId, null);
  assert.deepEqual(wrongSnapshot.calls, ["probe", "pin", "snapshot"]);
});

test("historical name-only requests remain partial and do not probe Fusion", async () => {
  const unpinned = {
    ...request,
    target: { name: "Model" },
    lease: { ...request.lease, target: { name: "Model" } },
  };
  const { deps, calls } = dependencies();
  const result = await executeUiInspect(unpinned, deps);

  assert.equal(result.status, "partial");
  assert.equal(result.identityVerified, false);
  assert.equal(result.observationId, null);
  assert.match(
    result.unavailableEvidence.join(" "),
    /exact creationId or fileId/
  );
  assert.deepEqual(calls, []);
});

test("the composed public coordinator keeps other routes lazy and exposes ui.inspect over MCP", async () => {
  const calls: string[] = [];
  const uiDeps = dependencies();
  const fail = async (): Promise<never> => {
    throw new Error("Unexpected direct broker call");
  };
  const broker: BrokerPort = {
    submit: fail,
    get: fail,
    cancel: fail,
    status: fail,
    control: fail,
  };
  const coordinator = createCoordinatorPort({
    broker,
    clientId: "ui-inspect-public-test",
    sourceRoot: process.cwd(),
    directory: "/unused/ui-inspect-state",
    uiInspectOverrides: {
      probe: async () => {
        calls.push("probe");
        return uiDeps.deps.probe();
      },
      processPin: {
        pin: async () => {
          calls.push("pin");
          return uiDeps.deps.pinProcess();
        },
      },
      snapshot: {
        inspect: async (...args) => {
          calls.push("snapshot");
          return uiDeps.deps.snapshot(...args);
        },
      },
      saveObservation: async (...args) => {
        calls.push("save");
        return uiDeps.deps.saveObservation(...args);
      },
      now: () => NOW,
    },
  });

  assert.deepEqual(calls, []);
  const local = await coordinator.execute({
    operationId: "capabilities.inspect",
    input: { data: {} },
  });
  assert.ok(local);
  assert.deepEqual(calls, []);

  const dispatch = createMcpDispatcher(
    broker,
    "ui-inspect-public-test",
    coordinator
  );
  const response = await dispatch({
    jsonrpc: "2.0",
    id: 42,
    method: "tools/call",
    params: {
      name: "run_coordinator",
      arguments: {
        operationId: "ui.inspect",
        input: publicInput,
      },
    },
  });
  assert.ok(response && "result" in response);
  const envelope = response.result as Record<string, unknown>;
  const structured = envelope["structuredContent"] as Record<string, unknown>;
  assert.equal(structured["operation"], "ui.inspect");
  assert.equal(structured["status"], "ready");
  assert.deepEqual(calls, ["probe", "pin", "snapshot", "save"]);
});

test("missing directory blocks only ui.inspect without creating a broker request", async () => {
  let brokerCalls = 0;
  const fail = async (): Promise<never> => {
    brokerCalls++;
    throw new Error("No child broker request is expected");
  };
  const broker: BrokerPort = {
    submit: fail,
    get: fail,
    cancel: fail,
    status: fail,
    control: fail,
  };
  const coordinator = createCoordinatorPort({
    broker,
    clientId: "ui-inspect-no-directory-test",
    sourceRoot: process.cwd(),
  });
  const result = await coordinator.execute({
    operationId: "ui.inspect",
    input: publicInput,
  });
  const resultObject = jsonRecord(result);
  assert.equal(resultObject["status"], "blocked");
  assert.match(
    (resultObject["unavailableEvidence"] as string[]).join(" "),
    /configured broker directory/
  );
  assert.equal(brokerCalls, 0);
});

test("composed inspect port accepts injected read-only adapters without eager calls", async () => {
  const calls: string[] = [];
  const fail = async (): Promise<never> => {
    throw new Error("Injected probe must be used");
  };
  const broker: BrokerPort = {
    submit: fail,
    get: fail,
    cancel: fail,
    status: fail,
    control: fail,
  };
  const processPin: UiProcessPinPort = {
    pin: async () => {
      calls.push("pin");
      return readyPin;
    },
  };
  const snapshotPort: UiSnapshotPort = {
    inspect: async () => {
      calls.push("snapshot");
      return snapshotFor();
    },
  };
  const port = createUiInspectPort(
    {
      broker,
      clientId: "ui-inspect-lazy-port-test",
      sourceRoot: process.cwd(),
      directory: "/unused/ui-inspect-state",
    },
    {
      probe: async () => {
        calls.push("probe");
        return probe;
      },
      processPin,
      snapshot: snapshotPort,
      saveObservation: async () => {
        calls.push("save");
        return { observationId: "observation-42", expiresAt: NOW + 30_000 };
      },
      now: () => NOW,
    }
  );

  assert.deepEqual(calls, []);
  const result = await port.inspect(request);
  assert.equal(result.status, "ready");
  assert.deepEqual(calls, ["probe", "pin", "snapshot", "save"]);
});

test("SDK probe prepares only its exact read-only function and passes strict admission", async () => {
  const sourceRoot = process.cwd();
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [cadMethod],
  });
  const document = {
    name: pinnedTarget.name,
    creationId: pinnedTarget.creationId,
    fileId: pinnedTarget.fileId,
  };
  const prepared = runtime.prepare({
    operation: cadMethod.operation,
    data: {},
    document,
    requestId: "ui-inspect-probe-payload-42",
  });
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(prepared.request.code, "utf8").digest("hex")
  );
  assert.match(prepared.request.code, /def _ui_inspect_sdk_probe\(/);
  assert.match(prepared.request.code, /__swarm_document__/);
  assert.match(prepared.request.code, /os\.getpid\(\)/);
  for (const unnecessary of [
    "ui.respond",
    "ui.resolve",
    "armWatcher",
    "semanticRole",
    "profileCandidates",
    "AutomationElement",
    "SetForegroundWindow",
    "activate()",
  ])
    assert.equal(
      prepared.request.code.includes(unnecessary),
      false,
      unnecessary
    );

  const native = preparePinnedPython(
    prepared.request.code,
    document,
    "none",
    false,
    "__swarm_document__",
    [],
    prepared.typeCheckPrelude
  );
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.match(native.code, /_swarm_document\.creationId/);
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(native.admissionCode));
});

test("the public inspect adapter submits one exact pinned SDK probe through BrokerPort", async () => {
  const calls: string[] = [];
  let submitted: ExecuteRequest | undefined;
  const broker: BrokerPort = {
    get: async () => {
      calls.push("get");
      throw Object.assign(new Error("not found"), { code: "JOB_NOT_FOUND" });
    },
    submit: async (_clientId, executeRequest) => {
      calls.push("submit");
      submitted = executeRequest;
      return {
        id: "native-rpc-ui-inspect-42",
        requestId: executeRequest.requestId,
        state: "succeeded",
        sourceHash: hash(executeRequest.code),
        result: {
          stdout: probeOutput,
          stderr: "",
          returnValue: null,
        },
      };
    },
    cancel: async () => {
      throw new Error("ui.inspect must not cancel broker work");
    },
    status: async () => brokerState,
    control: async () => brokerState,
  };
  const deps = dependencies();
  const port = createUiInspectPort(
    {
      broker,
      clientId: "ui-inspect-probe-public-test",
      sourceRoot: process.cwd(),
      directory: "/unused/ui-inspect-state",
    },
    {
      processPin: {
        pin: async (pid) => {
          assert.equal(pid, probe.processId);
          return readyPin;
        },
      },
      snapshot: {
        inspect: async () => snapshotFor(),
      },
      saveObservation: deps.deps.saveObservation,
      now: () => NOW,
    }
  );
  const result = await port.inspect(request);

  assert.equal(result.status, "ready");
  assert.deepEqual(calls, ["get", "submit"]);
  assert.ok(submitted);
  assert.equal(submitted.requestId, request.requestId);
  assert.deepEqual(submitted.document, pinnedTarget);
  assert.equal(submitted.activateDocument, false);
  assert.equal(submitted.documentBinding, "__swarm_document__");
  assert.equal(submitted.resultMode, "none");
  assert.equal(submitted.timeoutMs, 15_000);
  assert.match(submitted.code, /def _ui_inspect_sdk_probe\(/);
  assert.doesNotMatch(
    submitted.code,
    /ui\.respond|ui\.resolve|SetForegroundWindow/
  );
});

test("uncertain SDK submission is not retried or followed by a host UI read", async () => {
  const calls: string[] = [];
  const broker: BrokerPort = {
    get: async () => {
      calls.push("get");
      throw Object.assign(new Error("not found"), { code: "JOB_NOT_FOUND" });
    },
    submit: async () => {
      calls.push("submit");
      throw new Error("lost reply");
    },
    cancel: async () => {
      throw new Error("ui.inspect must not cancel broker work");
    },
    status: async () => brokerState,
    control: async () => brokerState,
  };
  const deps = dependencies();
  const port = createUiInspectPort(
    {
      broker,
      clientId: "ui-inspect-unknown-public-test",
      sourceRoot: process.cwd(),
      directory: "/unused/ui-inspect-state",
    },
    {
      processPin: {
        pin: async () => {
          calls.push("pin");
          return readyPin;
        },
      },
      snapshot: {
        inspect: async () => {
          calls.push("snapshot");
          return snapshotFor();
        },
      },
      saveObservation: deps.deps.saveObservation,
      now: () => NOW,
    }
  );
  const result = await port.inspect(request);

  assert.equal(result.status, "unknown");
  assert.equal(result.observationId, null);
  assert.deepEqual(calls, ["get", "submit"]);
});

test("an existing child request is never replayed", async () => {
  let submissions = 0;
  const existing: JobView = {
    id: "old-ui-inspect-job",
    requestId: request.requestId,
    state: "succeeded",
    sourceHash: "f".repeat(64),
  };
  const broker: BrokerPort = {
    get: async () => existing,
    submit: async () => {
      submissions++;
      throw new Error("existing request must not be resubmitted");
    },
    cancel: async () => {
      throw new Error("ui.inspect must not cancel broker work");
    },
    status: async () => brokerState,
    control: async () => brokerState,
  };
  const deps = dependencies();
  const port = createUiInspectPort(
    {
      broker,
      clientId: "ui-inspect-existing-public-test",
      sourceRoot: process.cwd(),
      directory: "/unused/ui-inspect-state",
    },
    {
      processPin: {
        pin: async () => readyPin,
      },
      snapshot: {
        inspect: async () => snapshotFor(),
      },
      saveObservation: deps.deps.saveObservation,
      now: () => NOW,
    }
  );
  const result = await port.inspect(request);

  assert.equal(result.status, "unknown");
  assert.equal(result.observationId, null);
  assert.equal(submissions, 0);
});
