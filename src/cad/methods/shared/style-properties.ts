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
  _cad_style_property_owned_resource: [
    "_cad_style_property_fusion",
    "_cad_cast",
    "_CAD_STYLE_PROPERTY_CALLABLE",
  ],
  adsk: [],
  _cad_style_property_fusion: [],
  _CAD_STYLE_PROPERTY_CALLABLE: [],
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
    ...(symbol === "_cad_style_property_fusion"
      ? { importName: "adsk.fusion" }
      : {}),
    ...(symbol === "_CAD_STYLE_PROPERTY_CALLABLE"
      ? { importName: "collections.abc.Callable" }
      : {}),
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
      "_CadStylePropertyCollection",
      "_CadStylePropertyMaterialCollection",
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
  readonly project: (fields: {
    readonly id: string;
    readonly name: string;
    readonly isReadOnly: string;
    readonly type?: string;
    readonly units?: string;
    readonly value?: string;
    readonly texture?: string;
    readonly limits?: string;
  }) => string;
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
    project: (fields) => {
      if (shape.units && fields.units === undefined)
        throw new Error("Observed property units expression is required.");
      if (value && fields.value === undefined)
        throw new Error("Observed property value expression is required.");
      if (shape.texture && fields.texture === undefined)
        throw new Error("Observed property texture expression is required.");
      if (shape.limits && fields.limits === undefined)
        throw new Error("Observed property limits expression is required.");
      return `{${[
        `"id": ${fields.id}`,
        `"name": ${fields.name}`,
        `"isReadOnly": ${fields.isReadOnly}`,
        `"type": ${fields.type ?? JSON.stringify(shape.type)}`,
        ...(shape.units ? [`"units": ${fields.units}`] : []),
        ...(value ? [`"value": ${fields.value}`] : []),
        ...(shape.texture ? [`"hasConnectedTexture": ${fields.texture}`] : []),
        ...(shape.limits ? [`"hasLimits": ${fields.limits}`] : []),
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
  if (
    (shape.valueShape === "Point3D" || shape.valueShape === "Vector3D") &&
    (!shape.valueObjectTypePresent ||
      shape.valueObjectType?.split("::").at(-1) !== shape.valueShape)
  )
    throw new Error("Observed typed value object type and shape disagree.");
  if (
    (shape.valueShape === "named" || shape.valueShape === "repr") &&
    shape.valueObjectTypePresent &&
    ["Point3D", "Vector3D"].includes(
      shape.valueObjectType?.split("::").at(-1) ?? ""
    )
  )
    throw new Error(
      "Observed structural value object type and shape disagree."
    );
  return {
    roots:
      shape.valueShape === "number" || shape.valueShape === "repr"
        ? ["_style_math"]
        : [],
    condition: (value) => {
      const hasRgb = `hasattr(${value}, "red") and hasattr(${value}, "green") and hasattr(${value}, "blue")`;
      const observedObjectType = shape.valueObjectTypePresent
        ? `getattr(${value}, "objectType", None) == ${JSON.stringify(shape.valueObjectType)}`
        : `not hasattr(${value}, "objectType")`;
      const precedence =
        shape.valueShape === "color"
          ? []
          : [
              `not (${hasRgb})`,
              observedObjectType,
              ...(shape.valueShape === "number"
                ? [
                    `isinstance(${value}, (int, float)) and _style_math.isfinite(${value})`,
                  ]
                : shape.valueShape === "repr"
                  ? [
                      `not (isinstance(${value}, (int, float)) and _style_math.isfinite(${value}))`,
                    ]
                  : []),
              ...(shape.valueShape === "repr"
                ? [
                    `not (hasattr(${value}, "name") and hasattr(${value}, "value"))`,
                  ]
                : []),
            ];
      return [
        `type(${value}).__module__ + "." + type(${value}).__qualname__ == ${JSON.stringify(shape.valueClass)}`,
        ...precedence,
      ].join(" and ");
    },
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
): CadStylePropertyProjectionPlan =>
  stylePropertyProjectionPlan({
    kind: "owned",
    ...decodeCadStylePropertyObservation(
      observation,
      expectedDocumentCreationId
    ),
  });

interface CadStylePropertyProjectionPlan {
  readonly roots: readonly string[];
  readonly code: (binding: string) => string;
}

/**
 * Project a captured collection, not an existing resource identified by ID.
 * The method wrapper must establish and recheck document/resource ownership;
 * this plan checks ordered property identity, capabilities, count and values.
 * The binding is a private host-selected Python variable, never caller code.
 */
export const cadStylePropertyCollectionPlan = (
  shapes: readonly CadStylePropertyShape[]
): CadStylePropertyProjectionPlan => {
  const properties = decodeCadStylePropertyShapes(shapes);
  return stylePropertyProjectionPlan({
    kind: "collection",
    properties,
    propertyCount: properties.length,
  });
};

type StylePropertyProjectionBinding =
  | ({ readonly kind: "owned" } & CadStylePropertyObservation)
  | {
      readonly kind: "collection";
      readonly propertyCount: number;
      readonly properties: readonly CadStylePropertyShape[];
    };

const stylePropertyProjectionPlan = (
  bound: StylePropertyProjectionBinding
): {
  readonly roots: readonly string[];
  readonly code: (document: string) => string;
} => {
  const propertyTypesInOrder = [...propertyTypes].filter(
    (type) => type !== "Property"
  );
  const valueType = (shape: CadStylePropertyShape): string | undefined => {
    const sdkTypes: Readonly<Record<string, string>> = {
      "adsk.core.Color": "adsk.core.Color",
      "adsk.core.Point3D": "adsk.core.Point3D",
      "adsk.core.Vector3D": "adsk.core.Vector3D",
    };
    if (shape.valueClass && Object.hasOwn(sdkTypes, shape.valueClass))
      return sdkTypes[shape.valueClass];
    switch (shape.valueShape) {
      case "color":
        return "_CadStylePropertyColor";
      case "Point3D":
      case "Vector3D":
        return "_CadStylePropertyXYZ";
      case "named":
        return "_CadStylePropertyNamed";
      default:
        return undefined;
    }
  };
  const readers = new Map<
    string,
    {
      readonly index: number;
      readonly shape: CadStylePropertyShape;
      readonly info: ReturnType<typeof cadStylePropertyInfoPlan>;
      readonly valueGuard?: ReturnType<typeof cadStylePropertyValueGuardPlan>;
      readonly typeNames: readonly string[];
      readonly exactSdkType: boolean;
    }
  >();
  const rows = bound.properties.map((shape) => {
    // Autodesk identifies a concrete object's actual class by objectType.
    // Exact sibling SDK classes cannot win another sibling's cast first.
    // Unknown/subclass observations still retain canonical cast precedence.
    const exactSdkType =
      shape.type !== "Property" &&
      shape.pythonClass === shape.type &&
      shape.objectType === `adsk::core::${shape.type}`;
    const typeNames = exactSdkType
      ? []
      : shape.type === "Property"
        ? propertyTypesInOrder
        : propertyTypesInOrder.slice(
            0,
            propertyTypesInOrder.indexOf(shape.type) + 1
          );
    const key = JSON.stringify([
      typeNames,
      exactSdkType ? shape.type : null,
      shape.units && shape.type === "FloatProperty"
        ? "_cad_style_property_float_units"
        : "_cad_style_property_units",
      shape.type === "Property",
      shape.units,
      shape.texture,
      shape.limits,
      shape.valueShape,
      shape.valueClass,
      shape.valueObjectType,
      shape.valueObjectTypePresent,
    ]);
    let reader = readers.get(key);
    if (reader === undefined) {
      reader = {
        index: readers.size,
        shape,
        typeNames,
        exactSdkType,
        info: cadStylePropertyInfoPlan(shape),
        ...(shape.valueShape === null
          ? {}
          : { valueGuard: cadStylePropertyValueGuardPlan(shape) }),
      };
      readers.set(key, reader);
    }
    return {
      id: shape.id,
      name: shape.name,
      type: shape.type,
      pythonClass: shape.pythonClass,
      objectType: shape.objectType,
      readerIndex: reader.index,
    };
  });
  const readerPlans = [...readers.values()];
  const readerRoots = new Set<string>(
    bound.kind === "owned"
      ? [
          "_cad_style_property_owned_resource",
          "_cad_cast",
          "_CAD_STYLE_PROPERTY_CALLABLE",
        ]
      : []
  );
  if (readerPlans.length > 0) {
    readerRoots.add("adsk");
    readerRoots.add("_cad_cast");
    if (readerPlans.some(({ exactSdkType }) => exactSdkType))
      readerRoots.add("_CAD_STYLE_PROPERTY_CALLABLE");
    if (readerPlans.some(({ typeNames }) => typeNames.length > 0))
      readerRoots.add("_cad_style_property_type");
  }
  for (const { shape, info, valueGuard } of readerPlans) {
    info.roots.forEach((root) => readerRoots.add(root));
    valueGuard?.roots.forEach((root) => readerRoots.add(root));
    if (valueType(shape)?.startsWith("_CadStyleProperty"))
      readerRoots.add("_cad_cast");
  }
  return {
    roots: Object.freeze([...readerRoots]),
    code: (document) => {
      if (bound.kind === "collection") {
        if (
          !/^_[A-Za-z][A-Za-z0-9_]*$/.test(document) ||
          document.startsWith("_cad_style_")
        )
          throw new Error("Invalid captured style collection binding.");
        if (bound.propertyCount === 0)
          return [
            `if ${document}.count != 0:`,
            '    raise RuntimeError("Observed style property collection changed.")',
            "_cad_style_property_snapshots: list[dict[str, object]] = []",
            "",
          ].join("\n");
      }
      const lines: string[] = [];
      for (const {
        index,
        shape,
        info,
        valueGuard,
        typeNames,
        exactSdkType,
      } of readerPlans) {
        lines.push(
          `def _cad_style_property_read_${index}(property: "adsk.core.Property", expected_id: str, expected_name: str, expected_type: str, expected_python_class: str, expected_object_type: str) -> dict[str, object] | None:`
        );
        lines.push(
          "    _cad_style_property_id = property.id",
          "    _cad_style_property_name = property.name",
          "    _cad_style_property_class = type(property).__name__",
          "    _cad_style_property_object_type = property.objectType",
          "    if _cad_style_property_id != expected_id or _cad_style_property_name != expected_name or _cad_style_property_class != expected_python_class or _cad_style_property_object_type != expected_object_type:",
          "        return None",
          `    if hasattr(type(property), "units") is not ${shape.units ? "True" : "False"}:`,
          "        return None"
        );
        if (typeNames.length > 0)
          lines.push(
            `    if _cad_style_property_type(property, (${typeNames.map((name) => JSON.stringify(name)).join(", ")}${typeNames.length === 1 ? "," : ""})) != expected_type:`,
            "        return None"
          );
        if (exactSdkType)
          lines.push(
            `    if _cad_cast("_CAD_STYLE_PROPERTY_CALLABLE[[object], adsk.core.${shape.type} | None]", adsk.core.${shape.type}.cast)(property) is None:`,
            "        return None"
          );
        lines.push(
          `    _cad_style_property_typed = _cad_cast(${JSON.stringify(shape.type === "Property" ? "_CadStylePropertyValue" : `adsk.core.${shape.type}`)}, property)`
        );
        if (shape.texture) {
          lines.push(
            "    _cad_style_property_texture = _cad_style_property_typed.hasConnectedTexture"
          );
        } else {
          lines.push(
            '    if hasattr(_cad_style_property_typed, "hasConnectedTexture"):',
            "        return None"
          );
        }
        if (shape.limits) {
          lines.push(
            "    _cad_style_property_limits = _cad_style_property_typed.hasLimits"
          );
        } else {
          lines.push(
            '    if hasattr(_cad_style_property_typed, "hasLimits"):',
            "        return None"
          );
        }
        lines.push(
          "    _cad_style_property_read_only = _cad_style_property_typed.isReadOnly"
        );
        const fields: {
          id: string;
          name: string;
          isReadOnly: string;
          type: string;
          units?: string;
          value?: string;
          texture?: string;
          limits?: string;
        } = {
          id: "_cad_style_property_id",
          name: "_cad_style_property_name",
          isReadOnly: "_cad_style_property_read_only",
          type: "expected_type",
        };
        if (shape.units) {
          const unitsHelper =
            shape.type === "FloatProperty"
              ? "_cad_style_property_float_units"
              : "_cad_style_property_units";
          lines.push(
            `    _cad_style_property_units_value = ${unitsHelper}(_cad_style_property_typed)`
          );
          fields.units = "_cad_style_property_units_value";
        }
        if (shape.valueShape === null) {
          lines.push(
            '    if hasattr(_cad_style_property_typed, "value"):',
            "        return None"
          );
        } else {
          const rawValue =
            shape.type === "Property"
              ? 'getattr(_cad_style_property_typed, "value")'
              : "_cad_style_property_typed.value";
          const valueCast = valueType(shape);
          const valueExpression =
            valueCast === undefined
              ? rawValue
              : `_cad_cast(${JSON.stringify(valueCast)}, ${rawValue})`;
          lines.push(`    _cad_style_property_value = ${valueExpression}`);
          if (valueGuard !== undefined) {
            lines.push(
              `    if not (${valueGuard.condition("_cad_style_property_value")}):`,
              "        return None"
            );
          }
          fields.value = cadStylePropertyValuePlan(
            shape.valueShape,
            shape.valueClass ?? undefined
          ).project("_cad_style_property_value");
        }
        if (shape.texture) fields.texture = "_cad_style_property_texture";
        if (shape.limits) fields.limits = "_cad_style_property_limits";
        lines.push(`    return ${info.project(fields)}`, "");
      }
      const rowLines = rows.map(
        ({ id, name, type, pythonClass, objectType, readerIndex }) =>
          `    (_cad_style_property_read_${readerIndex}, ${JSON.stringify(id)}, ${JSON.stringify(name)}, ${JSON.stringify(type)}, ${JSON.stringify(pythonClass)}, ${JSON.stringify(objectType)}),`
      );
      lines.push(
        `_cad_style_property_rows = (\n${rowLines.join("\n")}\n)`,
        ...(bound.kind === "owned"
          ? [
              `(_cad_style_resource, _cad_style_materials, _cad_style_design) = _cad_style_property_owned_resource(${document}, ${JSON.stringify(bound.documentCreationId)}, ${JSON.stringify(bound.resourceId)}, ${JSON.stringify(bound.resourceName)})`,
              "_cad_style_properties = _cad_style_resource.materialProperties",
            ]
          : [`_cad_style_properties = ${document}`]),
        `if _cad_style_properties.count != ${bound.propertyCount}:`,
        '    raise RuntimeError("Observed style property collection changed.")',
        "_cad_style_property_snapshots: list[dict[str, object]] = []",
        "for _cad_style_property_index, (_cad_style_property_reader, _cad_style_property_expected_id, _cad_style_property_expected_name, _cad_style_property_expected_type, _cad_style_property_expected_class, _cad_style_property_expected_object_type) in enumerate(_cad_style_property_rows):",
        "    _cad_style_property = _cad_style_properties.item(_cad_style_property_index)",
        "    _cad_style_property_snapshot = _cad_style_property_reader(_cad_style_property, _cad_style_property_expected_id, _cad_style_property_expected_name, _cad_style_property_expected_type, _cad_style_property_expected_class, _cad_style_property_expected_object_type)",
        "    if _cad_style_property_snapshot is None:",
        '        raise RuntimeError("Observed style property identity or value changed.")',
        "    _cad_style_property_snapshots.append(_cad_style_property_snapshot)",
        ...(bound.kind === "owned"
          ? [
              `_mcp_result: dict[str, object] = {"id": ${JSON.stringify(bound.resourceId)}, "name": ${JSON.stringify(bound.resourceName)}, "properties": _cad_style_property_snapshots}`,
            ]
          : []),
        "_cad_style_final_snapshots: list[dict[str, object]] = []",
        "for _cad_style_property_index, (_cad_style_property_reader, _cad_style_property_expected_id, _cad_style_property_expected_name, _cad_style_property_expected_type, _cad_style_property_expected_class, _cad_style_property_expected_object_type) in enumerate(_cad_style_property_rows):",
        "    _cad_style_property = _cad_style_properties.item(_cad_style_property_index)",
        "    _cad_style_property_snapshot = _cad_style_property_reader(_cad_style_property, _cad_style_property_expected_id, _cad_style_property_expected_name, _cad_style_property_expected_type, _cad_style_property_expected_class, _cad_style_property_expected_object_type)",
        "    if _cad_style_property_snapshot is None:",
        '        raise RuntimeError("Observed style property identity or value changed during projection.")',
        "    _cad_style_final_snapshots.append(_cad_style_property_snapshot)",
        "if _cad_style_final_snapshots != _cad_style_property_snapshots:",
        '    raise RuntimeError("Observed style property values changed during projection.")',
        ...(bound.kind === "owned"
          ? [
              `(_cad_style_final_resource, _cad_style_final_materials, _) = _cad_style_property_owned_resource(${document}, ${JSON.stringify(bound.documentCreationId)}, ${JSON.stringify(bound.resourceId)}, ${JSON.stringify(bound.resourceName)}, _cad_style_design)`,
              "_cad_style_final_properties = _cad_style_final_resource.materialProperties",
              `if _cad_style_final_resource != _cad_style_resource or _cad_style_final_materials != _cad_style_materials or _cad_style_final_properties != _cad_style_properties or _cad_style_properties.count != ${bound.propertyCount}:`,
            ]
          : [`if _cad_style_properties.count != ${bound.propertyCount}:`]),
        '    raise RuntimeError("Observed style property collection changed during projection.")'
      );
      return `${lines.join("\n")}\n`;
    },
  };
};
