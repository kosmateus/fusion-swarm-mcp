import type { JobView, OperationRequest } from "../../contracts";
import type { ExecutionOutcome } from "./executor";

export type ApplicationOperationInput = OperationRequest & {
  readonly document?: never;
};

export interface PreparedApplicationOperation {
  readonly buildId: string;
  readonly request: ApplicationOperationInput;
  readonly code: string;
  readonly sourceHash: string;
  readonly typeCheckPrelude?: string;
}

export interface ApplicationOperationPort {
  submitApplication(
    clientId: string,
    input: PreparedApplicationOperation
  ): Promise<JobView>;
}

export interface ApplicationOperationInvocation extends PreparedApplicationOperation {
  readonly jobId: string;
  readonly clientId: string;
  readonly inputHash: string;
  readonly contextHash: string;
}

export interface ApplicationOperationDispatch extends ApplicationOperationInvocation {
  readonly attemptId: string;
  readonly brokerInstanceId: string;
  readonly sourceBytes: Uint8Array;
}

/** Host adapter for application-target code; it never receives a document pin. */
export interface ApplicationOperationExecutor {
  prepare(input: ApplicationOperationInvocation): Promise<Uint8Array>;
  execute(input: ApplicationOperationDispatch): Promise<ExecutionOutcome>;
  reconcile(input: ApplicationOperationDispatch): Promise<ExecutionOutcome>;
}
