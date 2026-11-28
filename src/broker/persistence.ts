import type {
  DispatchEvidence,
  EventEvidence,
  ReconciliationEvidence,
  RequestEvidence,
  ResponseEvidence,
} from "./state";

export interface SnapshotStorePort {
  restore(): string | null;
  commit(serialized: string): void;
}

/** Durable evidence operations required by the broker engine. */
export interface BrokerEvidenceStore {
  createRequest(jobId: string, value: RequestEvidence): void;
  readRequest<T>(jobId: string): T;
  createDispatch(jobId: string, sequence: number, value: DispatchEvidence): void;
  hasDispatch(jobId: string, sequence: number): boolean;
  createResponse(jobId: string, sequence: number, value: ResponseEvidence): void;
  readResponse<T>(jobId: string, sequence: number): T | null;
  createEvent(jobId: string, sequence: number, value: EventEvidence): void;
  createReconciliation(
    jobId: string,
    sequence: number,
    value: ReconciliationEvidence,
  ): void;
  listReconciliations(
    jobId: string,
  ): readonly {
    readonly sequence: number;
    readonly value: ReconciliationEvidence;
  }[];
}
