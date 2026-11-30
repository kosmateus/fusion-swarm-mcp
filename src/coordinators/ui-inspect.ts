import { createHash } from "node:crypto";
import type { UiProcessPinResult } from "./ui-process-pin";
import type { UiSnapshot, UiSnapshotRequest } from "./ui-snapshot";
import {
  uiInspectProfiles,
  uiInspectWindows,
  type UiInspectProbeEvidence,
  type UiInspectProfileCandidate,
  type UiInspectWindow,
} from "./ui-inspect-output";

export interface UiInspectTarget {
  readonly name: string;
  readonly creationId?: string;
  readonly fileId?: string;
  readonly commandId?: string;
}

export interface UiInspectLease {
  readonly id: string;
  readonly requestId: string;
  readonly operationId: string;
  readonly expiresAt: number;
  readonly target: UiInspectTarget;
}

export interface UiInspectRequest {
  readonly requestId: string;
  readonly lease: UiInspectLease;
  readonly target: UiInspectTarget;
  readonly intent?: string;
  readonly maxControls?: number;
}

const INPUT_FIELDS = [
  "requestId",
  "lease",
  "target",
  "intent",
  "maxControls",
] as const;
const TARGET_FIELDS = ["name", "creationId", "fileId", "commandId"] as const;
const LEASE_FIELDS = [
  "id",
  "requestId",
  "operationId",
  "expiresAt",
  "target",
] as const;
const INTENTS = new Set([
  "confirmRequestedUpdate",
  "confirmRequestedSave",
  "cancelUncommittedCommand",
  "dismissKnownInfo",
]);

const exactObject = (
  value: unknown,
  keys: readonly string[],
  label: string
): Record<string, unknown> => {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw new TypeError(label + " contains unknown or invalid fields");
  return value as Record<string, unknown>;
};

const text = (value: unknown, label: string, maxLength?: number): string => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    (maxLength !== undefined && value.length > maxLength)
  )
    throw new TypeError(label + " must be a nonempty exact value");
  return value;
};

const decodeTarget = (value: unknown, label: string): UiInspectTarget => {
  const input = exactObject(value, TARGET_FIELDS, label);
  const target: {
    name: string;
    creationId?: string;
    fileId?: string;
    commandId?: string;
  } = { name: text(input["name"], label + ".name") };
  for (const field of ["creationId", "fileId", "commandId"] as const) {
    if (input[field] !== undefined)
      target[field] = text(input[field], label + "." + field);
  }
  return Object.freeze(target);
};

/** Decodes the historical ui.inspect input contract without minting authority. */
export const decodeUiInspectRequest = (value: unknown): UiInspectRequest => {
  const input = exactObject(value, INPUT_FIELDS, "ui.inspect input");
  const requestId = text(input["requestId"], "requestId", 128);
  if (!/^[A-Za-z0-9_-]+$/.test(requestId))
    throw new TypeError(
      "requestId must use letters, digits, underscores or hyphens"
    );

  const target = decodeTarget(input["target"], "target");
  const leaseInput = exactObject(input["lease"], LEASE_FIELDS, "lease");
  const leaseRequestId = text(leaseInput["requestId"], "lease.requestId", 128);
  if (leaseRequestId !== requestId)
    throw new TypeError("lease.requestId must match requestId");
  const leaseTarget = decodeTarget(leaseInput["target"], "lease.target");
  for (const field of TARGET_FIELDS) {
    if (leaseTarget[field] !== target[field])
      throw new TypeError("lease.target must exactly match target");
  }
  const expiresAt = leaseInput["expiresAt"];
  if (typeof expiresAt !== "number" || !Number.isSafeInteger(expiresAt))
    throw new TypeError("lease.expiresAt must be a safe integer");

  const lease: UiInspectLease = Object.freeze({
    id: text(leaseInput["id"], "lease.id", 512),
    requestId: leaseRequestId,
    operationId: text(leaseInput["operationId"], "lease.operationId"),
    expiresAt,
    target: leaseTarget,
  });

  let intent: string | undefined;
  if (input["intent"] !== undefined) {
    intent = text(input["intent"], "intent");
    if (!INTENTS.has(intent)) throw new TypeError("Unknown UI intent");
  }
  let maxControls: number | undefined;
  if (input["maxControls"] !== undefined) {
    maxControls = input["maxControls"] as number;
    if (
      !Number.isSafeInteger(maxControls) ||
      maxControls < 1 ||
      maxControls > 512
    )
      throw new TypeError("maxControls must be an integer in 1..512");
  }

  return Object.freeze({
    requestId,
    lease,
    target,
    ...(intent === undefined ? {} : { intent }),
    ...(maxControls === undefined ? {} : { maxControls }),
  });
};

/** History checks expiry and request binding; it does not verify an issuer. */
export const uiInspectLeaseIsLive = (
  lease: UiInspectLease,
  requestId: string,
  now = Date.now()
): boolean => lease.expiresAt > now && lease.requestId === requestId;

export interface UiInspectProbe extends UiInspectProbeEvidence {
  readonly status: string;
  readonly processId?: number;
  readonly unavailableEvidence?: readonly string[];
  readonly identityPinned?: boolean;
}

export interface UiInspectResult {
  readonly success: boolean;
  readonly operation: "ui.inspect";
  readonly status:
    | "ready"
    | "partial"
    | "nothingToDo"
    | "unsupported"
    | "ambiguous"
    | "blocked"
    | "unavailable"
    | "unknown";
  readonly requestId: string;
  readonly observationId: string | null;
  readonly expiresAt: number | null;
  readonly identityVerified: boolean;
  readonly target: {
    readonly name: string;
    readonly creationId: string | null;
    readonly fileId: string | null;
    readonly isSaved?: boolean;
    readonly isModified?: boolean;
    readonly isActive?: boolean;
  };
  readonly process: {
    readonly pid: number | null;
    readonly processStartTicks: string | null;
    readonly fusionVersion: string | null;
    readonly osBuild: string | null;
    readonly locale: string | null;
  };
  readonly activeCommand: UiInspectProbe["activeCommand"] | null;
  readonly windows: readonly UiInspectWindow[];
  readonly profiles: readonly UiInspectProfileCandidate[];
  readonly candidateRefs: readonly string[];
  readonly matchingMethods: readonly string[];
  readonly truncated: boolean;
  readonly unavailableEvidence: readonly string[];
  readonly operationOutcome: "notEvaluated";
}

export interface UiInspectObservationRecord {
  readonly requestId: string;
  readonly leaseHash: string;
  readonly intent: string | null;
  readonly target: UiInspectResult["target"];
  readonly processId: number;
  readonly processStartTicks: string;
  readonly backend: "addin";
  readonly sessionFingerprint: string;
  readonly mainWindowHandle: string;
  readonly activeCommand: UiInspectProbe["activeCommand"] | null;
  readonly fusionVersion: string | null;
  readonly osBuild: string;
  readonly locale: string;
  readonly windows: readonly UiInspectWindow[];
  readonly truncated: false;
}

export interface UiInspectSavedObservation {
  readonly observationId: string;
  readonly expiresAt: number;
}

export interface UiInspectDependencies {
  readonly probe: (request: UiInspectRequest) => Promise<UiInspectProbe>;
  readonly pinProcess: (sdkProcessId: number) => Promise<UiProcessPinResult>;
  readonly snapshot: (request: UiSnapshotRequest) => Promise<UiSnapshot>;
  readonly saveObservation: (
    record: UiInspectObservationRecord
  ) => Promise<UiInspectSavedObservation>;
  readonly now?: () => number;
}

const emptyResult = (
  request: UiInspectRequest,
  status: UiInspectResult["status"],
  evidence: readonly string[]
): UiInspectResult => ({
  success: ["ready", "partial", "nothingToDo"].includes(status),
  operation: "ui.inspect",
  status,
  requestId: request.requestId,
  observationId: null,
  expiresAt: null,
  identityVerified: false,
  target: {
    name: request.target.name,
    creationId: null,
    fileId: null,
  },
  process: {
    pid: null,
    processStartTicks: null,
    fusionVersion: null,
    osBuild: null,
    locale: null,
  },
  activeCommand: null,
  windows: [],
  profiles: [],
  candidateRefs: [],
  matchingMethods: [],
  truncated: false,
  unavailableEvidence: [...evidence],
  operationOutcome: "notEvaluated",
});

const evidenceList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

const targetHasIdentity = (target: UiInspectTarget): boolean =>
  target.creationId !== undefined || target.fileId !== undefined;

const matchesTarget = (
  request: UiInspectRequest,
  probe: UiInspectProbe
): boolean => {
  const identity = probe.identity;
  if (!identity || identity.name !== request.target.name) return false;
  if (
    request.target.creationId !== undefined &&
    identity.creationId !== request.target.creationId
  )
    return false;
  if (
    request.target.fileId !== undefined &&
    identity.fileId !== request.target.fileId
  )
    return false;
  return (
    request.target.commandId === undefined ||
    probe.activeCommand?.id === request.target.commandId
  );
};

const snapshotMatches = (
  snapshot: UiSnapshot,
  request: UiSnapshotRequest
): boolean =>
  snapshot.requestId === request.requestId &&
  snapshot.documentCreationId === request.documentCreationId &&
  snapshot.processId === request.processId &&
  snapshot.processStartTicks === request.processStartTicks &&
  snapshot.mainWindowHandle === request.mainWindowHandle;

const probeStatus = (value: string): UiInspectResult["status"] =>
  ["unsupported", "ambiguous", "unavailable", "unknown"].includes(value)
    ? (value as UiInspectResult["status"])
    : "partial";

export const uiInspectConfigurationBlocked = (
  value: unknown
): UiInspectResult =>
  emptyResult(decodeUiInspectRequest(value), "blocked", [
    "ui.inspect requires a configured broker directory",
  ]);

/** Implements the historical inspect-only path; it never authorizes a UI action. */
export const executeUiInspect = async (
  value: unknown,
  dependencies: UiInspectDependencies
): Promise<UiInspectResult> => {
  const request = decodeUiInspectRequest(value);
  const now = dependencies.now ?? Date.now;
  if (!uiInspectLeaseIsLive(request.lease, request.requestId, now()))
    return emptyResult(request, "blocked", [
      "coordinator lease is expired or not bound to this requestId",
    ]);
  if (!targetHasIdentity(request.target))
    return emptyResult(request, "partial", [
      "The broker requires an exact creationId or fileId pin; name-only UI inspection is unverified.",
    ]);

  let probe: UiInspectProbe;
  try {
    probe = await dependencies.probe(request);
  } catch {
    return emptyResult(request, "unknown", [
      "The single broker SDK probe has no verified result; do not resubmit it.",
    ]);
  }
  const processId = probe.processId;
  if (
    typeof processId !== "number" ||
    !Number.isSafeInteger(processId) ||
    processId <= 0
  )
    return emptyResult(request, probeStatus(probe.status), [
      ...evidenceList(probe.unavailableEvidence),
      "SDK Fusion process ID is unavailable; host inspection was not attempted.",
    ]);
  if (!matchesTarget(request, probe))
    return emptyResult(request, "blocked", [
      ...evidenceList(probe.unavailableEvidence),
      "SDK document identity does not match the exact UI inspect target.",
    ]);

  let processPin: UiProcessPinResult;
  try {
    processPin = await dependencies.pinProcess(processId);
  } catch {
    return emptyResult(request, "unknown", [
      ...evidenceList(probe.unavailableEvidence),
      "Verified Fusion process pin failed; host inspection was not attempted.",
    ]);
  }
  if (processPin.status !== "ready") {
    const status =
      processPin.status === "unavailable" ? "unsupported" : processPin.status;
    return emptyResult(request, status, [
      ...evidenceList(probe.unavailableEvidence),
      ...processPin.unavailableEvidence,
    ]);
  }

  const verified =
    probe.status === "resolved" &&
    probe.identityPinned === true &&
    probe.identity?.isActive === true;
  const correlationId =
    (typeof probe.identity?.creationId === "string" &&
      probe.identity.creationId) ||
    request.target.creationId ||
    // UiSnapshotPort treats this field only as a correlation echo, not identity evidence.
    request.requestId;
  const snapshotRequest: UiSnapshotRequest = {
    requestId: request.requestId,
    documentCreationId: correlationId,
    processId: processPin.processId,
    processStartTicks: processPin.processStartTicks,
    mainWindowHandle: processPin.mainWindowHandle,
    maxControls: request.maxControls ?? 256,
    maxDepth: 32,
    timeoutMs: 10_000,
  };
  let snapshot: UiSnapshot;
  try {
    snapshot = await dependencies.snapshot(snapshotRequest);
  } catch {
    return emptyResult(request, "unknown", [
      ...evidenceList(probe.unavailableEvidence),
      "The single bounded UIAutomation snapshot is uncertain; do not retry it.",
    ]);
  }
  if (!snapshotMatches(snapshot, snapshotRequest))
    return emptyResult(request, "unknown", [
      ...evidenceList(probe.unavailableEvidence),
      "UIAutomation snapshot did not match the pinned request/process/window.",
    ]);

  let windows: UiInspectWindow[];
  let profiles: UiInspectProfileCandidate[];
  try {
    windows = uiInspectWindows(snapshot);
    profiles = uiInspectProfiles(
      windows,
      probe,
      request.intent,
      snapshot.osBuild,
      snapshot.locale
    );
  } catch {
    return emptyResult(request, "unknown", [
      ...evidenceList(probe.unavailableEvidence),
      "The bounded UI observation could not be represented without loss.",
    ]);
  }
  const complete =
    snapshot.status === "ready" && !snapshot.truncated && windows.length > 0;
  let observation: UiInspectSavedObservation | undefined;
  if (verified && complete) {
    const identity = probe.identity!;
    const sessionFingerprint = createHash("sha256")
      .update(
        JSON.stringify([
          processId,
          probe.fusionVersion ?? null,
          identity.name,
          identity.creationId ?? null,
          identity.fileId ?? null,
        ])
      )
      .digest("hex");
    try {
      observation = await dependencies.saveObservation({
        requestId: request.requestId,
        leaseHash: createHash("sha256")
          .update(JSON.stringify(request.lease))
          .digest("hex"),
        intent: request.intent ?? null,
        target: {
          name: identity.name,
          creationId: identity.creationId ?? null,
          fileId: identity.fileId ?? null,
        },
        processId,
        processStartTicks: processPin.processStartTicks,
        backend: "addin",
        sessionFingerprint,
        mainWindowHandle: processPin.mainWindowHandle,
        activeCommand: probe.activeCommand ?? null,
        fusionVersion: probe.fusionVersion ?? null,
        osBuild: snapshot.osBuild,
        locale: snapshot.locale,
        windows,
        truncated: false,
      });
    } catch {
      return emptyResult(request, "unknown", [
        ...evidenceList(probe.unavailableEvidence),
        ...snapshot.unavailableEvidence,
        "Verified UI observation could not be durably recorded.",
      ]);
    }
  }

  const modalUnknown =
    windows.some((window) => window.isModal === null) ||
    windows.some((window) =>
      window.controls.some(
        (control) =>
          control.controlType === "Window" && control.isModal === null
      )
    );
  const modalPresent = windows.some(
    (window) =>
      window.isModal === true ||
      window.controls.some(
        (control) =>
          control.isModal === true ||
          (control.controlType === "Window" &&
            /QMessageBox|QDialog|QTPLM360LabelDescriptionDialog/i.test(
              control.className
            ))
      )
  );
  const qualified = profiles.some((profile) => profile.qualified);
  const nonIdleCommand = !["", "SelectCommand", null, undefined].includes(
    probe.activeCommand?.id
  );
  const status = !verified
    ? probeStatus(probe.status)
    : snapshot.status === "partial" || modalUnknown || snapshot.truncated
      ? "partial"
      : qualified
        ? "ready"
        : profiles.length > 0 || modalPresent || nonIdleCommand
          ? "partial"
          : "nothingToDo";
  const target = probe.identity
    ? {
        name: probe.identity.name,
        creationId: probe.identity.creationId ?? null,
        fileId: probe.identity.fileId ?? null,
        ...(probe.identity.isSaved === undefined
          ? {}
          : { isSaved: probe.identity.isSaved }),
        ...(probe.identity.isModified === undefined
          ? {}
          : { isModified: probe.identity.isModified }),
        ...(probe.identity.isActive === undefined
          ? {}
          : { isActive: probe.identity.isActive }),
      }
    : { name: request.target.name, creationId: null, fileId: null };
  return {
    success: ["ready", "partial", "nothingToDo"].includes(status),
    operation: "ui.inspect",
    status,
    requestId: request.requestId,
    observationId: observation?.observationId ?? null,
    expiresAt: observation?.expiresAt ?? null,
    identityVerified: verified,
    target,
    process: {
      pid: processId,
      processStartTicks: processPin.processStartTicks,
      fusionVersion: probe.fusionVersion ?? null,
      osBuild: snapshot.osBuild,
      locale: snapshot.locale,
    },
    activeCommand: probe.activeCommand ?? null,
    windows,
    profiles,
    candidateRefs: profiles
      .filter((profile) => !profile.qualified)
      .map((profile) => profile.controlRef)
      .filter((controlRef): controlRef is string => controlRef !== null),
    matchingMethods: [
      ...new Set(profiles.map((profile) => profile.matchingMethod)),
    ],
    truncated: snapshot.truncated,
    unavailableEvidence: [
      ...evidenceList(probe.unavailableEvidence),
      ...snapshot.unavailableEvidence,
    ],
    operationOutcome: "notEvaluated",
  };
};
