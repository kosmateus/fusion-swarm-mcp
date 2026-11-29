import type { DocumentPin, JsonValue } from "../../contracts";
import type { CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/animation-list.py";
const capabilityFilename = "src/cad/methods/animation-capabilities.py";

const acceptsNoInputs = (data: JsonValue): boolean =>
  data !== null &&
  typeof data === "object" &&
  !Array.isArray(data) &&
  Object.keys(data).length === 0;

const documentPinPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

export const cadMethod: CadMethodModule = {
  operation: "animation.list",
  resultMode: "none",
  roots: ({ document }) => [
    ...documentPinPlan(document).roots,
    "_cad_document_design",
    "_animation_list",
  ],
  conditions: ({ document }) => documentPinPlan(document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    {
      symbol: "_animation_list",
      sourceId: "animation.list.handler",
      dependencies: [
        { symbol: "_animation_storyboard_row" },
        { symbol: "_ANIMATION_LIMITATIONS" },
        { symbol: "_cad_document_cast" },
        { symbol: "_cad_document_fusion" },
      ],
    },
    {
      symbol: "_animation_storyboard_row",
      sourceId: "animation.list.row",
      dependencies: [
        { symbol: "_cad_document_cast" },
        { symbol: "_cad_document_fusion" },
      ],
    },
    {
      symbol: "_ANIMATION_LIMITATIONS",
      sourceId: "animation.capabilities.limitations",
      dependencies: [],
    },
  ],
  sources: [
    ...cadDocumentPinSources,
    {
      id: "animation.list.handler",
      filename,
      symbol: "_animation_list",
    },
    {
      id: "animation.list.row",
      filename,
      symbol: "_animation_storyboard_row",
    },
    {
      id: "animation.capabilities.limitations",
      filename: capabilityFilename,
      symbol: "_ANIMATION_LIMITATIONS",
    },
  ],
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CadProducts"].includes(symbol)
    ),
  ],
  buildWrapper: ({ data, document }) => {
    if (!acceptsNoInputs(data))
      throw new Error("animation.list accepts no inputs");

    const pinLiteral = JSON.stringify(document);
    const pinPlan = documentPinPlan(document);
    const narrowNameCID = pinPlan.conditions.documentPinNarrowNameCID;
    const documentType =
      document.version !== undefined && document.version !== null
        ? "_CadPinVersionDocument"
        : document.fileId !== undefined && document.fileId !== null
          ? "_CadPinFileIdDocument"
          : "_CadPinDocument";
    const selectionLines = pinPlan.selectionLines({
      app: narrowNameCID
        ? "app"
        : `_cad_document_cast("_CadPinApplication[${documentType}]", app)`,
      pin: narrowNameCID ? pinLiteral : "pin",
    });

    return [
      "import adsk.core",
      "import json",
      ...(narrowNameCID ? [] : [`pin: dict[str, object] = ${pinLiteral}`]),
      "app = adsk.core.Application.get()",
      ...selectionLines,
      "design = _cad_document_design(doc)",
      "print(json.dumps(_animation_list(design, doc.creationId), allow_nan=False))",
      "",
    ].join("\n");
  },
};
