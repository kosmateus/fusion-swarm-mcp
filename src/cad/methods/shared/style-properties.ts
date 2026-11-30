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
  readonly name: string;
  readonly type: string;
  readonly pythonClass: string;
  readonly objectType: string;
  readonly units: boolean;
  readonly texture: boolean;
  readonly limits: boolean;
  readonly valueShape: string | null;
  readonly valueClass: string | null;
  readonly valueObjectType: string | null;
  readonly valueObjectTypePresent: boolean;
}

export interface CadStylePropertyObservation {
  readonly documentCreationId: string;
  readonly resourceId: string;
  readonly resourceName: string;
  readonly propertyCount: number;
  readonly properties: readonly CadStylePropertyShape[];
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
        "name",
        "type",
        "pythonClass",
        "objectType",
        "units",
        "texture",
        "limits",
        "valueShape",
        "valueClass",
        "valueObjectType",
        "valueObjectTypePresent",
      ];
      if (
        Object.keys(fields).length !== keys.length ||
        keys.some((key) => !Object.hasOwn(fields, key))
      )
        return invalid();
      const {
        id,
        name,
        type,
        pythonClass,
        objectType,
        units,
        texture,
        limits,
        valueShape,
        valueClass,
        valueObjectType,
        valueObjectTypePresent,
      } = fields;
      if (
        typeof id !== "string" ||
        !id ||
        ids.has(id) ||
        typeof name !== "string" ||
        typeof type !== "string" ||
        !propertyTypes.has(type) ||
        typeof pythonClass !== "string" ||
        !pythonClass ||
        typeof objectType !== "string" ||
        !objectType ||
        typeof units !== "boolean" ||
        typeof texture !== "boolean" ||
        typeof limits !== "boolean" ||
        typeof valueObjectTypePresent !== "boolean" ||
        (valueShape !== null &&
          (typeof valueShape !== "string" || !valueShapes.has(valueShape))) ||
        (valueClass !== null &&
          (typeof valueClass !== "string" || !valueClass)) ||
        (valueObjectType !== null && typeof valueObjectType !== "string") ||
        (valueShape === null &&
          (valueClass !== null ||
            valueObjectType !== null ||
            valueObjectTypePresent)) ||
        (valueShape !== null && valueClass === null) ||
        valueObjectTypePresent !== (valueObjectType !== null) ||
        (valueShape === "color" && valueObjectTypePresent)
      )
        return invalid();
      ids.add(id);
      return Object.freeze({
        id,
        name,
        type,
        pythonClass,
        objectType,
        units,
        texture,
        limits,
        valueShape,
        valueClass,
        valueObjectType,
        valueObjectTypePresent,
      });
    })
  );
};

/** Decode broker-bound observation output and bind it to the exact pinned document. */
export const decodeCadStylePropertyObservation = (
  value: unknown,
  expectedDocumentCreationId: string
): CadStylePropertyObservation => {
  const invalid = (): never => {
    throw new Error("Invalid observed style property resource.");
  };
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !expectedDocumentCreationId
  )
    return invalid();
  const fields = value as Record<string, unknown>;
  const keys = [
    "documentCreationId",
    "resourceId",
    "resourceName",
    "propertyCount",
    "properties",
  ];
  if (
    Object.keys(fields).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(fields, key))
  )
    return invalid();
  const {
    documentCreationId,
    resourceId,
    resourceName,
    propertyCount,
    properties,
  } = fields;
  if (
    documentCreationId !== expectedDocumentCreationId ||
    typeof resourceId !== "string" ||
    !resourceId ||
    typeof resourceName !== "string" ||
    !resourceName ||
    !Number.isSafeInteger(propertyCount) ||
    (propertyCount as number) < 0 ||
    !Array.isArray(properties) ||
    properties.length !== propertyCount
  )
    return invalid();
  return Object.freeze({
    documentCreationId,
    resourceId,
    resourceName,
    propertyCount: propertyCount as number,
    properties: decodeCadStylePropertyShapes(properties),
  });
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
  _cad_style_property_collection_shape: ["_cad_style_property_shape"],
  _cad_style_property_resource_shape: ["_cad_style_property_collection_shape"],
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
      id: sourceId("typing.adsk.core"),
      filename,
      symbol: "adsk",
      importName: "adsk.core",
    },
    {
      id: sourceId("typing.protocol"),
      filename,
      symbol: "_CAD_STYLE_PROPERTY_PROTOCOL",
      importName: "typing.Protocol",
    },
    ...[
      "_CadStylePropertyCollection",
      "_CadStylePropertyColor",
      "_CadStylePropertyNamed",
      "_CadStylePropertyResource",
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
  readonly project: (
    property: string,
    value?: string,
    unitsProperty?: string
  ) => string;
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
    project: (property, observedValue, unitsProperty = property) => {
      if (value && observedValue === undefined)
        throw new Error("Observed property value expression is required.");
      return `{${[
        `"id": ${property}.id`,
        `"name": ${property}.name`,
        `"isReadOnly": ${property}.isReadOnly`,
        `"type": ${JSON.stringify(shape.type)}`,
        ...(shape.units
          ? [
              `"units": ${units}(${shape.type === "FloatProperty" ? property : unitsProperty})`,
            ]
          : []),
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
    roots: [
      ...(sdkShape === undefined ? ["_cad_style_property_value_shape"] : []),
      ...(shape.valueObjectTypePresent ? ["_cad_cast"] : []),
    ],
    condition: (value) =>
      [
        `type(${value}).__module__ + "." + type(${value}).__qualname__ == ${JSON.stringify(shape.valueClass)}`,
        ...(sdkShape === "color"
          ? [
              `hasattr(${value}, "red") and hasattr(${value}, "green") and hasattr(${value}, "blue")`,
            ]
          : []),
        ...(sdkShape === undefined
          ? [
              `_cad_style_property_value_shape(${value}) == ${JSON.stringify(shape.valueShape)}`,
            ]
          : []),
        ...(shape.valueShape !== "color"
          ? [
              shape.valueObjectTypePresent
                ? `hasattr(${value}, "objectType") and _cad_cast("_CadStylePropertyTyped", ${value}).objectType == ${JSON.stringify(shape.valueObjectType)}`
                : `not hasattr(${value}, "objectType")`,
            ]
          : []),
      ].join(" and "),
  };
};

/**
 * Build the smallest readback for a broker-bound copy observation. The
 * observation binds document CID, resource ID and name, ordered collection
 * members, property identity and each property's value capabilities.
 */
export const cadStylePropertyObservedPlan = (
  observation: CadStylePropertyObservation,
  expectedDocumentCreationId: string
): {
  readonly roots: readonly string[];
  readonly code: (document: string, resource: string) => string;
} => {
  const bound = decodeCadStylePropertyObservation(
    observation,
    expectedDocumentCreationId
  );
  const propertyPlans = bound.properties.map((shape) => ({
    shape,
    info: cadStylePropertyInfoPlan(shape),
    valueGuard:
      shape.valueShape === null
        ? undefined
        : cadStylePropertyValueGuardPlan(shape),
  }));
  const valueType = (shape: CadStylePropertyShape): string | undefined => {
    const knownClasses: Readonly<Record<string, string>> = {
      "builtins.bool": "bool",
      "builtins.int": "int",
      "builtins.float": "float",
      "builtins.str": "str",
      "adsk.core.Color": "adsk.core.Color",
      "adsk.core.Point3D": "adsk.core.Point3D",
      "adsk.core.Vector3D": "adsk.core.Vector3D",
    };
    const known = shape.valueClass ? knownClasses[shape.valueClass] : undefined;
    if (known !== undefined) return known;
    switch (shape.valueShape) {
      case "color":
        return "_CadStylePropertyColor";
      case "Point3D":
      case "Vector3D":
        return "_CadStylePropertyXYZ";
      case "named":
        return "_CadStylePropertyNamed";
      case "null":
        return undefined;
      default:
        return "object";
    }
  };
  const propertyTypeNames = [...propertyTypes].filter(
    (type) => type !== "Property"
  );
  const typeIndices = bound.properties
    .map(({ type }) => propertyTypeNames.indexOf(type))
    .filter((index) => index >= 0);
  const typeNamesToCheck = bound.properties.some(
    ({ type }) => type === "Property"
  )
    ? propertyTypeNames
    : propertyTypeNames.slice(0, Math.max(-1, ...typeIndices) + 1);
  const valueGuardRoots = new Set<string>();
  for (const { valueGuard } of propertyPlans)
    valueGuard?.roots.forEach((root) => valueGuardRoots.add(root));
  const roots = [
    ...(bound.properties.length > 0
      ? ["adsk", "_cad_cast", "_cad_style_property_type"]
      : []),
    ...propertyPlans.flatMap(({ info }) => info.roots),
    ...valueGuardRoots,
  ];
  return {
    roots: Object.freeze([...new Set(roots)]),
    code: (document, resource) => {
      const lines = [
        `if ${document}.creationId != ${JSON.stringify(bound.documentCreationId)}:`,
        '    raise RuntimeError("Observed style property document changed.")',
        `_cad_style_resource_id = ${resource}.id`,
        `_cad_style_resource_name = ${resource}.name`,
        `if _cad_style_resource_id != ${JSON.stringify(bound.resourceId)} or _cad_style_resource_name != ${JSON.stringify(bound.resourceName)}:`,
        '    raise RuntimeError("Observed style property resource changed.")',
        `_cad_style_properties = ${resource}.materialProperties`,
        `if _cad_style_properties.count != ${bound.propertyCount}:`,
        '    raise RuntimeError("Observed style property collection changed.")',
      ];
      if (bound.properties.length > 0) {
        lines.push(
          `_cad_style_property_type_names = (${typeNamesToCheck.map((name) => JSON.stringify(name)).join(", ")}${typeNamesToCheck.length === 1 ? "," : ""})`
        );
      }
      const projected: string[] = [];
      const propertyGuards: string[] = [];
      for (const [
        index,
        { shape, info, valueGuard },
      ] of propertyPlans.entries()) {
        const property = `_cad_style_property_${index}`;
        const typedProperty = `_cad_style_property_typed_${index}`;
        const guardFunction = `_cad_style_property_guard_${index}`;
        const castType =
          shape.type === "Property"
            ? "adsk.core.Property"
            : `adsk.core.${shape.type}`;
        const conditions = [
          `property.id == ${JSON.stringify(shape.id)}`,
          `property.name == ${JSON.stringify(shape.name)}`,
          `type(property).__name__ == ${JSON.stringify(shape.pythonClass)}`,
          `property.objectType == ${JSON.stringify(shape.objectType)}`,
          `hasattr(type(property), "units") is ${shape.units ? "True" : "False"}`,
          `hasattr(property, "hasConnectedTexture") is ${shape.texture ? "True" : "False"}`,
          `hasattr(property, "hasLimits") is ${shape.limits ? "True" : "False"}`,
          `hasattr(property, "value") is ${shape.valueShape === null ? "False" : "True"}`,
        ];
        lines.push(
          `def ${guardFunction}(property: "adsk.core.Property") -> bool:`,
          `    if not (${conditions.join(" and ")}):`,
          "        return False",
          `    if _cad_style_property_type(property, _cad_style_property_type_names) != ${JSON.stringify(shape.type)}:`,
          "        return False"
        );
        let projectedValue: string | undefined;
        if (shape.valueShape !== null && valueGuard !== undefined) {
          const typedValue = valueType(shape);
          const rawValue = `_cad_cast("_CadStylePropertyValue", property).value`;
          const value = `_cad_style_property_guard_value_${index}`;
          lines.push(
            `    ${value} = ${typedValue === undefined ? rawValue : `_cad_cast(${JSON.stringify(typedValue)}, ${rawValue})`}`,
            `    if not (${valueGuard.condition(value)}):`,
            "        return False"
          );
          projectedValue = `_cad_cast("_CadStylePropertyValue", ${typedProperty}).value`;
          if (typedValue !== undefined)
            projectedValue = `_cad_cast(${JSON.stringify(typedValue)}, ${projectedValue})`;
        }
        lines.push("    return True", "");
        propertyGuards.push(guardFunction);
        lines.push(
          `${property} = _cad_style_properties.item(${index})`,
          `${typedProperty} = _cad_cast(${JSON.stringify(castType)}, ${property})`
        );
        const unitsProperty =
          shape.units && shape.type !== "FloatProperty"
            ? `_cad_cast("_CadStylePropertyUnits", ${typedProperty})`
            : typedProperty;
        projected.push(
          info.project(typedProperty, projectedValue, unitsProperty)
        );
      }
      if (propertyGuards.length > 0) {
        const guardTuple = `(${propertyGuards.join(", ")}${propertyGuards.length === 1 ? "," : ""})`;
        lines.push(
          `_cad_style_property_guards = ${guardTuple}`,
          "if not all(guard(_cad_style_properties.item(index)) for index, guard in enumerate(_cad_style_property_guards)):",
          '    raise RuntimeError("Observed style property identity or value changed.")'
        );
      }
      lines.push(
        `_mcp_result = {"id": _cad_style_resource_id, "name": _cad_style_resource_name, "properties": [${projected.join(", ")}]}`,
        `_cad_style_properties_final = ${resource}.materialProperties`,
        `if ${document}.creationId != ${JSON.stringify(bound.documentCreationId)} or ${resource}.id != ${JSON.stringify(bound.resourceId)} or ${resource}.name != ${JSON.stringify(bound.resourceName)} or _cad_style_properties.count != ${bound.propertyCount} or _cad_style_properties_final.count != ${bound.propertyCount}:`,
        '    raise RuntimeError("Observed style property resource changed during projection.")'
      );
      if (propertyGuards.length > 0) {
        lines.push(
          "if not all(guard(_cad_style_properties_final.item(index)) for index, guard in enumerate(_cad_style_property_guards)):",
          '    raise RuntimeError("Observed style property identity or value changed during projection.")'
        );
      }
      return `${lines.join("\n")}\n`;
    },
  };
};
