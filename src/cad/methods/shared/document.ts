import type { CadSourceDefinition, CadSourceReference } from "../../types";
import type { DocumentPin } from "../../../contracts";

const filename = "src/cad/methods/shared/document.py";

const cadDocumentImportDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_cad_document_cast",
    sourceId: "shared.document.cast",
    dependencies: [],
  },
  {
    symbol: "_cad_document_fusion",
    sourceId: "shared.document.fusion",
    dependencies: [],
  },
];

const cadDocumentImportSources: readonly CadSourceReference[] = [
  {
    id: "shared.document.cast",
    filename,
    symbol: "_cad_document_cast",
    importName: "typing.cast",
  },
  {
    id: "shared.document.fusion",
    filename,
    symbol: "_cad_document_fusion",
    importName: "adsk.fusion",
  },
];

export const cadDocumentDefinitions: readonly CadSourceDefinition[] = [
  ...cadDocumentImportDefinitions,
  {
    symbol: "_cad_document_target",
    sourceId: "shared.document.target",
    dependencies: [
      { symbol: "_cad_document_pin_identity" },
      { symbol: "_cad_document_target_identity" },
      { symbol: "_cad_document_pin_validate_file_id" },
      { symbol: "_cad_document_pin_validate_version" },
      { symbol: "_cad_document_pin_verify_file_id" },
      { symbol: "_cad_document_pin_verify_version" },
    ],
  },
  {
    symbol: "_cad_document_pin_identity",
    sourceId: "shared.document.pin.identity",
    dependencies: [
      { symbol: "_cad_document_pin_names" },
      { symbol: "_cad_document_cast" },
    ],
  },
  {
    symbol: "_cad_document_pin_names",
    sourceId: "shared.document.pin.names",
    dependencies: [
      { symbol: "_cad_document_cast" },
      { symbol: "_cad_document_pin_fields" },
    ],
  },
  {
    symbol: "_cad_document_pin_fields",
    sourceId: "shared.document.pin.fields",
    dependencies: [],
  },
  {
    symbol: "_cad_document_target_identity",
    sourceId: "shared.document.target.identity",
    dependencies: [],
  },
  {
    symbol: "_cad_document_pin_validate_file_id",
    sourceId: "shared.document.pin.validate-file-id",
    dependencies: [],
  },
  {
    symbol: "_cad_document_pin_validate_version",
    sourceId: "shared.document.pin.validate-version",
    dependencies: [],
  },
  {
    symbol: "_cad_document_pin_file_id_data_file",
    sourceId: "shared.document.pin.file-id-data-file",
    dependencies: [],
  },
  {
    symbol: "_cad_document_pin_version_data_file",
    sourceId: "shared.document.pin.version-data-file",
    dependencies: [],
  },
  {
    symbol: "_cad_document_pin_verify_file_id",
    sourceId: "shared.document.pin.verify-file-id",
    dependencies: [{ symbol: "_cad_document_pin_file_id_data_file" }],
  },
  {
    symbol: "_cad_document_pin_verify_version",
    sourceId: "shared.document.pin.verify-version",
    dependencies: [{ symbol: "_cad_document_pin_version_data_file" }],
  },
  {
    symbol: "_cad_document_design",
    sourceId: "shared.document.design",
    dependencies: [
      { symbol: "_cad_document_cast" },
      { symbol: "_cad_document_fusion" },
    ],
  },
];

export const cadDocumentSources: readonly CadSourceReference[] = [
  ...cadDocumentImportSources,
  {
    id: "shared.document.target",
    filename,
    symbol: "_cad_document_target",
  },
  {
    id: "shared.document.pin.identity",
    filename,
    symbol: "_cad_document_pin_identity",
  },
  {
    id: "shared.document.pin.names",
    filename,
    symbol: "_cad_document_pin_names",
  },
  {
    id: "shared.document.pin.fields",
    filename,
    symbol: "_cad_document_pin_fields",
  },
  {
    id: "shared.document.target.identity",
    filename,
    symbol: "_cad_document_target_identity",
  },
  {
    id: "shared.document.pin.validate-file-id",
    filename,
    symbol: "_cad_document_pin_validate_file_id",
  },
  {
    id: "shared.document.pin.validate-version",
    filename,
    symbol: "_cad_document_pin_validate_version",
  },
  {
    id: "shared.document.pin.file-id-data-file",
    filename,
    symbol: "_cad_document_pin_file_id_data_file",
  },
  {
    id: "shared.document.pin.version-data-file",
    filename,
    symbol: "_cad_document_pin_version_data_file",
  },
  {
    id: "shared.document.pin.verify-file-id",
    filename,
    symbol: "_cad_document_pin_verify_file_id",
  },
  {
    id: "shared.document.pin.verify-version",
    filename,
    symbol: "_cad_document_pin_verify_version",
  },
  {
    id: "shared.document.design",
    filename,
    symbol: "_cad_document_design",
  },
];

export const cadDocumentTypingSources: readonly CadSourceReference[] = [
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
  {
    id: "shared.document.type.generic",
    filename,
    symbol: "_CAD_GENERIC",
    importName: "typing.Generic",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.document.type.typevar",
    filename,
    symbol: "_CAD_TYPEVAR",
    importName: "typing.TypeVar",
    guard: "_CAD_TYPE_CHECKING",
  },
  ...[
    "_CadPinDocumentReferences",
    "_CadPinDocument",
    "_CadPinFileDataFile",
    "_CadPinVersionDataFile",
    "_CadPinDocumentT",
    "_CadPinApplicationT",
    "_CadPinDocuments",
    "_CadPinApplication",
    "_CadPinFileIdDocument",
    "_CadPinVersionDocument",
    "_CadDataFile",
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

export const cadDocumentHostBindingTypeCheckSources: readonly CadSourceReference[] =
  [
    {
      id: "shared.document.host-binding.adsk-core",
      filename,
      symbol: "adsk",
      importName: "adsk.core",
      guard: "_CAD_TYPE_CHECKING",
      typeOnly: true,
    },
    {
      id: "shared.document.host-binding.document",
      filename,
      symbol: "__swarm_document__",
      guard: "_CAD_TYPE_CHECKING",
      typeOnly: true,
    },
  ];

const pinSourceId = (symbol: string) => `shared.document.pin.${symbol}`;

export const cadDocumentPinDefinitions: readonly CadSourceDefinition[] = [
  ...cadDocumentImportDefinitions,
  {
    symbol: "_cad_document_pin_names",
    sourceId: pinSourceId("names"),
    dependencies: [
      { symbol: "_cad_document_cast" },
      { symbol: "_cad_document_pin_fields" },
    ],
  },
  {
    symbol: "_cad_document_pin_fields",
    sourceId: pinSourceId("fields"),
    dependencies: [],
  },
  {
    symbol: "_cad_document_pin_identity",
    sourceId: pinSourceId("identity"),
    dependencies: [
      { symbol: "_cad_document_pin_names" },
      { symbol: "_cad_document_cast" },
    ],
  },
  {
    symbol: "_cad_document_target_identity",
    sourceId: pinSourceId("target-identity"),
    dependencies: [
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
    symbol: "_cad_document_pin_file_id_data_file",
    sourceId: pinSourceId("file-id-data-file"),
    dependencies: [],
  },
  {
    symbol: "_cad_document_pin_version_data_file",
    sourceId: pinSourceId("version-data-file"),
    dependencies: [],
  },
  {
    symbol: "_cad_document_pin_verify_file_id",
    sourceId: pinSourceId("verify-file-id"),
    dependencies: [{ symbol: "_cad_document_pin_file_id_data_file" }],
  },
  {
    symbol: "_cad_document_pin_verify_version",
    sourceId: pinSourceId("verify-version"),
    dependencies: [{ symbol: "_cad_document_pin_version_data_file" }],
  },
  {
    symbol: "_cad_document_design",
    sourceId: "shared.document.design",
    dependencies: [
      { symbol: "_cad_document_cast" },
      { symbol: "_cad_document_fusion" },
    ],
  },
];

export const cadDocumentPinSources: readonly CadSourceReference[] = [
  ...cadDocumentImportSources,
  {
    id: pinSourceId("names"),
    filename,
    symbol: "_cad_document_pin_names",
  },
  {
    id: pinSourceId("fields"),
    filename,
    symbol: "_cad_document_pin_fields",
  },
  {
    id: pinSourceId("identity"),
    filename,
    symbol: "_cad_document_pin_identity",
  },
  {
    id: pinSourceId("target-identity"),
    filename,
    symbol: "_cad_document_target_identity",
    annotationBindings: [
      {
        symbol: "_CadPinApplicationT",
        replacement: "_CadPinDocument",
        when: "documentPinNarrowNameCID",
      },
    ],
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
    id: pinSourceId("file-id-data-file"),
    filename,
    symbol: "_cad_document_pin_file_id_data_file",
  },
  {
    id: pinSourceId("version-data-file"),
    filename,
    symbol: "_cad_document_pin_version_data_file",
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
  {
    id: `${pinSourceId("typing")}.generic`,
    filename,
    symbol: "_CAD_GENERIC",
    importName: "typing.Generic",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: `${pinSourceId("typing")}.typevar`,
    filename,
    symbol: "_CAD_TYPEVAR",
    importName: "typing.TypeVar",
    guard: "_CAD_TYPE_CHECKING",
  },
  ...[
    "_CadPinDocumentReferences",
    "_CadPinDocument",
    "_CadPinFileDataFile",
    "_CadPinVersionDataFile",
    "_CadPinDocumentT",
    "_CadPinApplicationT",
    "_CadPinDocuments",
    "_CadPinApplication",
    "_CadPinFileIdDocument",
    "_CadPinVersionDocument",
  ].map((symbol) => ({
    id: `${pinSourceId("typing")}.${symbol}`,
    filename,
    symbol,
    guard: "_CAD_TYPE_CHECKING",
  })),
];

export interface CadDocumentPinSelectionExpressions {
  readonly app?: string;
  readonly pin?: string;
  readonly document?: string;
}

export const cadDocumentPinPlan = (
  pin: DocumentPin,
  options: {
    readonly narrowNameCID?: boolean;
    /** Internal wrapper guarantees a stable dictionary expression from DocumentPin. */
    readonly knownPinDictionary?: boolean;
  } = {}
) => {
  const hasVersion = pin.version !== undefined && pin.version !== null;
  const hasFileId = pin.fileId !== undefined && pin.fileId !== null;
  const fileIdOnly = hasFileId && !hasVersion;
  const nameValidator = options.knownPinDictionary
    ? "_cad_document_pin_fields"
    : "_cad_document_pin_names";

  return {
    roots: [
      ...((hasFileId || hasVersion) && !options.knownPinDictionary
        ? ["_cad_document_pin_identity"]
        : [nameValidator]),
      "_cad_document_target_identity",
    ],
    conditions: {
      documentPinFileId: fileIdOnly,
      documentPinVersion: hasVersion,
      documentPinNarrowNameCID:
        options.narrowNameCID === true && !hasFileId && !hasVersion,
    },
    selectionLines: ({
      app = "app",
      pin: pinExpression = "pin",
      document = "doc",
    }: CadDocumentPinSelectionExpressions = {}) => {
      const guardedPin = options.knownPinDictionary
        ? pinExpression
        : "cad_document_pin";
      return [
        ...((hasFileId || hasVersion) && !options.knownPinDictionary
          ? [
              `cad_document_pin, cad_document_name, cad_document_creation_id = _cad_document_pin_identity(${pinExpression})`,
            ]
          : [
              `cad_document_name, cad_document_creation_id = ${nameValidator}(${pinExpression})`,
            ]),
        ...(fileIdOnly
          ? [`_cad_document_pin_validate_file_id(${guardedPin})`]
          : hasVersion
            ? [`_cad_document_pin_validate_version(${guardedPin})`]
            : []),
        `${document} = _cad_document_target_identity([${app}.documents.item(index) for index in range(${app}.documents.count)], cad_document_name, cad_document_creation_id)`,
        ...(fileIdOnly
          ? [
              `_cad_document_pin_verify_file_id(${document}, ${guardedPin}, cad_document_name)`,
            ]
          : hasVersion
            ? [
                `_cad_document_pin_verify_version(${document}, ${guardedPin}, cad_document_name)`,
              ]
            : []),
      ];
    },
  };
};
