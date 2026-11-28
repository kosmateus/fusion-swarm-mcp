import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { preparePythonArtifact } from "./artifact.js";
import type { PreparedPythonArtifact } from "./types.js";

/** AST-only preparation of the actual wire wrapper and literal compile inputs.
 * The subprocess does not import adsk, evaluate user code or contact Fusion. */
export function prepareWireArtifact(
  runtime: string,
  source: string,
  pythonExecutable = "python3",
): PreparedPythonArtifact {
  const result = spawnSync(
    pythonExecutable,
    ["-I", "-S", "-B", join(runtime, "entrypoints/source_units.py")],
    {
      input: JSON.stringify({ source }),
      encoding: "utf8",
      timeout: 15000,
      maxBuffer: 16 * 1024 * 1024 * 12,
    },
  );
  if (result.error || result.status !== 0) {
    throw Object.assign(
      new Error(
        "Python artifact preparation failed before dispatch: " +
          (result.error?.message ?? result.stderr),
      ),
      {
        code: "INVALID_PYTHON_ARTIFACT",
        notStarted: true,
        executionOutcome: "not_started",
        userScriptSubmitted: false,
        mayHaveMutated: false,
      },
    );
  }
  const extracted = JSON.parse(result.stdout) as {
    source: string;
    units: { filename: string; source: string }[];
  };
  return preparePythonArtifact([
    ...extracted.units.map((unit, index) => ({
      ...unit,
      id: `embedded:${index}`,
      role: "user" as const,
      embedded: true,
    })),
    {
      id: "wire",
      filename: "<python-wire>",
      source: extracted.source,
      role: "runtime",
    },
  ]);
}
