import type { CadMethodBuildInput, CadMethodModule } from "../types";
import { entityAttributeGetReferencePlan } from "../routing/entity-attribute-get-reference-plan";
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
    knownPinDictionary: referencePlan(input) !== "root",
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

const referencePlan = (input: CadMethodBuildInput): EntityAttributeGetPlan => {
  if (parameterNameInput(input)) return "parameter-name";
  const data = input.data;
  return entityAttributeGetReferencePlan(
    record(data) ? data["ref"] : undefined
  );
};

const attributeDefinitions = [
  {
    symbol: "cast",
    sourceId: "entity.attribute.get.cast",
    dependencies: [],
  },
  {
    symbol: "_attr_entity",
    sourceId: "entity.attribute.get.attr_entity",
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_attr_request",
    sourceId: "entity.attribute.get.attr_request",
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_attr_values",
    sourceId: "entity.attribute.get.attr_values",
    dependencies: [],
  },
  {
    symbol: "_attribute_result",
    sourceId: "entity.attribute.get.result",
    dependencies: [],
  },
  {
    symbol: "entity_attribute_get",
    sourceId: "entity.attribute.get.handler",
    dependencies: [
      { symbol: "_attr_entity" },
      { symbol: "cast" },
      { symbol: "_attr_request" },
      { symbol: "_attr_values" },
      { symbol: "_attribute_result" },
      { symbol: "_cad_document_cast" },
      { symbol: "_cad_entity_context", when: "entityAttributeGetBasic" },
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
    symbol: "entity_attribute_get_root",
    sourceId: "entity.attribute.get.root-handler",
    dependencies: [
      { symbol: "_attr_entity" },
      { symbol: "_attr_request" },
      { symbol: "_attr_values" },
      { symbol: "_attribute_result" },
      { symbol: "_cad_document_cast" },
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
    filename: parameterFilename,
    symbol: "cast",
    importName: "typing.cast",
  },
  {
    id: "entity.attribute.get.attr_entity",
    filename,
    symbol: "_attr_entity",
  },
  {
    id: "entity.attribute.get.attr_request",
    filename,
    symbol: "_attr_request",
  },
  {
    id: "entity.attribute.get.attr_values",
    filename,
    symbol: "_attr_values",
  },
  {
    id: "entity.attribute.get.result",
    filename,
    symbol: "_attribute_result",
  },
  {
    id: "entity.attribute.get.handler",
    filename,
    symbol: "entity_attribute_get",
  },
  {
    id: "entity.attribute.get.root-handler",
    filename,
    symbol: "entity_attribute_get_root",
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
  if (plan === "root") {
    const serializedInput = JSON.stringify({ data, document });
    const rootApp = pinPlan.conditions.documentPinNarrowNameCID
      ? "app"
      : `_cad_document_cast("_CadPinApplication[${pinDocumentType}]", app)`;
    return [
      "import adsk.core",
      "import json",
      `request = _cad_document_cast('dict[str, object]', json.loads(${JSON.stringify(serializedInput)}))`,
      "document_pin = _cad_document_cast('dict[str, object]', request['document'])",
      "app = adsk.core.Application.get()",
      ...pinPlan.selectionLines({ app: rootApp, pin: "document_pin" }),
      "design = _cad_document_design(doc)",
      "if not getattr(doc, 'isValid', False) or getattr(doc, 'creationId', None) != document_pin.get('creationId'):",
      "    raise RuntimeError('Pinned document identity changed during entity reference resolution')",
      "if design.parentDocument != doc:",
      "    raise RuntimeError('Design no longer belongs to the pinned document')",
      "result = entity_attribute_get_root(doc, design.rootComponent, request['data'])",
      "print(json.dumps(result, allow_nan=False))",
      "",
    ].join("\n");
  }
  const context =
    plan === "query"
      ? "ctx = _cad_entity_query_context(cast('adsk.core.Document', doc), design, _entity_resolve_reference)"
      : "ctx = _cad_entity_context(cast('adsk.core.Document', doc), design)";
  return [
    "import adsk.core",
    `data = cast('dict[str, object]', json.loads(${JSON.stringify(JSON.stringify(data))}))`,
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${JSON.stringify(document)}`,
    ...pinPlan.selectionLines({ app, pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    context,
    "result = entity_attribute_get(ctx, data)",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "entity.attribute.get",
  resultMode: "none",
  roots: (input) => {
    const plan = referencePlan(input);
    return [
      ...(plan === "parameter-name"
        ? [
            "json",
            "entity_attribute_get_parameter",
            "_cad_parameter_by_name",
            "_cad_document_parameter_identity",
          ]
        : plan === "root"
          ? ["entity_attribute_get_root"]
          : ["entity_attribute_get"]),
      ...documentRoots(input),
    ];
  },
  conditions: (input) => {
    const plan = referencePlan(input);
    return {
      ...documentPinPlan(input).conditions,
      entityAttributeGetBasic: plan === "basic",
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
  typingSources: (input) =>
    referencePlan(input) === "parameter-name"
      ? [
          ...documentTypingSources,
          ...parameterProtocolTypingSources,
          ...parameterAttributeTypingSources,
        ]
      : [
          ...documentTypingSources,
          ...cadEntityContextTypingSources.filter(
            ({ symbol }) => symbol !== "_CAD_TYPEVAR"
          ),
          ...cadEntityQueryTypingSources,
          ...parameterAttributeTypingSources,
          {
            id: "entity.attribute.get.type.attribute-collection",
            filename,
            symbol: "_AttributeCollection",
            typeOnly: true,
          },
        ],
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
