import type { JsonValue } from "../../contracts";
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

export const cadMethod: CadMethodModule = {
  operation: "animation.capabilities",
  roots: ({ document }) => [
    ...cadDocumentPinPlan(document).roots,
    "_cad_document_design",
    "_animation_capabilities",
  ],
  conditions: ({ document }) => cadDocumentPinPlan(document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    {
      symbol: "_animation_capabilities",
      sourceId: "animation.capabilities.handler",
      dependencies: [
        { symbol: "_ANIMATION_LIMITATIONS" },
        { symbol: "adsk" },
        { symbol: "cast" },
      ],
    },
    {
      symbol: "_ANIMATION_LIMITATIONS",
      sourceId: "animation.capabilities.limitations",
      dependencies: [],
    },
    {
      symbol: "adsk",
      sourceId: "animation.capabilities.adsk",
      dependencies: [],
    },
    {
      symbol: "cast",
      sourceId: "animation.capabilities.cast",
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
    {
      id: "animation.capabilities.adsk",
      filename,
      symbol: "adsk",
      importName: "adsk.fusion",
    },
    {
      id: "animation.capabilities.cast",
      filename,
      symbol: "cast",
      importName: "typing.cast",
    },
  ],
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["_CAD_FUSION", "Callable", "_CadProducts"].includes(symbol)
    ),
  ],
  buildWrapper: ({ data, document }) => {
    if (!acceptsNoInputs(data))
      throw new Error("animation.capabilities accepts no inputs");

    const request = JSON.stringify({ document });
    const selectionLines = cadDocumentPinPlan(document).selectionLines({
      app: 'cast("_CadPinApplication[_CadPinDocument]", app)',
      pin: 'cast("dict[str, object]", request["document"])',
    });
    return [
      "import adsk.core",
      "import json",
      `request = cast("dict[str, object]", json.loads(${JSON.stringify(request)}))`,
      "app = adsk.core.Application.get()",
      ...selectionLines,
      "design = _cad_document_design(doc)",
      "print(json.dumps(_animation_capabilities(design, doc.creationId), allow_nan=False))",
      "",
    ].join("\n");
  },
};
