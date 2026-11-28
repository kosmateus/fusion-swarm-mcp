import type { CadMethodModule } from "../types";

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
      { symbol: "_restore_document_target" },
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
  {
    symbol: "_restore_document_target",
    sourceId: "restore.document-target",
    dependencies: [{ symbol: "cast" }, { symbol: "adsk" }],
  },
  { symbol: "_restore_math", sourceId: "restore.math", dependencies: [] },
  { symbol: "adsk", sourceId: "restore.adsk", dependencies: [] },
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
    id: "restore.document-target",
    filename: restoreSource,
    symbol: "_restore_document_target",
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
] as const;

export const cadMethod: CadMethodModule = {
  operation: "camera.restore",
  roots: ["camera_restore"],
  conditions: {},
  definitions,
  sources,
  buildWrapper: ({ data, document }) => {
    const input = JSON.stringify({ data, document });
    return [
      "import json",
      `request = cast("dict[str, object]", json.loads(${JSON.stringify(input)}))`,
      "app = adsk.core.Application.get()",
      'doc = _restore_document_target(app, request["document"])',
      'print(json.dumps(camera_restore(app, doc, cast("dict[str, object]", request["data"])), allow_nan=False))',
      "",
    ].join("\n");
  },
};
