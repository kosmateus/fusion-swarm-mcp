import type { CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import type { DocumentPin } from "../../contracts";

const cameraSource = "src/cad/methods/camera-save.py";
const cameraSavePinPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
const cameraSaveTypingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(
    ({ id }) =>
      id === "shared.document.type.design" ||
      id === "shared.document.type.callable" ||
      id === "shared.document.type._CadProducts"
  ),
];

export const cadMethod: CadMethodModule = {
  operation: "camera.save",
  roots: (input) => [
    "camera_save",
    "_cad_document_design",
    ...cameraSavePinPlan(input.document).roots,
  ],
  conditions: (input) => cameraSavePinPlan(input.document).conditions,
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
    ...cadDocumentPinDefinitions,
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
    ...cadDocumentPinSources,
  ],
  typingSources: cameraSaveTypingSources,
  buildWrapper: ({ document }) => {
    const pinLiteral = JSON.stringify(document);
    const pinPlan = cameraSavePinPlan(document);
    const pinDocumentType =
      document.version !== undefined && document.version !== null
        ? "_CadPinVersionDocument"
        : document.fileId !== undefined && document.fileId !== null
          ? "_CadPinFileIdDocument"
          : "_CadPinDocument";
    const narrowNameCID = pinPlan.conditions.documentPinNarrowNameCID;
    const app = narrowNameCID
      ? "app = adsk.core.Application.get()"
      : `app = _cad_document_cast("_CadPinApplication[${pinDocumentType}]", adsk.core.Application.get())`;
    const appArgument = narrowNameCID
      ? "app"
      : '_cad_document_cast("adsk.core.Application", app)';
    const pinLines = narrowNameCID
      ? pinPlan.selectionLines({ pin: pinLiteral })
      : [
          `pin: dict[str, object] = ${pinLiteral}`,
          ...pinPlan.selectionLines({ pin: "pin" }),
        ];
    return [
      "import json",
      app,
      ...pinLines,
      "_cad_document_design(doc)",
      `print(json.dumps(camera_save(${appArgument}, _cad_document_cast("adsk.core.Document", doc)), allow_nan=False))`,
      "",
    ].join("\n");
  },
};
