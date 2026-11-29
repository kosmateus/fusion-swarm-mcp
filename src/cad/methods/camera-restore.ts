import type { CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
} from "./shared/document";

const restoreSource = "src/cad/methods/camera-restore.py";

const definitions = [
  {
    symbol: "camera_restore",
    sourceId: "restore.handler",
    dependencies: [
      { symbol: "cast" },
      { symbol: "_restore_fields" },
      { symbol: "_restore_camera_validate" },
      { symbol: "_restore_camera_viewport" },
      { symbol: "_restore_camera_state" },
      { symbol: "_restore_camera_apply" },
    ],
  },
  {
    symbol: "_restore_camera_apply",
    sourceId: "restore.apply",
    dependencies: [
      { symbol: "cast" },
      { symbol: "_restore_camera_prepare" },
      { symbol: "_restore_camera_validate" },
      { symbol: "adsk" },
    ],
  },
  {
    symbol: "_restore_camera_prepare",
    sourceId: "restore.prepare",
    dependencies: [
      { symbol: "cast" },
      { symbol: "_restore_require_result" },
      { symbol: "adsk" },
    ],
  },
  {
    symbol: "_restore_camera_validate",
    sourceId: "restore.validate",
    dependencies: [
      { symbol: "cast" },
      { symbol: "_restore_snapshot" },
      { symbol: "_restore_camera_identity" },
      { symbol: "_restore_direction" },
      { symbol: "adsk" },
    ],
  },
  {
    symbol: "_restore_camera_state",
    sourceId: "restore.state",
    dependencies: [
      { symbol: "_restore_camera_identity" },
      { symbol: "_restore_vector" },
      { symbol: "_restore_math" },
      { symbol: "adsk" },
    ],
  },
  {
    symbol: "_restore_camera_viewport",
    sourceId: "restore.viewport",
    dependencies: [],
  },
  {
    symbol: "_restore_camera_identity",
    sourceId: "restore.identity",
    dependencies: [],
  },
  {
    symbol: "_restore_snapshot",
    sourceId: "restore.snapshot",
    dependencies: [
      { symbol: "cast" },
      { symbol: "_restore_fields" },
      { symbol: "_restore_vector" },
      { symbol: "_restore_math" },
    ],
  },
  {
    symbol: "_restore_direction",
    sourceId: "restore.direction",
    dependencies: [{ symbol: "_restore_math" }],
  },
  {
    symbol: "_restore_vector",
    sourceId: "restore.vector",
    dependencies: [{ symbol: "cast" }, { symbol: "_restore_math" }],
  },
  {
    symbol: "_restore_fields",
    sourceId: "restore.fields",
    dependencies: [{ symbol: "cast" }],
  },
  {
    symbol: "_restore_require_result",
    sourceId: "restore.require-result",
    dependencies: [],
  },
  { symbol: "cast", sourceId: "restore.cast", dependencies: [] },
  { symbol: "_restore_math", sourceId: "restore.math", dependencies: [] },
  { symbol: "adsk", sourceId: "restore.adsk", dependencies: [] },
  ...cadDocumentPinDefinitions,
] as const;

const sources = [
  {
    id: "restore.handler",
    filename: restoreSource,
    symbol: "camera_restore",
  },
  {
    id: "restore.apply",
    filename: restoreSource,
    symbol: "_restore_camera_apply",
  },
  {
    id: "restore.prepare",
    filename: restoreSource,
    symbol: "_restore_camera_prepare",
  },
  {
    id: "restore.validate",
    filename: restoreSource,
    symbol: "_restore_camera_validate",
  },
  {
    id: "restore.state",
    filename: restoreSource,
    symbol: "_restore_camera_state",
  },
  {
    id: "restore.viewport",
    filename: restoreSource,
    symbol: "_restore_camera_viewport",
  },
  {
    id: "restore.identity",
    filename: restoreSource,
    symbol: "_restore_camera_identity",
  },
  {
    id: "restore.snapshot",
    filename: restoreSource,
    symbol: "_restore_snapshot",
  },
  {
    id: "restore.direction",
    filename: restoreSource,
    symbol: "_restore_direction",
  },
  {
    id: "restore.vector",
    filename: restoreSource,
    symbol: "_restore_vector",
  },
  {
    id: "restore.fields",
    filename: restoreSource,
    symbol: "_restore_fields",
  },
  {
    id: "restore.require-result",
    filename: restoreSource,
    symbol: "_restore_require_result",
  },
  {
    id: "restore.cast",
    filename: restoreSource,
    symbol: "cast",
    importName: "typing.cast",
  },
  {
    id: "restore.math",
    filename: restoreSource,
    symbol: "_restore_math",
    importName: "math",
  },
  {
    id: "restore.adsk",
    filename: restoreSource,
    symbol: "adsk",
    importName: "adsk.core",
  },
  ...cadDocumentPinSources,
] as const;

export const cadMethod: CadMethodModule = {
  operation: "camera.restore",
  roots: (input) => [
    "camera_restore",
    ...cadDocumentPinPlan(input.document, {
      narrowNameCID: true,
      knownPinDictionary: true,
    }).roots,
  ],
  conditions: (input) =>
    cadDocumentPinPlan(input.document, {
      narrowNameCID: true,
      knownPinDictionary: true,
    }).conditions,
  definitions,
  sources,
  typingSources: cadDocumentPinTypingSources,
  buildWrapper: ({ data, document }) => {
    const input = JSON.stringify(data);
    const pinLiteral = JSON.stringify({
      name: document.name,
      creationId: document.creationId,
      ...(document.fileId === undefined || document.fileId === null
        ? {}
        : { fileId: document.fileId }),
      ...(document.version === undefined || document.version === null
        ? {}
        : { version: document.version }),
    });
    const pinPlan = cadDocumentPinPlan(document, {
      narrowNameCID: true,
      knownPinDictionary: true,
    });
    const pinDocumentType =
      document.version !== undefined && document.version !== null
        ? "_CadPinVersionDocument"
        : document.fileId !== undefined && document.fileId !== null
          ? "_CadPinFileIdDocument"
          : "_CadPinDocument";
    const pinApp = pinPlan.conditions.documentPinNarrowNameCID
      ? "app"
      : "pin_app";
    const pinExpression = pinPlan.conditions.documentPinNarrowNameCID
      ? pinLiteral
      : "pin";
    return [
      "import json",
      `data = cast("dict[str, object]", json.loads(${JSON.stringify(input)}))`,
      "app = adsk.core.Application.get()",
      ...(pinPlan.conditions.documentPinNarrowNameCID
        ? []
        : [`pin_app = cast("_CadPinApplication[${pinDocumentType}]", app)`]),
      ...(pinPlan.conditions.documentPinNarrowNameCID
        ? []
        : [`pin: dict[str, object] = ${pinLiteral}`]),
      ...pinPlan.selectionLines({ app: pinApp, pin: pinExpression }),
      'print(json.dumps(camera_restore(app, cast("adsk.core.Document", doc), data), allow_nan=False))',
      "",
    ].join("\n");
  },
};
