/** Local image computation only; this port has no broker or SDK capability. */
export interface LocalWorkerPlan {
  readonly worker: "reference";
  readonly python: string | undefined;
  readonly args: readonly string[];
  readonly request: Readonly<Record<string, unknown>>;
}

export interface LocalWorkerResult {
  readonly code: number | null;
  readonly signal: string | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface LocalWorkerPort {
  /** Synchronous preflight; successful stdout is one finite JSON value to EOF. */
  run(plan: LocalWorkerPlan): Promise<LocalWorkerResult>;
}
