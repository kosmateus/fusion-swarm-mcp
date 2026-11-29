import type { CadMethodBuildInput, CadMethodModule } from "../types";
import { entityAttributeGetReferencePlan } from "../routing/entity-attribute-get-reference-plan";
import type { EntityAttributeGetReferencePlan } from "../routing/entity-attribute-get-reference-plan";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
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
  { data, document }: CadMethodBuildInput,
  plan: EntityAttributeGetReferencePlan
): string => {
  const input = JSON.stringify({ data, document });
  const context =
    plan === "query"
      ? "ctx = _cad_entity_query_context(doc, design, _entity_resolve_reference)"
      : "ctx = _cad_entity_context(doc, design)";
  return [
    "import adsk.core",
    `request = cast('dict[str, object]', json.loads(${JSON.stringify(input)}))`,
    "app = cast('_CadApplication', adsk.core.Application.get())",
    "document_pin = cast('dict[str, object]', request['document'])",
    "doc = cast('adsk.core.Document', _cad_document_target(app, document_pin))",
    "design = _cad_document_design(cast('_CadDocument', doc))",
    context,
    "result = entity_attribute_get(ctx, request['data'])",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "entity.attribute.get",
  roots: [
    "entity_attribute_get",
    "_cad_document_target",
    "_cad_document_design",
  ],
  conditions: (input) => {
    const plan = referencePlan(input);
    return {
      entityAttributeGetBasic: plan === "basic",
      entityAttributeGetQuery: plan === "query",
    };
  },
  definitions: [
    ...cadDocumentDefinitions,
    ...cadEntityContextDefinitions,
    ...cadEntityQueryContextDefinitions,
    ...cadEntityQueryDefinitions,
    ...attributeDefinitions,
  ],
  sources: [
    ...cadDocumentSources,
    ...cadEntityContextSources,
    ...cadEntityQueryContextSources,
    ...cadEntityQuerySources,
    ...attributeSources,
  ],
  typingSources: [
    ...cadDocumentTypingSources,
    ...cadEntityContextTypingSources.filter(
      ({ symbol }) => symbol !== "_CAD_TYPEVAR"
    ),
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
