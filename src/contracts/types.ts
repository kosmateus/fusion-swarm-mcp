export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export type ResultMode = "capture" | "none";

/** A target pin, not permission to select another document after admission. */
export type DocumentPin = { readonly name: string } & (
  | {
      readonly creationId: string;
      readonly fileId?: never;
      readonly version?: never;
    }
  | {
      readonly creationId: string;
      readonly fileId: string;
      readonly version?: number;
    }
  | {
      readonly creationId?: never;
      readonly fileId: string;
      readonly version?: number;
    }
);

export interface ExecuteRequest {
  readonly requestId: string;
  readonly code: string;
  readonly document: DocumentPin;
  readonly timeoutMs?: number;
  readonly resultMode?: ResultMode;
  /** False avoids implicit activation and requires a valid, unchanged target afterwards.
   * Omitted/true preserves the legacy active-document execution lifecycle. */
  readonly activateDocument?: boolean;
  /** Explicit globals key for the checked target handle; requires background execution. */
  readonly documentBinding?: "__swarm_document__";
}

/** A local operation handled by the coordinator layer, not by the CAD broker core. */
export interface CoordinatorRequest {
  readonly operationId: string;
  readonly input: JsonValue;
}

/** Public callers use the same local coordinator port over MCP and CLI. */
export interface CoordinatorPort {
  execute(request: CoordinatorRequest): Promise<JsonValue>;
}

export interface ApplicationDocumentsDiscoveryInput {
  readonly requestId: string;
}

export interface DiscoveredApplicationDocument {
  readonly name: string;
  readonly creationId: string;
  readonly fileId?: string;
  readonly version?: number;
}

export interface ApplicationDocumentsDiscoveryResult {
  readonly requestId: string;
  readonly documents: readonly DiscoveredApplicationDocument[];
}

/** Fixed, host-mediated read-only command; callers cannot supply CAD source or scope. */
export interface ApplicationDocumentsDiscoveryPort {
  discoverOpenDocuments(
    clientId: string,
    requestId: string
  ): Promise<ApplicationDocumentsDiscoveryResult>;
}

export type CloudFileInspectField = "latest" | "parents" | "children";

export interface CloudFileInspectInput {
  readonly requestId: string;
  readonly fileId: string;
  readonly projectId: string;
  readonly version?: number;
  readonly fields: readonly CloudFileInspectField[];
  readonly maxReferences: number;
}

export interface CloudFileSnapshot {
  readonly fileId: string;
  readonly projectId: string;
  readonly version: number;
  readonly versionId: string;
  readonly name: string;
  readonly isComplete: boolean;
  readonly folderId: string;
}

export interface CloudFileInspectGroup<T> {
  readonly status: "available" | "error";
  readonly value?: T;
  readonly error?: { readonly type: string; readonly message: string };
  readonly truncated?: boolean;
}

export interface CloudFileInspectError {
  readonly field: CloudFileInspectField;
  readonly type: string;
  readonly message: string;
}

export interface CloudFileInspectResult {
  readonly fileId: string;
  readonly projectId: string;
  readonly version: number;
  readonly versionId: string;
  readonly name: string;
  readonly isComplete: boolean;
  readonly folderId: string;
  readonly versionSelection: "observed" | "exact";
  readonly observedAt: string;
  readonly complete: boolean;
  readonly errors: readonly CloudFileInspectError[];
  readonly latest?: CloudFileInspectGroup<CloudFileSnapshot>;
  readonly parents?: CloudFileInspectGroup<readonly CloudFileSnapshot[]>;
  readonly children?: CloudFileInspectGroup<readonly CloudFileSnapshot[]>;
}

/** Fixed application-scoped cloud metadata read; it has no editor target. */
export interface CloudFileInspectPort {
  inspectCloudFile(
    clientId: string,
    input: CloudFileInspectInput
  ): Promise<CloudFileInspectResult>;
}

export type JobState =
  | "preparing"
  | "queued"
  | "running"
  | "sending"
  | "needs_reconciliation"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "expired";

export interface JobView {
  readonly id: string;
  readonly requestId: string;
  readonly state: JobState;
  readonly sourceHash: string;
  readonly result?: JsonValue;
  readonly error?: { readonly code: string; readonly message: string };
}

export interface BrokerSnapshot {
  readonly instanceId: string;
  readonly generation: number;
  readonly paused: boolean;
  readonly active: string | null;
  readonly unresolved: number;
}

/** Client identity belongs to the host transport, never the execution payload. */
export interface BrokerPort {
  submit(clientId: string, request: ExecuteRequest): Promise<JobView>;
  get(clientId: string, requestId: string): Promise<JobView>;
  cancel(clientId: string, requestId: string): Promise<JobView>;
  status(): Promise<BrokerSnapshot>;
  control(
    action: "pause" | "resume",
    requestId: string
  ): Promise<BrokerSnapshot>;
}
