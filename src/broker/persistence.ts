import type { DocumentPin, ExecuteRequest, JsonValue } from "../contracts";
import type { ApplicationOperationInvocation } from "./contracts/application-operation";
import type { BrokerHashes, Reconciliation } from "./contracts/executor";

export interface RequestEvidence {
  readonly version: 1;
  readonly request: ExecuteRequest;
  readonly clientId: string;
  readonly requestId: string;
  readonly hashes: BrokerHashes;
}

export interface ApplicationOperationRequestEvidence {
  readonly version: 1;
  readonly kind: "application-operation";
  readonly jobId: string;
  readonly clientId: string;
  readonly requestId: string;
  readonly input: ApplicationOperationInvocation;
}

export interface ResponseEvidence {
  readonly version: 1;
  readonly jobId: string;
  readonly requestId: string;
  readonly attempt: number;
  readonly attemptId: string | null;
  readonly hashes: BrokerHashes;
  readonly outcome: JsonValue;
}

export interface DispatchEvidence {
  readonly version: 1;
  readonly jobId: string;
  readonly requestId: string;
  readonly attempt: number;
  readonly attemptId: string;
  readonly document: DocumentPin;
  readonly hashes: BrokerHashes;
  readonly at: number;
  readonly quarantinedCreationIds?: readonly string[];
}

export interface EventEvidence {
  readonly version: 1;
  readonly requestId: string;
  readonly attempt: number;
  readonly attemptId: string | null;
  readonly hashes: BrokerHashes;
  readonly outcome: JsonValue;
}

export interface ReconciliationEvidence {
  readonly version: 1;
  readonly jobId: string;
  readonly requestId: string;
  readonly attempt: number;
  readonly attemptId: string;
  readonly sequence: number;
  readonly hashes: BrokerHashes;
  readonly result: Reconciliation;
}

export interface SnapshotStorePort {
  restore(): string | null;
  commit(serialized: string): void;
}

/** Durable evidence operations required by the broker engine. */
export interface BrokerEvidenceStore {
  createRequest(jobId: string, value: RequestEvidence): void;
  readRequest<T>(jobId: string): T;
  createApplicationOperationRequest(
    evidenceId: string,
    value: ApplicationOperationRequestEvidence
  ): void;
  readApplicationOperationRequest<T>(evidenceId: string): T | null;
  createDispatch(
    jobId: string,
    sequence: number,
    value: DispatchEvidence
  ): void;
  hasDispatch(jobId: string, sequence: number): boolean;
  createResponse(
    jobId: string,
    sequence: number,
    value: ResponseEvidence
  ): void;
  readResponse<T>(jobId: string, sequence: number): T | null;
  createEvent(jobId: string, sequence: number, value: EventEvidence): void;
  createReconciliation(
    jobId: string,
    sequence: number,
    value: ReconciliationEvidence
  ): void;
  listReconciliations(jobId: string): readonly {
    readonly sequence: number;
    readonly value: ReconciliationEvidence;
  }[];
}
