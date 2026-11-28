import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import type {
  DispatchRequest,
  ExecutionOutcome,
  ExecutorPort,
  PhysicalTurn,
  RecoveryRequest,
  TerminalExecution,
} from "../broker/executor";
import { durable, readJson } from "../broker/adapters/records";
import type { PhysicalTurnBinding } from "../native/generation-contracts";
import { createNativeMcpClient } from "../native/mcp-client";
import type { prepareNativeRuntime } from "../native/runtime";
import type {
  createPythonAdmission,
  PythonAdmissionCertificate,
} from "../python";
import { preparePinnedPython } from "./python";
import { decodeNativeExecution } from "./execution-result";
import { createWireCapture } from "./wire-capture";

interface ExecutionRecord {
  version: 1;
  jobId: string;
  requestId: string;
  attempt: number;
  attemptId: string;
  hashes: DispatchRequest["hashes"];
  document: DispatchRequest["document"];
  binding: PhysicalTurnBinding;
  wireHash: string;
  outcome?: TerminalExecution;
  notDispatched?: true;
  /** Persisted only after the Native port verified this exact turn's release. */
  released?: true;
}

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
}): ExecutorPort & { needsPhysicalRefresh(): boolean } => {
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
      sourceHash: string;
      wireHash: string;
      certificate: PythonAdmissionCertificate;
      requestId: string;
      inputHash: string;
      document: DispatchRequest["document"];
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
    let pointer: unknown;
    try {
      pointer = readJson(activeFile, 4096);
    } catch (error) {
      // Initial Native grant issuance already fenced the predecessor generation.
      if (missing(error)) return { kind: "released" };
      throw error;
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
    if (record.notDispatched || record.released) {
      pendingPhysicalTurn = false;
      return { kind: "released" };
    }
    const turn = await turnFor(record.binding);
    if (turn.kind === "released") {
      options.assertOwner();
      durable(recordFile(record.jobId), { ...record, released: true });
    }
    pendingPhysicalTurn = turn.kind !== "released";
    return turn;
  };

  return {
    needsPhysicalRefresh: () => pendingPhysicalTurn,
    prepare: async (input) => {
      options.assertOwner();
      const source = Buffer.from(input.request.code, "utf8");
      if (hash(source) !== input.hashes.sourceHash)
        throw new Error("Submitted Python source hash changed");
      const wrapper = preparePinnedPython(
        input.request.code,
        input.request.document
      );
      const certificate = await options.admission.check(
        options.admission.prepare(wrapper.code)
      );
      options.assertOwner();
      certificate.fence(wrapper.code);
      prepared.set(input.jobId, {
        ...wrapper,
        certificate,
        requestId: input.request.requestId,
        inputHash: input.hashes.inputHash,
        document: structuredClone(input.request.document),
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
        const item = prepared.get(input.jobId);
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
          wireHash: item.wireHash,
        };
        item.certificate.fence(item.code);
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
                item.code,
                input.timeoutMs ?? 125_000,
                () => {
                  options.assertOwner();
                  item.certificate.fence(item.code);
                  durable(recordFile(input.jobId), record, true);
                  durable(activeFile, { jobId: input.jobId });
                  intentWritten = true;
                }
              )
          );
          if (!intentWritten)
            throw new Error(
              "Native transport skipped its final dispatch fence"
            );
          const decoded = decodeNativeExecution(response, {
            sourceHash: item.sourceHash,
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
        pendingPhysicalTurn = turn.kind !== "released";
        if (intentWritten && turn.kind === "released") {
          options.assertOwner();
          durable(recordFile(input.jobId), {
            ...record,
            ...(outcome ? { outcome } : {}),
            ...(notDispatched ? { notDispatched: true } : {}),
            released: true,
          });
        }
        if (outcome && turn.kind === "released") return { ...outcome, turn };
        return {
          kind: "unknown",
          reason:
            "Native execution lacks a bound terminal result or SDK release",
          turn,
        };
      } finally {
        dispatching = false;
      }
    },
    recover,
    reconcile: async (input) => {
      options.assertOwner();
      const attempt = attemptIdentity(input);
      const record = readRecord(input.jobId);
      const turn =
        record?.notDispatched || record?.released
          ? { kind: "released" as const }
          : record
            ? await turnFor(record.binding)
            : await recover();
      if (
        !record ||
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
      return { ...input, kind: "unresolved", turn };
    },
  };
};
