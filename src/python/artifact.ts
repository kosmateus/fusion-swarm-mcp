import { createHash } from "node:crypto";
import type {
  PreparedPythonArtifact,
  PythonSourceMapEntry,
  PythonSourceUnit,
} from "./types.js";

const hash = (value: string | Uint8Array): string =>
  createHash("sha256").update(value).digest("hex");

export interface SourceInput {
  readonly id: string;
  readonly filename: string;
  readonly source: string;
  readonly role: PythonSourceUnit["role"];
  readonly sourceStartLine?: number;
  /** User code embedded in compile/exec is checked independently, not concatenated. */
  readonly embedded?: boolean;
}

export const preparePythonArtifact = (
  inputs: readonly SourceInput[]
): PreparedPythonArtifact => {
  const ids = new Set<string>();
  const filenames = new Set<string>();
  const units: PythonSourceUnit[] = [];
  const sourceMap: PythonSourceMapEntry[] = [];
  const parts: string[] = [];
  let line = 1;
  for (const input of inputs) {
    if (
      !input.id ||
      !input.filename ||
      ids.has(input.id) ||
      filenames.has(input.filename) ||
      (input.sourceStartLine !== undefined &&
        (!Number.isSafeInteger(input.sourceStartLine) ||
          input.sourceStartLine < 1))
    ) {
      throw new Error("Duplicate or empty Python source unit identity");
    }
    ids.add(input.id);
    filenames.add(input.filename);
    units.push(
      Object.freeze({
        id: input.id,
        filename: input.filename,
        source: input.source,
        role: input.role,
        sha256: hash(input.source),
      })
    );
    if (input.embedded) continue;
    const count = input.source.split("\n").length;
    sourceMap.push(
      Object.freeze({
        unitId: input.id,
        generatedStartLine: line,
        generatedEndLine: line + count - 1,
        sourceStartLine: input.sourceStartLine ?? 1,
      })
    );
    parts.push(input.source);
    line += count + 1;
  }
  if (!parts.length) throw new Error("Python artifact has no executable units");
  const script = parts.join("\n\n");
  const bytes = Object.freeze(Array.from(Buffer.from(script, "utf8")));
  const context = null;
  const request = null;
  const sha256 = hash(Buffer.from(bytes));
  const artifactHash = hash(
    JSON.stringify({ version: 1, units, context, request, sourceMap, sha256 })
  );
  return Object.freeze({
    version: 1,
    runtimeVersion: "python-sdk-v1",
    units: Object.freeze(units),
    context,
    request,
    sourceMap: Object.freeze(sourceMap),
    script,
    bytes,
    sha256,
    artifactHash,
  });
};

export const verifyPythonArtifact = (
  artifact: PreparedPythonArtifact
): void => {
  if (artifact.version !== 1 || artifact.runtimeVersion !== "python-sdk-v1") {
    throw new Error("Unsupported prepared Python artifact version");
  }
  if (
    hash(Buffer.from(artifact.bytes)) !== artifact.sha256 ||
    !Buffer.from(artifact.bytes).equals(Buffer.from(artifact.script, "utf8"))
  ) {
    throw new Error("Prepared Python artifact bytes changed after preparation");
  }
  const expected = hash(
    JSON.stringify({
      version: 1,
      units: artifact.units,
      context: artifact.context,
      request: artifact.request,
      sourceMap: artifact.sourceMap,
      sha256: artifact.sha256,
    })
  );
  if (
    expected !== artifact.artifactHash ||
    artifact.units.some((unit) => hash(unit.source) !== unit.sha256)
  ) {
    throw new Error(
      "Prepared Python artifact identity changed after preparation"
    );
  }
};
