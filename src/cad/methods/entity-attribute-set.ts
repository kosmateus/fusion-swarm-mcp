import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentHostBindingTypeCheckSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "runtime/python/cad/entity_attribute_set.py";

type AttributeSetPlan = "body-token" | "component-root";

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isRootComponentReference = (value: unknown): boolean =>
  record(value) &&
  Object.keys(value).length === 2 &&
  Object.keys(value).every((key) => ["kind", "name"].includes(key)) &&
  value["kind"] === "component" &&
  value["name"] === "root";

const planFor = (input: CadMethodBuildInput): AttributeSetPlan => {
  const data = input.data;
  const reference = record(data) ? data["ref"] : undefined;
  if (
    record(reference) &&
    reference["kind"] === "body" &&
    typeof reference["token"] === "string" &&
    reference["token"].length > 0 &&
    (!Object.hasOwn(reference, "name") ||
      typeof reference["name"] === "string") &&
    isRootComponentReference(reference["component"]) &&
    Object.keys(reference).every((key) =>
      ["kind", "token", "name", "component"].includes(key)
    )
  )
    return "body-token";
  if (isRootComponentReference(reference)) return "component-root";
  throw new Error(
    "No exact entity.attribute.set payload plan for this reference"
  );
};

const documentPinPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const attributeDefinitions = [
  {
    symbol: "_CAD_PROTOCOL",
    sourceId: "entity.attribute.set.protocol",
    dependencies: [],
  },
  {
    symbol: "cast",
    sourceId: "entity.attribute.set.cast",
    dependencies: [],
  },
  {
    symbol: "_AttributeCollection",
    sourceId: "entity.attribute.set.collection",
    dependencies: [{ symbol: "_CAD_PROTOCOL" }],
  },
  {
    symbol: "_attr_data",
    sourceId: "entity.attribute.set.data",
    dependencies: [{ symbol: "cast" }],
  },
  {
    symbol: "_attr_entity",
    sourceId: "entity.attribute.set.entity",
    dependencies: [{ symbol: "cast" }, { symbol: "_AttributeCollection" }],
  },
  {
    symbol: "_attr_assert_identity",
    sourceId: "entity.attribute.set.identity",
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_attr_check",
    sourceId: "entity.attribute.set.check",
    dependencies: [],
  },
  {
    symbol: "_attr_body_by_token",
    sourceId: "entity.attribute.set.body-token",
    dependencies: [{ symbol: "cast" }],
  },
  {
    symbol: "_attr_store",
    sourceId: "entity.attribute.set.store",
    dependencies: [{ symbol: "_AttributeCollection" }],
  },
  {
    symbol: "_attr_write",
    sourceId: "entity.attribute.set.write",
    dependencies: [],
  },
  {
    symbol: "entity_attribute_set_body_token",
    sourceId: "entity.attribute.set.body-handler",
    dependencies: [
      { symbol: "_attr_data" },
      { symbol: "_attr_body_by_token" },
      { symbol: "_attr_entity" },
      { symbol: "_attr_check" },
      { symbol: "_attr_store" },
      { symbol: "_attr_write" },
    ],
  },
  {
    symbol: "entity_attribute_set_component_root",
    sourceId: "entity.attribute.set.root-component-handler",
    dependencies: [
      { symbol: "_attr_data" },
      { symbol: "_attr_entity" },
      { symbol: "_attr_check" },
      { symbol: "_attr_store" },
      { symbol: "_attr_write" },
    ],
  },
] as const;

const attributeSources = [
  {
    id: "entity.attribute.set.protocol",
    filename,
    symbol: "_CAD_PROTOCOL",
    importName: "typing.Protocol",
  },
  {
    id: "entity.attribute.set.cast",
    filename,
    symbol: "cast",
    importName: "typing.cast",
  },
  {
    id: "entity.attribute.set.collection",
    filename,
    symbol: "_AttributeCollection",
  },
  { id: "entity.attribute.set.data", filename, symbol: "_attr_data" },
  { id: "entity.attribute.set.entity", filename, symbol: "_attr_entity" },
  {
    id: "entity.attribute.set.identity",
    filename,
    symbol: "_attr_assert_identity",
  },
  { id: "entity.attribute.set.check", filename, symbol: "_attr_check" },
  { id: "entity.attribute.set.store", filename, symbol: "_attr_store" },
  {
    id: "entity.attribute.set.body-token",
    filename,
    symbol: "_attr_body_by_token",
  },
  { id: "entity.attribute.set.write", filename, symbol: "_attr_write" },
  {
    id: "entity.attribute.set.body-handler",
    filename,
    symbol: "entity_attribute_set_body_token",
  },
  {
    id: "entity.attribute.set.root-component-handler",
    filename,
    symbol: "entity_attribute_set_component_root",
  },
] as const;

const documentTypingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    ["Callable", "_CadProducts"].includes(symbol)
  ),
];

const attributeTypingSources = [
  ...cadDocumentHostBindingTypeCheckSources.filter(
    ({ symbol }) => symbol === "adsk"
  ),
] as const;

export const buildEntityAttributeSetWrapper = (
  input: CadMethodBuildInput,
  plan: AttributeSetPlan
): string => {
  const pinPlan = documentPinPlan(input);
  const pinDocumentType =
    input.document.version !== undefined && input.document.version !== null
      ? "_CadPinVersionDocument"
      : input.document.fileId !== undefined && input.document.fileId !== null
        ? "_CadPinFileIdDocument"
        : "_CadPinDocument";
  const app = pinPlan.conditions.documentPinNarrowNameCID
    ? "app"
    : `_cad_document_cast("_CadPinApplication[${pinDocumentType}]", app)`;
  const handler =
    plan === "body-token"
      ? "entity_attribute_set_body_token"
      : "entity_attribute_set_component_root";
  return [
    "import adsk.core",
    "import json",
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${JSON.stringify(input.document)}`,
    ...pinPlan.selectionLines({ app, pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    `_attr_assert_identity(doc, design, ${JSON.stringify(input.document.creationId)})`,
    `data = _cad_document_cast("dict[str, object]", json.loads(${JSON.stringify(JSON.stringify(input.data))}))`,
    `result = ${handler}(doc, design, data)`,
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "entity.attribute.set",
  resultMode: "none",
  roots: (input) => [
    "_attr_assert_identity",
    planFor(input) === "body-token"
      ? "entity_attribute_set_body_token"
      : "entity_attribute_set_component_root",
    "_cad_document_design",
    ...documentPinPlan(input).roots,
  ],
  conditions: (input) => documentPinPlan(input).conditions,
  definitions: [...cadDocumentPinDefinitions, ...attributeDefinitions],
  sources: [...cadDocumentPinSources, ...attributeSources],
  typingSources: [...documentTypingSources, ...attributeTypingSources],
  buildWrapper: (input) =>
    buildEntityAttributeSetWrapper(input, planFor(input)),
};
