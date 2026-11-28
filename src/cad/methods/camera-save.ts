import type { CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";

const cameraSource = "src/cad/methods/camera-save.py";

export const cadMethod: CadMethodModule = {
  operation: "camera.save",
  roots: ["camera_save", "_cad_document_target", "_cad_document_design"],
  conditions: {},
  definitions: [
    {
      symbol: "camera_save",
      sourceId: "camera.handler",
      dependencies: [
        { symbol: "_camera_active_viewport" },
        { symbol: "_camera_snapshot" },
      ],
    },
    {
      symbol: "_camera_active_viewport",
      sourceId: "camera.viewport",
      dependencies: [],
    },
    {
      symbol: "_camera_snapshot",
      sourceId: "camera.snapshot",
      dependencies: [
        { symbol: "_camera_document_identity" },
        { symbol: "_camera_xyz" },
        { symbol: "_camera_math" },
        { symbol: "adsk" },
      ],
    },
    {
      symbol: "_camera_document_identity",
      sourceId: "camera.identity",
      dependencies: [],
    },
    {
      symbol: "_camera_xyz",
      sourceId: "camera.xyz",
      dependencies: [{ symbol: "_camera_math" }],
    },
    { symbol: "_camera_math", sourceId: "camera.math", dependencies: [] },
    { symbol: "adsk", sourceId: "camera.adsk", dependencies: [] },
    ...cadDocumentDefinitions,
  ],
  sources: [
    {
      id: "camera.handler",
      filename: cameraSource,
      symbol: "camera_save",
    },
    {
      id: "camera.viewport",
      filename: cameraSource,
      symbol: "_camera_active_viewport",
    },
    {
      id: "camera.snapshot",
      filename: cameraSource,
      symbol: "_camera_snapshot",
    },
    {
      id: "camera.identity",
      filename: cameraSource,
      symbol: "_camera_document_identity",
    },
    {
      id: "camera.xyz",
      filename: cameraSource,
      symbol: "_camera_xyz",
    },
    {
      id: "camera.math",
      filename: cameraSource,
      symbol: "_camera_math",
      importName: "math",
    },
    {
      id: "camera.adsk",
      filename: cameraSource,
      symbol: "adsk",
      importName: "adsk.core",
    },
    ...cadDocumentSources,
  ],
  typingSources: cadDocumentTypingSources,
  buildWrapper: ({ data, document }) => {
    const input = JSON.stringify({ data, document });
    return [
      "from typing import cast",
      "import json",
      `request = cast("dict[str, object]", json.loads(${JSON.stringify(input)}))`,
      "app = adsk.core.Application.get()",
      'doc = _cad_document_target(cast("_CadApplication", app), request["document"])',
      "_cad_document_design(doc)",
      'print(json.dumps(camera_save(app, cast("adsk.core.Document", doc)), allow_nan=False))',
      "",
    ].join("\n");
  },
};
