import type { DocumentPin, JsonValue } from "../../contracts";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import { cadObservedBasicReferenceSourcePlan } from "../basic-reference-plan";
import type { CadAliasSnapshot } from "../routing/alias-observations";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import { cadEntityContextMethodProjection } from "./shared/entity-context";
import { cadRootExpressionReferencePlan } from "./shared/root-expression-facet";

const filename = "src/cad/methods/dock-sequence-check.py";
const contextFilename = "src/cad/methods/shared/entity-context.py";
const rootReference: JsonValue = { name: "root" };
const emptyAliasSnapshot: CadAliasSnapshot = Object.freeze({});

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

const rootExpressionPlan = () =>
  cadRootExpressionReferencePlan(
    rootReference,
    emptyAliasSnapshot,
    cadEntityContextMethodProjection,
    cadObservedBasicReferenceSourcePlan,
    ["length"],
    "component"
  );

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
    id: "dock.sequence.adsk.core",
    filename: contextFilename,
    symbol: "adsk",
    importName: "adsk.core",
  },
];

const contextTypeSources: readonly CadSourceReference[] = [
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

const typeCheckSources = (): readonly CadSourceReference[] => [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ id }) =>
    [
      "shared.document.type.design",
      "shared.document.type._CadProducts",
    ].includes(id)
  ),
  ...rootExpressionPlan().typeCheckSources,
  ...contextTypeSources,
];

const selectedRoots = (input: CadMethodBuildInput): readonly string[] => {
  const expressionPlan = rootExpressionPlan();
  return [
    "_dock_sequence_check",
    hasExplicitDisconnect(input.data)
      ? "_dock_sequence_explicit_disconnect"
      : "_dock_sequence_default_disconnect",
    "json",
    "adsk",
    ...expressionPlan.roots,
    "_cad_document_design",
    ...documentPinPlan(input.document).roots,
  ];
};

const buildWrapper = (input: CadMethodBuildInput): string => {
  const { data, document } = input;
  const pin = JSON.stringify(document);
  if (!pin)
    throw new Error("dock.sequence-check requires an exact document pin");
  const pinPlan = documentPinPlan(document);
  const expressionPlan = rootExpressionPlan();
  const serializerSymbol = expressionPlan.referenceSerializerSymbol;
  if (serializerSymbol === undefined)
    throw new Error("Root reference plan omitted its serializer");
  const disconnect = hasExplicitDisconnect(data)
    ? "_dock_sequence_explicit_disconnect"
    : "_dock_sequence_default_disconnect";
  const constructorArguments = [
    "_cad_basic_reference_resolver",
    serializerSymbol,
  ];
  if (
    expressionPlan.aliasSnapshotExpression !== undefined ||
    expressionPlan.trackProfileSelections
  )
    constructorArguments.push(expressionPlan.aliasSnapshotExpression ?? "None");
  if (expressionPlan.trackProfileSelections) constructorArguments.push("True");
  return [
    `data = _cad_cast('JsonObject', json.loads(${JSON.stringify(JSON.stringify(data))}))`,
    "application = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${pin}`,
    ...pinPlan.selectionLines({ app: "application", pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    expressionPlan.resolverSource,
    `ctx = _CadQueryContext(_cad_cast('adsk.core.Document', doc), design, ${constructorArguments.join(", ")})`,
    "ctx.assert_identity()",
    `result = _dock_sequence_check(ctx, data, ${disconnect})`,
    "ctx.assert_identity()",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "dock.sequence-check",
  resultMode: "none",
  roots: selectedRoots,
  conditions: (input) => ({
    ...documentPinPlan(input.document).conditions,
    ...rootExpressionPlan().conditions,
  }),
  definitions: [...cadDocumentPinDefinitions, ...handlerDefinitions],
  sources: [...cadDocumentPinSources, ...handlerSources],
  typeCheckSources,
  selectSourcePlan: () => {
    const expressionPlan = rootExpressionPlan();
    return {
      definitions: [
        ...cadDocumentPinDefinitions,
        ...expressionPlan.definitions,
        ...handlerDefinitions,
      ],
      sources: [
        ...cadDocumentPinSources,
        ...expressionPlan.sources,
        ...handlerSources,
      ],
    };
  },
  buildWrapper,
};
