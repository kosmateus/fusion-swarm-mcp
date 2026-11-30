/** Internal read-only host observation. This port does not grant UI authority. */
export interface UiSnapshotRequest {
  readonly requestId: string;
  /** Correlation only: UIA cannot verify a Fusion document creation ID. */
  readonly documentCreationId: string;
  readonly processId: number;
  readonly processStartTicks: string;
  readonly mainWindowHandle: string;
  readonly maxControls: number;
  readonly maxDepth: number;
  readonly timeoutMs: number;
}

export interface UiControlSnapshot {
  readonly parent: number | null;
  readonly runtimeId: readonly string[];
  readonly name: string;
  readonly automationId: string;
  readonly className: string;
  readonly controlType: string;
  readonly enabled: boolean;
  readonly offscreen: boolean;
  readonly invokeAvailable: boolean;
  readonly isPassword: boolean;
  readonly isModal: boolean | null;
}

export interface UiSnapshot {
  readonly status: "ready" | "partial";
  readonly unavailableEvidence: readonly string[];
  readonly requestId: string;
  /** Echoed correlation, not an independent SDK/document identity readback. */
  readonly documentCreationId: string;
  readonly processId: number;
  readonly processStartTicks: string;
  readonly mainWindowHandle: string;
  readonly osBuild: string;
  readonly locale: string;
  readonly windows: readonly {
    readonly handle: string;
    readonly root: number;
    readonly isMain: boolean;
    readonly className: string;
    readonly title: string;
    readonly isModal: boolean | null;
    readonly ownerHandle: string;
  }[];
  readonly controls: readonly UiControlSnapshot[];
  readonly truncated: boolean;
}

export interface UiSnapshotPort {
  /** Throws on uncertain, timed-out or mismatched host evidence; never retries. */
  inspect(request: UiSnapshotRequest): Promise<UiSnapshot>;
}
