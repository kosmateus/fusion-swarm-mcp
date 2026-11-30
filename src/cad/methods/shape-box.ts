import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import type { JsonValue } from "../../contracts";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/shape-box.py";

const shapeBoxDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_shape_box_json",
    sourceId: "shape.box.json",
    dependencies: [],
  },
  {
    symbol: "_shape_box_math",
    sourceId: "shape.box.math",
    dependencies: [],
  },
  {
    symbol: "_shape_box_re",
    sourceId: "shape.box.re",
    dependencies: [],
  },
  {
    symbol: "_shape_box_reserve",
    sourceId: "shape.box.reserve",
    dependencies: [],
  },
  {
    symbol: "_shape_box_length",
    sourceId: "shape.box.length",
    dependencies: [{ symbol: "_shape_box_re" }, { symbol: "_shape_box_math" }],
  },
  {
    symbol: "_shape_box_preflight",
    sourceId: "shape.box.preflight",
    dependencies: [
      { symbol: "_shape_box_reserve" },
      { symbol: "_shape_box_length" },
      { symbol: "_cad_document_cast" },
    ],
  },
  {
    symbol: "_shape_box_plane_xy",
    sourceId: "shape.box.plane.xy",
    dependencies: [],
  },
  {
    symbol: "_shape_box_plane_xz",
    sourceId: "shape.box.plane.xz",
    dependencies: [],
  },
  {
    symbol: "_shape_box_plane_yz",
    sourceId: "shape.box.plane.yz",
    dependencies: [],
  },
  {
    symbol: "_shape_box_plane_token",
    sourceId: "shape.box.plane.token",
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_shape_box_plane_name",
    sourceId: "shape.box.plane.name",
    dependencies: [
      { symbol: "_shape_box_json" },
      { symbol: "_shape_box_plane_token" },
    ],
  },
  {
    symbol: "_shape_box_profile",
    sourceId: "shape.box.profile",
    dependencies: [],
  },
  {
    symbol: "_shape_box_ref",
    sourceId: "shape.box.reference",
    dependencies: [],
  },
  {
    symbol: "_shape_box_create",
    sourceId: "shape.box.create",
    dependencies: [
      { symbol: "_shape_box_reserve" },
      { symbol: "_shape_box_profile" },
      { symbol: "_shape_box_ref" },
      { symbol: "_cad_document_cast" },
      { symbol: "_cad_document_fusion" },
    ],
  },
];

const shapeBoxSources: readonly CadSourceReference[] = [
  {
    id: "shape.box.json",
    filename,
    symbol: "_shape_box_json",
    importName: "json",
  },
  {
    id: "shape.box.math",
    filename,
    symbol: "_shape_box_math",
    importName: "math",
  },
  {
    id: "shape.box.re",
    filename,
    symbol: "_shape_box_re",
    importName: "re",
  },
  ...(
    [
      ["shape.box.reserve", "_shape_box_reserve"],
      ["shape.box.length", "_shape_box_length"],
      ["shape.box.preflight", "_shape_box_preflight"],
      ["shape.box.plane.xy", "_shape_box_plane_xy"],
      ["shape.box.plane.xz", "_shape_box_plane_xz"],
      ["shape.box.plane.yz", "_shape_box_plane_yz"],
      ["shape.box.plane.token", "_shape_box_plane_token"],
      ["shape.box.plane.name", "_shape_box_plane_name"],
      ["shape.box.profile", "_shape_box_profile"],
      ["shape.box.reference", "_shape_box_ref"],
      ["shape.box.create", "_shape_box_create"],
    ] as const
  ).map(([id, symbol]) => ({ id, filename, symbol })),
];

type DataRecord = { readonly [key: string]: JsonValue };
type PlanePlan =
  | { readonly kind: "origin"; readonly symbol: string }
  | { readonly kind: "name"; readonly reference: string | DataRecord }
  | { readonly kind: "token"; readonly reference: DataRecord }
  | { readonly kind: "invalid" };

const isRecord = (value: JsonValue): value is DataRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const planePlan = (data: JsonValue): PlanePlan => {
  const record = isRecord(data) ? data : null;
  if (record === null || !Object.hasOwn(record, "plane"))
    return { kind: "origin", symbol: "_shape_box_plane_xy" };
  const plane = record["plane"];
  if (plane === undefined) return { kind: "invalid" };
  if (plane === "XY") return { kind: "origin", symbol: "_shape_box_plane_xy" };
  if (plane === "XZ") return { kind: "origin", symbol: "_shape_box_plane_xz" };
  if (plane === "YZ") return { kind: "origin", symbol: "_shape_box_plane_yz" };
  if (typeof plane === "string") return { kind: "name", reference: plane };
  if (isRecord(plane)) {
    const token = plane["token"];
    if (typeof token === "string" && token)
      return { kind: "token", reference: plane };
    const name = plane["name"];
    if (typeof name === "string" && name)
      return { kind: "name", reference: plane };
  }
  return { kind: "invalid" };
};

const shapeBoxPinPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const wrapperFor = (
  data: JsonValue,
  document: CadMethodBuildInput["document"]
): string => {
  const pin = JSON.stringify(document);
  if (!pin) throw new Error("shape.box requires an exact document pin");
  const pinPlan = shapeBoxPinPlan(document);
  const selectedPlane = planePlan(data);
  const dataLiteral = JSON.stringify(JSON.stringify(data));
  if (dataLiteral === undefined)
    throw new Error("shape.box input must be JSON serializable");
  const planeResolution =
    selectedPlane.kind === "origin"
      ? `plane = ${selectedPlane.symbol}(component)`
      : selectedPlane.kind === "name"
        ? `plane = _shape_box_plane_name(design, component, _cad_document_cast("object", json.loads(${JSON.stringify(JSON.stringify(selectedPlane.reference))})))`
        : selectedPlane.kind === "token"
          ? `plane = _shape_box_plane_token(design, component, _cad_document_cast("object", json.loads(${JSON.stringify(JSON.stringify(selectedPlane.reference))})))`
          : 'raise ValueError("Plane must be a native construction-plane reference")';
  return [
    "import adsk.core",
    "import json",
    "app = adsk.core.Application.get()",
    ...pinPlan.selectionLines({ pin }),
    "design = _cad_document_design(doc)",
    "component = design.rootComponent",
    `data = _cad_document_cast("object", json.loads(${dataLiteral}))`,
    "preflight = _shape_box_preflight(data, design.unitsManager, component)",
    "if isinstance(preflight, dict):",
    "    result = preflight",
    "else:",
    `    ${planeResolution}`,
    "    result = _shape_box_create(component, plane, data, preflight)",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "shape.box",
  resultMode: "none",
  roots: (input) => {
    const selectedPlane = planePlan(input.data);
    return [
      "_cad_document_design",
      "_shape_box_preflight",
      "_shape_box_create",
      ...(selectedPlane.kind === "origin" ? [selectedPlane.symbol] : []),
      ...(selectedPlane.kind === "name" ? ["_shape_box_plane_name"] : []),
      ...(selectedPlane.kind === "token" ? ["_shape_box_plane_token"] : []),
      ...shapeBoxPinPlan(input.document).roots,
    ];
  },
  conditions: (input) => shapeBoxPinPlan(input.document).conditions,
  definitions: [...cadDocumentPinDefinitions, ...shapeBoxDefinitions],
  sources: [...cadDocumentPinSources, ...shapeBoxSources],
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(
      ({ symbol }) =>
        symbol === "Callable" ||
        symbol === "_CadProducts" ||
        symbol === "_CadDocument"
    ),
  ],
  buildWrapper: ({ data, document }) => wrapperFor(data, document),
};
