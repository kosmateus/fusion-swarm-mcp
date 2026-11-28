import type { CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";

export const cadMethod: CadMethodModule = {
  operation: "document.status",
  roots: ["_document_status", "_cad_document_target", "_cad_cast"],
  conditions: {},
  definitions: [
    ...cadDocumentDefinitions,
    {
      symbol: "_document_status",
      sourceId: "document.status.handler",
      dependencies: [{ symbol: "_document_snapshot" }],
    },
    {
      symbol: "_document_snapshot",
      sourceId: "document.status.snapshot",
      dependencies: [{ symbol: "_document_data_file" }],
    },
    {
      symbol: "_document_data_file",
      sourceId: "document.status.data-file",
      dependencies: [],
    },
    {
      symbol: "_cad_cast",
      sourceId: "document.status.cast",
      dependencies: [],
    },
  ],
  sources: [
    ...cadDocumentSources,
    {
      id: "document.status.handler",
      filename: "src/cad/methods/document-status.py",
      symbol: "_document_status",
    },
    {
      id: "document.status.snapshot",
      filename: "src/cad/methods/document-status.py",
      symbol: "_document_snapshot",
    },
    {
      id: "document.status.data-file",
      filename: "src/cad/methods/document-status.py",
      symbol: "_document_data_file",
    },
    {
      id: "document.status.cast",
      filename: "src/cad/methods/document-status.py",
      symbol: "_cad_cast",
      importName: "typing.cast",
    },
  ],
  typingSources: [
    ...cadDocumentTypingSources
      .filter(
        ({ id, symbol }) =>
          id !== "shared.document.type.design" && symbol !== "_CadProducts"
      )
      .map((source) =>
        source.symbol === "_CadDocument"
          ? {
              ...source,
              members: [
                "name",
                "creationId",
                "dataFile",
                "allDocumentReferences",
              ],
            }
          : source
      ),
    {
      id: "document.status.adsk-core",
      filename: "src/cad/methods/document-status.py",
      symbol: "adsk",
      importName: "adsk.core",
      guard: "_DOCUMENT_STATUS_TYPE_CHECKING",
      typeOnly: true,
    },
  ],
  buildWrapper: ({ data, document }) => {
    if (
      data === null ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      Object.keys(data).length !== 0
    )
      throw new Error("document.status accepts no inputs");

    const pin = JSON.stringify(document);
    if (!pin) throw new Error("document.status requires an exact document pin");

    return [
      "import adsk.core",
      "import json",
      "app = adsk.core.Application.get()",
      "if TYPE_CHECKING:",
      "    app = _cad_cast(_CadApplication, app)",
      `pin = _cad_cast(dict[str, object], json.loads(${JSON.stringify(pin)}))`,
      "doc = _cad_document_target(app, pin)",
      "if TYPE_CHECKING:",
      "    doc = _cad_cast(adsk.core.Document, doc)",
      "print(json.dumps(_document_status(doc)))",
      "",
    ].join("\n");
  },
};
