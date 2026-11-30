import type { CadSourceDefinition, CadSourceReference } from "../../types";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
} from "./entity-context";

const filename = "src/cad/methods/shared/style-properties.py";
const sourceId = (symbol: string): string =>
  `shared.style-properties.${symbol}`;

export interface CadStylePropertyShape {
  readonly id: string;
  readonly type: string;
  readonly pythonClass: string;
  readonly objectType: string;
  readonly units: boolean;
  readonly texture: boolean;
  readonly limits: boolean;
  readonly valueShape: string | null;
  readonly valueClass: string | null;
  readonly valueObjectType: string | null;
}

const propertyTypes = new Set([
  "Property",
  "FloatProperty",
  "IntegerProperty",
  "BooleanProperty",
  "StringProperty",
  "ColorProperty",
  "ChoiceProperty",
  "AppearanceTextureProperty",
]);
const valueShapes = new Set([
  "null",
  "color",
  "Point3D",
  "Vector3D",
  "boolean",
  "number",
  "string",
  "named",
  "repr",
]);

/** Decode only broker-bound observation output, never a client shape assertion. */
export const decodeCadStylePropertyShapes = (
  value: unknown
): readonly CadStylePropertyShape[] => {
  const invalid = (): never => {
    throw new Error("Invalid observed style property shape.");
  };
  if (!Array.isArray(value)) return invalid();
  const ids = new Set<string>();
  return Object.freeze(
    value.map((item: unknown): CadStylePropertyShape => {
      if (item === null || typeof item !== "object" || Array.isArray(item))
        return invalid();
      const fields = item as Record<string, unknown>;
      const keys = [
        "id",
        "type",
        "pythonClass",
        "objectType",
        "units",
        "texture",
        "limits",
        "valueShape",
        "valueClass",
        "valueObjectType",
      ];
      if (
        Object.keys(fields).length !== keys.length ||
        keys.some((key) => !Object.hasOwn(fields, key))
      )
        return invalid();
      const {
        id,
        type,
        pythonClass,
        objectType,
        units,
        texture,
        limits,
        valueShape,
        valueClass,
        valueObjectType,
      } = fields;
      if (
        typeof id !== "string" ||
        !id ||
        ids.has(id) ||
        typeof type !== "string" ||
        !propertyTypes.has(type) ||
        typeof pythonClass !== "string" ||
        !pythonClass ||
        typeof objectType !== "string" ||
        !objectType ||
        typeof units !== "boolean" ||
        typeof texture !== "boolean" ||
        typeof limits !== "boolean" ||
        (valueShape !== null &&
          (typeof valueShape !== "string" || !valueShapes.has(valueShape))) ||
        (valueClass !== null &&
          (typeof valueClass !== "string" || !valueClass)) ||
        (valueObjectType !== null && typeof valueObjectType !== "string") ||
        (valueShape === null &&
          (valueClass !== null || valueObjectType !== null)) ||
        (valueShape !== null && valueClass === null)
      )
        return invalid();
      ids.add(id);
      return Object.freeze({
        id,
        type,
        pythonClass,
        objectType,
        units,
        texture,
        limits,
        valueShape,
        valueClass,
        valueObjectType,
      });
    })
  );
};

const dependencies: Readonly<Record<string, readonly string[]>> = {
  _cad_style_property_color: [],
  _cad_style_property_sdk_color: ["adsk"],
  _cad_style_property_sdk_point: ["adsk"],
  _cad_style_property_sdk_vector: ["adsk"],
  _cad_style_property_xyz: [],
  _cad_style_property_named: [],
  _cad_style_property_value_shape: ["_cad_cast", "_style_math"],
  _cad_style_property_type: ["_cad_cast", "adsk"],
  _cad_style_property_units: [],
  _cad_style_property_float_units: ["adsk"],
  _cad_style_property_shape: [
    "_cad_cast",
    "_cad_style_property_type",
    "_cad_style_property_value_shape",
  ],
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
      "_CadStylePropertyValue",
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
  shape: unknown,
  valueClass?: string
): {
  readonly roots: readonly string[];
  readonly project: (value: string) => string;
} => {
  const sdkValueClasses: Readonly<Record<string, readonly [string, string]>> = {
    "adsk.core.Color": ["color", "_cad_style_property_sdk_color"],
    "adsk.core.Point3D": ["Point3D", "_cad_style_property_sdk_point"],
    "adsk.core.Vector3D": ["Vector3D", "_cad_style_property_sdk_vector"],
  };
  const sdk =
    valueClass !== undefined && Object.hasOwn(sdkValueClasses, valueClass)
      ? sdkValueClasses[valueClass]
      : undefined;
  if (sdk !== undefined) {
    if (shape !== sdk[0])
      throw new Error("Observed SDK value class and shape disagree.");
    return { roots: [sdk[1]], project: (value) => `${sdk[1]}(${value})` };
  }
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

/**
 * Select the historical result fields after the method has checked resource,
 * collection and property identity against its bound observation. The supplied
 * expressions must already have the observed SDK property/value types.
 */
export const cadStylePropertyInfoPlan = (
  observation: CadStylePropertyShape
): {
  readonly roots: readonly string[];
  readonly propertyType: string;
  readonly project: (property: string, value?: string) => string;
} => {
  const shape = decodeCadStylePropertyShapes([observation])[0]!;
  const value =
    shape.valueShape === null
      ? undefined
      : cadStylePropertyValuePlan(
          shape.valueShape,
          shape.valueClass ?? undefined
        );
  const units =
    shape.type === "FloatProperty"
      ? "_cad_style_property_float_units"
      : "_cad_style_property_units";
  return {
    roots: [...(value?.roots ?? []), ...(shape.units ? [units] : [])],
    propertyType: `adsk.core.${shape.type}`,
    project: (property, observedValue) => {
      if (value && observedValue === undefined)
        throw new Error("Observed property value expression is required.");
      return `{${[
        `"id": ${property}.id`,
        `"name": ${property}.name`,
        `"isReadOnly": ${property}.isReadOnly`,
        `"type": ${JSON.stringify(shape.type)}`,
        ...(shape.units ? [`"units": ${units}(${property})`] : []),
        ...(value ? [`"value": ${value.project(observedValue!)}`] : []),
        ...(shape.texture
          ? [`"hasConnectedTexture": ${property}.hasConnectedTexture`]
          : []),
        ...(shape.limits ? [`"hasLimits": ${property}.hasLimits`] : []),
      ].join(", ")}}`;
    },
  };
};

/** Recheck the observed value capability before a specialized projection. */
export const cadStylePropertyValueGuardPlan = (
  observation: CadStylePropertyShape
): {
  readonly roots: readonly string[];
  readonly condition: (value: string) => string;
} => {
  const shape = decodeCadStylePropertyShapes([observation])[0]!;
  if (shape.valueShape === null)
    throw new Error("A missing property value has no value guard.");
  const primitive: Readonly<Record<string, readonly [string, string]>> = {
    "builtins.NoneType": ["null", "None"],
    "builtins.bool": ["boolean", "bool"],
    "builtins.int": ["number", "int"],
    "builtins.float": ["number", "float"],
    "builtins.str": ["string", "str"],
  };
  const scalar =
    shape.valueClass !== null && Object.hasOwn(primitive, shape.valueClass)
      ? primitive[shape.valueClass]
      : undefined;
  if (scalar) {
    const nonfinite =
      shape.valueClass === "builtins.float" && shape.valueShape === "repr";
    if (shape.valueShape !== scalar[0] && !nonfinite)
      throw new Error("Observed primitive value class and shape disagree.");
    const numeric = shape.valueShape === "number" || nonfinite;
    return {
      roots: numeric ? ["_style_math"] : [],
      condition: (value) =>
        [
          scalar[1] === "None"
            ? `${value} is None`
            : `type(${value}) is ${scalar[1]}`,
          ...(numeric
            ? [`${nonfinite ? "not " : ""}_style_math.isfinite(${value})`]
            : []),
        ].join(" and "),
    };
  }
  const sdkShapes: Readonly<Record<string, string>> = {
    "adsk.core.Color": "color",
    "adsk.core.Point3D": "Point3D",
    "adsk.core.Vector3D": "Vector3D",
  };
  const sdkShape =
    shape.valueClass !== null && Object.hasOwn(sdkShapes, shape.valueClass)
      ? sdkShapes[shape.valueClass]
      : undefined;
  if (sdkShape !== undefined && sdkShape !== shape.valueShape)
    throw new Error("Observed SDK value class and shape disagree.");
  return {
    roots: sdkShape === undefined ? ["_cad_style_property_value_shape"] : [],
    condition: (value) =>
      [
        `type(${value}).__module__ + "." + type(${value}).__qualname__ == ${JSON.stringify(shape.valueClass)}`,
        ...(sdkShape === undefined
          ? [
              `_cad_style_property_value_shape(${value}) == ${JSON.stringify(shape.valueShape)}`,
            ]
          : []),
        ...(shape.valueObjectType !== null
          ? [`${value}.objectType == ${JSON.stringify(shape.valueObjectType)}`]
          : []),
      ].join(" and "),
  };
};
