import type { DocumentPin, JsonValue } from "../contracts";

/** Source-free CAD request used after the public operation DTO is decoded. */
export interface CadOperationInput {
  readonly operation: string;
  readonly data: JsonValue;
  readonly document: DocumentPin;
  readonly requestId?: string;
  readonly timeoutMs?: number;
}
