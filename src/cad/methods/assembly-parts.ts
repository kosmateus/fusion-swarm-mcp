import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import { cadEntityRootBodyContextTypingSources } from "./shared/entity-context";

const filename = "src/cad/methods/assembly-parts.py";

const assemblyPartsDefinitions = [
  {
    symbol: "_assembly_parts_component_reference",
    sourceId: "assembly.parts.component-reference",
    dependencies: [],
  },
  {
    symbol: "_assembly_parts_occurrence_reference",
    sourceId: "assembly.parts.occurrence-reference",
    dependencies: [
      { symbol: "_assembly_parts_component_reference" },
      { symbol: "_cad_document_cast" },
    ],
  },
  {
    symbol: "_assembly_parts_catalog",
    sourceId: "assembly.parts.catalog",
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_assembly_parts",
    sourceId: "assembly.parts.handler",
    dependencies: [
      { symbol: "_assembly_parts_component_reference" },
      { symbol: "_assembly_parts_occurrence_reference" },
      { symbol: "_assembly_parts_catalog" },
    ],
  },
] as const;

const assemblyPartsSources = [
  {
    id: "assembly.parts.component-reference",
    filename,
    symbol: "_assembly_parts_component_reference",
  },
  {
    id: "assembly.parts.occurrence-reference",
    filename,
    symbol: "_assembly_parts_occurrence_reference",
  },
  {
    id: "assembly.parts.catalog",
    filename,
    symbol: "_assembly_parts_catalog",
  },
  {
    id: "assembly.parts.handler",
    filename,
    symbol: "_assembly_parts",
  },
] as const;

const assertEmptyInput = (data: CadMethodBuildInput["data"]): void => {
  if (
    data === null ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).length !== 0
  ) {
    throw new Error("assembly.parts data must be an empty object");
  }
};

const documentPinPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  assertEmptyInput(data);
  const pin = JSON.stringify(document);
  const pinPlan = documentPinPlan(document);
  const documentArgument = '_cad_document_cast("adsk.core.Document", doc)';
  return [
    "import adsk.core",
    "import json",
    `pin: dict[str, object] = ${pin}`,
    "application = adsk.core.Application.get()",
    ...pinPlan.selectionLines({ app: "application" }),
    `scoped_document = ${documentArgument}`,
    "design = _cad_document_design(scoped_document)",
    `print(json.dumps(_assembly_parts(scoped_document, design, ${JSON.stringify(data)}), allow_nan=False))`,
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "assembly.parts",
  roots: (input) => {
    assertEmptyInput(input.data);
    return [
      "_assembly_parts",
      "_cad_document_design",
      ...documentPinPlan(input.document).roots,
    ];
  },
  conditions: (input) => documentPinPlan(input.document).conditions,
  definitions: [...cadDocumentPinDefinitions, ...assemblyPartsDefinitions],
  sources: [...cadDocumentPinSources, ...assemblyPartsSources],
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(
      ({ symbol }) => symbol === "Callable" || symbol === "_CadProducts"
    ),
    ...cadEntityRootBodyContextTypingSources,
  ],
  buildWrapper,
};
