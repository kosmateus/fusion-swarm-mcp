export type PythonCheckStatus =
  "passed" | "failed" | "incomplete" | "tool_error";

export interface PythonCheckDiagnostic {
  readonly severity: "error" | "warning" | "information";
  readonly message: string;
  readonly rule: string;
  readonly filename: string;
  readonly unitId: string | null;
  readonly line: number;
  readonly column: number;
}

export interface PythonCheckContext {
  readonly kind: "raw";
}

export interface PythonSourceMapEntry {
  readonly unitId: string;
  readonly generatedStartLine: number;
  readonly generatedEndLine: number;
  readonly sourceStartLine: number;
}

export interface PreparedPythonArtifact {
  readonly version: 1;
  readonly runtimeVersion: "python-sdk-v1";
  readonly units: readonly PythonSourceUnit[];
  readonly context: null;
  readonly request: null;
  readonly sourceMap: readonly PythonSourceMapEntry[];
  readonly script: string;
  readonly bytes: readonly number[];
  readonly sha256: string;
  readonly artifactHash: string;
}

export interface PythonCheckRequest {
  readonly artifact: PreparedPythonArtifact;
  readonly context: PythonCheckContext;
}

export interface PythonSourceUnit {
  readonly id: string;
  readonly filename: string;
  readonly source: string;
  readonly role: "runtime" | "wrapper" | "user";
  readonly sha256: string;
}

export interface PythonCheckReport {
  readonly status: PythonCheckStatus;
  readonly diagnostics: readonly PythonCheckDiagnostic[];
  readonly reasons: readonly string[];
  readonly provenance: {
    readonly artifactHash: string;
    readonly wireHash: string;
    readonly checker: string;
    readonly checkerVersion: string;
    readonly checkerHash: string | null;
    readonly pythonVersion: string;
    readonly pythonInterpreterVersion: string | null;
    readonly definitionsHash: string | null;
    readonly contextHash: string;
    readonly configHash: string | null;
    readonly typingHash: string | null;
    readonly analysisHash: string | null;
    readonly cache: "disabled";
  };
}

export interface PythonChecker {
  check(
    request: PythonCheckRequest,
    options?: { readonly signal?: AbortSignal }
  ): Promise<PythonCheckReport>;
}
