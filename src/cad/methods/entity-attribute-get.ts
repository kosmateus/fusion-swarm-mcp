import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadAliasObservationGuardLines,
  createCadAliasObservationPreparer,
} from "../alias-observation-preparer";
import { createCadRuntime } from "../compiler";
import { createCadObservedAliasPlanner } from "../observed-alias-planner";
import { cadObservedChildRequestId } from "../observed-advance";
import type { CadObservedRoot } from "../observed-advance";
import type { CadAliasSnapshot } from "../routing/alias-observations";
import type { JsonValue } from "../../contracts";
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
    dependencies: [{ symbol: "cast" }],
  },
  {
    symbol: "entity_attribute_get",
    sourceId: "entity.attribute.get.handler",
    dependencies: [
      { symbol: "_attr_entity" },
      { symbol: "cast" },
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
    id: "entity.attribute.get.attr_entity",
    filename,
    symbol: "_attr_entity",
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
  plan: EntityAttributeGetReferencePlan,
  aliasGuards: readonly string[] = []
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
    ...(aliasGuards.length ? ["ctx.assert_identity()", ...aliasGuards] : []),
    "result = entity_attribute_get(ctx, data)",
    ...(aliasGuards.length ? [...aliasGuards, "ctx.assert_identity()"] : []),
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const observedMethod = (
  plan: EntityAttributeGetReferencePlan,
  aliases: CadAliasSnapshot
): CadMethodModule => {
  const aliasAssertionRoots = [
    ...(Object.values(aliases).some((value) => value !== null)
      ? ["_cad_alias_assert_current"]
      : []),
    ...(Object.values(aliases).includes(null)
      ? ["_cad_alias_assert_absent"]
      : []),
  ];
  return {
    ...cadMethod,
    roots: (input) => [
      "entity_attribute_get",
      ...documentRoots(input),
      ...aliasAssertionRoots,
    ],
    conditions: (input) => ({
      ...documentPinPlan(input).conditions,
      entityAttributeGetBasic: plan === "basic",
      entityAttributeGetQuery: plan === "query",
    }),
    buildWrapper: (input) =>
      buildEntityAttributeGetWrapper(
        input,
        plan,
        cadAliasObservationGuardLines(aliases)
      ),
  };
};

export const cadMethod: CadMethodModule = {
  operation: "entity.attribute.get",
  createObservedPlanner: ({ sourceRoot, build }) => {
    const runtime = createCadRuntime({
      sourceRoot,
      methods: [cadMethod],
    });
    const observation = createCadAliasObservationPreparer({ sourceRoot });
    return createCadObservedAliasPlanner({
      build,
      reference: (root: CadObservedRoot): JsonValue => {
        const data = root.input.data;
        if (!record(data) || !Object.hasOwn(data, "ref")) return null;
        return data["ref"] as JsonValue;
      },
      observation,
      execution: (
        root: CadObservedRoot,
        aliases: CadAliasSnapshot,
        queries: readonly JsonValue[],
        index: number
      ) => {
        const input = {
          operation: root.input.operation,
          data: root.input.data,
          document: root.input.document,
          requestId: cadObservedChildRequestId(root, index),
          ...(root.input.timeoutMs === undefined
            ? {}
            : { timeoutMs: root.input.timeoutMs }),
        };
        if (Object.keys(aliases).length === 0) return runtime.prepare(input);
        if (
          parameterNameInput({
            data: root.input.data,
            document: root.input.document,
          })
        ) {
          throw new Error(
            "Parameter-name selection cannot consume entity alias observations."
          );
        }
        // A query observed inside any alias keeps the canonical query path;
        // only proven query-free references can use the basic name resolver.
        const method = observedMethod(
          queries.length > 0 ? "query" : "basic",
          aliases
        );
        return createCadRuntime({
          sourceRoot,
          methods: [method],
        }).prepare(input);
      },
    });
  },
  resultMode: "none",
  roots: (input) => [
    ...(referencePlan(input) === "parameter-name"
      ? [
          "json",
          "entity_attribute_get_parameter",
          "_cad_parameter_by_name",
          "_cad_document_parameter_identity",
        ]
      : ["entity_attribute_get"]),
    ...documentRoots(input),
  ],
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
          ...cadEntityContextTypingSources,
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
