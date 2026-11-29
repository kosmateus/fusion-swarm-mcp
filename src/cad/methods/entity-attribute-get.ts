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

const documentPinPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
const documentRoots = (input: CadMethodBuildInput): readonly string[] => [
  ...documentPinPlan(input).roots,
  "_cad_document_design",
];

const referencePlan = (input: CadMethodBuildInput) => {
  const data = input.data;
  const reference =
    data !== null && typeof data === "object"
      ? Reflect.get(data, "ref")
      : undefined;
  return entityAttributeGetReferencePlan(reference);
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
  roots: (input) => ["entity_attribute_get", ...documentRoots(input)],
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
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CadProducts"].includes(symbol)
    ),
    ...cadEntityContextTypingSources,
    ...cadEntityQueryTypingSources,
    {
      id: "entity.attribute.get.type.attribute-collection",
      filename,
      symbol: "_AttributeCollection",
      typeOnly: true,
    },
  ],
  buildWrapper: (input) =>
    buildEntityAttributeGetWrapper(input, referencePlan(input)),
};
