import { decodeCoordinatorJsonValue } from "../contracts";
import type { JsonValue } from "../contracts";
import type { DrawingArtifactsPort } from "../contracts/drawing-artifacts";
import { aggregateStatus, checkRows, collectSources } from "../drawing/checks";
import { envelope } from "../drawing/report";
import { batchCatalog } from "./batch-validation/catalog";
import { record } from "./batch-validation/json";

const operation = "drawing.check";
const specification = batchCatalog[operation]!;

/** Rechecks a stored local drawing package and publishes its report. */
export const createDrawingCheckCoordinator =
  (artifacts: DrawingArtifactsPort) =>
  (input: unknown): JsonValue => {
    if (!record(input)) throw new Error("CAD data must be an object");
    if (input["schemaVersion"] !== 1)
      throw new Error(operation + " schemaVersion must be 1");
    const missing = specification.required!.filter(
      (key) => !Object.hasOwn(input, key)
    );
    if (missing.length)
      throw new Error("Missing CAD inputs: " + missing.join(", "));
    const unknown = Object.keys(input).filter(
      (key) => !specification.inputKeys!.includes(key)
    );
    if (unknown.length)
      throw new Error("Unknown CAD inputs: " + unknown.join(", "));

    const out = artifacts.outputDirectory(input["out"]);
    const { report, identity } = artifacts.readPackage(
      input["package"],
      "drawing.package"
    );
    const model = report.result;
    const rows = checkRows(model);
    const sources = collectSources(model);
    const status = aggregateStatus(rows, sources);
    const reportPath = artifacts.joinPath(out, "report.json");
    const result = envelope(
      operation,
      {
        schemaVersion: 1,
        documentIdentity: model.documentIdentity,
        package: identity,
        scene: { sha256: model.scene.sha256 },
        checks: rows,
        statusSummary: status,
        sourceMap: model.sourceMap,
      },
      status,
      [
        "Checks recompute from the stored canonical model; package and scene hashes are verified. A passing check never certifies 3D geometry or manufacturing.",
      ],
      [identity, ...sources],
      [reportPath]
    );
    const published = artifacts.publishDirectory(out, () => {
      artifacts.writeFileExclusive(reportPath, JSON.stringify(result, null, 2));
      return { ...result, reportPath };
    });
    return decodeCoordinatorJsonValue(published);
  };
