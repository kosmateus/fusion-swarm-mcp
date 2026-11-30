import type { CadSourceDefinition, CadSourceReference } from "../../types";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
} from "./entity-context";

const filename = "src/cad/methods/shared/style-properties.py";
const sourceId = (symbol: string): string =>
  `shared.style-properties.${symbol}`;

const dependencies: Readonly<Record<string, readonly string[]>> = {
  _cad_style_property_color: [],
  _cad_style_property_xyz: [],
  _cad_style_property_named: [],
  _cad_style_property_value_shape: ["_cad_cast", "_style_math"],
  _cad_style_property_type: ["_cad_cast", "adsk"],
  _cad_style_property_units: [],
  adsk: [],
  _style_math: [],
};

export const cadStylePropertyValueDefinitions: readonly CadSourceDefinition[] =
  [
    ...cadEntityContextDefinitions.filter(
      ({ symbol }) => symbol === "_cad_cast"
    ),
    ...Object.entries(dependencies).map(([symbol, requires]) => ({
      symbol,
      sourceId: sourceId(symbol),
      dependencies: requires.map((dependency) => ({ symbol: dependency })),
    })),
  ];

export const cadStylePropertyValueSources: readonly CadSourceReference[] = [
  ...cadEntityContextSources.filter(({ symbol }) => symbol === "_cad_cast"),
  ...Object.keys(dependencies).map((symbol) => ({
    id: sourceId(symbol),
    filename,
    symbol,
    ...(symbol === "_style_math" ? { importName: "math" } : {}),
    ...(symbol === "adsk" ? { importName: "adsk.core" } : {}),
  })),
];

export const cadStylePropertyValueTypingSources: readonly CadSourceReference[] =
  [
    {
      id: sourceId("typing.protocol"),
      filename,
      symbol: "_CAD_STYLE_PROPERTY_PROTOCOL",
      importName: "typing.Protocol",
    },
    ...[
      "_CadStylePropertyColor",
      "_CadStylePropertyNamed",
      "_CadStylePropertyTyped",
      "_CadStylePropertyXYZ",
      "_CadStylePropertyCaster",
      "_CadStylePropertyUnits",
    ].map((symbol) => ({
      id: sourceId(`typing.${symbol}`),
      filename,
      symbol,
      guard: "_CAD_STYLE_PROPERTY_TYPE_CHECKING",
    })),
  ];

/**
 * Value projection only. The method's observed planner must bind this shape to
 * the actual resource and revalidate it before projecting; it is not a public
 * input or permission to infer a copied resource's shape from its source.
 */
export const cadStylePropertyValuePlan = (
  shape: unknown
): {
  readonly roots: readonly string[];
  readonly project: (value: string) => string;
} => {
  switch (shape) {
    case "null":
    case "boolean":
    case "number":
    case "string":
      return { roots: [], project: (value) => value };
    case "color":
      return {
        roots: ["_cad_style_property_color"],
        project: (value) => `_cad_style_property_color(${value})`,
      };
    case "Point3D":
    case "Vector3D":
      return {
        roots: ["_cad_style_property_xyz"],
        project: (value) =>
          `_cad_style_property_xyz(${value}, ${JSON.stringify(shape)})`,
      };
    case "named":
      return {
        roots: ["_cad_style_property_named"],
        project: (value) => `_cad_style_property_named(${value})`,
      };
    case "repr":
      return { roots: [], project: (value) => `str(${value})` };
    default:
      throw new Error("Unsupported observed style property value shape.");
  }
};
