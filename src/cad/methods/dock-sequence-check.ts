import type { DocumentPin, JsonValue } from "../../contracts";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import { cadEntityContextTypingSources } from "./shared/entity-context";

const filename = "src/cad/methods/dock-sequence-check.py";
const contextFilename = "src/cad/methods/shared/entity-context.py";
const contextSourceId = (symbol: string) => `dock.sequence.context.${symbol}`;

const isRecord = (
  value: JsonValue
): value is Readonly<Record<string, JsonValue>> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const hasExplicitDisconnect = (data: JsonValue): boolean =>
  isRecord(data) &&
  data["disconnect"] !== undefined &&
  data["disconnect"] !== null;

const documentPinPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const contextDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "CadContext",
    sourceId: contextSourceId("CadContext"),
    dependencies: [],
  },
  {
    symbol: "_CadQueryContext",
    sourceId: contextSourceId("_CadQueryContext"),
    dependencies: [
      { symbol: "CadContext" },
      { symbol: "_cad_cast" },
      { symbol: "_CAD_UNITLESS" },
      { symbol: "math" },
      { symbol: "re" },
    ],
  },
  {
    symbol: "_cad_cast",
    sourceId: contextSourceId("_cad_cast"),
    dependencies: [],
  },
  {
    symbol: "_CAD_UNITLESS",
    sourceId: contextSourceId("_CAD_UNITLESS"),
    dependencies: [],
  },
  { symbol: "math", sourceId: contextSourceId("math"), dependencies: [] },
  { symbol: "re", sourceId: contextSourceId("re"), dependencies: [] },
];

const contextSources: readonly CadSourceReference[] = [
  {
    id: contextSourceId("CadContext"),
    filename: contextFilename,
    symbol: "CadContext",
    members: ["__init__", "assert_identity"],
    typingMembers: ["length"],
  },
  {
    id: contextSourceId("_CadQueryContext"),
    filename: contextFilename,
    symbol: "_CadQueryContext",
    members: ["_expression", "length"],
  },
  {
    id: contextSourceId("_cad_cast"),
    filename: contextFilename,
    symbol: "_cad_cast",
    importName: "typing.cast",
  },
  {
    id: contextSourceId("_CAD_UNITLESS"),
    filename: contextFilename,
    symbol: "_CAD_UNITLESS",
  },
  {
    id: contextSourceId("math"),
    filename: contextFilename,
    symbol: "math",
    importName: "math",
  },
  {
    id: contextSourceId("re"),
    filename: contextFilename,
    symbol: "re",
    importName: "re",
  },
];

const handlerDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_dock_sequence_check",
    sourceId: "dock.sequence.handler",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_dock_sequence_mm" },
      { symbol: "_dock_sequence_contract" },
    ],
  },
  {
    symbol: "_dock_sequence_default_disconnect",
    sourceId: "dock.sequence.default-disconnect",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_dock_sequence_explicit_disconnect",
    sourceId: "dock.sequence.explicit-disconnect",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_dock_sequence_mm",
    sourceId: "dock.sequence.mm",
    dependencies: [],
  },
  {
    symbol: "_dock_sequence_contract",
    sourceId: "dock.sequence.contract",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "json",
    sourceId: "dock.sequence.json",
    dependencies: [],
  },
  { symbol: "adsk", sourceId: "dock.sequence.adsk.core", dependencies: [] },
];

const handlerSources: readonly CadSourceReference[] = [
  {
    id: "dock.sequence.handler",
    filename,
    symbol: "_dock_sequence_check",
  },
  {
    id: "dock.sequence.default-disconnect",
    filename,
    symbol: "_dock_sequence_default_disconnect",
  },
  {
    id: "dock.sequence.explicit-disconnect",
    filename,
    symbol: "_dock_sequence_explicit_disconnect",
  },
  {
    id: "dock.sequence.mm",
    filename,
    symbol: "_dock_sequence_mm",
  },
  {
    id: "dock.sequence.contract",
    filename,
    symbol: "_dock_sequence_contract",
  },
  {
    id: "dock.sequence.json",
    filename: contextFilename,
    symbol: "json",
    importName: "json",
  },
  {
    id: "dock.sequence.adsk.core",
    filename: contextFilename,
    symbol: "adsk",
    importName: "adsk.core",
  },
];

const contextTypingSymbols = new Set([
  "CadEntity",
  "Callable",
  "JsonObject",
  "JsonRecord",
  "JsonValue",
  "Mapping",
  "Sequence",
  "TypeAlias",
]);

const contextTypeSources: readonly CadSourceReference[] = [
  ...cadEntityContextTypingSources.filter(({ symbol }) =>
    contextTypingSymbols.has(symbol)
  ),
  {
    id: "dock.sequence.context.typing.adsk.core",
    filename: contextFilename,
    symbol: "adsk",
    importName: "adsk.core",
  },
  {
    id: "dock.sequence.context.typing.TYPE_CHECKING",
    filename: contextFilename,
    symbol: "TYPE_CHECKING",
    importName: "typing.TYPE_CHECKING",
  },
];

const typingSources: readonly CadSourceReference[] = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ id }) =>
    [
      "shared.document.type.design",
      "shared.document.type._CadProducts",
    ].includes(id)
  ),
  ...contextTypeSources,
];

const selectedRoots = (input: CadMethodBuildInput): readonly string[] => [
  "_dock_sequence_check",
  hasExplicitDisconnect(input.data)
    ? "_dock_sequence_explicit_disconnect"
    : "_dock_sequence_default_disconnect",
  "json",
  "adsk",
  "_CadQueryContext",
  "_cad_document_design",
  ...documentPinPlan(input.document).roots,
];

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const pin = JSON.stringify(document);
  if (!pin)
    throw new Error("dock.sequence-check requires an exact document pin");
  const pinPlan = documentPinPlan(document);
  const disconnect = hasExplicitDisconnect(data)
    ? "_dock_sequence_explicit_disconnect"
    : "_dock_sequence_default_disconnect";
  return [
    `data = _cad_cast('JsonObject', json.loads(${JSON.stringify(JSON.stringify(data))}))`,
    "application = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${pin}`,
    ...pinPlan.selectionLines({ app: "application", pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    "ctx = _CadQueryContext(doc, design)",
    "ctx.assert_identity()",
    `result = _dock_sequence_check(ctx, data, ${disconnect})`,
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "dock.sequence-check",
  resultMode: "none",
  roots: selectedRoots,
  conditions: ({ document }) => documentPinPlan(document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...contextDefinitions,
    ...handlerDefinitions,
  ],
  sources: [...cadDocumentPinSources, ...contextSources, ...handlerSources],
  typingSources,
  buildWrapper,
};
