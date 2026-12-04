import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "./types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./methods/shared/document";
import {
  cadEntityBodyCandidatesPlan,
  cadEntityRootBodyContextPlan,
  cadEntityRootBodyContextSources,
  cadEntityRootBodyContextTypingSources,
} from "./methods/shared/entity-context";
import {
  cadEntityComponentBoxDescriptionPlan,
  cadEntityComponentEnumerationPlan,
} from "./methods/shared/entity-description-profiles";

const filename = "src/cad/methods/entity-list.py";

interface EntityListSourcePlan {
  readonly roots: readonly string[];
  readonly conditions: Readonly<Record<string, boolean>>;
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typeCheckSources: readonly CadSourceReference[];
  readonly profile: "body-root" | "component-root";
}

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const distinctTypes = (
  references: readonly CadSourceReference[]
): readonly CadSourceReference[] => {
  const seen = new Set<string>();
  return references.filter((reference) => {
    const key = [
      reference.importName ?? reference.symbol,
      reference.guard ?? "",
    ].join(":");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const documentTypingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    ["_CAD_FUSION", "Callable", "_CadProducts"].includes(symbol)
  ),
];

const sharedDocumentContextDefinition =
  cadEntityRootBodyContextPlan.definitions.find(
    ({ symbol }) => symbol === "_CadDocumentContext"
  )!;
const sharedDocumentContextSource = cadEntityRootBodyContextSources.find(
  ({ symbol }) => symbol === "_CadDocumentContext"
)!;

const entityListBodyRootDefinitions: readonly CadSourceDefinition[] = [
  ...cadDocumentPinDefinitions,
  ...cadEntityRootBodyContextPlan.definitions,
  ...cadEntityBodyCandidatesPlan.definitions,
  {
    symbol: "_cad_entity_list_root_body_description",
    sourceId: "entity-list.root-body.describe",
    dependencies: [],
  },
  {
    symbol: "entity_list_root_body",
    sourceId: "entity-list.root-body.handler",
    dependencies: [
      { symbol: "_cad_entity_list_root_body_description" },
      { symbol: "_cad_entity_candidate_bodies" },
    ],
  },
];

const entityListBodyRootSources: readonly CadSourceReference[] = [
  ...cadDocumentPinSources,
  ...cadEntityRootBodyContextPlan.sources,
  ...cadEntityBodyCandidatesPlan.sources,
  {
    id: "entity-list.root-body.describe",
    filename,
    symbol: "_cad_entity_list_root_body_description",
  },
  {
    id: "entity-list.root-body.handler",
    filename,
    symbol: "entity_list_root_body",
  },
];

const entityListComponentDefinitions: readonly CadSourceDefinition[] = [
  ...cadDocumentPinDefinitions,
  sharedDocumentContextDefinition,
  ...cadEntityComponentEnumerationPlan.definitions,
  ...cadEntityComponentBoxDescriptionPlan.definitions,
  {
    symbol: "_cad_entity_list_component_reference",
    sourceId: "entity-list.component.reference",
    dependencies: [],
  },
  {
    symbol: "_cad_entity_list_component_description",
    sourceId: "entity-list.component.description",
    dependencies: [
      { symbol: "_cad_entity_list_component_reference" },
      { symbol: "_cad_entity_component_box_snapshot" },
    ],
  },
  {
    symbol: "entity_list_component_root",
    sourceId: "entity-list.component.handler",
    dependencies: [
      { symbol: "_cad_entities_component" },
      { symbol: "_cad_entity_list_component_description" },
    ],
  },
];

const entityListComponentSources: readonly CadSourceReference[] = [
  ...cadDocumentPinSources,
  sharedDocumentContextSource,
  ...cadEntityComponentEnumerationPlan.sources,
  ...cadEntityComponentBoxDescriptionPlan.sources,
  {
    id: "entity-list.component.reference",
    filename,
    symbol: "_cad_entity_list_component_reference",
  },
  {
    id: "entity-list.component.description",
    filename,
    symbol: "_cad_entity_list_component_description",
  },
  {
    id: "entity-list.component.handler",
    filename,
    symbol: "entity_list_component_root",
  },
];

const resolveProfile = (input: CadMethodBuildInput): EntityListSourcePlan => {
  const data = input.data;
  if (
    !record(data) ||
    Object.keys(data).length !== 1 ||
    (data["kind"] !== "body" && data["kind"] !== "component")
  )
    throw new Error(
      "No qualified entity.list profile for this input; " +
        "only root body and component profiles are prepared"
    );

  const documentPlan = cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
  if (data["kind"] === "body") {
    return {
      profile: "body-root",
      roots: [
        ...documentPlan.roots,
        "_cad_document_design",
        ...cadEntityRootBodyContextPlan.roots,
        ...cadEntityBodyCandidatesPlan.roots,
        "entity_list_root_body",
      ],
      conditions: documentPlan.conditions,
      definitions: entityListBodyRootDefinitions,
      sources: entityListBodyRootSources,
      typeCheckSources: distinctTypes([
        ...documentTypingSources,
        ...cadEntityRootBodyContextTypingSources,
      ]),
    };
  }

  return {
    profile: "component-root",
    roots: [
      ...documentPlan.roots,
      "_cad_document_design",
      "_CadDocumentContext",
      ...cadEntityComponentEnumerationPlan.roots,
      ...cadEntityComponentBoxDescriptionPlan.roots,
      "entity_list_component_root",
    ],
    conditions: documentPlan.conditions,
    definitions: entityListComponentDefinitions,
    sources: entityListComponentSources,
    typeCheckSources: distinctTypes([
      ...documentTypingSources,
      ...cadEntityRootBodyContextTypingSources,
      ...cadEntityComponentEnumerationPlan.typeCheckSources,
      ...cadEntityComponentBoxDescriptionPlan.typeCheckSources,
    ]),
  };
};

const wrapper = (input: CadMethodBuildInput, plan: EntityListSourcePlan) => {
  const pin = JSON.stringify(input.document);
  if (!pin) throw new Error("An exact document pin is required");
  const documentPlan = cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
  const lines = [
    "import adsk.core",
    "import json",
    "app = adsk.core.Application.get()",
    ...documentPlan.selectionLines({ pin }),
    'doc = _cad_document_cast("adsk.core.Document", doc)',
    "design = _cad_document_design(doc)",
  ];

  if (plan.profile === "body-root") {
    lines.push(
      "ctx = _cad_entity_root_body_context(doc, design)",
      "print(json.dumps(entity_list_root_body(ctx), allow_nan=False))"
    );
  } else {
    lines.push(
      "ctx = _CadDocumentContext(doc, design)",
      "ctx.assert_identity()",
      "print(json.dumps(entity_list_component_root(ctx), allow_nan=False))"
    );
  }
  lines.push("");
  return lines.join("\n");
};

/**
 * Private method-owned consumer for the two currently qualified profiles.
 * It is deliberately not exported as a packaged cadMethod until the full
 * catalog contract, including all kinds and scopes, has exact source plans.
 */
export const cadEntityListProfileMethod: CadMethodModule = {
  operation: "entity.list",
  resultMode: "none",
  activateDocument: false,
  roots: (input) => resolveProfile(input).roots,
  conditions: (input) => resolveProfile(input).conditions,
  definitions: [],
  sources: [],
  selectSourcePlan: (input) => {
    const plan = resolveProfile(input);
    return {
      definitions: plan.definitions,
      sources: plan.sources,
    };
  },
  typeCheckSources: (input) => resolveProfile(input).typeCheckSources,
  buildWrapper: (input) => wrapper(input, resolveProfile(input)),
};
