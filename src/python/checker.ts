import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  rm,
  readdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, basename } from "node:path";
import type {
  PythonChecker,
  PythonCheckContext,
  PythonCheckDiagnostic,
  PythonCheckReport,
  PythonCheckRequest,
} from "./types.js";
import type { PreparedPythonArtifact } from "./types.js";
import { verifyPythonArtifact } from "./artifact.js";
import {
  checkerHash,
  checkerObject,
  stageCheckerDefinitions,
} from "./checker-definitions.js";
import { runCheckerProcess } from "./checker-process.js";
import type { CheckerProcessLimits } from "./checker-process.js";

export interface PythonCheckerOptions {
  /** runtime/python/typing, from the installed runtime path resolver. */
  readonly typingRoot: string;
  readonly definitionsRoot?: string;
  /** Runtime package root; default resolution uses this package's dependency. */
  readonly checkerPackageRoot?: string;
  readonly pythonExecutable?: string;
  readonly pythonVersion?: "3.10" | "3.11" | "3.12";
  /** Target SDK host, independent of the offline checker process host. */
  readonly pythonPlatform?: "Windows" | "Linux" | "Darwin";
  readonly temporaryRoot?: string;
  readonly limits?: Partial<CheckerProcessLimits>;
  /** Production admission supplies a content-tree fingerprint that it fences
   * before and after this check; standalone checker use hashes the engine here. */
  readonly checkerResources?: () => string;
  /** Explicit process seam for deterministic failure tests, not user configuration. */
  readonly engineEntrypoint?: string;
}
interface Unit {
  id: string;
  filename: string;
  source: string;
  analysisSourceHash: string;
  originalSourceHash?: string;
  sha256?: string;
  context: PythonCheckContext;
  gaps: number[];
  directives: number[];
  executionModeGaps: number[];
  executionModeErrors: {
    line: number;
    column: number;
    mode: string;
    message: string;
  }[];
  analysisColumnAdjustments?: {
    line: number;
    afterColumn: number;
    delta: number;
  }[];
  sanitizedLiterals?: {
    filename: string;
    unitId: string;
    sourceHash: string;
  }[];
  decodedSource?: {
    filename: string;
    sha256: string;
    entrypoint: "run-empty-string" | null;
  };
}
const defaults: CheckerProcessLimits = {
  timeoutMs: 30_000,
  outputBytes: 2 * 1024 * 1024,
  memoryBytes: 768 * 1024 * 1024,
};
const incompleteRules =
  /Unknown|MissingImports|MissingModuleSource|MissingTypeStubs|MissingParameterType|reportAny|reportExplicitAny|reportUntyped/;

const stableJson = (value: unknown): string => {
  if (value === null || typeof value !== "object") {
    const encoded = JSON.stringify(value);
    if (encoded === undefined)
      throw new Error("Value is not JSON serializable");
    return encoded;
  }
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
    .join(",")}}`;
};

const verifiedArtifactSourceMap = (
  artifact: PreparedPythonArtifact
): Set<string> => {
  const entries = new Map(
    artifact.sourceMap.map((entry) => [entry.unitId, entry])
  );
  if (entries.size !== artifact.sourceMap.length)
    throw new Error("Prepared Python source map contains duplicate units");
  const mapped = artifact.units.filter((unit) => entries.has(unit.id));
  if (
    mapped.length !== entries.size ||
    JSON.stringify(mapped.map((unit) => unit.id)) !==
      JSON.stringify(artifact.sourceMap.map((entry) => entry.unitId))
  )
    throw new Error(
      "Prepared Python source map has an unknown or reordered unit"
    );
  let generatedStartLine = 1;
  const sourceParts: string[] = [];
  for (const unit of mapped) {
    const entry = entries.get(unit.id)!;
    const lineCount = unit.source.split("\n").length;
    if (
      entry.generatedStartLine !== generatedStartLine ||
      entry.generatedEndLine !== generatedStartLine + lineCount - 1 ||
      entry.sourceStartLine !== 1
    )
      throw new Error(
        "Prepared Python source map does not match its source bytes"
      );
    sourceParts.push(unit.source);
    generatedStartLine += lineCount + 1;
  }
  if (!mapped.length || sourceParts.join("\n\n") !== artifact.script)
    throw new Error(
      "Prepared Python source map does not cover the final script"
    );
  const mappedIds = new Set(mapped.map((unit) => unit.id));
  if (
    artifact.units.some(
      (unit) => unit.role === "runtime" && !mappedIds.has(unit.id)
    )
  )
    throw new Error(
      "Runtime source unit is absent from the prepared source map"
    );
  return mappedIds;
};

const throwIfAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted)
    throw Object.assign(new Error("Python checker process was cancelled"), {
      code: "ABORT_ERR",
    });
};

const hashFiles = async (
  root: string,
  files: readonly string[],
  signal?: AbortSignal
): Promise<string[]> => {
  const hashes = new Array<string>(files.length);
  let next = 0;
  // Typeshed files are small; bounded whole-file reads avoid thousands of
  // short-lived stream handles while keeping parent-side memory bounded.
  const workers = Array.from(
    { length: Math.min(8, files.length) },
    async () => {
      while (next < files.length) {
        throwIfAborted(signal);
        const index = next++;
        hashes[index] = checkerHash(await readFile(join(root, files[index]!)));
      }
    }
  );
  await Promise.all(workers);
  return hashes;
};

export const createPythonChecker = (
  options: PythonCheckerOptions
): PythonChecker => {
  const checkOne = async (
    request: PythonCheckRequest,
    checkOptions: { readonly signal?: AbortSignal }
  ): Promise<PythonCheckReport> => {
    const { signal } = checkOptions;
    let { artifact } = request;
    const limits = { ...defaults, ...options.limits };
    const pythonVersion = options.pythonVersion ?? "3.11";
    const provenance: {
      -readonly [
        K in keyof PythonCheckReport["provenance"]
      ]: PythonCheckReport["provenance"][K];
    } = {
      artifactHash: /^[a-f0-9]{64}$/.test(artifact.artifactHash)
        ? artifact.artifactHash
        : "invalid",
      wireHash: /^[a-f0-9]{64}$/.test(artifact.sha256)
        ? artifact.sha256
        : "invalid",
      checker: "basedpyright",
      checkerVersion: "1.40.2",
      checkerHash: null,
      pythonVersion,
      pythonInterpreterVersion: null,
      definitionsHash: null,
      contextHash: checkerHash(
        JSON.stringify({
          context: request.context,
          metadata: artifact.context,
          request: artifact.request,
        })
      ),
      configHash: null,
      typingHash: null,
      analysisHash: null,
      cache: "disabled",
    };
    const diagnostics: PythonCheckDiagnostic[] = [];
    const reasons: string[] = [];
    let reportedBytes = 0;
    const accountReport = (value: unknown): void => {
      reportedBytes += Buffer.byteLength(JSON.stringify(value));
      if (reportedBytes > Math.max(64 * 1024, limits.outputBytes)) {
        throw new Error("Mapped checker report exceeds output limit");
      }
    };
    const addReason = (reason: string): void => {
      accountReport(reason);
      reasons.push(reason);
    };
    const addDiagnostic = (diagnostic: PythonCheckDiagnostic): void => {
      accountReport(diagnostic);
      diagnostics.push(diagnostic);
    };
    const report = (status: PythonCheckReport["status"]): PythonCheckReport =>
      reportedBytes > Math.max(64 * 1024, limits.outputBytes)
        ? {
            status: "tool_error",
            diagnostics: [],
            reasons: ["Checker report exceeds output limit"],
            provenance,
          }
        : { status, diagnostics, reasons, provenance };
    let directory: string | undefined;
    let temporaryDirectory: string | undefined;
    try {
      throwIfAborted(signal);
      request = structuredClone(request);
      artifact = request.artifact;
      if (
        artifact.bytes.length > 8 * 1024 * 1024 ||
        artifact.units.length > 256 ||
        artifact.units.reduce(
          (total, unit) => total + Buffer.byteLength(unit.source),
          0
        ) >
          16 * 1024 * 1024
      )
        throw new Error("Source inventory limit exceeded");
      verifyPythonArtifact(artifact);
      const mappedIds = verifiedArtifactSourceMap(artifact);
      if (
        Object.values(limits).some(
          (value) => !Number.isSafeInteger(value) || value <= 0
        )
      )
        throw new Error("Invalid checker process limits");
      temporaryDirectory = await mkdtemp(
        join(options.temporaryRoot ?? tmpdir(), "python-check-")
      );
      directory = join(temporaryDirectory, "analysis");
      const inventoryDirectory = join(temporaryDirectory, "inventory");
      await Promise.all([mkdir(directory), mkdir(inventoryDirectory)]);
      const stubs = join(directory, "stubs");
      await mkdir(stubs);
      if (options.definitionsRoot) {
        try {
          throwIfAborted(signal);
          provenance.definitionsHash = await stageCheckerDefinitions(
            options.definitionsRoot,
            stubs
          );
          throwIfAborted(signal);
        } catch (error) {
          addReason("Definitions unavailable: " + String(error));
        }
      } else {
        addReason("SDK definitions producer is not configured");
      }
      const helper = await readFile(
        join(options.typingRoot, "checker-inventory.py")
      );
      const sourceCodec = await readFile(
        join(options.typingRoot, "source_codec.py")
      );
      provenance.typingHash = checkerHash(Buffer.concat([helper, sourceCodec]));
      const helperPath = join(inventoryDirectory, "project.py");
      await writeFile(helperPath, helper);
      await writeFile(join(inventoryDirectory, "source_codec.py"), sourceCodec);
      const seeds = [
        {
          id: "wire",
          filename: "<python-artifact>",
          source: artifact.script,
          sha256: artifact.sha256,
          context: request.context,
        },
        ...artifact.units
          .filter((unit) => !mappedIds.has(unit.id))
          .map((unit) => ({
            ...unit,
            context: { kind: "raw" as const },
          })),
      ];
      const inventory = await runCheckerProcess(
        options.pythonExecutable ?? "python3",
        ["-I", "-S", helperPath],
        inventoryDirectory,
        limits,
        JSON.stringify({
          units: seeds,
        }),
        signal
      );
      if (inventory.problem || inventory.code !== 0)
        throw new Error(
          "AST inventory failed: " + (inventory.problem ?? inventory.stderr)
        );
      const prepared = checkerObject(JSON.parse(inventory.stdout) as unknown);
      if (typeof prepared["pythonVersion"] !== "string")
        throw new Error("Missing Python interpreter identity");
      provenance.pythonInterpreterVersion = prepared["pythonVersion"];
      const units = prepared["units"] as Unit[];
      if (!Array.isArray(units) || units.length > 256)
        throw new Error("Invalid AST inventory");
      for (const unit of units) {
        const modeGaps = unit.executionModeGaps;
        const modeErrors = unit.executionModeErrors;
        if (
          !Array.isArray(modeGaps) ||
          !modeGaps.every((line) => Number.isSafeInteger(line) && line > 0) ||
          !Array.isArray(modeErrors) ||
          !modeErrors.every(
            (error) =>
              error !== null &&
              Number.isSafeInteger(error.line) &&
              error.line > 0 &&
              Number.isSafeInteger(error.column) &&
              error.column > 0 &&
              ["exec", "eval", "single"].includes(error.mode) &&
              typeof error.message === "string"
          )
        )
          throw new Error("Invalid Python execution-mode diagnostics");
      }
      const seedsById = new Map(seeds.map((seed) => [seed.id, seed]));
      for (const unit of units) {
        const literals = unit.sanitizedLiterals ?? [];
        const adjustments = unit.analysisColumnAdjustments ?? [];
        if (
          !Array.isArray(literals) ||
          !Array.isArray(adjustments) ||
          literals.length !== adjustments.length
        )
          throw new Error("Invalid sanitized-source map");
        for (let index = 0; index < literals.length; index++) {
          const literal = literals[index]!;
          const adjustment = adjustments[index]!;
          const seed = seedsById.get(literal.unitId);
          if (
            unit.id !== "wire" ||
            !seed ||
            seed.id === "wire" ||
            seed.filename !== literal.filename ||
            checkerHash(seed.source) !== literal.sourceHash ||
            !Number.isSafeInteger(adjustment.line) ||
            adjustment.line < 1 ||
            !Number.isSafeInteger(adjustment.afterColumn) ||
            adjustment.afterColumn < 1 ||
            !Number.isSafeInteger(adjustment.delta) ||
            adjustment.delta <= 0
          )
            throw new Error(
              "Sanitized wrapper literal is not bound to a complete checked source unit"
            );
        }
      }
      const decodedTargets = new Map<number, "run-empty-string" | null>();
      for (const [index, unit] of units.entries()) {
        if (unit.decodedSource === undefined) continue;
        const decoded = unit.decodedSource;
        if (
          decoded.entrypoint !== null &&
          decoded.entrypoint !== "run-empty-string"
        )
          throw new Error("Invalid native source entrypoint metadata");
        const targets = units
          .map((target, targetIndex) => ({ target, targetIndex }))
          .filter(
            ({ target }) =>
              target.filename === decoded.filename &&
              target.sha256 === decoded.sha256 &&
              target.originalSourceHash === decoded.sha256
          );
        if (
          decoded.filename !== "<fmcad-native-source>" ||
          targets.length !== 1 ||
          targets[0]!.targetIndex === index ||
          decodedTargets.has(targets[0]!.targetIndex)
        )
          throw new Error(
            "Decoded source is not bound to one exact checked source namespace"
          );
        decodedTargets.set(targets[0]!.targetIndex, decoded.entrypoint);
      }
      let analysisBytes = 0;
      for (const [index, unit] of units.entries()) {
        throwIfAborted(signal);
        const source = await readFile(
          join(inventoryDirectory, `source-${index}.txt`)
        );
        analysisBytes += source.length;
        if (
          analysisBytes > 16 * 1024 * 1024 ||
          checkerHash(source) !== unit.analysisSourceHash
        )
          throw new Error("Analyzed source inventory content/size mismatch");
        unit.source = source.toString("utf8");
        if (decodedTargets.get(index) === "run-empty-string")
          unit.source += '\nrun("")\n';
      }
      if (
        seeds.some(
          (seed) =>
            !units.some(
              (unit) =>
                unit.id === seed.id &&
                unit.filename === seed.filename &&
                unit.sha256 === seed.sha256 &&
                JSON.stringify(unit.context) === JSON.stringify(seed.context)
            )
        )
      )
        throw new Error(
          "AST inventory omitted or changed a required source namespace"
        );
      const locations = new Map<string, { unit: Unit }>();
      const locate = (
        unit: Unit,
        line: number,
        column: number
      ): Pick<
        PythonCheckDiagnostic,
        "filename" | "unitId" | "line" | "column"
      > => {
        if (unit.filename === "<python-artifact>") {
          const entry = artifact.sourceMap.find(
            (item) =>
              line >= item.generatedStartLine && line <= item.generatedEndLine
          );
          const source = artifact.units.find(
            (item) => item.id === entry?.unitId
          );
          if (entry && source)
            return {
              filename: source.filename,
              unitId: source.id,
              line: line - entry.generatedStartLine + entry.sourceStartLine,
              column,
            };
        }
        const declared = artifact.units.find(
          (item) => item.filename === unit.filename
        );
        return {
          filename: unit.filename,
          unitId: declared?.id ?? unit.id,
          line,
          column,
        };
      };
      for (const [index, unit] of units.entries()) {
        if (unit.gaps.length)
          addReason(
            `${unit.filename}: unresolved dynamic exec/compile/eval at ${unit.gaps.join(",")}`
          );
        if (unit.executionModeGaps.length)
          addReason(
            `${unit.filename}: unresolved Python compilation mode at ${unit.executionModeGaps.join(",")}`
          );
        for (const error of unit.executionModeErrors) {
          addDiagnostic({
            severity: "error",
            message: `Invalid Python ${error.mode} compilation source: ${error.message}`,
            rule: "syntax",
            ...locate(unit, error.line, error.column),
          });
        }
        if (unit.directives.length)
          addReason(
            `${unit.filename}: checker suppression directives were neutralized at ${unit.directives.join(",")}`
          );
        const lines = unit.source.split("\n");
        const name = decodedTargets.has(index)
          ? `unit_${index}.py`
          : `unit-${index}.py`;
        await writeFile(join(directory, name), lines.join("\n"));
        locations.set(name, { unit });
      }
      const config = {
        include: [...locations.keys()],
        exclude: ["stubs"],
        stubPath: "stubs",
        extraPaths: [],
        pythonVersion,
        pythonPlatform: options.pythonPlatform ?? "Linux",
        typeCheckingMode: "strict",
        useLibraryCodeForTypes: false,
        reportMissingImports: "error",
        reportMissingModuleSource: "error",
        reportMissingTypeStubs: "error",
        reportAny: "error",
        reportExplicitAny: "error",
        enableTypeIgnoreComments: false,
        reportUnusedImport: "none",
        reportUnusedVariable: "none",
        reportUnusedFunction: "none",
      };
      const configText = JSON.stringify(config);
      provenance.configHash = checkerHash(configText);
      await writeFile(join(directory, "pyrightconfig.json"), configText);
      const packageRoot = resolve(
        options.checkerPackageRoot ??
          resolve(require.resolve("basedpyright/package.json"), "..")
      );
      const engine = options.engineEntrypoint ?? join(packageRoot, "index.js");
      const version = checkerObject(
        JSON.parse(
          (await readFile(join(packageRoot, "package.json"))).toString()
        ) as unknown
      )["version"];
      if (version !== provenance.checkerVersion)
        throw new Error("Unexpected checker dependency version");
      if (options.checkerResources) {
        throwIfAborted(signal);
        provenance.checkerHash = options.checkerResources();
        if (!/^[a-f0-9]{64}$/.test(provenance.checkerHash))
          throw new Error("Invalid checker resource fingerprint");
        throwIfAborted(signal);
      } else {
        const checkerFiles: string[] = [];
        const inventoryTypeshed = async (dir: string): Promise<void> => {
          throwIfAborted(signal);
          for (const entry of await readdir(join(packageRoot, dir), {
            withFileTypes: true,
          })) {
            throwIfAborted(signal);
            const name = join(dir, entry.name);
            if (entry.isDirectory()) await inventoryTypeshed(name);
            else if (entry.isFile()) checkerFiles.push(name);
            else throw new Error("Invalid checker dependency file");
          }
        };
        await inventoryTypeshed("dist/typeshed-fallback");
        throwIfAborted(signal);
        checkerFiles.push("package.json", "index.js", "dist/pyright.js");
        const orderedCheckerFiles = checkerFiles.sort();
        const checkerFileHashes = await hashFiles(
          packageRoot,
          orderedCheckerFiles,
          signal
        );
        throwIfAborted(signal);
        const engineParts = [checkerHash(await readFile(engine))];
        for (let index = 0; index < orderedCheckerFiles.length; index++)
          engineParts.push(
            orderedCheckerFiles[index]!,
            checkerFileHashes[index]!
          );
        provenance.checkerHash = checkerHash(JSON.stringify(engineParts));
      }
      // Bind actual engine bytes in the final identity too.
      provenance.analysisHash = checkerHash(
        stableJson({
          policy: "python-sdk-checker-v1",
          provenance,
          limits,
          units,
        })
      );
      const result = await runCheckerProcess(
        process.execPath,
        [
          "--max-old-space-size=512",
          engine,
          "--outputjson",
          "--pythonpath",
          join(directory, "no-host-python"),
          "--project",
          join(directory, "pyrightconfig.json"),
        ],
        directory,
        limits,
        "",
        signal
      );
      if (result.problem) throw new Error("Checker process: " + result.problem);
      if (result.code !== 0 && result.code !== 1)
        throw new Error("Checker exit: " + result.code + " " + result.stderr);
      if (result.stderr.trim())
        throw new Error("Unexpected checker stderr: " + result.stderr);
      const output = checkerObject(JSON.parse(result.stdout) as unknown);
      if (
        output["version"] !== provenance.checkerVersion ||
        !Array.isArray(output["generalDiagnostics"])
      )
        throw new Error("Invalid checker version/output");
      const summary = checkerObject(output["summary"]);
      const rawDiagnostics = output["generalDiagnostics"];
      if (rawDiagnostics.length > 2000)
        throw new Error("Diagnostic limit exceeded");
      if (summary["filesAnalyzed"] !== units.length)
        throw new Error("Checker did not analyze every declared unit");
      const severityCounts = { error: 0, warning: 0, information: 0 };
      for (const raw of rawDiagnostics) {
        const item = checkerObject(raw);
        const range = checkerObject(item["range"]);
        const start = checkerObject(range["start"]);
        const file = item["file"];
        const severity = item["severity"];
        const message = item["message"];
        const rule = item["rule"] ?? "syntax";
        const line = start["line"],
          character = start["character"];
        if (
          typeof file !== "string" ||
          typeof message !== "string" ||
          typeof rule !== "string" ||
          !["error", "warning", "information"].includes(String(severity)) ||
          typeof line !== "number" ||
          !Number.isSafeInteger(line) ||
          line < 0 ||
          typeof character !== "number" ||
          !Number.isSafeInteger(character) ||
          character < 0
        )
          throw new Error("Malformed checker diagnostic");
        if (severity === "error") severityCounts.error++;
        else if (severity === "warning") severityCounts.warning++;
        else severityCounts.information++;
        const location = locations.get(basename(file));
        if (!location || resolve(file) !== join(directory, basename(file))) {
          addReason(
            "Diagnostic in typing dependency: " + file + ": " + message
          );
          continue;
        }
        const originalLine = line + 1;
        const diagnosticLocation = locate(
          location.unit,
          originalLine,
          (location.unit.analysisColumnAdjustments ?? []).reduce(
            (column, adjustment) =>
              originalLine === adjustment.line &&
              character + 1 >= adjustment.afterColumn
                ? column + adjustment.delta
                : column,
            character + 1
          )
        );
        addDiagnostic({
          severity: severity as PythonCheckDiagnostic["severity"],
          message,
          rule,
          ...diagnosticLocation,
        });
        if (incompleteRules.test(rule))
          addReason(`${diagnosticLocation.filename}: ${rule}`);
      }
      if (
        summary["errorCount"] !== severityCounts.error ||
        summary["warningCount"] !== severityCounts.warning ||
        summary["informationCount"] !== severityCounts.information ||
        (result.code === 1) !== severityCounts.error > 0
      )
        throw new Error(
          "Inconsistent checker severity totals/diagnostics/exit"
        );
      if (
        diagnostics.some(
          (item) =>
            item.severity === "error" && !incompleteRules.test(item.rule)
        )
      )
        return report("failed");
      return report(
        reasons.length ||
          diagnostics.some((item) => item.severity !== "information")
          ? "incomplete"
          : "passed"
      );
    } catch (error) {
      try {
        addReason(
          error instanceof Error
            ? `${String(error)}\n${error.stack ?? ""}`
            : String(error)
        );
      } catch {
        /* The bounded tool_error report below replaces the oversized report. */
      }
      return report("tool_error");
    } finally {
      if (temporaryDirectory)
        await rm(temporaryDirectory, {
          recursive: true,
          force: true,
          maxRetries: 3,
          retryDelay: 50,
        });
    }
  };
  return {
    check: async (
      request: PythonCheckRequest,
      checkOptions: { readonly signal?: AbortSignal } = {}
    ): Promise<PythonCheckReport> => {
      return checkOne(request, checkOptions);
    },
  };
};
