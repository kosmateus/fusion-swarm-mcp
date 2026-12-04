import type { JsonValue } from "../../../contracts";
import type { CadSourceReference } from "../../types";
import type {
  CadEntityContextProjection,
  CadEntityContextMethodProjector,
} from "./entity-context";

const filename = "src/cad/methods/shared/root-expression-facet.py";
const entityContextFilename = "src/cad/methods/shared/entity-context.py";
const entityContextTypeId = "shared.entity-context.type-check.CadContext";
const queryContextSourceId =
  "shared.entity-context.runtime-method._CadQueryContext";

export type CadRootExpressionMethod = "length" | "angle";

export type CadRootExpressionContextProjector = (
  requestedMembers: readonly string[],
  constructorBindings?: Readonly<Record<string, null>>
) => CadEntityContextProjection;

export interface CadRootReferencePlanEvidence {
  readonly branches: readonly string[];
  readonly referenceSerializerSymbol?: string;
}

export type CadBasicReferencePlanner<
  TSnapshot,
  TPlan extends CadRootReferencePlanEvidence,
> = (
  reference: JsonValue,
  snapshot: TSnapshot,
  projectContext: CadRootExpressionContextProjector,
  expectedKind?: string,
  includeReferenceSerializer?: boolean
) => TPlan;

const rootExpressionTypingSources = (
  methods: readonly CadRootExpressionMethod[],
  includeReferenceSerializer: boolean
): readonly CadSourceReference[] => [
  {
    id: "shared.root-expression-facet.typing.Protocol",
    filename,
    symbol: "Protocol",
    importName: "typing.Protocol",
  },
  {
    id: "shared.root-expression-facet.typing.CadRootExpressionContext",
    filename,
    symbol: "CadRootExpressionContext",
    typeOnly: true,
    members: [],
    typingMembers: [
      "assert_identity",
      ...(includeReferenceSerializer ? ["ref"] : []),
      ...methods,
    ],
    typeOnlyClassName: "CadRootExpressionContext",
    typeOnlyProtocol: true,
  },
];

const validateRootExpressionMethods = (
  methods: readonly CadRootExpressionMethod[]
): void => {
  if (
    !Array.isArray(methods) ||
    !methods.length ||
    methods.some((method) => method !== "length" && method !== "angle") ||
    new Set(methods).size !== methods.length
  )
    throw new TypeError("Expected unique root length/angle capabilities");
};

const withRootExpressionMethods = (
  projectContext: CadEntityContextMethodProjector,
  methods: readonly CadRootExpressionMethod[],
  rootOnlyReference = false
): CadRootExpressionContextProjector => {
  validateRootExpressionMethods(methods);

  return (requestedMembers, constructorBindings = {}) => {
    const runtimeMembers = [
      ...(methods.includes("length") ? ["length"] : []),
      ...(methods.includes("angle") ? ["_expression"] : []),
    ];
    const contextMembers = rootOnlyReference
      ? requestedMembers.filter((member) => member !== "resolve")
      : requestedMembers;
    const projection = projectContext(
      [...new Set([...contextMembers, ...runtimeMembers])],
      constructorBindings
    );
    const sources = [...projection.sources];
    const typeCheckSources = [...projection.typeCheckSources];
    const contextTypeIndex = typeCheckSources.findIndex(
      (source) =>
        source.id === entityContextTypeId &&
        source.filename === entityContextFilename &&
        source.symbol === "CadContext"
    );
    if (contextTypeIndex < 0)
      throw new Error(
        "Root expression projection omitted the CadContext type source"
      );
    const contextType = typeCheckSources[contextTypeIndex]!;
    typeCheckSources[contextTypeIndex] = {
      ...contextType,
      typingMembers: (contextType.typingMembers ?? []).filter(
        (member) => member !== "length" && member !== "angle"
      ),
    };

    if (methods.includes("angle")) {
      const queryContextIndex = sources.findIndex(
        (source) =>
          source.id === queryContextSourceId &&
          source.filename === entityContextFilename &&
          source.symbol === "_CadQueryContext"
      );
      if (queryContextIndex < 0)
        throw new Error(
          "Root angle projection omitted the canonical query-context source"
        );
      const queryContext = sources[queryContextIndex]!;
      const members = queryContext.members ?? [];
      if (!members.includes("_expression"))
        throw new Error(
          "Root angle projection omitted the canonical expression helper"
        );
      sources[queryContextIndex] = {
        ...queryContext,
        members: members.includes("angle") ? members : [...members, "angle"],
      };
    }

    return {
      ...projection,
      sources,
      typeCheckSources: [
        ...typeCheckSources,
        ...rootExpressionTypingSources(methods, contextMembers.includes("ref")),
      ],
    };
  };
};

const isRootOnlyReferencePlan = (plan: CadRootReferencePlanEvidence): boolean =>
  plan.branches.length === 1 &&
  plan.branches[0] === "root" &&
  plan.referenceSerializerSymbol === "_cad_basic_reference_ref_root";

/**
 * Compose expression methods only after the basic-reference plan proves that
 * the concrete input uses the root-only resolver and serializer.
 */
export const cadRootExpressionReferencePlan = <
  TSnapshot,
  TPlan extends CadRootReferencePlanEvidence,
>(
  reference: JsonValue,
  snapshot: TSnapshot,
  projectContext: CadRootExpressionContextProjector,
  planBasicReference: CadBasicReferencePlanner<TSnapshot, TPlan>,
  methods: readonly CadRootExpressionMethod[],
  expectedKind?: string
): TPlan => {
  validateRootExpressionMethods(methods);
  const basePlan = planBasicReference(
    reference,
    snapshot,
    projectContext,
    expectedKind,
    true
  );
  if (!isRootOnlyReferencePlan(basePlan)) return basePlan;
  return planBasicReference(
    reference,
    snapshot,
    withRootExpressionMethods(projectContext, methods, true),
    expectedKind,
    true
  );
};

export const cadRootExpressionContextProjector = (
  methods: readonly CadRootExpressionMethod[],
  projectContext: CadEntityContextMethodProjector
): CadRootExpressionContextProjector =>
  withRootExpressionMethods(projectContext, methods);
