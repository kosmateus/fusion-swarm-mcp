import type { JsonValue } from "../../contracts";
import { cadObservedBasicReferenceSourcePlan } from "../basic-reference-plan";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import { entityAttributeGetReferencePlan } from "../routing/entity-attribute-get-reference-plan";
import type { CadAliasSnapshot } from "../routing/alias-observations";
import type { EntityAttributeGetReferencePlan } from "../routing/entity-attribute-get-reference-plan";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextMethodProjection,
  cadEntityContextTypingSources,
  cadEntityQueryContextDefinitions,
  cadEntityQueryContextSources,
} from "./shared/entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
  cadEntityQueryTypingSources,
} from "./shared/entity-query";

const filename = "runtime/python/cad/entity_attribute_get.py";
const parameterFilename = "src/cad/methods/entity-attribute-get.py";

type EntityAttributeGetPlan =
  EntityAttributeGetReferencePlan | "parameter-name";

const documentPinPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
const documentRoots = (input: CadMethodBuildInput): readonly string[] => [
  ...documentPinPlan(input).roots,
  "_cad_document_design",
];

type ParameterNameInput = {
  parameterName: string;
  group: string;
  name: string;
};

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const parameterNameInput = (
  input: CadMethodBuildInput
): ParameterNameInput | undefined => {
  const data = input.data;
  if (!record(data) || Object.keys(data).length !== 3) return undefined;
  if (!Object.keys(data).every((key) => ["ref", "group", "name"].includes(key)))
    return undefined;

  const reference = data["ref"];
  if (
    !record(reference) ||
    !Object.keys(reference).every((key) => ["kind", "query"].includes(key)) ||
    (reference["kind"] !== undefined && reference["kind"] !== "parameter")
  )
    return undefined;
  const query = reference["query"];
  if (
    !record(query) ||
    !Object.keys(query).every((key) => ["kind", "filters"].includes(key)) ||
    query["kind"] !== "parameter"
  )
    return undefined;
  const filters = query["filters"];
  if (
    !record(filters) ||
    Object.keys(filters).length !== 1 ||
    typeof filters["name"] !== "string"
  )
    return undefined;
  const { group, name } = data;
  if (
    typeof group !== "string" ||
    !group.trim() ||
    typeof name !== "string" ||
    !name.trim()
  )
    return undefined;
  return { parameterName: filters["name"], group, name };
};

const parameterProtocolTypingSources = cadEntityContextTypingSources.filter(
  ({ symbol }) => symbol === "Protocol"
);

const parameterAttributeTypingSources = [
  {
    id: "entity.attribute.get.type.parameter-attribute-value",
    filename: parameterFilename,
    symbol: "_ParameterAttributeValue",
    typeOnly: true,
  },
  {
    id: "entity.attribute.get.type.parameter-attribute-collection",
    filename: parameterFilename,
    symbol: "_ParameterAttributeCollection",
    typeOnly: true,
  },
] as const;

const documentTypingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    ["Callable", "_CadProducts"].includes(symbol)
  ),
];
// Alias-capable names route through query planning and observed snapshots.
const emptyAliasSnapshot: CadAliasSnapshot = Object.freeze({});
const basicReferenceSourcePlan = (input: CadMethodBuildInput) => {
  const data = record(input.data) ? input.data : undefined;
  const reference = (data?.["ref"] ?? null) as JsonValue;
  return cadObservedBasicReferenceSourcePlan(
    reference,
    emptyAliasSnapshot,
    cadEntityContextMethodProjection,
    undefined,
    true
  );
};
const rootNamedAttributeInput = (
  input: CadMethodBuildInput
): { readonly group: string; readonly name: string } | undefined => {
  const data = input.data;
  if (
    !record(data) ||
    Object.keys(data).length !== 3 ||
    !Object.keys(data).every((key) => ["ref", "group", "name"].includes(key))
  )
    return undefined;
  const reference = data["ref"];
  const rootReference =
    reference === "root" ||
    (record(reference) &&
      reference["name"] === "root" &&
      Object.keys(reference).every((key) => ["name", "kind"].includes(key)) &&
      (reference["kind"] === undefined || reference["kind"] === "component"));
  const { group, name } = data;
  if (
    !rootReference ||
    typeof group !== "string" ||
    !/^[\x21-\x7e]+$/.test(group) ||
    typeof name !== "string" ||
    !/^[\x21-\x7e]+$/.test(name)
  )
    return undefined;
  return { group, name };
};
const rootNamedReferenceSourcePlan = () => {
  const projection = cadEntityContextMethodProjection(["ref"], {
    basic_reference_aliases: null,
    track_profile_selections: null,
    track_reference_scope: null,
  });
  return {
    ...projection,
    roots: [...projection.roots, "_cad_basic_reference_ref_root"],
  };
};
const attributeCollectionTypingSource = {
  id: "entity.attribute.get.type.attribute-collection",
  filename,
  symbol: "_AttributeCollection",
  typeOnly: true,
} as const;
const namedAttributeCollectionTypingSource = {
  id: "entity.attribute.get.type.named-attribute-collection",
  filename,
  symbol: "_AttributeCollection",
  typeOnly: true,
  members: ["itemByName"],
} as const;

const referencePlan = (input: CadMethodBuildInput): EntityAttributeGetPlan => {
  if (parameterNameInput(input)) return "parameter-name";
  const data = input.data;
  return entityAttributeGetReferencePlan(
    record(data) ? data["ref"] : undefined
  );
};

const hasAttributeName = (input: CadMethodBuildInput): boolean =>
  referencePlan(input) !== "parameter-name" &&
  record(input.data) &&
  Object.hasOwn(input.data, "name");

const attributeDefinitions = [
  {
    symbol: "cast",
    sourceId: "entity.attribute.get.cast",
    dependencies: [],
  },
  {
    symbol: "_attr_operation_data",
    sourceId: "entity.attribute.get.operation-data",
    dependencies: [{ symbol: "cast" }],
  },
  {
    symbol: "_attr_entity",
    sourceId: "entity.attribute.get.attr_entity",
    dependencies: [{ symbol: "cast" }],
  },
  {
    symbol: "_attr_get_result",
    sourceId: "entity.attribute.get.result",
    dependencies: [],
  },
  {
    symbol: "_attr_get_named",
    sourceId: "entity.attribute.get.named",
    dependencies: [
      { symbol: "_attr_entity" },
      { symbol: "_attr_get_result" },
      { symbol: "cast" },
      {
        symbol: "_cad_entity_query_context",
        when: "entityAttributeGetQuery",
      },
      {
        symbol: "_entity_resolve_reference",
        when: "entityAttributeGetQuery",
      },
    ],
  },
  {
    symbol: "entity_attribute_get_root_named",
    sourceId: "entity.attribute.get.root-named",
    dependencies: [{ symbol: "_attr_get_result" }, { symbol: "cast" }],
  },
  {
    symbol: "_attr_get_group",
    sourceId: "entity.attribute.get.group",
    dependencies: [
      { symbol: "_attr_entity" },
      { symbol: "_attr_get_result" },
      { symbol: "cast" },
    ],
  },
  {
    symbol: "entity_attribute_get",
    sourceId: "entity.attribute.get.handler",
    dependencies: [
      { symbol: "_attr_operation_data" },
      { symbol: "_attr_get_named" },
      { symbol: "_attr_get_group" },
      {
        symbol: "_cad_entity_query_context",
        when: "entityAttributeGetQuery",
      },
      {
        symbol: "_entity_resolve_reference",
        when: "entityAttributeGetQuery",
      },
    ],
  },
  {
    symbol: "entity_attribute_get_parameter",
    sourceId: "entity.attribute.get.parameter",
    dependencies: [{ symbol: "_cad_document_fusion" }, { symbol: "cast" }],
  },
  {
    symbol: "_cad_parameter_by_name",
    sourceId: "entity.attribute.get.parameter-by-name",
    dependencies: [{ symbol: "_cad_document_fusion" }],
  },
  {
    symbol: "_cad_document_parameter_identity",
    sourceId: "entity.attribute.get.document-parameter-identity",
    dependencies: [{ symbol: "_cad_document_fusion" }],
  },
] as const;

const attributeSources = [
  {
    id: "entity.attribute.get.cast",
    filename,
    symbol: "cast",
    importName: "typing.cast",
  },
  {
    id: "entity.attribute.get.operation-data",
    filename,
    symbol: "_attr_operation_data",
  },
  {
    id: "entity.attribute.get.attr_entity",
    filename,
    symbol: "_attr_entity",
  },
  {
    id: "entity.attribute.get.result",
    filename,
    symbol: "_attr_get_result",
  },
  {
    id: "entity.attribute.get.named",
    filename,
    symbol: "_attr_get_named",
  },
  {
    id: "entity.attribute.get.root-named",
    filename,
    symbol: "entity_attribute_get_root_named",
  },
  {
    id: "entity.attribute.get.group",
    filename,
    symbol: "_attr_get_group",
  },
  {
    id: "entity.attribute.get.handler",
    filename,
    symbol: "entity_attribute_get",
  },
  {
    id: "entity.attribute.get.parameter",
    filename: parameterFilename,
    symbol: "entity_attribute_get_parameter",
  },
  {
    id: "entity.attribute.get.parameter-by-name",
    filename: parameterFilename,
    symbol: "_cad_parameter_by_name",
  },
  {
    id: "entity.attribute.get.document-parameter-identity",
    filename: parameterFilename,
    symbol: "_cad_document_parameter_identity",
  },
] as const;

export const buildEntityAttributeGetWrapper = (
  input: CadMethodBuildInput,
  plan: EntityAttributeGetReferencePlan
): string => {
  const { data, document } = input;
  const pinPlan = documentPinPlan(input);
  const pinDocumentType =
    document.version !== undefined && document.version !== null
      ? "_CadPinVersionDocument"
      : document.fileId !== undefined && document.fileId !== null
        ? "_CadPinFileIdDocument"
        : "_CadPinDocument";
  const app = pinPlan.conditions.documentPinNarrowNameCID
    ? "app"
    : `cast("_CadPinApplication[${pinDocumentType}]", app)`;
  const context =
    rootNamedAttributeInput(input) !== undefined
      ? [
          `ctx = CadContext(cast('adsk.core.Document', doc), design, _cad_basic_reference_ref_root)`,
          "ctx.assert_identity()",
        ].join("\n")
      : plan === "query"
        ? "ctx = _cad_entity_query_context(cast('adsk.core.Document', doc), design, _entity_resolve_reference)"
        : (() => {
            const sourcePlan = basicReferenceSourcePlan(input);
            const serializerSymbol = sourcePlan.referenceSerializerSymbol;
            if (serializerSymbol === undefined)
              throw new Error(
                "Basic reference source plan omitted its requested serializer"
              );
            const constructorArguments = [
              "_cad_basic_reference_resolver",
              serializerSymbol,
            ];
            if (
              sourcePlan.aliasSnapshotExpression !== undefined ||
              sourcePlan.trackProfileSelections
            )
              constructorArguments.push(
                sourcePlan.aliasSnapshotExpression ?? "None"
              );
            if (sourcePlan.trackProfileSelections)
              constructorArguments.push("True");
            return [
              sourcePlan.resolverSource,
              `ctx = CadContext(cast('adsk.core.Document', doc), design, ${constructorArguments.join(", ")})`,
              "ctx.assert_identity()",
            ].join("\n");
          })();
  const rootNamed = rootNamedAttributeInput(input);
  const handler =
    rootNamed !== undefined
      ? `entity_attribute_get_root_named(ctx, ${JSON.stringify(rootNamed.group)}, ${JSON.stringify(rootNamed.name)})`
      : hasAttributeName(input)
        ? "_attr_get_named(ctx, _attr_operation_data(data))"
        : "entity_attribute_get(ctx, data)";
  return [
    "import adsk.core",
    ...(rootNamed === undefined
      ? [
          `data = cast('dict[str, object]', json.loads(${JSON.stringify(JSON.stringify(data))}))`,
        ]
      : []),
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${JSON.stringify(document)}`,
    ...pinPlan.selectionLines({ app, pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    context,
    `result = ${handler}`,
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "entity.attribute.get",
  resultMode: "none",
  roots: (input) => {
    const plan = referencePlan(input);
    if (plan === "basic" && rootNamedAttributeInput(input) !== undefined)
      return [
        "json",
        "entity_attribute_get_root_named",
        ...rootNamedReferenceSourcePlan().roots,
        ...documentRoots(input),
      ];
    if (plan === "basic")
      return [
        "json",
        ...(hasAttributeName(input)
          ? ["_attr_operation_data", "_attr_get_named"]
          : ["entity_attribute_get"]),
        ...basicReferenceSourcePlan(input).roots,
        ...documentRoots(input),
      ];
    return [
      ...(plan === "parameter-name"
        ? [
            "json",
            "entity_attribute_get_parameter",
            "_cad_parameter_by_name",
            "_cad_document_parameter_identity",
          ]
        : hasAttributeName(input)
          ? ["_attr_operation_data", "_attr_get_named"]
          : ["entity_attribute_get"]),
      ...documentRoots(input),
    ];
  },
  conditions: (input) => {
    const plan = referencePlan(input);
    return {
      ...documentPinPlan(input).conditions,
      entityAttributeGetQuery: plan === "query",
    };
  },
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadEntityContextDefinitions,
    ...cadEntityQueryContextDefinitions,
    ...cadEntityQueryDefinitions,
    ...attributeDefinitions,
  ],
  sources: [
    ...cadDocumentPinSources,
    ...cadEntityContextSources,
    ...cadEntityQueryContextSources,
    ...cadEntityQuerySources,
    ...attributeSources,
  ],
  selectSourcePlan: (input) => {
    const plan = referencePlan(input);
    return {
      definitions: [
        ...cadDocumentPinDefinitions,
        ...(plan === "basic"
          ? rootNamedAttributeInput(input) !== undefined
            ? rootNamedReferenceSourcePlan().definitions
            : basicReferenceSourcePlan(input).definitions
          : plan === "query"
            ? cadEntityContextDefinitions
            : cadEntityContextDefinitions.filter(
                ({ symbol }) => symbol === "json"
              )),
        ...cadEntityQueryContextDefinitions,
        ...cadEntityQueryDefinitions,
        ...attributeDefinitions,
      ],
      sources: [
        ...cadDocumentPinSources,
        ...(plan === "basic"
          ? rootNamedAttributeInput(input) !== undefined
            ? rootNamedReferenceSourcePlan().sources
            : basicReferenceSourcePlan(input).sources
          : plan === "query"
            ? cadEntityContextSources
            : cadEntityContextSources.filter(
                ({ symbol }) => symbol === "json"
              )),
        ...cadEntityQueryContextSources,
        ...cadEntityQuerySources,
        ...attributeSources,
      ],
    };
  },
  typingSources: (input) => {
    const plan = referencePlan(input);
    if (plan === "basic") return [];
    if (plan === "parameter-name")
      return [
        ...documentTypingSources,
        ...parameterProtocolTypingSources,
        ...parameterAttributeTypingSources,
      ];
    return [
      ...documentTypingSources,
      ...cadEntityContextTypingSources,
      ...cadEntityQueryTypingSources,
      ...parameterAttributeTypingSources,
      ...(hasAttributeName(input)
        ? [namedAttributeCollectionTypingSource]
        : [attributeCollectionTypingSource]),
    ];
  },
  typeCheckSources: (input) =>
    referencePlan(input) === "basic"
      ? [
          ...documentTypingSources,
          ...(rootNamedAttributeInput(input) !== undefined
            ? rootNamedReferenceSourcePlan().typeCheckSources
            : basicReferenceSourcePlan(input).typeCheckSources),
          ...(hasAttributeName(input)
            ? [namedAttributeCollectionTypingSource]
            : [attributeCollectionTypingSource]),
        ]
      : [],
  buildWrapper: (input) => {
    const plan = referencePlan(input);
    if (plan !== "parameter-name")
      return buildEntityAttributeGetWrapper(input, plan);
    const parameter = parameterNameInput(input)!;
    const pinPlan = documentPinPlan(input);
    return [
      "import adsk.core",
      "app = adsk.core.Application.get()",
      `document_pin: dict[str, object] = ${JSON.stringify(input.document)}`,
      ...pinPlan.selectionLines({
        app: pinPlan.conditions.documentPinNarrowNameCID
          ? "app"
          : `cast("_CadPinApplication[${input.document.version !== undefined && input.document.version !== null ? "_CadPinVersionDocument" : input.document.fileId !== undefined && input.document.fileId !== null ? "_CadPinFileIdDocument" : "_CadPinDocument"}]", app)`,
        pin: "document_pin",
      }),
      "design = _cad_document_design(doc)",
      `_cad_document_parameter_identity(doc, design, ${JSON.stringify(input.document.creationId)})`,
      `parameter = _cad_parameter_by_name(design, ${JSON.stringify(parameter.parameterName)})`,
      `result = entity_attribute_get_parameter(doc, parameter, ${JSON.stringify(parameter.group)}, ${JSON.stringify(parameter.name)})`,
      `_cad_document_parameter_identity(doc, design, ${JSON.stringify(input.document.creationId)})`,
      "print(json.dumps(result, allow_nan=False))",
      "",
    ].join("\n");
  },
};
