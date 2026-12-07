import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import type {
  ApplicationDocumentsDiscoveryInvocation,
  CloudFileInspectInvocation,
  DispatchRequest,
  ExecutionOutcome,
  ExecutorPort,
  PhysicalTurn,
  PrepareRequest,
  RecoveryRequest,
  TerminalExecution,
} from "../broker/executor";
import type { CloudFileInspectInput } from "../contracts";
import { durable, readJson, syncDirectory } from "../broker/adapters/records";
import type { PhysicalTurnBinding } from "../native/generation-contracts";
import { createNativeMcpClient } from "../native/mcp-client";
import type { prepareNativeRuntime } from "../native/runtime";
import type {
  createPythonAdmission,
  PythonAdmissionCertificate,
} from "../python";
import { preparePinnedPython } from "./python";
import {
  decodeNativeApplicationDocuments,
  decodeNativeCloudFileInspect,
  decodeNativeExecution,
} from "./execution-result";
import { createWireCapture } from "./wire-capture";
import type { ExecuteRequest } from "../contracts";

interface ExecutionRecordBase {
  version: 1;
  jobId: string;
  requestId: string;
  attempt: number;
  attemptId: string;
  binding: PhysicalTurnBinding;
  wireHash: string;
  outcome?: TerminalExecution;
  notDispatched?: true;
}

interface DocumentExecutionRecord extends ExecutionRecordBase {
  kind?: "document";
  hashes: DispatchRequest["hashes"];
  document: DispatchRequest["document"];
  admissionHash?: string;
  admissionContext?: {
    readonly buildId: string;
    readonly contextHash: string;
    readonly operationInputHash?: string;
  };
  quarantinedCreationIds?: readonly string[];
}

interface ApplicationDocumentsDiscoveryRecord extends ExecutionRecordBase {
  kind: "application-documents-discovery";
  clientId: string;
  brokerInstanceId: string;
  sourceHash: string;
}

interface CloudFileInspectRecord extends ExecutionRecordBase {
  kind: "cloud-file-inspect";
  clientId: string;
  brokerInstanceId: string;
  inputHash: string;
  sourceHash: string;
}

type ExecutionRecord =
  | DocumentExecutionRecord
  | ApplicationDocumentsDiscoveryRecord
  | CloudFileInspectRecord;

const hash = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
const missing = (error: unknown) =>
  error !== null &&
  typeof error === "object" &&
  "code" in error &&
  error.code === "ENOENT";

const attemptIdentity = (input: DispatchRequest | RecoveryRequest) => {
  if (
    !("attempt" in input) ||
    typeof input.attempt !== "number" ||
    !Number.isSafeInteger(input.attempt) ||
    input.attempt < 1 ||
    !("attemptId" in input) ||
    typeof input.attemptId !== "string" ||
    !/^[a-f0-9-]{36}$/i.test(input.attemptId)
  )
    throw new Error(
      "Native dispatch requires an exact execution attempt identity"
    );
  return { attempt: input.attempt, attemptId: input.attemptId };
};

/** Host adapter: checker certificates, private evidence and one Native SDK turn.
 * Reconciliation reads evidence; it never submits the Python a second time. */
export const createNativeExecutor = (options: {
  directory: string;
  runtime: Awaited<ReturnType<typeof prepareNativeRuntime>>;
  admission: ReturnType<typeof createPythonAdmission>;
  assertOwner(): void;
  client?: ReturnType<typeof createNativeMcpClient>;
  brokerNonce?: string;
  prepareApplicationDocumentsDiscovery?: (input: {
    readonly requestId: string;
  }) => {
    readonly code: string;
    readonly typeCheckPrelude: string;
    readonly sourceHash: string;
    readonly wireHash: string;
  };
  prepareCloudFileInspect?: (input: {
    readonly input: CloudFileInspectInput;
  }) => {
    readonly code: string;
    readonly typeCheckPrelude?: string;
    readonly sourceHash: string;
    readonly inputHash: string;
    readonly wireHash: string;
  };
  resolveAdmissionContext?: (input: PrepareRequest) => Promise<
    | {
        readonly buildId: string;
        readonly contextHash: string;
        readonly operationInputHash?: string;
        readonly typeCheckPrelude?: string;
      }
    | undefined
  >;
}): ExecutorPort & {
  needsPhysicalRefresh(): boolean;
  discoverOpenDocuments(
    input: ApplicationDocumentsDiscoveryInvocation
  ): Promise<ExecutionOutcome>;
  inspectCloudFile(
    input: CloudFileInspectInvocation
  ): Promise<ExecutionOutcome>;
} => {
  const directory = path.join(options.directory, "native-execution");
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(directory);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    fs.realpathSync(directory) !== directory ||
    stat.uid !== process.getuid?.() ||
    (stat.mode & 0o077) !== 0
  )
    throw new Error(
      "Native execution evidence requires a private canonical directory"
    );
  const activeFile = path.join(directory, "active.json");
  const recordFile = (jobId: string) =>
    path.join(directory, `${hash(jobId)}.json`);
  const runtime = options.runtime;
  const prepared = new Map<
    string,
    {
      code: string;
      admissionCode: string;
      admissionContext?: {
        readonly buildId: string;
        readonly contextHash: string;
        readonly operationInputHash?: string;
      };
      typeCheckPrelude?: string;
      sourceHash: string;
      wireHash: string;
      certificate: PythonAdmissionCertificate;
      requestId: string;
      inputHash: string;
      document: DispatchRequest["document"];
      request: ExecuteRequest;
    }
  >();
  const client =
    options.client ??
    createNativeMcpClient({
      endpoint: runtime.info().endpointURL,
      transport: runtime.transport,
      authorize: runtime.physical.authorizePhysicalRequest,
      assertOwner: options.assertOwner,
      capture: createWireCapture(process.env["FS_CLI_TEST_WIRE_DIRECTORY"]),
    });
  let dispatching = false;
  let pendingPhysicalTurn = false;
  let outstanding: ExecutionRecord | undefined;
  const releaseActive = (jobId: string) => {
    options.assertOwner();
    let pointer: { jobId?: unknown };
    try {
      pointer = readJson(activeFile, 4096) as { jobId?: unknown };
    } catch (error) {
      if (!missing(error) || outstanding?.jobId !== jobId) throw error;
      pointer = { jobId };
    }
    if (pointer?.jobId !== jobId)
      throw new Error("Native active execution identity changed");
    durable(activeFile, { jobId: null });
    outstanding = undefined;
  };

  const readRecord = (jobId: string): ExecutionRecord | null => {
    let value: unknown;
    try {
      value = readJson(recordFile(jobId), 32 * 1024 * 1024);
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
    if (
      !value ||
      typeof value !== "object" ||
      !("jobId" in value) ||
      value.jobId !== jobId ||
      !("version" in value) ||
      value.version !== 1
    )
      throw new Error("Native execution evidence identity mismatch");
    return value as ExecutionRecord;
  };
  const turnFor = async (
    binding: PhysicalTurnBinding
  ): Promise<PhysicalTurn> => {
    const proof = await runtime.physical.physicalTurnQuiescence(binding);
    if (proof.state === "released") return { kind: "released" };
    return proof.state === "active"
      ? { kind: "held", reason: "Native SDK handler remains active" }
      : { kind: "unknown", reason: "Native SDK turn release is not proven" };
  };
  const recover = async (): Promise<PhysicalTurn> => {
    options.assertOwner();
    pendingPhysicalTurn = true;
    let pointer: unknown;
    try {
      pointer = readJson(activeFile, 4096);
    } catch (error) {
      // Only a never-used journal has no active/idle marker. Missing evidence
      // after dispatch is not a release proof.
      if (missing(error)) {
        if (outstanding) pointer = { jobId: outstanding.jobId };
        else {
          if (
            fs
              .readdirSync(directory)
              .some((name) => /^[a-f0-9]{64}\.json$/.test(name))
          )
            return {
              kind: "unknown",
              reason: "Native active execution pointer is missing",
            };
          pendingPhysicalTurn = false;
          return { kind: "released" };
        }
      } else {
        throw error;
      }
    }
    if (
      pointer &&
      typeof pointer === "object" &&
      Object.keys(pointer).length === 1 &&
      "jobId" in pointer &&
      pointer.jobId === null
    ) {
      // A previous atomic rename may have become visible before its directory
      // fsync failed. Complete that durability boundary before releasing the lane.
      syncDirectory(directory);
      outstanding = undefined;
      pendingPhysicalTurn = false;
      return { kind: "released" };
    }
    if (
      !pointer ||
      typeof pointer !== "object" ||
      !("jobId" in pointer) ||
      typeof pointer.jobId !== "string"
    )
      return { kind: "unknown", reason: "Native execution pointer is invalid" };
    const record = readRecord(pointer.jobId);
    if (!record)
      return {
        kind: "unknown",
        reason: "Native execution evidence is unavailable",
      };
    if (outstanding && !isDeepStrictEqual(outstanding.binding, record.binding))
      throw new Error("Native outstanding execution binding changed");
    outstanding = record;
    if (record.notDispatched) {
      releaseActive(record.jobId);
      pendingPhysicalTurn = false;
      return { kind: "released" };
    }
    const turn = await turnFor(record.binding);
    if (turn.kind === "released") releaseActive(record.jobId);
    pendingPhysicalTurn = turn.kind !== "released";
    return turn;
  };

  const executeApplicationRead = async (
    input:
      | (ApplicationDocumentsDiscoveryInvocation & {
          readonly kind: "application-documents-discovery";
        })
      | (CloudFileInspectInvocation & {
          readonly kind: "cloud-file-inspect";
        })
  ): Promise<ExecutionOutcome> => {
    const notStarted = (message: string): never => {
      throw Object.assign(new Error(message), { notStarted: true });
    };
    options.assertOwner();
    const requestId =
      input.kind === "application-documents-discovery"
        ? input.requestId
        : input.input.requestId;
    const preparedSource =
      input.kind === "application-documents-discovery"
        ? options.prepareApplicationDocumentsDiscovery?.({ requestId })
        : options.prepareCloudFileInspect?.({ input: input.input });
    const inputHash =
      input.kind === "cloud-file-inspect" &&
      preparedSource &&
      "inputHash" in preparedSource
        ? preparedSource.inputHash
        : hash(JSON.stringify([input.kind, requestId]));
    const applicationId =
      input.kind === "application-documents-discovery"
        ? `system:application-documents:${hash(
            JSON.stringify([input.clientId, requestId])
          )}`
        : `system:cloud-file-inspect:${hash(
            JSON.stringify([input.clientId, requestId])
          )}`;
    const label =
      input.kind === "application-documents-discovery"
        ? "Application document discovery"
        : "Cloud file inspection";
    const reuseCode =
      input.kind === "application-documents-discovery"
        ? "APPLICATION_DISCOVERY_REQUEST_REUSED"
        : "CLOUD_FILE_INSPECT_REQUEST_REUSED";
    if (
      !preparedSource ||
      typeof preparedSource.typeCheckPrelude !== "string" ||
      !preparedSource.typeCheckPrelude.trim() ||
      typeof options.brokerNonce !== "string" ||
      !options.brokerNonce ||
      !/^[a-f0-9]{64}$/.test(preparedSource.sourceHash) ||
      !/^[a-f0-9]{64}$/.test(preparedSource.wireHash) ||
      hash(preparedSource.code) !== preparedSource.wireHash ||
      !/^[a-f0-9-]{36}$/i.test(input.brokerInstanceId) ||
      !/^[a-f0-9-]{36}$/i.test(input.attemptId) ||
      typeof input.clientId !== "string" ||
      !/^[\x21-\x7e]{1,256}$/.test(input.clientId) ||
      typeof requestId !== "string" ||
      !/^[\x21-\x7e]{1,256}$/.test(requestId) ||
      input.jobId !== applicationId ||
      (input.kind === "cloud-file-inspect" &&
        (!("inputHash" in preparedSource) ||
          preparedSource.inputHash !== hash(JSON.stringify(input.input))))
    )
      return notStarted(`${label} host proof is invalid`);
    if (dispatching)
      return notStarted("Native executor already owns an SDK dispatch");

    dispatching = true;
    try {
      const previous = readRecord(input.jobId);
      if (previous) {
        const matches =
          input.kind === "application-documents-discovery"
            ? previous.kind === "application-documents-discovery" &&
              previous.clientId === input.clientId &&
              previous.brokerInstanceId === input.brokerInstanceId &&
              previous.requestId === requestId &&
              previous.sourceHash === preparedSource.sourceHash
            : previous.kind === "cloud-file-inspect" &&
              previous.clientId === input.clientId &&
              previous.brokerInstanceId === input.brokerInstanceId &&
              previous.requestId === requestId &&
              previous.inputHash === inputHash &&
              previous.sourceHash === preparedSource.sourceHash;
        if (!matches || previous.wireHash !== preparedSource.wireHash)
          return {
            kind: "failed",
            error: {
              code: reuseCode,
              message: `${label} request ID was already used by another input, runtime or source`,
            },
            turn: { kind: "released" },
          };
        if (previous.notDispatched) {
          await recover();
          return {
            kind: "failed",
            error: {
              code:
                input.kind === "application-documents-discovery"
                  ? "APPLICATION_DISCOVERY_NOT_STARTED"
                  : "CLOUD_FILE_INSPECT_NOT_STARTED",
              message: `The original ${label.toLowerCase()} request was not started`,
            },
            turn: { kind: "released" },
          };
        }
        const turn = await turnFor(previous.binding);
        pendingPhysicalTurn = turn.kind !== "released";
        if (turn.kind === "released") releaseActive(previous.jobId);
        if (previous.outcome && turn.kind === "released")
          return { ...previous.outcome, turn };
        return {
          kind: "unknown",
          reason: `The original ${label.toLowerCase()} has no verified terminal receipt`,
          turn,
        };
      }

      const recovered = await recover();
      if (recovered.kind !== "released")
        return {
          kind: "unknown",
          reason: "The preceding Native SDK turn is not proven released",
          turn: recovered,
        };
      const code = preparedSource.code;
      if (hash(code) !== preparedSource.wireHash)
        return notStarted(`${label} source changed`);
      const admissionCode = `${preparedSource.typeCheckPrelude}\n${code}`;
      const certificate = await options.admission.check(
        options.admission.prepare(admissionCode)
      );
      options.assertOwner();
      certificate.fence(admissionCode);
      const attemptId = input.attemptId;
      const binding =
        input.kind === "application-documents-discovery"
          ? runtime.physical.bindApplicationDiscoveryTurn({
              physicalRequestId: attemptId,
              brokerNonce: options.brokerNonce,
              brokerInstanceId: input.brokerInstanceId,
              clientId: input.clientId,
              requestId,
              sourceHash: preparedSource.sourceHash,
              wireHash: preparedSource.wireHash,
            })
          : runtime.physical.bindCloudFileInspectTurn({
              physicalRequestId: attemptId,
              brokerNonce: options.brokerNonce,
              brokerInstanceId: input.brokerInstanceId,
              clientId: input.clientId,
              requestId,
              inputHash,
              sourceHash: preparedSource.sourceHash,
              wireHash: preparedSource.wireHash,
            });
      const record: ExecutionRecord =
        input.kind === "application-documents-discovery"
          ? {
              version: 1,
              kind: "application-documents-discovery",
              jobId: input.jobId,
              requestId,
              clientId: input.clientId,
              brokerInstanceId: input.brokerInstanceId,
              attempt: 1,
              attemptId,
              sourceHash: preparedSource.sourceHash,
              wireHash: preparedSource.wireHash,
              binding,
            }
          : {
              version: 1,
              kind: "cloud-file-inspect",
              jobId: input.jobId,
              requestId,
              clientId: input.clientId,
              brokerInstanceId: input.brokerInstanceId,
              attempt: 1,
              attemptId,
              inputHash,
              sourceHash: preparedSource.sourceHash,
              wireHash: preparedSource.wireHash,
              binding,
            };
      const fence = () => {
        certificate.fence(admissionCode);
        if (hash(code) !== preparedSource.wireHash)
          throw new Error(`Native ${label.toLowerCase()} wire bytes changed`);
        options.assertOwner();
      };
      let intentWritten = false;
      let outcome: TerminalExecution | undefined;
      let notDispatched = false;
      try {
        const response = await runtime.physical.withPhysicalTurn(binding, () =>
          client.execute(input.jobId, code, 125_000, () => {
            options.assertOwner();
            fence();
            durable(recordFile(input.jobId), record, true);
            durable(activeFile, { jobId: input.jobId });
            outstanding = record;
            intentWritten = true;
          })
        );
        if (!intentWritten)
          throw new Error(
            `Native transport skipped its ${label.toLowerCase()} dispatch fence`
          );
        const decoded =
          input.kind === "application-documents-discovery"
            ? decodeNativeApplicationDocuments(response, {
                sourceHash: preparedSource.sourceHash,
                requestId,
                pid: runtime.info().physicalRuntime.pid,
              })
            : decodeNativeCloudFileInspect(response, {
                sourceHash: preparedSource.sourceHash,
                inputHash,
                input: input.input,
                pid: runtime.info().physicalRuntime.pid,
              });
        options.assertOwner();
        durable(recordFile(input.jobId), { ...record, outcome: decoded });
        outcome = decoded;
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "notStarted" in error &&
          error.notStarted === true
        ) {
          notDispatched = true;
          const failure: TerminalExecution = {
            kind: "failed",
            error: {
              code: "NATIVE_NOT_STARTED",
              message:
                "Native initialization or dispatch fencing failed before submission",
            },
          };
          if (intentWritten) {
            options.assertOwner();
            durable(recordFile(input.jobId), {
              ...record,
              outcome: failure,
              notDispatched: true,
            });
          }
          outcome = failure;
        }
      }
      const turn: PhysicalTurn = notDispatched
        ? { kind: "released" }
        : await turnFor(binding);
      pendingPhysicalTurn = true;
      if (intentWritten && turn.kind === "released") releaseActive(input.jobId);
      pendingPhysicalTurn = turn.kind !== "released";
      if (outcome && turn.kind === "released") return { ...outcome, turn };
      return {
        kind: "unknown",
        reason: `Native ${label.toLowerCase()} lacks a bound terminal receipt or SDK release`,
        turn,
      };
    } finally {
      dispatching = false;
    }
  };

  const discoverOpenDocuments = (
    input: ApplicationDocumentsDiscoveryInvocation
  ): Promise<ExecutionOutcome> =>
    executeApplicationRead({
      ...input,
      kind: "application-documents-discovery",
    });

  const inspectCloudFile = (
    input: CloudFileInspectInvocation
  ): Promise<ExecutionOutcome> =>
    executeApplicationRead({ ...input, kind: "cloud-file-inspect" });

  return {
    targetExclusionGuard: "creation-id-v1",
    needsPhysicalRefresh: () => pendingPhysicalTurn && !dispatching,
    prepare: async (input) => {
      options.assertOwner();
      const source = Buffer.from(input.request.code, "utf8");
      if (hash(source) !== input.hashes.sourceHash)
        throw new Error("Submitted Python source hash changed");
      const context = await options.resolveAdmissionContext?.(input);
      options.assertOwner();
      if (
        context &&
        (!/^[a-f0-9]{64}$/.test(context.buildId) ||
          context.contextHash !== hash(context.typeCheckPrelude ?? "") ||
          (context.operationInputHash !== undefined &&
            !/^[a-f0-9]{64}$/.test(context.operationInputHash)))
      )
        throw new Error("Trusted Python admission context hash changed");
      const wrapper = preparePinnedPython(
        input.request.code,
        input.request.document,
        input.request.resultMode,
        input.request.activateDocument,
        input.request.documentBinding,
        [],
        context?.typeCheckPrelude
      );
      const certificate = await options.admission.check(
        options.admission.prepare(wrapper.admissionCode)
      );
      options.assertOwner();
      certificate.fence(wrapper.admissionCode);
      prepared.set(input.jobId, {
        ...wrapper,
        ...(context === undefined
          ? {}
          : {
              admissionContext: {
                buildId: context.buildId,
                contextHash: context.contextHash,
                ...(context.operationInputHash === undefined
                  ? {}
                  : { operationInputHash: context.operationInputHash }),
              },
              ...(context.typeCheckPrelude === undefined
                ? {}
                : { typeCheckPrelude: context.typeCheckPrelude }),
            }),
        certificate,
        requestId: input.request.requestId,
        inputHash: input.hashes.inputHash,
        document: structuredClone(input.request.document),
        request: structuredClone(input.request),
      });
      return source;
    },
    execute: async (input): Promise<ExecutionOutcome> => {
      options.assertOwner();
      const attempt = attemptIdentity(input);
      if (dispatching)
        throw new Error("Native executor already has an SDK dispatch");
      dispatching = true;
      try {
        let item = prepared.get(input.jobId);
        if (
          !item ||
          item.sourceHash !== input.hashes.sourceHash ||
          hash(input.sourceBytes) !== input.hashes.sourceHash ||
          item.inputHash !== input.hashes.inputHash ||
          item.requestId !== input.requestId ||
          !isDeepStrictEqual(item.document, input.document)
        )
          throw new Error("Native dispatch has no exact checked source");
        // Never reinterpret an old intent as permission to dispatch again.
        if (readRecord(input.jobId))
          throw new Error("Native execution intent already exists");
        if ((await recover()).kind !== "released")
          throw new Error(
            "Native executor has not proven the preceding SDK turn released"
          );
        // Exclusions belong to this physical turn, not the earlier preparation.
        // Admit the exact final bytes again before any Native intent or SDK call.
        const quarantinedCreationIds = Object.freeze([
          ...(input.quarantinedCreationIds ?? []),
        ]);
        if (quarantinedCreationIds.length > 0) {
          const wrapper = preparePinnedPython(
            item.request.code,
            item.request.document,
            item.request.resultMode,
            item.request.activateDocument,
            item.request.documentBinding,
            quarantinedCreationIds,
            item.typeCheckPrelude
          );
          const certificate = await options.admission.check(
            options.admission.prepare(wrapper.admissionCode)
          );
          options.assertOwner();
          certificate.fence(wrapper.admissionCode);
          item = { ...item, ...wrapper, certificate };
        }
        const checked = item;
        const binding = runtime.physical.bindPhysicalTurn({
          physicalRequestId: attempt.attemptId,
          documentSelector: input.document,
        });
        const record: ExecutionRecord = {
          version: 1,
          jobId: input.jobId,
          requestId: input.requestId,
          ...attempt,
          hashes: structuredClone(input.hashes),
          document: structuredClone(input.document),
          binding,
          wireHash: checked.wireHash,
          ...(checked.admissionContext === undefined
            ? {}
            : {
                admissionContext: checked.admissionContext,
                admissionHash: hash(checked.admissionCode),
              }),
          ...(quarantinedCreationIds.length === 0
            ? {}
            : { quarantinedCreationIds }),
        };
        const fence = () => {
          checked.certificate.fence(checked.admissionCode);
          if (hash(checked.code) !== checked.wireHash)
            throw new Error("Native checked wire bytes changed");
        };
        fence();
        options.assertOwner();
        prepared.delete(input.jobId);
        let intentWritten = false;
        let notDispatched = false;
        let outcome: TerminalExecution | undefined;
        try {
          const response = await runtime.physical.withPhysicalTurn(
            binding,
            () =>
              client.execute(
                input.jobId,
                checked.code,
                input.timeoutMs ?? 125_000,
                () => {
                  options.assertOwner();
                  fence();
                  durable(recordFile(input.jobId), record, true);
                  durable(activeFile, { jobId: input.jobId });
                  outstanding = record;
                  intentWritten = true;
                }
              )
          );
          if (!intentWritten)
            throw new Error(
              "Native transport skipped its final dispatch fence"
            );
          const decoded = decodeNativeExecution(response, {
            sourceHash: checked.sourceHash,
            document: input.document,
            pid: runtime.info().physicalRuntime.pid,
          });
          options.assertOwner();
          durable(recordFile(input.jobId), { ...record, outcome: decoded });
          outcome = decoded;
        } catch (error) {
          // A lost response or failed evidence write is not a no-effect proof.
          if (
            error &&
            typeof error === "object" &&
            "notStarted" in error &&
            error.notStarted === true
          ) {
            notDispatched = true;
            const failure: TerminalExecution = {
              kind: "failed",
              error: {
                code: "NATIVE_NOT_STARTED",
                message:
                  "Native initialization or final dispatch fence failed before submission",
              },
            };
            if (intentWritten) {
              options.assertOwner();
              durable(recordFile(input.jobId), {
                ...record,
                outcome: failure,
                notDispatched: true,
              });
            }
            outcome = failure;
          }
        }
        const turn: PhysicalTurn = notDispatched
          ? { kind: "released" }
          : await turnFor(binding);
        pendingPhysicalTurn = true;
        if (intentWritten && turn.kind === "released")
          releaseActive(input.jobId);
        pendingPhysicalTurn = turn.kind !== "released";
        if (outcome && turn.kind === "released") return { ...outcome, turn };
        return {
          kind: "unknown",
          reason:
            "Native execution lacks a bound terminal result or SDK release",
          turn,
          ...(outcome?.kind === "completed" &&
          outcome.resolvedCreationId !== undefined
            ? { resolvedCreationId: outcome.resolvedCreationId }
            : {}),
        };
      } finally {
        dispatching = false;
      }
    },
    discoverOpenDocuments,
    inspectCloudFile,
    recover,
    reconcile: async (input) => {
      options.assertOwner();
      const attempt = attemptIdentity(input);
      const record = readRecord(input.jobId);
      const turn = record?.notDispatched
        ? { kind: "released" as const }
        : record
          ? await turnFor(record.binding)
          : await recover();
      if (
        !record ||
        record.kind === "application-documents-discovery" ||
        record.kind === "cloud-file-inspect" ||
        record.requestId !== input.requestId ||
        record.attempt !== attempt.attempt ||
        record.attemptId !== attempt.attemptId ||
        !isDeepStrictEqual(record.document, input.document) ||
        !isDeepStrictEqual(record.hashes, input.hashes)
      )
        return { ...input, kind: "unresolved", turn };
      if (record.outcome && turn.kind === "released")
        return {
          ...input,
          kind: "verified-settled",
          outcome: record.outcome,
          turn,
        };
      return {
        ...input,
        kind: "unresolved",
        turn,
        ...(record.outcome?.kind === "completed" &&
        record.outcome.resolvedCreationId !== undefined
          ? { resolvedCreationId: record.outcome.resolvedCreationId }
          : {}),
      };
    },
  };
};
