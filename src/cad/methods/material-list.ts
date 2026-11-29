import type { DocumentPin, JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadStyleListDefinitions,
  cadStyleListSources,
  cadStyleListTypingSources,
} from "./shared/style-list";

const filename = "src/cad/methods/material-list.py";

const materialListDefinitions = [
  {
    symbol: "_cad_material_list_library_source",
    sourceId: "material.list.library-source",
    dependencies: [
      { symbol: "_cad_style_value" },
      { symbol: "_cad_style_values" },
    ],
  },
] as const;

const materialListSources = [
  {
    id: "material.list.library-source",
    filename,
    symbol: "_cad_material_list_library_source",
  },
] as const;

const documentPinPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const isRecord = (
  data: JsonValue
): data is { readonly [key: string]: JsonValue } =>
  data !== null && typeof data === "object" && !Array.isArray(data);

interface MaterialListInput {
  readonly library?: string;
  readonly search?: string;
}

const readInput = (data: JsonValue): MaterialListInput => {
  if (!isRecord(data))
    throw new Error("material.list accepts only optional library and search");
  const unsupported = Object.keys(data)
    .filter((key) => key !== "library" && key !== "search")
    .sort();
  if (unsupported.length)
    throw new Error(
      `Missing inputs: []; unsupported inputs: [${unsupported
        .map((key) => `'${key}'`)
        .join(", ")}]`
    );

  const library = data["library"];
  if (
    Object.hasOwn(data, "library") &&
    (typeof library !== "string" || !library)
  )
    throw new Error("library must be an exact loaded library ID");

  const search = data["search"];
  if (Object.hasOwn(data, "search") && typeof search !== "string")
    throw new Error("search must be a name substring string");

  return {
    ...(typeof library === "string" ? { library } : {}),
    ...(typeof search === "string" ? { search } : {}),
  };
};

const roots = ({ data, document }: CadMethodBuildInput): readonly string[] => {
  const input = readInput(data);
  const documentPlan = documentPinPlan(document);
  return [
    "_cad_style_list_result",
    "_cad_document_cast",
    ...(input.search ? ["_cad_style_search_items"] : []),
    ...(!input.search || !input.library ? ["_cad_style_items"] : []),
    ...(input.library ? ["_cad_material_list_library_source"] : []),
    ...documentPlan.roots,
    ...(!input.library ? ["_cad_document_design"] : []),
  ];
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const input = readInput(data);
  const pin = JSON.stringify(document);
  if (!pin) throw new Error("material.list requires an exact document pin");
  const documentPlan = documentPinPlan(document);
  const collection = input.library
    ? `_cad_document_cast("_MaterialListLibrary", selected_library).materials`
    : `_cad_document_cast("_CadStyleCollection", design.materials)`;
  const library = input.library ? JSON.stringify(input.library) : "None";
  const items = input.search
    ? `_cad_style_search_items(collection, ${JSON.stringify(input.search)})`
    : "_cad_style_items(collection)";

  return [
    "import adsk.core",
    "import json",
    `pin: dict[str, object] = ${pin}`,
    "application = adsk.core.Application.get()",
    ...documentPlan.selectionLines({
      app: "application",
    }),
    'libraries = _cad_document_cast("_CadStyleCollection", application.materialLibraries)',
    ...(input.library
      ? [
          `selected_library, loaded_libraries = _cad_material_list_library_source(libraries, ${JSON.stringify(input.library)})`,
        ]
      : ["loaded_libraries = _cad_style_items(libraries)"]),
    ...(!input.library ? ["design = _cad_document_design(doc)"] : []),
    `collection = ${collection}`,
    `items = ${items}`,
    `print(json.dumps(_cad_style_list_result(items, ${library}, loaded_libraries, "material"), allow_nan=False))`,
    "",
  ].join("\n");
};

const materialListTypingSources = [
  {
    id: "material.list.type.type-checking",
    filename,
    symbol: "_MATERIAL_LIST_TYPE_CHECKING",
    importName: "typing.TYPE_CHECKING",
    typeOnly: true,
  },
  {
    id: "material.list.type.library",
    filename,
    symbol: "_MaterialListLibrary",
    guard: "_MATERIAL_LIST_TYPE_CHECKING",
    typeOnly: true,
  },
] as const;

export const cadMethod: CadMethodModule = {
  operation: "material.list",
  resultMode: "none",
  roots,
  conditions: (input) => documentPinPlan(input.document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadStyleListDefinitions,
    ...materialListDefinitions,
  ],
  sources: [
    ...cadDocumentPinSources,
    ...cadStyleListSources,
    ...materialListSources,
  ],
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(
      ({ symbol }) =>
        symbol === "_CAD_FUSION" ||
        symbol === "Callable" ||
        symbol === "_CadProducts"
    ),
    ...cadStyleListTypingSources,
    ...materialListTypingSources,
  ],
  buildWrapper,
};
