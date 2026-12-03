import type { DrawingArtifactsPort } from "../contracts/drawing-artifacts";
import { aggregateStatus, checkRows, collectSources } from "../drawing/checks";
import type { DrawingInput } from "../drawing/types";
import { envelope } from "../drawing/report";
import { buildModel, fail, OPERATION } from "./drawing-package/model";
import { buildScene } from "./drawing-package/scene";

const record = (value: unknown): Record<string, unknown> => {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    fail("CAD data must be an object");
  return value as Record<string, unknown>;
};

const validate = (data: Record<string, unknown>): void => {
  if (data["schemaVersion"] !== 1) fail(OPERATION + " schemaVersion must be 1");
  for (const key of ["documentIdentity", "sheet", "views", "out"])
    if (!Object.hasOwn(data, key)) fail(OPERATION + " requires " + key);
};

/** Builds one local GM35 drawing package using the composition's file adapter. */
export const executeDrawingPackage = (
  input: unknown,
  artifacts: DrawingArtifactsPort
) => {
  const data = record(input);
  validate(data);
  const out = artifacts.outputDirectory(data["out"]);

  if (data["representation"] === "native")
    return envelope(
      OPERATION,
      {
        documentIdentity: data["documentIdentity"],
        reason:
          "native drawing authoring is not available through the public SDK; no silent replacement.",
        workflow:
          "See docs/DRAWING.md native handoff: create the native drawing in Fusion UI, then compare it against this package report.",
      },
      "blocked",
      [],
      [],
      []
    );

  if (
    data["representation"] !== undefined &&
    data["representation"] !== "external"
  )
    fail("representation must be external or native");

  const model = buildModel(data as DrawingInput);
  const rows = checkRows(model);
  const sources = collectSources(model);
  const status = aggregateStatus(rows, sources);
  const warnings: string[] = [];
  for (const item of model.items)
    if (!model.balloons.some((balloon) => balloon.item === item.item))
      warnings.push("Item " + item.item + " has no balloon in any view");
  const scene = buildScene(model);
  const sceneJson = JSON.stringify(scene, null, 2);
  const scenePath = artifacts.joinPath(out, "scene.json");
  const reportPath = artifacts.joinPath(out, "report.json");

  return artifacts.publishDirectory(out, () => {
    artifacts.writeFileExclusive(scenePath, sceneJson);
    const report = envelope(
      OPERATION,
      {
        schemaVersion: 1,
        documentIdentity: model.documentIdentity,
        sheet: model.sheet,
        views: model.views,
        dimensions: model.dimensions,
        datums: model.datums,
        controls: model.controls,
        notes: model.notes,
        items: model.items,
        balloons: model.balloons,
        fits: model.fits,
        axisToleranceMm: model.axisToleranceMm,
        checks: rows,
        statusSummary: status,
        sourceMap: scene.semantics.sourceMap,
        scene: {
          path: scenePath,
          sha256: artifacts.digest(sceneJson),
        },
        artifacts: {
          status: "pending",
          instruction:
            'Run drawing export --file {"package":"<report.json>","formats":["svg","pdf","dxf"],"out":"<dir>"}',
        },
        nativeDrawing: {
          status: "blocked",
          reason:
            "SDK gate; external representation was requested or defaulted.",
          manualWorkflow: "docs/DRAWING.md",
        },
      },
      status,
      warnings,
      sources,
      [scenePath, reportPath]
    );
    artifacts.writeFileExclusive(reportPath, JSON.stringify(report, null, 2));
    return { ...report, reportPath };
  });
};
