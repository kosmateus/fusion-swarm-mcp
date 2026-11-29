import type { CadMethodBuildInput, CadMethodModule } from "../types";
import { entityAttributeGetReferencePlan } from "../routing/entity-attribute-get-reference-plan";
import type { EntityAttributeGetReferencePlan } from "../routing/entity-attribute-get-reference-plan";
import {
  cadDocumentDefinitions,
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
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

const documentPinPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: referencePlan(input) === "root",
  });

const attributeDefinitions = [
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
] as const;

const attributeSources = [
  ...(
    [
      ["entity.attribute.get.attr_entity", "_attr_entity"],
      ["entity.attribute.get.attr_request", "_attr_request"],
      ["entity.attribute.get.attr_values", "_attr_values"],
      ["entity.attribute.get.result", "_attribute_result"],
      ["entity.attribute.get.handler", "entity_attribute_get"],
      ["entity.attribute.get.root-handler", "entity_attribute_get_root"],
    ] as const
  ).map(([id, symbol]) => ({ id, filename, symbol })),
];

const documentDefinitions = [
  ...cadDocumentPinDefinitions,
  ...cadDocumentDefinitions.filter(
    ({ symbol }) => symbol === "_cad_document_target"
  ),
];

const documentSources = [
  ...cadDocumentPinSources,
  ...cadDocumentSources.filter(
    ({ symbol }) => symbol === "_cad_document_target"
  ),
];

export const buildEntityAttributeGetWrapper = (
  input: CadMethodBuildInput,
  plan: EntityAttributeGetReferencePlan
): string => {
  const { data, document } = input;
  const serializedInput = JSON.stringify({ data, document });
  if (plan === "root") {
    const pinPlan = cadDocumentPinPlan(document, { narrowNameCID: true });
    const pinDocumentType =
      document.version !== undefined && document.version !== null
        ? "_CadPinVersionDocument"
        : document.fileId !== undefined && document.fileId !== null
          ? "_CadPinFileIdDocument"
          : "_CadPinDocument";
    const app = pinPlan.conditions.documentPinNarrowNameCID
      ? "app"
      : `_cad_document_cast("_CadPinApplication[${pinDocumentType}]", app)`;
    return [
      "import adsk.core",
      "import json",
      `request = _cad_document_cast('dict[str, object]', json.loads(${JSON.stringify(serializedInput)}))`,
      "document_pin = _cad_document_cast('dict[str, object]', request['document'])",
      "app = adsk.core.Application.get()",
      ...pinPlan.selectionLines({ app, pin: "document_pin" }),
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
      ? "ctx = _cad_entity_query_context(doc, design, _entity_resolve_reference)"
      : "ctx = _cad_entity_context(doc, design)";
  return [
    "import adsk.core",
    `request = _cad_document_cast('dict[str, object]', json.loads(${JSON.stringify(serializedInput)}))`,
    "app = _cad_document_cast('_CadApplication', adsk.core.Application.get())",
    "document_pin = _cad_document_cast('dict[str, object]', request['document'])",
    "doc = _cad_document_cast('adsk.core.Document', _cad_document_target(app, document_pin))",
    "design = _cad_document_design(_cad_document_cast('_CadDocument', doc))",
    context,
    "result = entity_attribute_get(ctx, request['data'])",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "entity.attribute.get",
  roots: (input) =>
    referencePlan(input) === "root"
      ? [
          "entity_attribute_get_root",
          "_cad_document_design",
          ...documentPinPlan(input).roots,
        ]
      : [
          "entity_attribute_get",
          "_cad_document_target",
          "_cad_document_design",
        ],
  conditions: (input) => ({
    ...documentPinPlan(input).conditions,
    entityAttributeGetBasic: referencePlan(input) === "basic",
    entityAttributeGetQuery: referencePlan(input) === "query",
  }),
  definitions: [
    ...documentDefinitions,
    ...cadEntityContextDefinitions,
    ...cadEntityQueryContextDefinitions,
    ...cadEntityQueryDefinitions,
    ...attributeDefinitions,
  ],
  sources: [
    ...documentSources,
    ...cadEntityContextSources,
    ...cadEntityQueryContextSources,
    ...cadEntityQuerySources,
    ...attributeSources,
  ],
  typingSources: (input) => [
    ...cadDocumentTypingSources,
    ...cadEntityContextTypingSources.filter(
      ({ symbol }) =>
        symbol !== "_CAD_TYPEVAR" &&
        symbol !== "Callable" &&
        !(symbol === "adsk" && referencePlan(input) === "root")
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
