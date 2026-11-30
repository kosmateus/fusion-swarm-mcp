export interface UiProcessPin {
  readonly processId: number;
  readonly processStartTicks: string;
  readonly mainWindowHandle: string;
}

export type UiProcessPinResult =
  | ({ readonly status: "ready" } & UiProcessPin)
  | {
      readonly status: "unavailable" | "blocked" | "unknown";
      readonly unavailableEvidence: readonly string[];
    };

export interface UiProcessPinPort {
  pin(sdkProcessId: number): Promise<UiProcessPinResult>;
}
