import type { CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
} from "./shared/document";

export const cadMethod: CadMethodModule = {
  operation: "document.status",
  roots: (input) => [
    "_document_status",
    ...cadDocumentPinPlan(input.document, { narrowNameCID: true }).roots,
    "_cad_cast",
  ],
  conditions: (input) =>
    cadDocumentPinPlan(input.document, { narrowNameCID: true }).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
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
    ...cadDocumentPinSources,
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
    ...cadDocumentPinTypingSources,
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

    const pinDocumentType =
      document.version !== undefined && document.version !== null
        ? "_CadPinVersionDocument"
        : document.fileId !== undefined && document.fileId !== null
          ? "_CadPinFileIdDocument"
          : "_CadPinDocument";
    const narrowNameCID =
      (document.fileId === undefined || document.fileId === null) &&
      (document.version === undefined || document.version === null);

    return [
      "import adsk.core",
      "import json",
      "app = adsk.core.Application.get()",
      ...(narrowNameCID
        ? []
        : [
            "if TYPE_CHECKING:",
            `    app = _cad_cast(_CadPinApplication[${pinDocumentType}], app)`,
          ]),
      `pin = _cad_cast(dict[str, object], json.loads(${JSON.stringify(pin)}))`,
      ...cadDocumentPinPlan(document, { narrowNameCID: true }).selectionLines(),
      "if TYPE_CHECKING:",
      "    doc = _cad_cast(adsk.core.Document, doc)",
      "print(json.dumps(_document_status(doc)))",
      "",
    ].join("\n");
  },
};
