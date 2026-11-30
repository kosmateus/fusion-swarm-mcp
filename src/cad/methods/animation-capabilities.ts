import type { JsonValue } from "../../contracts";
import type { CadMethodModule } from "../types";
import {
  cadDocumentPinTypingSources,
  cadDocumentDefinitions,
  cadDocumentSources,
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
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ["_cad_document_design", "_animation_capabilities"],
  conditions: {},
  definitions: [
    ...cadDocumentDefinitions,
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
    ...cadDocumentSources,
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
    ...cadDocumentPinTypingSources.filter(({ symbol }) =>
      [
        "_CAD_PROTOCOL",
        "_CadPinDocument",
        "_CadPinDocumentReferences",
      ].includes(symbol)
    ),
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CadProducts"].includes(symbol)
    ),
  ],
  buildWrapper: ({ data }) => {
    if (!acceptsNoInputs(data))
      throw new Error("animation.capabilities accepts no inputs");

    return [
      "import json",
      "if TYPE_CHECKING:",
      '    def _read_document() -> "_CadPinDocument": ...',
      "else:",
      '    def _read_document() -> "_CadPinDocument":',
      '        return globals()["__swarm_document__"]',
      "doc = _read_document()",
      "try:",
      "    doc.allDocumentReferences.count",
      "except AttributeError:",
      "    pass",
      "except RuntimeError as error:",
      '    if "non-top-level document" in str(error):',
      '        raise ValueError("Document %s: expected one match, found 0" % doc.name)',
      '    if "Failed to get temporary file" not in str(error):',
      "        raise",
      "design = _cad_document_design(doc)",
      "print(json.dumps(_animation_capabilities(design, doc.creationId), allow_nan=False))",
      "",
    ].join("\n");
  },
};
