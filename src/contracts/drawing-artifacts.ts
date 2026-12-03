import type { Model, Scene } from "../drawing/types";

export interface DrawingIdentity {
  path: string;
  sha256: string;
}

export interface DrawingPackageResult extends Model {
  [key: string]: unknown;
  scene: { path: string; sha256: string };
  sourceMap: Scene["semantics"]["sourceMap"];
}

export interface DrawingPackageReport extends Record<string, unknown> {
  schemaVersion: number;
  operation: string;
  status: string;
  result: DrawingPackageResult;
}

export interface DrawingArtifactsPort {
  digest(value: string | Uint8Array): string;
  outputDirectory(value: unknown): string;
  readPackage(
    file: unknown,
    expected: string
  ): {
    report: DrawingPackageReport;
    identity: DrawingIdentity;
    scene: Scene;
  };
  joinPath(...segments: string[]): string;
  /**
   * Create a new output directory. If `write` fails, retain partial output and
   * throw an AggregateError; path-based recursive cleanup cannot prove ownership
   * atomically.
   */
  publishDirectory<T>(directory: string, write: () => T): T;
  writeFileExclusive(file: string, contents: string): void;
}
