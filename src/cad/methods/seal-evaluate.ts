import type { JsonValue } from "../../contracts";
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

const sourceFile = "src/cad/methods/seal-evaluate.py";

const emptyAliasSnapshot: CadAliasSnapshot = Object.freeze({});
const rootExpressionPlan = cadRootExpressionReferencePlan(
  { name: "root" } satisfies JsonValue,
  emptyAliasSnapshot,
  cadEntityContextMethodProjection,
  cadObservedBasicReferenceSourcePlan,
  ["length"]
);

if (
  rootExpressionPlan.referenceSerializerSymbol !==
    "_cad_basic_reference_ref_root" ||
  rootExpressionPlan.branches.length !== 1 ||
  rootExpressionPlan.branches[0] !== "root"
)
  throw new Error(
    "seal.evaluate requires the canonical root reference serializer"
  );

const expectedRootPlanSymbols = [
  "_CadQueryContext",
  "_cad_basic_reference_root",
  "_cad_basic_reference_ref_root",
];
if (
  rootExpressionPlan.roots.length !== expectedRootPlanSymbols.length ||
  expectedRootPlanSymbols.some(
    (symbol) => !rootExpressionPlan.roots.includes(symbol)
  )
)
  throw new Error("seal.evaluate received an unexpected root-reference plan");

const rootExpressionRoots = rootExpressionPlan.roots.filter(
  (symbol) => symbol !== "_cad_basic_reference_root"
);

const documentPinPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const documentRoots = (input: CadMethodBuildInput): readonly string[] => [
  ...documentPinPlan(input).roots,
  "_cad_document_design",
];

const record = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const optionalFields = [
  "type",
  "gap",
  "swell",
  "stretch",
  "extrusionGapLimit",
  "pressure",
  "hardness",
  "hardStop",
] as const;

const presentOptionalFields = (
  input: CadMethodBuildInput
): readonly string[] => {
  const data = input.data;
  if (!record(data)) return [];
  return optionalFields.filter((field) => Object.hasOwn(data, field));
};

const pythonStringTuple = (values: readonly string[]): string =>
  values.length === 0
    ? "()"
    : `(${values.map((value) => JSON.stringify(value)).join(", ")}${
        values.length === 1 ? "," : ""
      })`;

const sealEvaluateRoots = (input: CadMethodBuildInput): readonly string[] => {
  const data = record(input.data) ? input.data : undefined;
  const hasGap = data !== undefined && Object.hasOwn(data, "gap");
  const hasGapLimit =
    hasGap && data !== undefined && Object.hasOwn(data, "extrusionGapLimit");
  const hasGapBasis =
    data !== undefined &&
    Object.hasOwn(data, "pressure") &&
    Object.hasOwn(data, "hardness");
  const hasSwell = data !== undefined && Object.hasOwn(data, "swell");
  const hasStretch = data !== undefined && Object.hasOwn(data, "stretch");
  const hasType = data !== undefined && Object.hasOwn(data, "type");
  const hasHardStop = data !== undefined && Object.hasOwn(data, "hardStop");

  return [
    "_seal_evaluate_state",
    "_seal_evaluate_result",
    "_seal_evaluate_contract",
    ...(hasType ? ["_seal_evaluate_type"] : []),
    ...(hasSwell ? ["_seal_evaluate_swell"] : []),
    ...(hasStretch ? ["_seal_evaluate_stretch"] : []),
    ...(hasGap
      ? [
          hasGapLimit
            ? hasGapBasis
              ? "_seal_evaluate_gap_with_limit"
              : "_seal_evaluate_gap_with_limit_without_basis"
            : "_seal_evaluate_gap_without_limit",
        ]
      : ["_seal_evaluate_no_gap"]),
    ...(hasHardStop ? ["_seal_evaluate_hard_stop"] : []),
  ];
};

const sealEvaluateDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_seal_evaluate_math",
    sourceId: "seal.evaluate.math",
    dependencies: [],
  },
  {
    symbol: "_seal_evaluate_fields",
    sourceId: "seal.evaluate.fields",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_seal_evaluate_mm",
    sourceId: "seal.evaluate.mm",
    dependencies: [],
  },
  {
    symbol: "_seal_evaluate_fraction",
    sourceId: "seal.evaluate.fraction",
    dependencies: [{ symbol: "_seal_evaluate_math" }],
  },
  {
    symbol: "_seal_evaluate_o_ring_dimensions",
    sourceId: "seal.evaluate.o-ring-dimensions",
    dependencies: [
      { symbol: "_seal_evaluate_fields" },
      { symbol: "_seal_evaluate_mm" },
      { symbol: "_seal_evaluate_math" },
    ],
  },
  {
    symbol: "_seal_evaluate_state",
    sourceId: "seal.evaluate.state",
    dependencies: [
      { symbol: "_seal_evaluate_fields" },
      { symbol: "_seal_evaluate_mm" },
      { symbol: "_seal_evaluate_o_ring_dimensions" },
    ],
  },
  {
    symbol: "_seal_evaluate_swell",
    sourceId: "seal.evaluate.swell",
    dependencies: [
      { symbol: "_seal_evaluate_fraction" },
      { symbol: "_seal_evaluate_math" },
    ],
  },
  {
    symbol: "_seal_evaluate_stretch",
    sourceId: "seal.evaluate.stretch",
    dependencies: [{ symbol: "_seal_evaluate_math" }],
  },
  {
    symbol: "_seal_evaluate_type",
    sourceId: "seal.evaluate.type",
    dependencies: [],
  },
  {
    symbol: "_seal_evaluate_result",
    sourceId: "seal.evaluate.result",
    dependencies: [{ symbol: "_seal_evaluate_math" }],
  },
  {
    symbol: "_seal_evaluate_no_gap",
    sourceId: "seal.evaluate.no-gap",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_seal_evaluate_gap_without_limit",
    sourceId: "seal.evaluate.gap-without-limit",
    dependencies: [{ symbol: "_seal_evaluate_mm" }, { symbol: "_cad_cast" }],
  },
  {
    symbol: "_seal_evaluate_gap_with_limit",
    sourceId: "seal.evaluate.gap-with-limit",
    dependencies: [{ symbol: "_seal_evaluate_mm" }, { symbol: "_cad_cast" }],
  },
  {
    symbol: "_seal_evaluate_gap_with_limit_without_basis",
    sourceId: "seal.evaluate.gap-with-limit-without-basis",
    dependencies: [{ symbol: "_seal_evaluate_mm" }, { symbol: "_cad_cast" }],
  },
  {
    symbol: "_seal_evaluate_hard_stop",
    sourceId: "seal.evaluate.hard-stop",
    dependencies: [
      { symbol: "_seal_evaluate_fields" },
      { symbol: "_seal_evaluate_mm" },
      { symbol: "_cad_cast" },
    ],
  },
  {
    symbol: "_seal_evaluate_contract",
    sourceId: "seal.evaluate.contract",
    dependencies: [],
  },
];

const sealEvaluateSources: readonly CadSourceReference[] = [
  {
    id: "seal.evaluate.math",
    filename: sourceFile,
    symbol: "_seal_evaluate_math",
    importName: "math",
  },
  ...sealEvaluateDefinitions
    .filter(({ symbol }) => symbol !== "_seal_evaluate_math")
    .map(({ symbol, sourceId }) => ({
      id: sourceId,
      filename: sourceFile,
      symbol,
    })),
];

const documentTypeCheckSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) => symbol === "_CadProducts"),
];
// The context projection already contributes the same Protocol import.
const rootExpressionTypeCheckSources =
  rootExpressionPlan.typeCheckSources.filter(
    ({ id }) => id !== "shared.root-expression-facet.typing.Protocol"
  );

export const cadMethod: CadMethodModule = {
  operation: "seal.evaluate",
  activateDocument: false,
  roots: (input) => [
    ...sealEvaluateRoots(input),
    ...rootExpressionRoots,
    ...documentRoots(input),
  ],
  conditions: (input) => ({
    ...rootExpressionPlan.conditions,
    ...documentPinPlan(input).conditions,
  }),
  definitions: [
    ...cadDocumentPinDefinitions,
    ...rootExpressionPlan.definitions,
    ...sealEvaluateDefinitions,
  ],
  sources: [
    ...cadDocumentPinSources,
    ...rootExpressionPlan.sources,
    ...sealEvaluateSources,
  ],
  typeCheckSources: [
    ...documentTypeCheckSources,
    ...rootExpressionTypeCheckSources,
  ],
  buildWrapper: (input) => {
    const pinPlan = documentPinPlan(input);
    const pinLines = pinPlan.selectionLines({
      pin: JSON.stringify(input.document),
    });
    const data = record(input.data) ? input.data : undefined;
    const hasSwell = data !== undefined && Object.hasOwn(data, "swell");
    const hasStretch = data !== undefined && Object.hasOwn(data, "stretch");
    const hasType = data !== undefined && Object.hasOwn(data, "type");
    const optionalCalls = sealEvaluateRoots(input).filter((symbol) =>
      [
        "_seal_evaluate_no_gap",
        "_seal_evaluate_gap_without_limit",
        "_seal_evaluate_gap_with_limit",
        "_seal_evaluate_gap_with_limit_without_basis",
        "_seal_evaluate_hard_stop",
      ].includes(symbol)
    );
    const optionalStatements = optionalCalls.map((symbol) => {
      if (symbol === "_seal_evaluate_no_gap")
        return "_seal_evaluate_no_gap(result)";
      if (symbol === "_seal_evaluate_gap_without_limit")
        return "_seal_evaluate_gap_without_limit(ctx, fields, result)";
      if (symbol === "_seal_evaluate_gap_with_limit_without_basis")
        return "_seal_evaluate_gap_with_limit_without_basis(ctx, fields, result)";
      if (symbol === "_seal_evaluate_gap_with_limit")
        return "status = _seal_evaluate_gap_with_limit(ctx, fields, result, status)";
      return "status = _seal_evaluate_hard_stop(ctx, fields, result, status)";
    });
    const installedCsStatements = [
      "cs_installed = dims['cs']",
      ...(hasSwell
        ? ["cs_installed = _seal_evaluate_swell(fields['swell'], cs_installed)"]
        : []),
      ...(hasStretch
        ? [
            "cs_installed = _seal_evaluate_stretch(fields['stretch'], cs_installed)",
          ]
        : []),
      ...(hasType ? ["_seal_evaluate_type(fields)"] : []),
    ];
    const optionalTuple = pythonStringTuple(presentOptionalFields(input));
    return [
      "import adsk.core",
      "import json",
      "app = adsk.core.Application.get()",
      ...pinLines,
      'doc = _cad_document_cast("adsk.core.Document", doc)',
      "design = _cad_document_design(doc)",
      `runtime_ctx = _CadQueryContext(doc, design, ${rootExpressionPlan.referenceSerializerSymbol})`,
      'ctx: "CadRootExpressionContext" = runtime_ctx',
      "ctx.assert_identity()",
      `_data = _cad_cast("object", json.loads(${JSON.stringify(JSON.stringify(input.data))}))`,
      `fields, dims, depth, width = _seal_evaluate_state(ctx, _data, ${optionalTuple})`,
      ...installedCsStatements,
      "result, status = _seal_evaluate_result(fields, dims, depth, width, cs_installed)",
      ...optionalStatements,
      '_component_ref = _cad_cast("JsonRecord | None", None)',
      "try:",
      '    _root = _cad_cast("adsk.core.Base", getattr(runtime_ctx, "root"))',
      "    _component_ref = ctx.ref(_root)",
      "except Exception:",
      "    _component_ref = None",
      '_document_identity = _cad_cast("JsonRecord", {"creationId": doc.creationId, "name": doc.name})',
      "_result = _seal_evaluate_contract(result, status, _document_identity, _component_ref)",
      "ctx.assert_identity()",
      "print(json.dumps(_result, allow_nan=False))",
      "",
    ].join("\n");
  },
};
