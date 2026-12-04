import type { JsonValue } from "../../contracts";
import { cadObservedBasicReferenceSourcePlan } from "../basic-reference-plan";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceReference,
} from "../types";
import {
  cadDocumentPinTypingSources,
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextMethodProjection,
  cadEntityContextSources,
} from "./shared/entity-context";
import { cadRootExpressionReferencePlan } from "./shared/root-expression-facet";

const filename = "src/cad/methods/spring-evaluate.py";
const rootReference = { kind: "component", name: "root" } satisfies JsonValue;
const emptyAliasSnapshot = Object.freeze({});

const record = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const hasInput = (input: CadMethodBuildInput, key: string): boolean =>
  record(input.data) && Object.hasOwn(input.data, key);

const geometryName = (input: CadMethodBuildInput): "zero" | "positive" =>
  record(input.data) && input.data["activeCoils"] === 0 ? "zero" : "positive";

const optionName = (
  input: CadMethodBuildInput
):
  | "default"
  | "installed"
  | "compressed"
  | "compressed_installed"
  | "deflection"
  | "deflection_installed" => {
  if (hasInput(input, "compressedLength"))
    return hasInput(input, "installedLength")
      ? "compressed_installed"
      : "compressed";
  if (hasInput(input, "deflection"))
    return hasInput(input, "installedLength")
      ? "deflection_installed"
      : "deflection";
  return hasInput(input, "installedLength") ? "installed" : "default";
};

const documentPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const referencePlan = () => {
  const projectRootContext = (
    members: readonly string[],
    constructorBindings: Readonly<Record<string, null>> = {}
  ) => {
    const rootBindings = { ...constructorBindings };
    // Keep the canonical root component on the context for ref(ctx.component).
    delete rootBindings["track_reference_scope"];
    return cadEntityContextMethodProjection(members, rootBindings);
  };
  return cadRootExpressionReferencePlan(
    rootReference,
    emptyAliasSnapshot,
    projectRootContext,
    cadObservedBasicReferenceSourcePlan,
    ["length"],
    "component"
  );
};

const springDefinitions = [
  {
    symbol: "_spring_evaluate_model_fields",
    sourceId: "spring.evaluate.model-fields",
    dependencies: [{ symbol: "_spring_evaluate_cast" }],
  },
  {
    symbol: "_spring_evaluate_number",
    sourceId: "spring.evaluate.number",
    dependencies: [{ symbol: "_spring_evaluate_math" }],
  },
  {
    symbol: "_spring_evaluate_measure",
    sourceId: "spring.evaluate.measure",
    dependencies: [
      { symbol: "_spring_evaluate_math" },
      { symbol: "_spring_evaluate_re" },
    ],
  },
  {
    symbol: "_spring_evaluate_length",
    sourceId: "spring.evaluate.length",
    dependencies: [],
  },
  {
    symbol: "_spring_evaluate_dimensions",
    sourceId: "spring.evaluate.dimensions",
    dependencies: [
      { symbol: "_spring_evaluate_model_fields" },
      { symbol: "_spring_evaluate_length" },
      { symbol: "_spring_evaluate_number" },
      { symbol: "_spring_evaluate_measure" },
      { symbol: "_SPRING_EVALUATE_PRESSURE_MPA" },
      { symbol: "_SPRING_EVALUATE_DENSITY_KGPM3" },
    ],
  },
  {
    symbol: "_spring_evaluate_wire_length",
    sourceId: "spring.evaluate.wire-length",
    dependencies: [{ symbol: "_spring_evaluate_math" }],
  },
  {
    symbol: "_spring_evaluate_geometry_positive",
    sourceId: "spring.evaluate.geometry-positive",
    dependencies: [
      { symbol: "_spring_evaluate_math" },
      { symbol: "_spring_evaluate_wire_length" },
    ],
  },
  {
    symbol: "_spring_evaluate_geometry_zero",
    sourceId: "spring.evaluate.geometry-zero",
    dependencies: [
      { symbol: "_spring_evaluate_math" },
      { symbol: "_spring_evaluate_wire_length" },
    ],
  },
  {
    symbol: "_spring_evaluate_force",
    sourceId: "spring.evaluate.force",
    dependencies: [],
  },
  {
    symbol: "_spring_evaluate_options_default",
    sourceId: "spring.evaluate.options-default",
    dependencies: [],
  },
  {
    symbol: "_spring_evaluate_options_installed",
    sourceId: "spring.evaluate.options-installed",
    dependencies: [
      { symbol: "_spring_evaluate_length" },
      { symbol: "_spring_evaluate_cast" },
      { symbol: "_spring_evaluate_force" },
    ],
  },
  {
    symbol: "_spring_evaluate_options_compressed",
    sourceId: "spring.evaluate.options-compressed",
    dependencies: [
      { symbol: "_spring_evaluate_length" },
      { symbol: "_spring_evaluate_cast" },
      { symbol: "_spring_evaluate_force" },
    ],
  },
  {
    symbol: "_spring_evaluate_options_compressed_installed",
    sourceId: "spring.evaluate.options-compressed-installed",
    dependencies: [
      { symbol: "_spring_evaluate_length" },
      { symbol: "_spring_evaluate_cast" },
      { symbol: "_spring_evaluate_force" },
    ],
  },
  {
    symbol: "_spring_evaluate_options_deflection",
    sourceId: "spring.evaluate.options-deflection",
    dependencies: [
      { symbol: "_spring_evaluate_length" },
      { symbol: "_spring_evaluate_cast" },
      { symbol: "_spring_evaluate_force" },
    ],
  },
  {
    symbol: "_spring_evaluate_options_deflection_installed",
    sourceId: "spring.evaluate.options-deflection-installed",
    dependencies: [
      { symbol: "_spring_evaluate_length" },
      { symbol: "_spring_evaluate_cast" },
      { symbol: "_spring_evaluate_force" },
    ],
  },
  {
    symbol: "_spring_evaluate_result",
    sourceId: "spring.evaluate.result",
    dependencies: [],
  },
  {
    symbol: "_spring_evaluate_contract",
    sourceId: "spring.evaluate.contract",
    dependencies: [{ symbol: "_spring_evaluate_cast" }],
  },
  {
    symbol: "_spring_evaluate_math",
    sourceId: "spring.evaluate.math",
    dependencies: [],
  },
  {
    symbol: "_spring_evaluate_re",
    sourceId: "spring.evaluate.re",
    dependencies: [],
  },
  {
    symbol: "_spring_evaluate_cast",
    sourceId: "spring.evaluate.cast",
    dependencies: [],
  },
  {
    symbol: "_SPRING_EVALUATE_PRESSURE_MPA",
    sourceId: "spring.evaluate.pressure-units",
    dependencies: [],
  },
  {
    symbol: "_SPRING_EVALUATE_DENSITY_KGPM3",
    sourceId: "spring.evaluate.density-units",
    dependencies: [],
  },
] as const;

const springSources = [
  ...springDefinitions
    .filter(({ symbol }) =>
      [
        "_spring_evaluate_model_fields",
        "_spring_evaluate_number",
        "_spring_evaluate_measure",
        "_spring_evaluate_length",
        "_spring_evaluate_dimensions",
        "_spring_evaluate_wire_length",
        "_spring_evaluate_geometry_positive",
        "_spring_evaluate_geometry_zero",
        "_spring_evaluate_force",
        "_spring_evaluate_options_default",
        "_spring_evaluate_options_installed",
        "_spring_evaluate_options_compressed",
        "_spring_evaluate_options_compressed_installed",
        "_spring_evaluate_options_deflection",
        "_spring_evaluate_options_deflection_installed",
        "_spring_evaluate_result",
        "_spring_evaluate_contract",
        "_SPRING_EVALUATE_PRESSURE_MPA",
        "_SPRING_EVALUATE_DENSITY_KGPM3",
      ].includes(symbol)
    )
    .map(({ symbol, sourceId }) => ({
      id: sourceId,
      filename,
      symbol,
    })),
  {
    id: "spring.evaluate.math",
    filename,
    symbol: "_spring_evaluate_math",
    importName: "math",
  },
  {
    id: "spring.evaluate.re",
    filename,
    symbol: "_spring_evaluate_re",
    importName: "re",
  },
  {
    id: "spring.evaluate.cast",
    filename,
    symbol: "_spring_evaluate_cast",
    importName: "typing.cast",
  },
] as const;

const springTypingSources = [
  {
    id: "spring.evaluate.type.TypedDict",
    filename,
    symbol: "_spring_evaluate_TypedDict",
    importName: "typing.TypedDict",
    guard: "_SPRING_EVALUATE_TYPE_CHECKING",
    typeOnly: true,
  },
  ...[
    "_SpringEvaluateDimensions",
    "_SpringEvaluateGeometryPositive",
    "_SpringEvaluateGeometryZero",
    "_SpringEvaluateContext",
  ].map((symbol) => ({
    id: `spring.evaluate.type.${symbol}`,
    filename,
    symbol,
    guard: "_SPRING_EVALUATE_TYPE_CHECKING",
    typeOnly: true,
  })),
] as const;

const uniqueTypingImports = (
  references: readonly CadSourceReference[]
): readonly CadSourceReference[] => {
  const seen = new Set<string>();
  return references.filter(({ importName, symbol }) => {
    if (importName === undefined) return true;
    const key = `${importName}:${symbol}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const planRoots = (input: CadMethodBuildInput): readonly string[] => {
  const option = optionName(input);
  return [
    "_spring_evaluate_dimensions",
    `_spring_evaluate_geometry_${geometryName(input)}`,
    `_spring_evaluate_options_${option}`,
    "_spring_evaluate_result",
    "_spring_evaluate_contract",
  ];
};

const buildWrapper = (input: CadMethodBuildInput): string => {
  const { data, document } = input;
  const pin = documentPlan(input);
  const references = referencePlan();
  const options = optionName(input);
  const geometry = geometryName(input);
  const serializer = references.referenceSerializerSymbol;
  if (serializer === undefined)
    throw new Error("Root reference plan omitted its serializer");
  const selection = [
    "import adsk.core",
    `data = _cad_cast('JsonObject', json.loads(${JSON.stringify(JSON.stringify(data))}))`,
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${JSON.stringify(document)}`,
    ...pin.selectionLines({ app: "app", pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    references.resolverSource,
    `ctx = _cad_cast('_SpringEvaluateContext', _CadQueryContext(_cad_cast('adsk.core.Document', doc), design, _cad_basic_reference_resolver, ${serializer}))`,
    "ctx.assert_identity()",
    "dimensions = _spring_evaluate_dimensions(ctx, data)",
    `geometry = _spring_evaluate_geometry_${geometry}(dimensions)`,
  ];
  switch (options) {
    case "default":
      selection.push(
        "installed, compressed, forces = _spring_evaluate_options_default(geometry)"
      );
      break;
    case "installed":
    case "compressed":
    case "deflection":
    case "compressed_installed":
    case "deflection_installed":
      selection.push(
        `installed, compressed, forces = _spring_evaluate_options_${options}(ctx, data, geometry)`
      );
      break;
  }
  selection.push(
    "result = _spring_evaluate_result(geometry, installed, compressed, forces)",
    "result = _spring_evaluate_contract(ctx, result)",
    "print(json.dumps(result, allow_nan=False))",
    ""
  );
  return selection.join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "spring.evaluate",
  resultMode: "none",
  roots: (input) => [
    "json",
    ...planRoots(input),
    ...referencePlan().roots,
    ...documentPlan(input).roots,
    "_cad_document_design",
  ],
  conditions: (input) => documentPlan(input).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadEntityContextDefinitions,
    ...springDefinitions,
  ],
  sources: [
    ...cadDocumentPinSources,
    ...cadEntityContextSources,
    ...springSources,
  ],
  selectSourcePlan: () => {
    const references = referencePlan();
    return {
      definitions: [
        ...cadDocumentPinDefinitions,
        ...references.definitions,
        ...springDefinitions,
      ],
      sources: [
        ...cadDocumentPinSources,
        ...references.sources,
        ...springSources,
      ],
    };
  },
  typeCheckSources: () =>
    uniqueTypingImports([
      ...cadDocumentPinTypingSources,
      ...cadDocumentTypingSources.filter(({ symbol }) =>
        ["Callable", "_CadProducts"].includes(symbol)
      ),
      ...referencePlan().typeCheckSources,
      ...springTypingSources,
    ]),
  buildWrapper,
};
