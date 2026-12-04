import type { JsonValue } from "../../contracts";
import { cadObservedBasicReferenceSourcePlan } from "../basic-reference-plan";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceReference,
} from "../types";
import {
  cadAliasObservationGuardLines,
  createCadAliasObservationPreparer,
} from "../alias-observation-preparer";
import { createCadRuntime } from "../compiler";
import { createCadObservedAliasPlanner } from "../observed-alias-planner";
import { cadObservedChildRequestId } from "../observed-advance";
import type { CadObservedRoot } from "../observed-advance";
import type { CadAliasSnapshot } from "../routing/alias-observations";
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
  cadEntityAliasAbsenceAssertionPlan,
  cadEntityBodyCandidatesPlan,
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextMethodProjection,
  cadEntityContextTypingSources,
  cadEntityRootBodyContextPlan,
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
const basicReferenceSourcePlan = (
  input: CadMethodBuildInput,
  aliases: CadAliasSnapshot = emptyAliasSnapshot
) => {
  const data = record(input.data) ? input.data : undefined;
  const reference = (data?.["ref"] ?? null) as JsonValue;
  return cadObservedBasicReferenceSourcePlan(
    reference,
    aliases,
    cadEntityContextMethodProjection,
    undefined,
    true
  );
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
const protocolTypingSources = cadEntityContextTypingSources.filter(
  ({ symbol }) => symbol === "Protocol"
);
const uniqueTypeSources = (
  sources: readonly CadSourceReference[]
): CadSourceReference[] => {
  const seen = new Set<string>();
  return sources.filter((source) => {
    const key =
      source.importName === undefined
        ? [
            source.filename,
            source.symbol,
            source.guard ?? "",
            JSON.stringify(source.members ?? []),
            String(source.typeOnly ?? false),
          ].join("\0")
        : [
            source.importName,
            source.symbol,
            source.guard ?? "",
            String(source.typeOnly ?? false),
          ].join("\0");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const referencePlan = (input: CadMethodBuildInput): EntityAttributeGetPlan => {
  if (parameterNameInput(input)) return "parameter-name";
  const data = input.data;
  return entityAttributeGetReferencePlan(
    record(data) ? data["ref"] : undefined
  );
};

const rootBodyNamedAttributeInput = (
  input: CadMethodBuildInput
):
  | {
      readonly bodyName: "Body";
      readonly group: "coverage";
      readonly name: "source";
    }
  | undefined => {
  const data = input.data;
  if (
    !record(data) ||
    Object.keys(data).length !== 3 ||
    !Object.keys(data).every((key) => ["ref", "group", "name"].includes(key))
  )
    return undefined;
  const reference = data["ref"];
  if (
    !record(reference) ||
    Object.keys(reference).length !== 2 ||
    !Object.keys(reference).every((key) => ["kind", "name"].includes(key)) ||
    reference["kind"] !== "body" ||
    reference["name"] !== "Body" ||
    data["group"] !== "coverage" ||
    data["name"] !== "source"
  )
    return undefined;
  return { bodyName: "Body", group: "coverage", name: "source" };
};

const observedRootBodyNamedAttributeInput = (
  input: CadMethodBuildInput,
  aliases: CadAliasSnapshot
) => {
  const bodyInput = rootBodyNamedAttributeInput(input);
  return bodyInput !== undefined &&
    Object.keys(aliases).length === 1 &&
    aliases["Body"] === null
    ? bodyInput
    : undefined;
};

const usesNativeBodyDocumentBinding = (
  input: CadMethodBuildInput,
  aliases: CadAliasSnapshot
): boolean => observedRootBodyNamedAttributeInput(input, aliases) !== undefined;

const hasAttributeName = (input: CadMethodBuildInput): boolean =>
  referencePlan(input) !== "parameter-name" &&
  record(input.data) &&
  Object.hasOwn(input.data, "name");

const rootsFor = (
  input: CadMethodBuildInput,
  aliases: CadAliasSnapshot = emptyAliasSnapshot,
  selectedPlan: EntityAttributeGetPlan = referencePlan(input)
): readonly string[] => {
  const plan = selectedPlan;
  if (observedRootBodyNamedAttributeInput(input, aliases) !== undefined)
    return [
      "json",
      "entity_attribute_get_body_named",
      ...cadEntityRootBodyContextPlan.roots,
      ...cadEntityBodyCandidatesPlan.roots,
      ...cadEntityAliasAbsenceAssertionPlan.roots,
      ...(usesNativeBodyDocumentBinding(input, aliases)
        ? ["_cad_document_design"]
        : documentRoots(input)),
    ];
  if (plan === "basic")
    return [
      "json",
      ...(hasAttributeName(input)
        ? ["_attr_operation_data", "_attr_get_named"]
        : ["entity_attribute_get"]),
      ...basicReferenceSourcePlan(input, aliases).roots,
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
};

const selectSourcePlanFor = (
  input: CadMethodBuildInput,
  aliases: CadAliasSnapshot = emptyAliasSnapshot,
  selectedPlan: EntityAttributeGetPlan = referencePlan(input)
) => {
  const plan = selectedPlan;
  const bodyContextPlan =
    observedRootBodyNamedAttributeInput(input, aliases) !== undefined;
  const basicPlan =
    plan === "basic" && !bodyContextPlan
      ? basicReferenceSourcePlan(input, aliases)
      : undefined;
  return {
    definitions: [
      ...cadDocumentPinDefinitions,
      ...(bodyContextPlan
        ? [
            ...cadEntityRootBodyContextPlan.definitions,
            ...cadEntityBodyCandidatesPlan.definitions,
            ...cadEntityAliasAbsenceAssertionPlan.definitions,
            ...cadEntityContextDefinitions.filter(
              ({ symbol }) => symbol === "json"
            ),
          ]
        : basicPlan
          ? basicPlan.definitions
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
      ...(bodyContextPlan
        ? [
            ...cadEntityRootBodyContextPlan.sources,
            ...cadEntityBodyCandidatesPlan.sources,
            ...cadEntityAliasAbsenceAssertionPlan.sources,
            ...cadEntityContextSources.filter(
              ({ symbol }) => symbol === "json"
            ),
          ]
        : basicPlan
          ? basicPlan.sources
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
};

const typeCheckSourcesFor = (
  input: CadMethodBuildInput,
  aliases: CadAliasSnapshot = emptyAliasSnapshot,
  selectedPlan: EntityAttributeGetPlan = referencePlan(input)
) => {
  if (observedRootBodyNamedAttributeInput(input, aliases) !== undefined)
    return uniqueTypeSources([
      ...(usesNativeBodyDocumentBinding(input, aliases)
        ? [
            ...cadDocumentTypingSources.filter(({ symbol }) =>
              ["_CAD_PROTOCOL", "Callable", "_CadProducts"].includes(symbol)
            ),
          ]
        : documentTypingSources),
      ...cadEntityRootBodyContextPlan.typingSources,
      ...cadEntityBodyCandidatesPlan.typingSources,
      ...cadEntityAliasAbsenceAssertionPlan.typingSources,
      ...protocolTypingSources,
      namedAttributeCollectionTypingSource,
    ]);
  return selectedPlan === "basic"
    ? [
        ...documentTypingSources,
        ...basicReferenceSourcePlan(input, aliases).typeCheckSources,
        ...(hasAttributeName(input)
          ? [namedAttributeCollectionTypingSource]
          : [attributeCollectionTypingSource]),
      ]
    : [];
};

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
    symbol: "_attr_root_body_by_name",
    sourceId: "entity.attribute.get.root-body-by-name",
    dependencies: [{ symbol: "_cad_entity_candidate_bodies" }],
  },
  {
    symbol: "entity_attribute_get_body_named",
    sourceId: "entity.attribute.get.body-named",
    dependencies: [
      { symbol: "_attr_root_body_by_name" },
      { symbol: "_cad_document_cast" },
    ],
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
    id: "entity.attribute.get.root-body-by-name",
    filename,
    symbol: "_attr_root_body_by_name",
  },
  {
    id: "entity.attribute.get.body-named",
    filename,
    symbol: "entity_attribute_get_body_named",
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

const rootBodyNamedTypeCheckSources: readonly CadSourceReference[] = [
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    ["_CAD_PROTOCOL", "Callable", "_CadProducts"].includes(symbol)
  ),
  ...cadEntityRootBodyContextPlan.typingSources,
  ...cadEntityContextTypingSources.filter(
    ({ symbol }) => symbol === "Protocol"
  ),
  namedAttributeCollectionTypingSource,
];

const rootBodyNamedSourcePlan = {
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadEntityRootBodyContextPlan.definitions,
    ...cadEntityBodyCandidatesPlan.definitions,
    ...cadEntityAliasAbsenceAssertionPlan.definitions,
    ...cadEntityContextDefinitions.filter(({ symbol }) => symbol === "json"),
    ...attributeDefinitions,
  ],
  sources: [
    ...cadDocumentPinSources,
    ...cadEntityRootBodyContextPlan.sources,
    ...cadEntityBodyCandidatesPlan.sources,
    ...cadEntityAliasAbsenceAssertionPlan.sources,
    ...cadEntityContextSources.filter(({ symbol }) => symbol === "json"),
    ...attributeSources,
  ],
};

const buildRootBodyNamedAttributeWrapper = (
  input: CadMethodBuildInput,
  aliases: CadAliasSnapshot
): string => {
  const bodyInput = observedRootBodyNamedAttributeInput(input, aliases);
  if (!bodyInput)
    throw new Error(
      "BODY name-read wrapper requires an absent alias snapshot."
    );
  const aliasGuards = cadAliasObservationGuardLines(aliases);
  return [
    'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
    "design = _cad_document_design(doc)",
    "ctx = _cad_entity_root_body_context(doc, design)",
    ...aliasGuards,
    `result = entity_attribute_get_body_named(ctx, ${JSON.stringify(bodyInput.bodyName)}, ${JSON.stringify(bodyInput.group)}, ${JSON.stringify(bodyInput.name)})`,
    ...aliasGuards,
    "ctx.assert_identity()",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const observedRootBodyMethod = (
  input: CadMethodBuildInput,
  aliases: CadAliasSnapshot
): CadMethodModule => ({
  ...cadMethod,
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: () => [
    "json",
    "entity_attribute_get_body_named",
    ...cadEntityRootBodyContextPlan.roots,
    ...cadEntityBodyCandidatesPlan.roots,
    ...cadEntityAliasAbsenceAssertionPlan.roots,
    "_cad_document_design",
  ],
  conditions: () => ({ entityAttributeGetBodyNamed: true }),
  definitions: rootBodyNamedSourcePlan.definitions,
  sources: rootBodyNamedSourcePlan.sources,
  typingSources: () => [],
  typeCheckSources: () => rootBodyNamedTypeCheckSources,
  buildWrapper: () => buildRootBodyNamedAttributeWrapper(input, aliases),
});

export const buildEntityAttributeGetWrapper = (
  input: CadMethodBuildInput,
  plan: EntityAttributeGetReferencePlan,
  aliasGuards: readonly string[] = [],
  aliases: CadAliasSnapshot = emptyAliasSnapshot
): string => {
  const { data, document } = input;
  const bodyInput = observedRootBodyNamedAttributeInput(input, aliases);
  const nativeDocumentBinding = usesNativeBodyDocumentBinding(input, aliases);
  const pinPlan = nativeDocumentBinding ? undefined : documentPinPlan(input);
  const pinDocumentType =
    document.version !== undefined && document.version !== null
      ? "_CadPinVersionDocument"
      : document.fileId !== undefined && document.fileId !== null
        ? "_CadPinFileIdDocument"
        : "_CadPinDocument";
  const app =
    pinPlan?.conditions.documentPinNarrowNameCID === true
      ? "app"
      : `cast("_CadPinApplication[${pinDocumentType}]", app)`;
  const documentSelection = nativeDocumentBinding
    ? [
        'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
      ]
    : [
        "app = adsk.core.Application.get()",
        `document_pin: dict[str, object] = ${JSON.stringify(document)}`,
        ...pinPlan!.selectionLines({ app, pin: "document_pin" }),
      ];
  const context = bodyInput
    ? "ctx = _cad_entity_root_body_context(doc, design)"
    : plan === "query"
      ? "ctx = _cad_entity_query_context(cast('adsk.core.Document', doc), design, _entity_resolve_reference)"
      : (() => {
          const sourcePlan = basicReferenceSourcePlan(input, aliases);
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
  const handler = bodyInput
    ? `entity_attribute_get_body_named(ctx, ${JSON.stringify(bodyInput.bodyName)}, ${JSON.stringify(bodyInput.group)}, ${JSON.stringify(bodyInput.name)})`
    : hasAttributeName(input)
      ? "_attr_get_named(ctx, _attr_operation_data(data))"
      : "entity_attribute_get(ctx, data)";
  return [
    "import adsk.core",
    ...(bodyInput
      ? []
      : [
          `data = cast('dict[str, object]', json.loads(${JSON.stringify(JSON.stringify(data))}))`,
        ]),
    ...documentSelection,
    "design = _cad_document_design(doc)",
    context,
    ...(aliasGuards.length
      ? [...(bodyInput ? [] : ["ctx.assert_identity()"]), ...aliasGuards]
      : []),
    `result = ${handler}`,
    ...(aliasGuards.length ? [...aliasGuards, "ctx.assert_identity()"] : []),
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const observedMethod = (
  input: CadMethodBuildInput,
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
    ...(!usesNativeBodyDocumentBinding(input, aliases)
      ? {}
      : { activateDocument: false, documentBinding: "__swarm_document__" }),
    roots: (input) => [
      ...new Set([...rootsFor(input, aliases, plan), ...aliasAssertionRoots]),
    ],
    selectSourcePlan: (input) => selectSourcePlanFor(input, aliases, plan),
    typingSources: (input) => {
      if (plan === "basic") return [];
      const typingSources = cadMethod.typingSources;
      return typeof typingSources === "function"
        ? typingSources(input)
        : (typingSources ?? []);
    },
    typeCheckSources: (input) => typeCheckSourcesFor(input, aliases, plan),
    conditions: (input) => ({
      ...documentPinPlan(input).conditions,
      entityAttributeGetBasic: plan === "basic",
      entityAttributeGetQuery: plan === "query",
      entityAttributeGetBodyNamed:
        observedRootBodyNamedAttributeInput(input, aliases) !== undefined,
    }),
    buildWrapper: (input) =>
      buildEntityAttributeGetWrapper(
        input,
        plan,
        cadAliasObservationGuardLines(aliases),
        aliases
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
        if (observedRootBodyNamedAttributeInput(input, aliases) !== undefined) {
          return createCadRuntime({
            sourceRoot,
            methods: [observedRootBodyMethod(input, aliases)],
            detachTypeCheckSources: true,
          }).prepare(input);
        }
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
          input,
          queries.length > 0 ? "query" : "basic",
          aliases
        );
        return createCadRuntime({
          sourceRoot,
          methods: [method],
          ...(observedRootBodyNamedAttributeInput(input, aliases) === undefined
            ? {}
            : { detachTypeCheckSources: true }),
        }).prepare(input);
      },
    });
  },
  resultMode: "none",
  roots: (input) => rootsFor(input),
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
  selectSourcePlan: (input) => selectSourcePlanFor(input),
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
  typeCheckSources: (input) => typeCheckSourcesFor(input),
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
