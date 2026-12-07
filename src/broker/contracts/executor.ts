import type {
  CloudFileInspectInput,
  DocumentPin,
  ExecuteRequest,
  JsonValue,
} from "../../contracts";

export interface BrokerHashes {
  readonly inputHash: string;
  readonly sourceHash: string;
}

export interface PrepareRequest {
  readonly jobId: string;
  readonly request: ExecuteRequest;
  readonly hashes: BrokerHashes;
}

export interface DispatchRequest {
  readonly jobId: string;
  readonly requestId: string;
  readonly attempt: number;
  readonly attemptId: string;
  readonly document: DocumentPin;
  readonly sourceBytes: Uint8Array;
  readonly hashes: BrokerHashes;
  readonly timeoutMs?: number;
  /** Must be checked against the resolved target before activation or caller code. */
  readonly quarantinedCreationIds?: readonly string[];
}

export type PhysicalTurn =
  | { readonly kind: "released" }
  | { readonly kind: "held"; readonly reason?: string }
  | { readonly kind: "unknown"; readonly reason?: string };

export type TerminalExecution =
  | {
      readonly kind: "completed";
      readonly result?: JsonValue;
      readonly resolvedCreationId?: string;
    }
  | {
      readonly kind: "failed";
      readonly error: { readonly code: string; readonly message: string };
    };

export type ExecutionOutcome =
  | (TerminalExecution & { readonly turn: { readonly kind: "released" } })
  | {
      readonly kind: "unknown";
      readonly reason: string;
      readonly turn: PhysicalTurn;
      readonly resolvedCreationId?: string;
    };

export interface RecoveryRequest {
  readonly jobId: string;
  readonly requestId: string;
  readonly attempt: number;
  readonly attemptId: string;
  readonly document: DocumentPin;
  readonly hashes: BrokerHashes;
}

/** Fixed internal dispatch; it carries no source, target or caller-selected scope. */
export interface ApplicationDocumentsDiscoveryInvocation {
  readonly jobId: string;
  readonly clientId: string;
  readonly requestId: string;
  readonly brokerInstanceId: string;
  readonly attemptId: string;
}

export interface ApplicationDocumentsDiscoveryExecutor {
  execute(
    input: ApplicationDocumentsDiscoveryInvocation
  ): Promise<ExecutionOutcome>;
}

/** Fixed application-scoped cloud read; callers cannot supply CAD source. */
export interface CloudFileInspectInvocation {
  readonly jobId: string;
  readonly clientId: string;
  readonly input: CloudFileInspectInput;
  readonly brokerInstanceId: string;
  readonly attemptId: string;
}

export interface CloudFileInspectExecutor {
  execute(input: CloudFileInspectInvocation): Promise<ExecutionOutcome>;
}

export type Reconciliation =
  | {
      readonly kind: "verified-not-dispatched";
      readonly jobId: string;
      readonly requestId: string;
      readonly attempt: number;
      readonly attemptId: string;
      readonly document: DocumentPin;
      readonly hashes: BrokerHashes;
      readonly turn: { readonly kind: "released" };
    }
  | {
      readonly kind: "verified-settled";
      readonly jobId: string;
      readonly requestId: string;
      readonly attempt: number;
      readonly attemptId: string;
      readonly document: DocumentPin;
      readonly hashes: BrokerHashes;
      readonly outcome: TerminalExecution;
      readonly turn: { readonly kind: "released" };
    }
  | {
      readonly kind: "unresolved";
      readonly jobId: string;
      readonly requestId: string;
      readonly attempt: number;
      readonly attemptId: string;
      readonly document: DocumentPin;
      readonly hashes: BrokerHashes;
      readonly turn: PhysicalTurn;
      readonly resolvedCreationId?: string;
    };

/** Host-owned operations for preparation, dispatch, and physical-turn evidence. */
export interface ExecutorPort {
  /** Opt-in promise to enforce every dispatch exclusion before any target mutation. */
  readonly targetExclusionGuard?: "creation-id-v1";
  prepare(input: PrepareRequest): Promise<Uint8Array>;
  execute(input: DispatchRequest): Promise<ExecutionOutcome>;
  recover(): Promise<PhysicalTurn>;
  reconcile(input: RecoveryRequest): Promise<Reconciliation>;
}
