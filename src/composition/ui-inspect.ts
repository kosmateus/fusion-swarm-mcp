import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createCadRuntime } from "../cad/compiler";
import { cadMethod } from "../cad/methods/ui-inspect-probe";
import { decodeExecuteRequest } from "../contracts";
import type { BrokerPort, DocumentPin, JsonValue } from "../contracts";
import type {
  UiInspectDependencies,
  UiInspectObservationRecord,
  UiInspectProbe,
  UiInspectRequest,
  UiInspectResult,
  UiInspectSavedObservation,
} from "../coordinators/ui-inspect";
import { executeUiInspect } from "../coordinators/ui-inspect";
import type { UiProcessPinPort } from "../coordinators/ui-process-pin";
import type { UiSnapshotPort } from "../coordinators/ui-snapshot";
import { createUiProcessPinPort } from "./ui-process-pin";
import { createUiSnapshotPort } from "./ui-snapshot";

const SDK_PROBE_TIMEOUT_MS = 15_000;
const UI_OBSERVATION_TTL_MS = 30_000;
const MAX_OBSERVATION_BYTES = 512 * 1024;

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const pending = (state: string): boolean =>
  ["preparing", "queued", "running", "sending"].includes(state);

const resultObject = (value: JsonValue | undefined) =>
  object(value) ? value : undefined;

const identityFrom = (
  value: unknown
): UiInspectProbe["identity"] | undefined => {
  if (value === null || value === undefined) return undefined;
  if (!object(value)) throw new TypeError("UI SDK probe identity is malformed");
  const allowed = [
    "name",
    "creationId",
    "fileId",
    "isSaved",
    "isModified",
    "isActive",
  ];
  if (Object.keys(value).some((key) => !allowed.includes(key)))
    throw new TypeError("UI SDK probe identity contains unknown fields");
  const name = value["name"];
  if (typeof name !== "string" || !name.trim()) return undefined;
  const identity: {
    name: string;
    creationId?: string | null;
    fileId?: string | null;
    isSaved?: boolean;
    isModified?: boolean;
    isActive?: boolean;
  } = { name };
  for (const field of ["creationId", "fileId"] as const) {
    const entry = value[field];
    if (entry !== undefined) {
      if (entry !== null && typeof entry !== "string")
        throw new TypeError("UI SDK probe identity is malformed");
      identity[field] = entry;
    }
  }
  for (const field of ["isSaved", "isModified", "isActive"] as const) {
    const entry = value[field];
    if (entry !== undefined) {
      if (typeof entry !== "boolean")
        throw new TypeError("UI SDK probe identity is malformed");
      identity[field] = entry;
    }
  }
  return identity;
};

const commandFrom = (
  value: unknown
): UiInspectProbe["activeCommand"] | undefined => {
  if (value === null) return null;
  if (!object(value)) throw new TypeError("UI SDK probe command is malformed");
  if (
    Object.keys(value).some(
      (key) => !["id", "isNative", "name"].includes(key)
    ) ||
    typeof value["id"] !== "string" ||
    !value["id"]
  )
    throw new TypeError("UI SDK probe command is malformed");
  const command: {
    id: string;
    isNative?: boolean | null;
    name?: string | null;
  } = { id: value["id"] };
  if (value["isNative"] !== undefined) {
    if (value["isNative"] !== null && typeof value["isNative"] !== "boolean")
      throw new TypeError("UI SDK probe command is malformed");
    command.isNative = value["isNative"];
  }
  if (value["name"] !== undefined) {
    if (value["name"] !== null && typeof value["name"] !== "string")
      throw new TypeError("UI SDK probe command is malformed");
    command.name = value["name"];
  }
  return command;
};

const decodeProbe = (
  output: string,
  request: UiInspectRequest
): UiInspectProbe => {
  let value: unknown;
  try {
    value = JSON.parse(output);
  } catch {
    throw new TypeError("UI SDK probe did not return JSON");
  }
  if (
    !object(value) ||
    Object.keys(value).some(
      (key) =>
        ![
          "status",
          "unavailableEvidence",
          "identity",
          "processId",
          "activeCommand",
          "fusionVersion",
        ].includes(key)
    ) ||
    ![
      "resolved",
      "unavailable",
      "unknown",
      "ambiguous",
      "unsupported",
    ].includes(String(value["status"])) ||
    !Array.isArray(value["unavailableEvidence"]) ||
    value["unavailableEvidence"].length > 32 ||
    !value["unavailableEvidence"].every(
      (item: unknown) => typeof item === "string" && item.length <= 128
    ) ||
    !Number.isSafeInteger(value["processId"]) ||
    (value["processId"] as number) <= 0 ||
    (value["fusionVersion"] !== null &&
      typeof value["fusionVersion"] !== "string")
  )
    throw new TypeError("UI SDK probe returned an invalid payload");
  const identity = identityFrom(value["identity"]);
  const activeCommand = commandFrom(value["activeCommand"]);
  return {
    status: value["status"] as string,
    unavailableEvidence: value["unavailableEvidence"] as string[],
    processId: value["processId"] as number,
    identityPinned:
      request.target.creationId !== undefined ||
      request.target.fileId !== undefined,
    ...(identity === undefined ? {} : { identity }),
    ...(activeCommand === undefined ? {} : { activeCommand }),
    fusionVersion: value["fusionVersion"] as string | null,
  };
};

const sdkProbe = async (
  options: {
    readonly broker: BrokerPort;
    readonly clientId: string;
    readonly sourceRoot: string;
    readonly now: () => number;
    readonly sleep: (ms: number) => Promise<void>;
  },
  request: UiInspectRequest
): Promise<UiInspectProbe> => {
  const document: DocumentPin = {
    name: request.target.name,
    ...(request.target.creationId === undefined
      ? {}
      : { creationId: request.target.creationId }),
    ...(request.target.fileId === undefined
      ? {}
      : { fileId: request.target.fileId }),
  };
  const runtime = createCadRuntime({
    sourceRoot: options.sourceRoot,
    methods: [cadMethod],
  });
  const prepared = runtime.prepare({
    operation: cadMethod.operation,
    data: {},
    document,
    requestId: request.requestId,
    timeoutMs: SDK_PROBE_TIMEOUT_MS,
  });
  const decoded = decodeExecuteRequest(prepared.request);
  const existing = await options.broker
    .get(options.clientId, request.requestId)
    .catch((error: unknown) => {
      if (
        error !== null &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "JOB_NOT_FOUND"
      )
        return undefined;
      throw new Error("UI SDK probe pre-submit lookup is uncertain");
    });
  if (existing)
    throw new Error(
      "UI SDK probe requestId already exists; the child request was not replayed"
    );

  const deadline = options.now() + SDK_PROBE_TIMEOUT_MS;
  let current;
  try {
    current = await options.broker.submit(options.clientId, decoded);
  } catch {
    throw new Error(
      "UI SDK probe submission is uncertain; inspect the same requestId and do not resubmit"
    );
  }
  if (
    current.requestId !== request.requestId ||
    current.sourceHash !== prepared.sourceHash
  )
    throw new Error("UI SDK probe job identity or source hash mismatch");
  while (pending(current.state)) {
    if (options.now() >= deadline)
      throw new Error(
        "UI SDK probe exceeded its bounded wait; do not resubmit"
      );
    await options.sleep(Math.min(50, Math.max(1, deadline - options.now())));
    try {
      current = await options.broker.get(options.clientId, request.requestId);
    } catch {
      throw new Error(
        "UI SDK probe status is uncertain; inspect the same requestId and do not resubmit"
      );
    }
    if (
      current.requestId !== request.requestId ||
      current.sourceHash !== prepared.sourceHash
    )
      throw new Error("UI SDK probe job identity or source hash changed");
  }
  if (current.state !== "succeeded")
    throw new Error("UI SDK probe did not succeed: " + current.state);
  const result = resultObject(current.result);
  if (typeof result?.["stdout"] !== "string")
    throw new Error("UI SDK probe result did not contain stdout");
  return decodeProbe(result["stdout"], request);
};

const saveObservation =
  (directory: string, now: () => number) =>
  async (
    record: UiInspectObservationRecord
  ): Promise<UiInspectSavedObservation> => {
    const stateDirectory = path.join(directory, "ui");
    await fs.mkdir(stateDirectory, { recursive: true, mode: 0o700 });
    const stat = await fs.lstat(stateDirectory);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      (await fs.realpath(stateDirectory)) !== stateDirectory ||
      stat.uid !== process.getuid?.() ||
      (stat.mode & 0o077) !== 0
    )
      throw new Error("UI observation directory must be private and canonical");
    const observationId = randomUUID();
    const createdAt = now();
    const expiresAt = createdAt + UI_OBSERVATION_TTL_MS;
    const encoded = JSON.stringify({
      ...record,
      observationId,
      createdAt,
      expiresAt,
    });
    if (Buffer.byteLength(encoded, "utf8") > MAX_OBSERVATION_BYTES)
      throw new Error("UI observation exceeds its bounded size");
    const file = path.join(stateDirectory, `observation-${observationId}.json`);
    const handle = await fs.open(file, "wx", 0o600);
    try {
      await handle.writeFile(encoded);
      await handle.sync();
    } finally {
      await handle.close();
    }
    return { observationId, expiresAt };
  };

export interface UiInspectPort {
  inspect(input: unknown): Promise<UiInspectResult>;
}

export interface UiInspectPortOptions {
  readonly broker: BrokerPort;
  readonly clientId: string;
  readonly sourceRoot: string;
  readonly directory: string;
}

export interface UiInspectPortOverrides {
  readonly probe?: UiInspectDependencies["probe"];
  readonly processPin?: UiProcessPinPort;
  readonly snapshot?: UiSnapshotPort;
  readonly saveObservation?: UiInspectDependencies["saveObservation"];
  readonly now?: () => number;
  readonly monotonicNow?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}

/** Creates adapters only; runtime discovery and host reads start on inspect. */
export const createUiInspectPort = (
  options: UiInspectPortOptions,
  overrides: UiInspectPortOverrides = {}
): UiInspectPort => {
  if (!options.clientId.trim())
    throw new TypeError("clientId must be nonempty");
  const monotonicNow = overrides.monotonicNow ?? (() => performance.now());
  const wallClock = overrides.now ?? Date.now;
  const sleep =
    overrides.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const processPin =
    overrides.processPin ??
    createUiProcessPinPort({ directory: options.directory });
  const snapshot = overrides.snapshot ?? createUiSnapshotPort();
  const dependencies: UiInspectDependencies = {
    probe:
      overrides.probe ??
      ((request) =>
        sdkProbe(
          {
            broker: options.broker,
            clientId: options.clientId,
            sourceRoot: options.sourceRoot,
            now: monotonicNow,
            sleep,
          },
          request
        )),
    pinProcess: (pid) => processPin.pin(pid),
    snapshot: (request) => snapshot.inspect(request),
    saveObservation:
      overrides.saveObservation ??
      saveObservation(options.directory, wallClock),
    now: wallClock,
  };
  return {
    inspect: (input) => executeUiInspect(input, dependencies),
  };
};
