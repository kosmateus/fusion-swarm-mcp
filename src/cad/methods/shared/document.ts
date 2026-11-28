import type { CadSourceDefinition, CadSourceReference } from "../../types";
import type { DocumentPin } from "../../../contracts";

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
    symbol: "_CAD_FUSION",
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

const pinSourceId = (symbol: string) => `shared.document.pin.${symbol}`;

export const cadDocumentPinDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_cad_document_pin_identity",
    sourceId: pinSourceId("identity"),
    dependencies: [],
  },
  {
    symbol: "_cad_document_target_pin_identity",
    sourceId: pinSourceId("target-identity"),
    dependencies: [
      { symbol: "_cad_document_pin_identity" },
      {
        symbol: "_cad_document_pin_validate_file_id",
        when: "documentPinFileId",
      },
      {
        symbol: "_cad_document_pin_verify_file_id",
        when: "documentPinFileId",
      },
      {
        symbol: "_cad_document_pin_validate_version",
        when: "documentPinVersion",
      },
      {
        symbol: "_cad_document_pin_verify_version",
        when: "documentPinVersion",
      },
    ],
  },
  {
    symbol: "_cad_document_pin_validate_file_id",
    sourceId: pinSourceId("validate-file-id"),
    dependencies: [],
  },
  {
    symbol: "_cad_document_pin_validate_version",
    sourceId: pinSourceId("validate-version"),
    dependencies: [],
  },
  {
    symbol: "_cad_document_pin_data_file",
    sourceId: pinSourceId("data-file"),
    dependencies: [],
  },
  {
    symbol: "_cad_document_pin_verify_file_id",
    sourceId: pinSourceId("verify-file-id"),
    dependencies: [{ symbol: "_cad_document_pin_data_file" }],
  },
  {
    symbol: "_cad_document_pin_verify_version",
    sourceId: pinSourceId("verify-version"),
    dependencies: [{ symbol: "_cad_document_pin_data_file" }],
  },
  {
    symbol: "_cad_document_design",
    sourceId: "shared.document.design",
    dependencies: [],
  },
];

export const cadDocumentPinSources: readonly CadSourceReference[] = [
  {
    id: pinSourceId("identity"),
    filename,
    symbol: "_cad_document_pin_identity",
  },
  {
    id: pinSourceId("target-identity"),
    filename,
    symbol: "_cad_document_target_pin_identity",
  },
  {
    id: pinSourceId("validate-file-id"),
    filename,
    symbol: "_cad_document_pin_validate_file_id",
  },
  {
    id: pinSourceId("validate-version"),
    filename,
    symbol: "_cad_document_pin_validate_version",
  },
  {
    id: pinSourceId("data-file"),
    filename,
    symbol: "_cad_document_pin_data_file",
  },
  {
    id: pinSourceId("verify-file-id"),
    filename,
    symbol: "_cad_document_pin_verify_file_id",
  },
  {
    id: pinSourceId("verify-version"),
    filename,
    symbol: "_cad_document_pin_verify_version",
  },
  {
    id: "shared.document.design",
    filename,
    symbol: "_cad_document_design",
  },
];

export const cadDocumentPinTypingSources: readonly CadSourceReference[] = [
  {
    id: `${pinSourceId("typing")}.protocol`,
    filename,
    symbol: "_CAD_PROTOCOL",
    importName: "typing.Protocol",
  },
  ...[
    "_CadPinDocumentReferences",
    "_CadPinDocument",
    "_CadPinDocuments",
    "_CadPinApplication",
    "_CadProducts",
  ].map((symbol) => ({
    id: `${pinSourceId("typing")}.${symbol}`,
    filename,
    symbol,
    guard: "_CAD_TYPE_CHECKING",
  })),
  {
    id: `${pinSourceId("typing")}.callable`,
    filename,
    symbol: "Callable",
    importName: "collections.abc.Callable",
  },
  {
    id: `${pinSourceId("typing")}.adsk-fusion`,
    filename,
    symbol: "_CAD_FUSION",
    importName: "adsk.fusion",
    guard: "_CAD_TYPE_CHECKING",
  },
];

export interface CadDocumentPinSelectionExpressions {
  readonly app?: string;
  readonly pin?: string;
  readonly document?: string;
}

export const cadDocumentPinPlan = (pin: DocumentPin) => {
  const hasVersion = pin.version !== undefined && pin.version !== null;
  const hasFileId = pin.fileId !== undefined && pin.fileId !== null;
  const fileIdOnly = hasFileId && !hasVersion;

  return {
    roots: ["_cad_document_target_pin_identity"],
    conditions: {
      documentPinFileId: fileIdOnly,
      documentPinVersion: hasVersion,
    },
    selectionLines: ({
      app = "app",
      pin: pinExpression = "pin",
      document = "doc",
    }: CadDocumentPinSelectionExpressions = {}) => [
      `cad_document_pin, cad_document_name, cad_document_creation_id = _cad_document_pin_identity(${pinExpression})`,
      ...(fileIdOnly
        ? ["_cad_document_pin_validate_file_id(cad_document_pin)"]
        : hasVersion
          ? ["_cad_document_pin_validate_version(cad_document_pin)"]
          : []),
      `${document} = _cad_document_target_pin_identity(${app}, cad_document_name, cad_document_creation_id)`,
      ...(fileIdOnly
        ? [
            `_cad_document_pin_verify_file_id(${document}, cad_document_pin, cad_document_name)`,
          ]
        : hasVersion
          ? [
              `_cad_document_pin_verify_version(${document}, cad_document_pin, cad_document_name)`,
            ]
          : []),
    ],
  };
};
