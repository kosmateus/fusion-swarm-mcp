import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/appearance-create.py";

const isRecord = (
  data: JsonValue
): data is { readonly [key: string]: JsonValue } =>
  data !== null && typeof data === "object" && !Array.isArray(data);

type SurfaceType = "opaque" | "metal" | "transparent";

interface AppearanceCreateInput {
  readonly name: string;
  readonly id?: string;
  readonly library?: string;
  readonly surfaceType?: SurfaceType;
}

const readInput = (data: JsonValue): AppearanceCreateInput => {
  if (!isRecord(data))
    throw new Error(
      "appearance.create accepts only name, id, library, and surfaceType"
    );

  const missing = Object.hasOwn(data, "name") ? [] : ["name"];
  const unsupported = Object.keys(data)
    .filter(
      (key) =>
        key !== "name" &&
        key !== "id" &&
        key !== "library" &&
        key !== "surfaceType"
    )
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing
        .map((key) => `'${key}'`)
        .join(", ")}]; unsupported inputs: [${unsupported
        .map((key) => `'${key}'`)
        .join(", ")}]`
    );

  const name = data["name"];
  if (typeof name !== "string" || !name.trim())
    throw new Error("name must be nonempty");

  const isCopy = Object.hasOwn(data, "id");
  if (isCopy) {
    const id = data["id"];
    if (typeof id !== "string" || !id)
      throw new Error("id must be an exact appearance ID from appearance.list");

    const library = data["library"];
    if (
      Object.hasOwn(data, "library") &&
      library !== null &&
      (typeof library !== "string" || !library)
    )
      throw new Error("library must be an exact loaded library ID");

    return {
      name,
      id,
      ...(typeof library === "string" ? { library } : {}),
    };
  }

  const surfaceType = Object.hasOwn(data, "surfaceType")
    ? data["surfaceType"]
    : "opaque";
  if (
    surfaceType !== "opaque" &&
    surfaceType !== "metal" &&
    surfaceType !== "transparent"
  )
    throw new Error("surfaceType must be opaque, metal, or transparent");

  return { name, surfaceType };
};

const sourceDefinitions = [
  {
    symbol: "_appearance_create_math",
    sourceId: "appearance.create.import.math",
    dependencies: [],
  },
  {
    symbol: "_appearance_create_name_guard",
    sourceId: "appearance.create.name-guard",
    dependencies: [],
  },
  {
    symbol: "_appearance_create_value",
    sourceId: "appearance.create.value",
    dependencies: [],
  },
  {
    symbol: "_appearance_create_property_type",
    sourceId: "appearance.create.property-type",
    dependencies: [],
  },
  {
    symbol: "_appearance_create_property_value",
    sourceId: "appearance.create.property-value",
    dependencies: [{ symbol: "_appearance_create_math" }],
  },
  {
    symbol: "_appearance_create_property_info",
    sourceId: "appearance.create.property-info",
    dependencies: [
      { symbol: "_appearance_create_property_type" },
      { symbol: "_appearance_create_property_value" },
    ],
  },
  {
    symbol: "_appearance_create_properties",
    sourceId: "appearance.create.properties",
    dependencies: [{ symbol: "_appearance_create_property_info" }],
  },
  {
    symbol: "_appearance_create_require_result",
    sourceId: "appearance.create.require-result",
    dependencies: [],
  },
  {
    symbol: "_appearance_create_resolve",
    sourceId: "appearance.create.resolve",
    dependencies: [{ symbol: "_appearance_create_value" }],
  },
  {
    symbol: "_appearance_create_library_source",
    sourceId: "appearance.create.library-source",
    dependencies: [],
  },
  {
    symbol: "_appearance_create_copy_design",
    sourceId: "appearance.create.copy-design",
    dependencies: [
      { symbol: "_appearance_create_require_result" },
      { symbol: "_appearance_create_resolve" },
    ],
  },
  {
    symbol: "_appearance_create_copy_library",
    sourceId: "appearance.create.copy-library",
    dependencies: [
      { symbol: "_appearance_create_library_source" },
      { symbol: "_appearance_create_require_result" },
      { symbol: "_appearance_create_resolve" },
    ],
  },
  {
    symbol: "_appearance_create_neutral",
    sourceId: "appearance.create.neutral",
    dependencies: [{ symbol: "_appearance_create_require_result" }],
  },
  {
    symbol: "_appearance_create_copy_result",
    sourceId: "appearance.create.copy-result",
    dependencies: [
      { symbol: "_appearance_create_properties" },
      { symbol: "_appearance_create_value" },
    ],
  },
  {
    symbol: "_appearance_create_neutral_result",
    sourceId: "appearance.create.neutral-result",
    dependencies: [
      { symbol: "_appearance_create_properties" },
      { symbol: "_appearance_create_value" },
    ],
  },
] as const;

const sourceReferences = [
  {
    id: "appearance.create.import.math",
    filename,
    symbol: "_appearance_create_math",
    importName: "math",
  },
  ...sourceDefinitions
    .filter(({ symbol }) => symbol !== "_appearance_create_math")
    .map(({ symbol, sourceId }) => ({
      id: sourceId,
      filename,
      symbol,
    })),
] as const;

const typeSymbols = [
  "_AppearanceCreateAppearance",
  "_AppearanceCreateDesign",
  "_AppearanceCreateProperty",
  "_AppearanceCreateProperties",
  "_AppearanceCreatePropertyCaster",
  "_AppearanceCreatePropertyValue",
  "_AppearanceCreatePropertyUnits",
  "_AppearanceCreatePropertyTextureFlags",
  "_AppearanceCreateColorValue",
  "_AppearanceCreateTypedValue",
  "_AppearanceCreateNamedValue",
] as const;

const typeSources = typeSymbols.map((symbol) => ({
  id: `appearance.create.type.${symbol}`,
  filename,
  symbol,
  guard: "_APPEARANCE_CREATE_TYPE_CHECKING",
}));

const collectionTypeSources = (input: AppearanceCreateInput) => [
  {
    id: `appearance.create.type._AppearanceCreateCollection.${input.id ? "copy" : "neutral"}`,
    filename,
    symbol: "_AppearanceCreateCollection",
    guard: "_APPEARANCE_CREATE_TYPE_CHECKING",
    members: ["count", "item", ...(input.id ? ["addByCopy"] : [])],
  },
];

const libraryTypeSources = [
  "_AppearanceCreateLibrary",
  "_AppearanceCreateLibraries",
].map((symbol) => ({
  id: `appearance.create.type.${symbol}`,
  filename,
  symbol,
  guard: "_APPEARANCE_CREATE_TYPE_CHECKING",
}));

const adderTypeSources = ["_AppearanceCreateAdder"].map((symbol) => ({
  id: `appearance.create.type.${symbol}`,
  filename,
  symbol,
  guard: "_APPEARANCE_CREATE_TYPE_CHECKING",
}));

const documentPinPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const roots = ({ data, document }: CadMethodBuildInput): readonly string[] => {
  const input = readInput(data);
  const documentPlan = documentPinPlan(document);
  const variantRoots = input.id
    ? [
        input.library
          ? "_appearance_create_copy_library"
          : "_appearance_create_copy_design",
        "_appearance_create_copy_result",
      ]
    : ["_appearance_create_neutral", "_appearance_create_neutral_result"];
  return [
    "_appearance_create_name_guard",
    ...variantRoots,
    ...documentPlan.roots,
    "_cad_document_design",
  ];
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const input = readInput(data);
  const pin = JSON.stringify(document);
  if (!pin) throw new Error("appearance.create requires an exact document pin");
  const documentPlan = documentPinPlan(document);
  const narrowNameCID = documentPlan.conditions.documentPinNarrowNameCID;
  const selectionLines = documentPlan.selectionLines({
    app: "app",
    pin: narrowNameCID ? pin : "pin",
  });
  const name = JSON.stringify(input.name);
  const lines = [
    "import adsk.core",
    "import json",
    "app = adsk.core.Application.get()",
    ...(narrowNameCID ? [] : [`pin: dict[str, object] = ${pin}`]),
    ...selectionLines,
    'design = _cad_document_cast("_AppearanceCreateDesign", _cad_document_design(doc))',
    `_appearance_create_name_guard(design.appearances, ${name})`,
  ];

  if (input.id) {
    const id = JSON.stringify(input.id);
    if (input.library) {
      lines.push(
        `_created, _resolution = _appearance_create_copy_library(app, design, ${name}, ${id}, ${JSON.stringify(input.library)})`,
        `print(json.dumps(_appearance_create_copy_result(_created, ${id}, ${JSON.stringify(input.library)}, _resolution), allow_nan=False))`
      );
    } else {
      lines.push(
        `_created, _resolution = _appearance_create_copy_design(design, ${name}, ${id})`,
        `print(json.dumps(_appearance_create_copy_result(_created, ${id}, None, _resolution), allow_nan=False))`
      );
    }
  } else {
    const surfaceMember =
      input.surfaceType === "metal"
        ? "MetalAppearanceSurface"
        : input.surfaceType === "transparent"
          ? "TransparentAppearanceSurface"
          : "OpaqueAppearanceSurface";
    lines.push(
      `_created = _appearance_create_neutral(design, ${name}, ${JSON.stringify(surfaceMember)})`,
      `print(json.dumps(_appearance_create_neutral_result(_created), allow_nan=False))`
    );
  }

  return [...lines, ""].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "appearance.create",
  resultMode: "none",
  roots,
  conditions: (input) => documentPinPlan(input.document).conditions,
  definitions: [...cadDocumentPinDefinitions, ...sourceDefinitions],
  sources: [...cadDocumentPinSources, ...sourceReferences],
  typingSources: (input) => [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(
      ({ symbol }) =>
        symbol === "_CAD_FUSION" ||
        symbol === "Callable" ||
        symbol === "_CadProducts"
    ),
    ...collectionTypeSources(readInput(input.data)),
    ...typeSources,
    ...(readInput(input.data).library ? libraryTypeSources : []),
    ...(readInput(input.data).id ? [] : adderTypeSources),
  ],
  buildWrapper,
};
