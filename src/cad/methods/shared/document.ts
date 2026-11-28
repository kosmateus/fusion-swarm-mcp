import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/document.py";

export const cadDocumentDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_cad_document_target",
    sourceId: "shared.document.target",
    dependencies: [],
  },
  {
    symbol: "_cad_document_design",
    sourceId: "shared.document.design",
    dependencies: [],
  },
];

export const cadDocumentSources: readonly CadSourceReference[] = [
  {
    id: "shared.document.target",
    filename,
    symbol: "_cad_document_target",
  },
  {
    id: "shared.document.design",
    filename,
    symbol: "_cad_document_design",
  },
];

export const cadDocumentTypingSources: readonly CadSourceReference[] = [
  {
    id: "shared.document.type.design",
    filename,
    symbol: "adsk",
    importName: "adsk.fusion",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.document.type.callable",
    filename,
    symbol: "Callable",
    importName: "collections.abc.Callable",
  },
  {
    id: "shared.document.type.protocol",
    filename,
    symbol: "_CAD_PROTOCOL",
    importName: "typing.Protocol",
  },
  ...[
    "_CadDataFile",
    "_CadDocumentReferences",
    "_CadProducts",
    "_CadDocument",
    "_CadDocuments",
    "_CadApplication",
  ].map((symbol) => ({
    id: `shared.document.type.${symbol}`,
    filename,
    symbol,
    guard: "_CAD_TYPE_CHECKING",
  })),
];
