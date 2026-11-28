import fs from "node:fs";
import path from "node:path";
import { createSnapshotStore } from "../broker/adapters/fs-store";
import { durable, readBytes } from "../broker/adapters/records";
import { decodeAdmissionJson } from "../native/admission-json";

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const missing = (error: unknown) =>
  error !== null &&
  typeof error === "object" &&
  "code" in error &&
  error.code === "ENOENT";
const refuse: (message: string) => never = (message) => {
  throw Object.assign(new Error(message), {
    code: "BROKER_NAMESPACE_REQUIRES_RECONCILIATION",
  });
};
const read = (file: string, maximum: number): unknown => {
  try {
    return decodeAdmissionJson(readBytes(file, maximum, file).toString("utf8"));
  } catch (error) {
    if (missing(error)) return undefined;
    throw error;
  }
};
const snapshot = (directory: string) => {
  try {
    fs.lstatSync(directory);
  } catch (error) {
    if (missing(error)) return undefined;
    throw error;
  }
  const serialized = createSnapshotStore(directory).restore();
  if (serialized === null) return undefined;
  const value = decodeAdmissionJson(serialized);
  if (
    value !== undefined &&
    (!object(value) || value["version"] !== 1 || !object(value["jobs"]))
  )
    refuse("Existing queue state is not a supported snapshot");
  return value as Record<string, unknown> | undefined;
};
const settled = (value: Record<string, unknown>) => {
  for (const key of [
    "active",
    "blocked",
    "held",
    "lease",
    "controlBlocked",
    "localUnknown",
  ])
    if (value[key] !== undefined && value[key] !== null)
      refuse(
        "Finish or reconcile work in the existing queue before moving its namespace"
      );
  const jobs = value["jobs"];
  if (!object(jobs)) refuse("Existing queue jobs cannot be verified");
  for (const job of Object.values(jobs)) {
    if (
      !object(job) ||
      typeof job["state"] !== "string" ||
      !["succeeded", "failed", "cancelled", "expired"].includes(job["state"])
    )
      refuse(
        "The previous queue still has nonterminal or uncertain requests; use its directory"
      );
  }
};
const hasEvidence = (directory: string) => {
  for (const name of ["jobs", "native-execution"]) {
    try {
      const stream = fs.opendirSync(path.join(directory, name));
      try {
        if (stream.readSync() !== null) return true;
      } finally {
        stream.closeSync();
      }
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }
  return false;
};

/** Called under the global physical-owner lock. Moving the logical queue must
 * not discard UNKNOWN/quarantine or silently replace a missing snapshot. */
export const prepareQueueNamespace = (options: {
  physicalDirectory: string;
  directory: string;
  existingPhysicalOwner?: boolean;
  assertOwned(): void;
}) => {
  options.assertOwned();
  const file = path.join(options.physicalDirectory, "swarm-queue.json");
  const establishedFile = path.join(
    options.physicalDirectory,
    "swarm-queue-established.json"
  );
  const established = read(establishedFile, 4096);
  if (
    established !== undefined &&
    (!object(established) ||
      established["version"] !== 1 ||
      typeof established["directory"] !== "string" ||
      !path.isAbsolute(established["directory"]) ||
      path.normalize(established["directory"]) !== established["directory"] ||
      typeof established["instanceId"] !== "string")
  )
    refuse("The physical queue establishment pin is invalid");
  const previous = read(file, 4096);
  if (previous !== undefined) {
    if (
      !object(previous) ||
      previous["version"] !== 1 ||
      typeof previous["directory"] !== "string" ||
      !path.isAbsolute(previous["directory"]) ||
      path.normalize(previous["directory"]) !== previous["directory"] ||
      !["initializing", "ready"].includes(String(previous["state"]))
    )
      refuse("The physical queue namespace binding is invalid");
    if (previous["state"] === "ready") {
      if (typeof previous["instanceId"] !== "string")
        refuse("The established queue namespace has no instance identity");
      if (
        established !== undefined &&
        (established["directory"] !== previous["directory"] ||
          established["instanceId"] !== previous["instanceId"])
      )
        refuse(
          "The physical queue establishment pin does not match its binding"
        );
      if (established === undefined) {
        options.assertOwned();
        durable(establishedFile, {
          version: 1,
          directory: previous["directory"],
          instanceId: previous["instanceId"],
        });
      }
    }
    const prior = snapshot(previous["directory"]);
    if (prior === undefined) {
      if (
        previous["state"] === "ready" ||
        (object(established) &&
          established["directory"] === previous["directory"]) ||
        hasEvidence(previous["directory"])
      )
        refuse(
          "The previous queue snapshot is missing; it cannot be replaced by an empty store"
        );
    } else {
      if (
        previous["instanceId"] !== undefined &&
        previous["instanceId"] !== prior["instanceId"]
      )
        refuse(
          "The previous queue instance does not match its physical namespace"
        );
      if (previous["directory"] !== options.directory) settled(prior);
    }
  } else {
    if (established !== undefined)
      refuse(
        "The established physical queue namespace mapping is missing; its prior queue cannot be verified"
      );
    // One bounded legacy snapshot, never a recursive walk of historical fences.
    const legacy = snapshot(options.physicalDirectory);
    if (!legacy && options.existingPhysicalOwner)
      refuse(
        "Existing physical ownership has no queue mapping or snapshot to verify"
      );
    if (legacy) {
      if (options.directory !== options.physicalDirectory) settled(legacy);
      if (
        !("instanceId" in legacy) &&
        options.directory === options.physicalDirectory
      )
        refuse(
          "Use a separate logical directory; the legacy snapshot is preserved in place"
        );
    }
  }
  const current = snapshot(options.directory);
  if (current === undefined && hasEvidence(options.directory))
    refuse("Queue evidence exists without its snapshot");
  if (current && typeof current["instanceId"] !== "string")
    refuse("The selected directory contains a different broker's state");
  const binding = {
    version: 1,
    directory: options.directory,
    state: "initializing",
    ...(current ? { instanceId: current["instanceId"] } : {}),
  };
  options.assertOwned();
  durable(file, binding);
  return {
    ready: (instanceId: string) => {
      options.assertOwned();
      durable(establishedFile, {
        version: 1,
        directory: options.directory,
        instanceId,
      });
      options.assertOwned();
      durable(file, { ...binding, state: "ready", instanceId });
    },
  };
};
