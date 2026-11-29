import type { DocumentPin, JsonValue } from "../../contracts";
import type { CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/animation-inspect.py";
const capabilityFilename = "src/cad/methods/animation-capabilities.py";

const documentPinPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const isJsonObject = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const storyboardReference = (
  data: JsonValue
): { readonly document: string; readonly index: number } => {
  if (
    !isJsonObject(data) ||
    Object.keys(data).length !== 1 ||
    !Object.hasOwn(data, "storyboard")
  )
    throw new Error("animation.inspect accepts only storyboard");

  const storyboard = data["storyboard"];
  if (
    storyboard === undefined ||
    !isJsonObject(storyboard) ||
    Object.keys(storyboard).length !== 2 ||
    !Object.hasOwn(storyboard, "document") ||
    !Object.hasOwn(storyboard, "index")
  )
    throw new Error(
      "animation.inspect storyboard must contain only document and index"
    );

  const referenceDocument = storyboard["document"];
  const index = storyboard["index"];
  if (
    typeof referenceDocument !== "string" ||
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0
  )
    throw new Error(
      "animation.inspect requires a document creationId and nonnegative integer index"
    );
  return { document: referenceDocument, index };
};

export const cadMethod: CadMethodModule = {
  operation: "animation.inspect",
  resultMode: "none",
  roots: ({ document }) => [
    ...documentPinPlan(document).roots,
    "_cad_document_design",
    "_animation_inspect",
  ],
  conditions: ({ document }) => documentPinPlan(document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    {
      symbol: "_animation_inspect",
      sourceId: "animation.inspect.handler",
      dependencies: [
        { symbol: "_ANIMATION_LIMITATIONS" },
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
      id: "animation.inspect.handler",
      filename,
      symbol: "_animation_inspect",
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
    const storyboard = storyboardReference(data);
    if (storyboard.document !== document.creationId)
      throw new Error(
        "animation.inspect storyboard document must match the target document"
      );

    const pinPlan = documentPinPlan(document);
    const narrowNameCID = pinPlan.conditions.documentPinNarrowNameCID === true;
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
      pin: narrowNameCID ? JSON.stringify(document) : "pin",
    });

    return [
      "import adsk.core",
      "import json",
      ...(narrowNameCID ? [] : ["from typing import cast"]),
      ...(narrowNameCID
        ? []
        : [`pin: dict[str, object] = ${JSON.stringify(document)}`]),
      "app = adsk.core.Application.get()",
      ...selectionLines,
      "design = _cad_document_design(doc)",
      `print(json.dumps(_animation_inspect(design, doc.creationId, ${storyboard.index}), allow_nan=False))`,
      "",
    ].join("\n");
  },
};
