import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import {
  decodeExecuteRequest,
  type BrokerPort,
  type JobView,
} from "../contracts";
import type {
  BrokerSdkProbePort,
  CapabilityProbeEvidence,
  CapabilityProbeInvocation,
  CapabilityProbeRequest,
} from "../catalog/capability-probe";
import { loadPackagedCadMethodModules } from "./compiler";

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const pending = (job: JobView) =>
  ["preparing", "queued", "running", "sending"].includes(job.state);

const probeCode = (capabilityId: string, registered: boolean) =>
  [
    "import adsk.core",
    "import json",
    "_probe_app = adsk.core.Application.get()",
    `_mcp_result = json.dumps({"capabilityId": ${JSON.stringify(capabilityId)}, "registered": ${registered ? "True" : "False"}, "build": str(_probe_app.version)})`,
    "",
  ].join("\n");

const evidence = (
  request: CapabilityProbeRequest,
  status: CapabilityProbeEvidence["status"],
  options: {
    build?: string | null;
    identity?: CapabilityProbeEvidence["identity"];
    coverage?: CapabilityProbeEvidence["coverage"];
    mutation?: CapabilityProbeEvidence["mutation"];
    restoration?: CapabilityProbeEvidence["restoration"];
    requestId?: string;
    sourceHash?: string;
    limitation: string;
  }
): CapabilityProbeEvidence => ({
  capabilityId: request.capabilityId,
  status,
  precision: "unknown",
  coverage: options.coverage ?? "unknown",
  build: options.build ?? null,
  identity: options.identity ?? "unknown",
  mutation: options.mutation ?? "unknown",
  restoration: options.restoration ?? "unknown",
  limitations: [options.limitation],
  backend: "mcp",
  documentIdentity: request.document,
  source: "broker-sdk-probe",
  ...(options.requestId === undefined ? {} : { requestId: options.requestId }),
  ...(options.sourceHash === undefined
    ? {}
    : { sourceHash: options.sourceHash }),
});

const fromJob = (
  request: CapabilityProbeRequest,
  job: JobView,
  sourceHash: string
): CapabilityProbeEvidence => {
  if (job.state !== "succeeded" || !object(job.result))
    return evidence(request, "unknown", {
      requestId: job.requestId,
      sourceHash,
      limitation:
        "The single broker SDK probe has no verified terminal result; do not resubmit it.",
    });
  const returnValue = job.result["returnValue"];
  let observation: unknown;
  try {
    observation =
      typeof returnValue === "string" ? JSON.parse(returnValue) : undefined;
  } catch {
    observation = undefined;
  }
  if (
    !object(observation) ||
    observation["capabilityId"] !== request.capabilityId ||
    typeof observation["registered"] !== "boolean" ||
    typeof observation["build"] !== "string" ||
    !observation["build"].trim() ||
    job.sourceHash !== sourceHash
  )
    return evidence(request, "unknown", {
      requestId: job.requestId,
      sourceHash,
      limitation:
        "The broker result did not match the requested capability, payload hash and Fusion build.",
    });
  const registered = observation["registered"];
  return evidence(request, registered ? "partial" : "unsupported", {
    build: observation["build"],
    identity: "verified",
    coverage: registered ? "partial" : "unsupported",
    mutation: "none",
    restoration: "not_applicable",
    requestId: job.requestId,
    sourceHash,
    limitation: registered
      ? "Observed the selected Fusion build and exact broker-pinned document. The local CAD handler is registered; this probe did not execute it or validate geometry or cloud access."
      : "Observed the selected Fusion build and exact broker-pinned document. No migrated CAD handler is registered for this capability; no capability behavior or geometry was tested.",
  });
};

/** One read-only observation through the same public BrokerPort as execution. */
export const createBrokerSdkProbePort = (
  broker: BrokerPort,
  clientId: string,
  invocation: CapabilityProbeInvocation
): BrokerSdkProbePort => {
  const registered = new Set(
    loadPackagedCadMethodModules().map(({ operation }) => operation)
  );
  return Object.freeze({
    boundary: "fusion-swarm-mcp-broker" as const,
    kind: "sdk-probe" as const,
    probe: async (request: CapabilityProbeRequest) => {
      if (
        request.backend !== "mcp" ||
        request.capabilityId !== invocation.data.capabilityId ||
        request.document.name !== invocation.doc ||
        request.document.docId !== invocation.docId ||
        request.document.docFileId !== invocation.docFileId
      )
        throw new Error("SDK probe differs from its accepted invocation");
      if (request.document.docId === undefined)
        return evidence(request, "blocked", {
          mutation: "none",
          restoration: "not_applicable",
          limitation:
            "This broker currently requires a creationId pin. fileId-only probes remain blocked until the document-identity seam is integrated.",
        });

      const code = probeCode(
        request.capabilityId,
        registered.has(request.capabilityId)
      );
      const sourceHash = createHash("sha256")
        .update(code, "utf8")
        .digest("hex");
      const requestId = randomUUID();
      const document = {
        name: request.document.name,
        creationId: request.document.docId,
        ...(request.document.docFileId === undefined
          ? {}
          : { fileId: request.document.docFileId }),
      };
      const input = decodeExecuteRequest({
        requestId,
        code,
        document,
      });
      let job: JobView;
      try {
        job = await broker.submit(clientId, input);
      } catch {
        return evidence(request, "unknown", {
          requestId,
          sourceHash,
          limitation:
            "The broker submit outcome is unknown. Inspect this request; do not resubmit it.",
        });
      }
      if (job.requestId !== requestId)
        return evidence(request, "unknown", {
          requestId,
          sourceHash,
          limitation:
            "The broker returned a different request identity. Inspect the original request; do not resubmit it.",
        });
      if (job.state === "needs_reconciliation")
        return evidence(request, "unknown", {
          requestId,
          sourceHash,
          limitation:
            "The broker has an unresolved SDK outcome. Reconcile the existing request; do not replay it.",
        });
      if (!pending(job)) return fromJob(request, job, sourceHash);

      const deadline = performance.now() + 30_000;
      while (performance.now() < deadline) {
        try {
          job = await broker.get(clientId, requestId);
        } catch {
          return evidence(request, "unknown", {
            requestId,
            sourceHash,
            limitation:
              "The accepted probe could not be read back. Inspect the existing request; do not resubmit it.",
          });
        }
        if (job.requestId !== requestId)
          return evidence(request, "unknown", {
            requestId,
            sourceHash,
            limitation:
              "The broker returned a different request identity. Inspect the original request; do not resubmit it.",
          });
        if (!pending(job)) return fromJob(request, job, sourceHash);
        if (job.state === "needs_reconciliation") break;
        await delay(50);
      }
      return evidence(request, "unknown", {
        requestId,
        sourceHash,
        limitation:
          "The single broker SDK probe remains unresolved. Inspect the existing request; do not resubmit it.",
      });
    },
  });
};
