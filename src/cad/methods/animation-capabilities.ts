import type { DocumentPin, JsonValue } from "../../contracts";
import type { CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/animation-capabilities.py";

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
  operation: "animation.capabilities",
  resultMode: "none",
  roots: ({ document }) => [
    ...documentPinPlan(document).roots,
    "_cad_document_design",
    "_animation_capabilities",
  ],
  conditions: ({ document }) => documentPinPlan(document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    {
      symbol: "_animation_capabilities",
      sourceId: "animation.capabilities.handler",
      dependencies: [
        { symbol: "_ANIMATION_LIMITATIONS" },
        { symbol: "_cad_document_fusion" },
        { symbol: "_cad_document_cast" },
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
      id: "animation.capabilities.handler",
      filename,
      symbol: "_animation_capabilities",
    },
    {
      id: "animation.capabilities.limitations",
      filename,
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
      throw new Error("animation.capabilities accepts no inputs");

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
      app: pinPlan.conditions.documentPinNarrowNameCID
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
      "print(json.dumps(_animation_capabilities(design, doc.creationId), allow_nan=False))",
      "",
    ].join("\n");
  },
};
