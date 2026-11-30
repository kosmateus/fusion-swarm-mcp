import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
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

const buildWrapper = ({ data }: CadMethodBuildInput): string => {
  assertEmptyInput(data);
  return [
    "import json",
    "from typing import cast",
    "if TYPE_CHECKING:",
    "    import adsk.core",
    'doc = cast("adsk.core.Document", globals()["__swarm_document__"])',
    "design = _cad_document_design(doc)",
    `print(json.dumps(_assembly_parts(doc, design, ${JSON.stringify(data)}), allow_nan=False))`,
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "assembly.parts",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: (input) => {
    assertEmptyInput(input.data);
    return ["_assembly_parts", "_cad_document_design"];
  },
  conditions: {},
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
