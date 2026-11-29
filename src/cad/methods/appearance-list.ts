import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/appearance-list.py";

const documentPinPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const isRecord = (
  data: JsonValue
): data is { readonly [key: string]: JsonValue } =>
  data !== null && typeof data === "object" && !Array.isArray(data);

interface AppearanceListInput {
  readonly hasLibrary: boolean;
  readonly library?: string;
  readonly hasSearch: boolean;
  readonly search?: string;
}

const readInput = (data: JsonValue): AppearanceListInput => {
  if (!isRecord(data))
    throw new Error("appearance.list accepts only optional library and search");
  const unsupported = Object.keys(data)
    .filter((key) => key !== "library" && key !== "search")
    .sort();
  if (unsupported.length)
    throw new Error(
      `Missing inputs: []; unsupported inputs: [${unsupported
        .map((key) => `'${key}'`)
        .join(", ")}]`
    );

  const hasLibrary = Object.hasOwn(data, "library");
  const library = data["library"];
  if (hasLibrary && (typeof library !== "string" || !library))
    throw new Error("library must be an exact loaded library ID");

  const hasSearch = Object.hasOwn(data, "search");
  const search = data["search"];
  if (hasSearch && typeof search !== "string")
    throw new Error("search must be a name substring string");

  return {
    hasLibrary,
    ...(typeof library === "string" ? { library } : {}),
    hasSearch,
    ...(typeof search === "string" ? { search } : {}),
  };
};

const roots = ({ data, document }: CadMethodBuildInput): readonly string[] => {
  const options = readInput(data);
  const documentPlan = documentPinPlan(document);
  return [
    "_appearance_list_result",
    "_appearance_value",
    "_appearance_loaded_libraries",
    options.hasSearch
      ? "_appearance_list_search_items"
      : "_appearance_list_items",
    ...(options.hasLibrary ? ["_appearance_library_source"] : []),
    ...documentPlan.roots,
    "_cad_document_design",
  ];
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const options = readInput(data);
  const pinLiteral = JSON.stringify(document);
  if (!pinLiteral)
    throw new Error("appearance.list requires an exact document pin");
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

  const collection = options.hasLibrary
    ? `_appearance_library_source(app, ${JSON.stringify(options.library)}).appearances`
    : "design.appearances";
  const library = options.hasLibrary ? JSON.stringify(options.library) : "None";
  const items = options.hasSearch
    ? `_appearance_list_search_items(collection, ${JSON.stringify(options.search)})`
    : "_appearance_list_items(collection)";

  return [
    "import adsk.core",
    "import json",
    "app = adsk.core.Application.get()",
    ...(narrowNameCID ? [] : [`pin: dict[str, object] = ${pinLiteral}`]),
    ...selectionLines,
    options.hasLibrary
      ? "_cad_document_design(doc)"
      : "design = _cad_document_design(doc)",
    `collection = ${collection}`,
    `print(json.dumps(_appearance_list_result(${items}, ${library}, _appearance_loaded_libraries(app)), allow_nan=False))`,
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "appearance.list",
  resultMode: "none",
  roots,
  conditions: (input) => documentPinPlan(input.document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    {
      symbol: "_appearance_value",
      sourceId: "appearance.list.value",
      dependencies: [],
    },
    {
      symbol: "_appearance_loaded_libraries",
      sourceId: "appearance.list.loaded-libraries",
      dependencies: [{ symbol: "_appearance_value" }],
    },
    {
      symbol: "_appearance_list_items",
      sourceId: "appearance.list.items",
      dependencies: [{ symbol: "_appearance_value" }],
    },
    {
      symbol: "_appearance_list_search_items",
      sourceId: "appearance.list.search-items",
      dependencies: [{ symbol: "_appearance_value" }],
    },
    {
      symbol: "_appearance_library_source",
      sourceId: "appearance.list.library-source",
      dependencies: [],
    },
    {
      symbol: "_appearance_list_result",
      sourceId: "appearance.list.result",
      dependencies: [],
    },
  ],
  sources: [
    ...cadDocumentPinSources,
    {
      id: "appearance.list.value",
      filename,
      symbol: "_appearance_value",
    },
    {
      id: "appearance.list.loaded-libraries",
      filename,
      symbol: "_appearance_loaded_libraries",
    },
    {
      id: "appearance.list.items",
      filename,
      symbol: "_appearance_list_items",
    },
    {
      id: "appearance.list.search-items",
      filename,
      symbol: "_appearance_list_search_items",
    },
    {
      id: "appearance.list.library-source",
      filename,
      symbol: "_appearance_library_source",
    },
    {
      id: "appearance.list.result",
      filename,
      symbol: "_appearance_list_result",
    },
  ],
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(
      ({ symbol }) =>
        symbol === "_CAD_FUSION" ||
        symbol === "Callable" ||
        symbol === "_CadProducts"
    ),
    {
      id: "appearance.list.type.protocol",
      filename,
      symbol: "_APPEARANCE_PROTOCOL",
      importName: "typing.Protocol",
      typeOnly: true,
    },
    {
      id: "appearance.list.type.item",
      filename,
      symbol: "_AppearanceListValue",
      guard: "_APPEARANCE_TYPE_CHECKING",
      typeOnly: true,
    },
  ],
  buildWrapper,
};
