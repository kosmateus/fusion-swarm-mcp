import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  decodeCadFileSubmission,
  decodeExecuteRequest,
  decodeOperationRequest,
  hostOperationRequestId,
  isHostOperationRequestId,
} from "../contracts";
import type {
  BrokerPort,
  CadFileSubmission,
  ExecuteRequest,
  JsonValue,
  OperationRequest,
} from "../contracts";
import type { CadObservationJournal } from "./observed-advance";
import type { CadOperationInput } from "./types";

const hash = (value: string): string =>
  createHash("sha256").update(value).digest("hex");
const conflict = (): never => {
  throw Object.assign(new Error("Trusted CAD admission context mismatch."), {
    code: "CAD_ADMISSION_CONFLICT",
  });
};

/** Raw Python submit cannot impersonate a host-compiled CAD intent. */
export const assertRawCadAdmissionRequest = (request: ExecuteRequest): void => {
  if (
    isHostOperationRequestId(request.requestId) ||
    request.requestId.startsWith("cad-observed:")
  )
    conflict();
};

export interface CadAdmissionContext {
  readonly buildId: string;
  readonly inputHash: string;
  readonly sourceHash: string;
  readonly contextHash: string;
  readonly operationInputHash: string;
  readonly typeCheckPrelude?: string;
}

interface Intent extends CadAdmissionContext {
  readonly version: 1;
  readonly clientId: string;
  readonly originalRequestId: string;
  readonly request: ExecuteRequest;
  readonly operationInput: OperationRequest;
}

/**
 * Host-only seam: clients supply operations or literal files, never Python
 * typing context. Compilation and the journal are owned by composition.
 * Durable registration precedes broker admission; a missing/replaced intent
 * for this namespace is an error, including after process restart.
 */
export const createCadAdmissionContext = (options: {
  readonly buildId: string;
  readonly journal: CadObservationJournal;
  readonly broker: Pick<BrokerPort, "submit">;
  readonly compile: (input: CadOperationInput) => {
    readonly request: ExecuteRequest;
    readonly typeCheckPrelude?: string;
  };
  readonly compileCadFile?: (input: CadFileSubmission) => {
    readonly request: ExecuteRequest;
    readonly typeCheckPrelude?: string;
  };
  readonly assertOwner: () => void;
}) => {
  if (!/^[a-f0-9]{64}$/.test(options.buildId)) conflict();
  const read = async (request: ExecuteRequest): Promise<Intent> => {
    const value = await options.journal.read(request.requestId);
    options.assertOwner();
    if (value === null || typeof value !== "object" || Array.isArray(value))
      return conflict();
    const item = value as unknown as Intent;
    let operationInput: OperationRequest;
    try {
      operationInput = decodeOperationRequest(item.operationInput);
    } catch {
      return conflict();
    }
    const keys = [
      "version",
      "buildId",
      "clientId",
      "originalRequestId",
      "request",
      "inputHash",
      "sourceHash",
      "contextHash",
      "operationInput",
      "operationInputHash",
      ...(Object.hasOwn(item, "typeCheckPrelude") ? ["typeCheckPrelude"] : []),
    ];
    if (
      Object.keys(item).length !== keys.length ||
      keys.some((key) => !Object.hasOwn(item, key)) ||
      item.version !== 1 ||
      item.buildId !== options.buildId ||
      typeof item.clientId !== "string" ||
      !item.clientId.trim() ||
      item.clientId.length > 256 ||
      typeof item.originalRequestId !== "string" ||
      !item.originalRequestId.trim() ||
      item.originalRequestId.length > 256 ||
      item.request?.requestId !==
        hostOperationRequestId(item.clientId, item.originalRequestId) ||
      !isDeepStrictEqual(item.request, request) ||
      item.inputHash !== hash(JSON.stringify(request)) ||
      item.sourceHash !== hash(request.code) ||
      (item.typeCheckPrelude !== undefined &&
        (typeof item.typeCheckPrelude !== "string" ||
          !item.typeCheckPrelude.trim())) ||
      item.contextHash !== hash(item.typeCheckPrelude ?? "") ||
      !isDeepStrictEqual(item.operationInput, operationInput) ||
      item.operationInputHash !== hash(JSON.stringify(operationInput)) ||
      operationInput.requestId !== item.originalRequestId ||
      !isDeepStrictEqual(operationInput.document, request.document)
    )
      return conflict();
    return item;
  };
  const admit = async (
    clientId: string,
    operationInput: OperationRequest,
    compile: () => {
      readonly request: ExecuteRequest;
      readonly typeCheckPrelude?: string;
    }
  ) => {
    options.assertOwner();
    if (!clientId.trim() || clientId.length > 256) conflict();
    // Compilation is synchronous. Detach and normalize before the first await.
    const compiled = compile();
    const original = decodeExecuteRequest(compiled.request);
    if (
      original.requestId !== operationInput.requestId ||
      !isDeepStrictEqual(original.document, operationInput.document) ||
      original.timeoutMs !== operationInput.timeoutMs
    )
      conflict();
    const request = decodeExecuteRequest({
      ...original,
      requestId: hostOperationRequestId(clientId, original.requestId),
    });
    const prelude = compiled.typeCheckPrelude;
    if (prelude !== undefined && !prelude.trim()) conflict();
    const intent: Intent = {
      version: 1,
      buildId: options.buildId,
      clientId,
      originalRequestId: original.requestId,
      request,
      operationInput,
      operationInputHash: hash(JSON.stringify(operationInput)),
      inputHash: hash(JSON.stringify(request)),
      sourceHash: hash(request.code),
      contextHash: hash(prelude ?? ""),
      ...(prelude === undefined ? {} : { typeCheckPrelude: prelude }),
    };
    options.assertOwner();
    await options.journal.create(
      request.requestId,
      JSON.parse(JSON.stringify(intent)) as JsonValue
    );
    const registered = await read(request);
    if (!isDeepStrictEqual(registered, intent)) conflict();
    options.assertOwner();
    return options.broker.submit(clientId, request);
  };
  return {
    submit: async (clientId: string, input: CadOperationInput) => {
      options.assertOwner();
      const operationInput = decodeOperationRequest({
        ...input,
        requestId: input.requestId ?? randomUUID(),
      });
      return admit(clientId, operationInput, () =>
        options.compile(operationInput)
      );
    },
    submitCadFile: async (clientId: string, supplied: CadFileSubmission) => {
      options.assertOwner();
      const input = decodeCadFileSubmission(supplied);
      const operationInput = decodeOperationRequest({
        requestId: input.requestId,
        operation: "cad.file",
        data: {
          filename: input.filename,
          source: input.source,
        },
        document: input.document,
        ...(input.timeoutMs === undefined
          ? {}
          : { timeoutMs: input.timeoutMs }),
      });
      return admit(clientId, operationInput, () => {
        const compile = options.compileCadFile;
        if (!compile) return conflict();
        return compile(input);
      });
    },
    resolve: async (input: {
      readonly request: ExecuteRequest;
      readonly hashes: {
        readonly inputHash: string;
        readonly sourceHash: string;
      };
    }): Promise<CadAdmissionContext | undefined> => {
      options.assertOwner();
      if (!isHostOperationRequestId(input.request.requestId)) return undefined;
      const intent = await read(input.request);
      if (
        input.hashes.inputHash !== intent.inputHash ||
        input.hashes.sourceHash !== intent.sourceHash
      )
        return conflict();
      return Object.freeze({
        buildId: intent.buildId,
        inputHash: intent.inputHash,
        sourceHash: intent.sourceHash,
        contextHash: intent.contextHash,
        operationInputHash: intent.operationInputHash,
        ...(intent.typeCheckPrelude === undefined
          ? {}
          : { typeCheckPrelude: intent.typeCheckPrelude }),
      });
    },
  };
};
