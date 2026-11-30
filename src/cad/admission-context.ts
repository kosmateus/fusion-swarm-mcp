import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  decodeExecuteRequest,
  hostOperationRequestId,
  isHostOperationRequestId,
} from "../contracts";
import type { BrokerPort, ExecuteRequest, JsonValue } from "../contracts";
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
  if (isHostOperationRequestId(request.requestId)) conflict();
};

export interface CadAdmissionContext {
  readonly buildId: string;
  readonly inputHash: string;
  readonly sourceHash: string;
  readonly contextHash: string;
  readonly typeCheckPrelude?: string;
}

interface Intent extends CadAdmissionContext {
  readonly version: 1;
  readonly clientId: string;
  readonly originalRequestId: string;
  readonly request: ExecuteRequest;
}

/**
 * Host-only seam: clients supply an operation, never Python typing context.
 * The compiler and journal are owned by composition, not supplied per request.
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
  readonly assertOwner: () => void;
}) => {
  if (!/^[a-f0-9]{64}$/.test(options.buildId)) conflict();
  const read = async (request: ExecuteRequest): Promise<Intent> => {
    const value = await options.journal.read(request.requestId);
    options.assertOwner();
    if (value === null || typeof value !== "object" || Array.isArray(value))
      return conflict();
    const item = value as unknown as Intent;
    const keys = [
      "version",
      "buildId",
      "clientId",
      "originalRequestId",
      "request",
      "inputHash",
      "sourceHash",
      "contextHash",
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
      item.contextHash !== hash(item.typeCheckPrelude ?? "")
    )
      return conflict();
    return item;
  };
  return {
    submit: async (clientId: string, input: CadOperationInput) => {
      options.assertOwner();
      if (!clientId.trim() || clientId.length > 256) conflict();
      // Compilation is synchronous. Detach and normalize before the first await.
      const compiled = options.compile(input);
      const original = decodeExecuteRequest(compiled.request);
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
        ...(intent.typeCheckPrelude === undefined
          ? {}
          : { typeCheckPrelude: intent.typeCheckPrelude }),
      });
    },
  };
};
