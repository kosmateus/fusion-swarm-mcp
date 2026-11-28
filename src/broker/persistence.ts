export interface SnapshotStorePort {
  restore(): string | null;
  commit(serialized: string): void;
}

/** Durable evidence operations required by the broker engine. */
export interface BrokerEvidenceStore {
  createRequest(jobId: string, value: object): void;
  readRequest<T>(jobId: string): T;
  createDispatch(jobId: string, sequence: number, value: object): void;
  hasDispatch(jobId: string, sequence: number): boolean;
  createResponse(jobId: string, sequence: number, value: object): void;
  readResponse<T>(jobId: string, sequence: number): T | null;
  createEvent(jobId: string, sequence: number, value: object): void;
  createReconciliation(jobId: string, sequence: number, value: object): void;
}
