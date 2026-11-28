import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createPythonChecker } from "./checker.js";
import { verifyPythonArtifact } from "./artifact.js";
import { prepareWireArtifact } from "./source-units.js";
import type { PreparedPythonArtifact, PythonCheckReport } from "./types.js";

const maximumSourceBytes = 8 * 1024 * 1024;

export interface PythonAdmissionOptions {
  /** Path to the packaged runtime/python/typing resources. */
  readonly typingRoot: string;
  /** Verified SDK definition cache. Defaults to typingRoot. */
  readonly definitionsRoot?: string;
  readonly pythonExecutable?: string;
  readonly pythonVersion?: "3.10" | "3.11" | "3.12";
  readonly pythonPlatform?: "Windows" | "Linux" | "Darwin";
  /** Test/deployment override; production resolves the pinned dependency. */
  readonly checkerPackageRoot?: string;
}

export interface PreparedPythonSource {
  readonly source: string;
  readonly bytes: readonly number[];
  readonly sha256: string;
  readonly artifactHash: string;
  readonly artifact: PreparedPythonArtifact;
}

export interface PythonAdmissionCertificate {
  readonly artifact: PreparedPythonArtifact;
  readonly report: PythonCheckReport;
  readonly sourceHash: string;
  /** Synchronous fence for the exact code immediately before broker dispatch. */
  fence(finalSource: string): void;
}

const hash = (value: string | Uint8Array): string => {
  return createHash("sha256").update(value).digest("hex");
};

const reject = (
  code: string,
  message: string,
  pythonCheck?: PythonCheckReport
): never => {
  throw Object.assign(new Error(message), {
    code,
    notStarted: true,
    executionOutcome: "not_started",
    userScriptSubmitted: false,
    mayHaveMutated: false,
    ...(pythonCheck ? { pythonCheck } : {}),
  });
};

const fingerprint = (roots: readonly string[]): string => {
  const digest = createHash("sha256");
  const visit = (file: string): void => {
    const stat = lstatSync(file);
    if (stat.isSymbolicLink())
      throw new Error("Admission resources must not be symlinks");
    digest.update(JSON.stringify([file, stat.isDirectory(), stat.size]));
    if (stat.isDirectory()) {
      for (const name of readdirSync(file).sort()) visit(join(file, name));
    } else if (stat.isFile()) {
      digest.update(readFileSync(file));
    } else {
      throw new Error("Admission resource is not a regular file or directory");
    }
  };
  for (const root of roots) visit(root);
  return digest.digest("hex");
};

const freeze = <T>(value: T): T => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
};

const toolErrorReport = (
  artifact: PreparedPythonArtifact,
  error: unknown
): PythonCheckReport => {
  return {
    status: "tool_error",
    diagnostics: [],
    reasons: [
      error instanceof Error
        ? `${error.message}\n${error.stack ?? ""}`
        : String(error),
    ],
    provenance: {
      artifactHash: artifact.artifactHash,
      wireHash: artifact.sha256,
      checker: "basedpyright",
      checkerVersion: "1.40.2",
      checkerHash: null,
      pythonVersion: "3.11",
      pythonInterpreterVersion: null,
      definitionsHash: null,
      contextHash: hash(JSON.stringify({ kind: "raw" })),
      configHash: null,
      typingHash: null,
      analysisHash: null,
      cache: "disabled",
    },
  };
};

const requireAdmission = (
  artifact: PreparedPythonArtifact,
  report: PythonCheckReport
): void => {
  const provenance = report.provenance;
  if (report.status === "tool_error")
    reject("PYTHON_CHECK_TOOL_ERROR", "Python checker failed closed", report);
  if (
    report.status !== "passed" ||
    report.diagnostics.some(
      (diagnostic) => diagnostic.severity !== "information"
    ) ||
    report.reasons.length > 0 ||
    provenance.artifactHash !== artifact.artifactHash ||
    provenance.wireHash !== artifact.sha256 ||
    provenance.checker !== "basedpyright" ||
    provenance.checkerVersion !== "1.40.2" ||
    !provenance.checkerHash ||
    !provenance.definitionsHash ||
    !provenance.pythonInterpreterVersion ||
    !provenance.contextHash ||
    !provenance.configHash ||
    !provenance.typingHash ||
    !provenance.analysisHash ||
    provenance.cache !== "disabled"
  )
    reject(
      "PYTHON_CHECK_REJECTED",
      `Python admission rejected: ${report.status}`,
      report
    );
};

export const createPythonAdmission = (options: PythonAdmissionOptions) => {
  const typingRoot = resolve(options.typingRoot);
  const definitionsRoot = resolve(
    options.definitionsRoot ?? options.typingRoot
  );
  const checkerPackageRoot = options.checkerPackageRoot
    ? resolve(options.checkerPackageRoot)
    : undefined;
  const resources = (): string => {
    const packageRoot =
      checkerPackageRoot ??
      resolve(dirname(require.resolve("basedpyright/package.json")));
    return fingerprint([
      ...new Set([typingRoot, definitionsRoot, packageRoot]),
    ]);
  };
  const checker = createPythonChecker({
    typingRoot,
    definitionsRoot,
    ...(checkerPackageRoot ? { checkerPackageRoot } : {}),
    ...(options.pythonExecutable
      ? { pythonExecutable: options.pythonExecutable }
      : {}),
    ...(options.pythonVersion ? { pythonVersion: options.pythonVersion } : {}),
    ...(options.pythonPlatform
      ? { pythonPlatform: options.pythonPlatform }
      : {}),
    checkerResources: resources,
  });
  const owned = new WeakSet<object>();

  return {
    prepare: (source: string): PreparedPythonSource => {
      if (typeof source !== "string" || !source.trim())
        reject("INVALID_PYTHON_ARTIFACT", "Python source must be nonempty");
      const sourceBytes = Buffer.from(source, "utf8");
      if (sourceBytes.length > maximumSourceBytes)
        reject(
          "INVALID_PYTHON_ARTIFACT",
          "Python source exceeds the 8 MiB admission limit"
        );
      try {
        const artifact = prepareWireArtifact(
          dirname(typingRoot),
          source,
          options.pythonExecutable ?? "python3"
        );
        verifyPythonArtifact(artifact);
        if (
          artifact.script !== source ||
          !Buffer.from(artifact.bytes).equals(sourceBytes) ||
          artifact.sha256 !== hash(sourceBytes)
        )
          reject(
            "INVALID_PYTHON_ARTIFACT",
            "Python source preparation changed the final bytes"
          );
        const prepared = freeze({
          source,
          bytes: artifact.bytes,
          sha256: artifact.sha256,
          artifactHash: artifact.artifactHash,
          artifact,
        });
        owned.add(prepared);
        return prepared;
      } catch (error) {
        if (error && typeof error === "object" && "code" in error) throw error;
        return reject(
          "INVALID_PYTHON_ARTIFACT",
          `Python source preparation failed: ${String(error)}`
        );
      }
    },

    check: async (
      prepared: PreparedPythonSource,
      checkOptions: { readonly signal?: AbortSignal } = {}
    ): Promise<PythonAdmissionCertificate> => {
      if (!prepared || !owned.has(prepared))
        reject(
          "INVALID_PYTHON_ARTIFACT",
          "Python source was not prepared by this admission instance"
        );
      try {
        verifyPythonArtifact(prepared.artifact);
        if (
          prepared.artifact.script !== prepared.source ||
          prepared.sha256 !== hash(Buffer.from(prepared.source, "utf8")) ||
          prepared.sha256 !== prepared.artifact.sha256 ||
          prepared.artifactHash !== prepared.artifact.artifactHash ||
          !Buffer.from(prepared.bytes).equals(
            Buffer.from(prepared.source, "utf8")
          )
        )
          reject(
            "PYTHON_ADMISSION_CHANGED",
            "Prepared Python source changed before checking"
          );
      } catch (error) {
        if (error && typeof error === "object" && "code" in error) throw error;
        reject(
          "PYTHON_ADMISSION_CHANGED",
          `Prepared Python source is invalid: ${String(error)}`
        );
      }

      let resourceHash: string;
      try {
        resourceHash = resources();
      } catch (error) {
        const report = toolErrorReport(prepared.artifact, error);
        return reject(
          "PYTHON_CHECK_TOOL_ERROR",
          "Python checker resources are unavailable",
          report
        );
      }

      let report: PythonCheckReport;
      try {
        report = freeze(
          structuredClone(
            await checker.check(
              { artifact: prepared.artifact, context: { kind: "raw" } },
              checkOptions
            )
          )
        );
      } catch (error) {
        const failed = toolErrorReport(prepared.artifact, error);
        return reject(
          "PYTHON_CHECK_TOOL_ERROR",
          "Python checker failed closed",
          failed
        );
      }

      let currentResources: string;
      try {
        currentResources = resources();
      } catch (error) {
        return reject(
          "PYTHON_ADMISSION_CHANGED",
          `Python checker resources became unavailable: ${String(error)}`,
          report
        );
      }
      if (currentResources !== resourceHash)
        reject(
          "PYTHON_ADMISSION_CHANGED",
          "Python checker resources changed during analysis",
          report
        );

      verifyPythonArtifact(prepared.artifact);
      requireAdmission(prepared.artifact, report);

      return Object.freeze({
        artifact: prepared.artifact,
        report,
        sourceHash: prepared.sha256,
        fence: (finalSource: string): void => {
          if (
            typeof finalSource !== "string" ||
            !Buffer.from(finalSource, "utf8").equals(
              Buffer.from(prepared.bytes)
            )
          )
            reject(
              "PYTHON_ADMISSION_CHANGED",
              "Final Python source differs from admitted bytes",
              report
            );
          verifyPythonArtifact(prepared.artifact);
          let finalResources: string;
          try {
            finalResources = resources();
          } catch (error) {
            return reject(
              "PYTHON_ADMISSION_CHANGED",
              `Python checker resources are unavailable at dispatch: ${String(error)}`,
              report
            );
          }
          if (finalResources !== resourceHash)
            reject(
              "PYTHON_ADMISSION_CHANGED",
              "Python checker resources changed before dispatch",
              report
            );
        },
      });
    },
  };
};
