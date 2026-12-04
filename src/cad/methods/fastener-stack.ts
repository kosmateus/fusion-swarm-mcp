import type { JsonValue } from "../../contracts";
import { cadObservedBasicReferenceSourcePlan } from "../basic-reference-plan";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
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
import {
  cadFastenerStackBottomingDefinitions,
  cadFastenerStackBottomingSources,
  cadFastenerStackCoreDefinitions,
  cadFastenerStackCoreSources,
  cadFastenerStackReceptacleDefinitions,
  cadFastenerStackReceptacleSources,
  cadFastenerStackToolDefinitions,
  cadFastenerStackToolSources,
  cadFastenerStackTypingSources,
} from "./shared/fastener-stack";

const rootReference: JsonValue = { kind: "component", name: "root" };
const emptyAliasSnapshot: CadAliasSnapshot = Object.freeze({});
const record = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const documentPinPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const documentRoots = (input: CadMethodBuildInput): readonly string[] => [
  ...documentPinPlan(input).roots,
  "_cad_document_design",
];

const basicReferenceSourcePlan = () => {
  const plan = cadRootExpressionReferencePlan(
    rootReference,
    emptyAliasSnapshot,
    cadEntityContextMethodProjection,
    cadObservedBasicReferenceSourcePlan,
    ["length"],
    "component"
  );
  if (
    plan.branches.length !== 1 ||
    plan.branches[0] !== "root" ||
    plan.referenceSerializerSymbol !== "_cad_basic_reference_ref_root"
  )
    return plan;
  return {
    ...plan,
    roots: plan.roots.filter(
      (symbol) =>
        symbol !== "_cad_basic_reference_root" &&
        symbol !== "_cad_basic_reference_data"
    ),
    resolverSource: "",
  };
};

interface StackVariant {
  readonly receptacleSymbol?: string;
  readonly receptacleOptionalFields: readonly string[];
  readonly validateReceptacleThread: boolean;
  readonly computeBottoming: boolean;
  readonly toolSymbol?: string;
  readonly toolOptionalFields: readonly string[];
  readonly topLevelOptionalFields: readonly string[];
  readonly screwOptionalFields: readonly string[];
  readonly partOptionalFields: readonly (readonly string[])[];
}

const presentOptionalFields = (
  value: JsonValue,
  allowed: readonly string[]
): readonly string[] =>
  record(value) ? allowed.filter((field) => Object.hasOwn(value, field)) : [];

const pythonTupleLiteral = (values: readonly string[]): string => {
  const items = values.map((value) => JSON.stringify(value)).join(", ");
  return `(${items}${values.length === 1 ? "," : ""})`;
};

const pythonTupleOfTuplesLiteral = (
  values: readonly (readonly string[])[]
): string => {
  const items = values.map(pythonTupleLiteral).join(", ");
  return `(${items}${values.length === 1 ? "," : ""})`;
};

const stackVariant = (input: CadMethodBuildInput): StackVariant => {
  const data = input.data;
  if (!record(data)) throw new Error("fastener.stack data must be an object");
  const topLevelOptionalFields = presentOptionalFields(data, [
    "receptacle",
    "torque",
    "tool",
    "chamfer",
    "gap",
    "material",
    "process",
  ]);
  const screwOptionalFields = presentOptionalFields(data["screw"] ?? null, [
    "majorDiameter",
    "pitch",
    "headDiameter",
    "driver",
    "material",
  ]);
  const stack = data["stack"];
  const partOptionalFields = Array.isArray(stack)
    ? stack.map((part) => presentOptionalFields(part, ["id", "material"]))
    : [];

  const receptacle = data["receptacle"];
  let receptacleSymbol: string | undefined;
  let receptacleOptionalFields: readonly string[] = [];
  let validateReceptacleThread = false;
  let computeBottoming = false;
  if (receptacle !== undefined && receptacle !== null) {
    if (!record(receptacle)) throw new Error("receptacle must be an object");
    const kind = receptacle["kind"];
    if (kind !== "nut" && kind !== "tapped" && kind !== "insert")
      throw new Error("receptacle kind must be nut, tapped or insert");
    receptacleSymbol = `_fastener_stack_receptacle_${kind}`;
    receptacleOptionalFields = presentOptionalFields(receptacle, [
      "threadLength",
      "depth",
    ]);
    validateReceptacleThread = Object.hasOwn(receptacle, "threadLength");
    computeBottoming =
      (kind === "tapped" || kind === "insert") &&
      Object.hasOwn(receptacle, "depth");
  }

  const tool = data["tool"];
  let toolSymbol: string | undefined;
  let toolOptionalFields: readonly string[] = [];
  if (tool !== undefined && tool !== null) {
    if (!record(tool)) throw new Error("tool must be an object");
    if (!Object.hasOwn(tool, "diameter"))
      throw new Error("tool requires diameter");
    toolOptionalFields = presentOptionalFields(tool, ["length"]);
    toolSymbol = Object.hasOwn(tool, "recess")
      ? "_fastener_stack_tool_recess"
      : "_fastener_stack_tool_plain";
  }

  return {
    ...(receptacleSymbol === undefined ? {} : { receptacleSymbol }),
    receptacleOptionalFields,
    validateReceptacleThread,
    computeBottoming,
    ...(toolSymbol === undefined ? {} : { toolSymbol }),
    toolOptionalFields,
    topLevelOptionalFields,
    screwOptionalFields,
    partOptionalFields,
  };
};

const selectedStackDefinitions = (
  variant: StackVariant
): readonly import("../types").CadSourceDefinition[] => [
  ...cadFastenerStackCoreDefinitions,
  ...(variant.receptacleSymbol
    ? cadFastenerStackReceptacleDefinitions.filter(
        ({ symbol }) => symbol === variant.receptacleSymbol
      )
    : []),
  ...(variant.computeBottoming ? cadFastenerStackBottomingDefinitions : []),
  ...(variant.toolSymbol
    ? cadFastenerStackToolDefinitions.filter(
        ({ symbol }) => symbol === variant.toolSymbol
      )
    : []),
];

const selectedStackSources = (
  variant: StackVariant
): readonly import("../types").CadSourceReference[] => [
  ...cadFastenerStackCoreSources,
  ...(variant.receptacleSymbol
    ? cadFastenerStackReceptacleSources.filter(
        ({ symbol }) => symbol === variant.receptacleSymbol
      )
    : []),
  ...(variant.computeBottoming ? cadFastenerStackBottomingSources : []),
  ...(variant.toolSymbol
    ? cadFastenerStackToolSources.filter(
        ({ symbol }) => symbol === variant.toolSymbol
      )
    : []),
];

const variantRoots = (variant: StackVariant): readonly string[] => [
  "_fastener_stack_core",
  "_fastener_contract",
  ...(variant.receptacleSymbol ? [variant.receptacleSymbol] : []),
  ...(variant.validateReceptacleThread ? ["_fastener_mm"] : []),
  ...(variant.computeBottoming ? ["_fastener_stack_bottoming"] : []),
  ...(variant.toolSymbol ? [variant.toolSymbol] : []),
];

const documentTypingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    ["_CAD_FUSION", "Callable", "_CadProducts"].includes(symbol)
  ),
];

const uniqueTypingImports = (
  references: readonly import("../types").CadSourceReference[]
): readonly import("../types").CadSourceReference[] => {
  const seen = new Set<string>();
  return references.filter((reference) => {
    if (reference.importName === undefined) return true;
    const key = `${reference.symbol}\0${reference.importName}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const selectedFieldArguments = (variant: StackVariant): string =>
  [
    pythonTupleLiteral(variant.topLevelOptionalFields),
    pythonTupleLiteral(variant.screwOptionalFields),
    pythonTupleOfTuplesLiteral(variant.partOptionalFields),
  ].join(", ");

const buildWrapper = (input: CadMethodBuildInput): string => {
  const { document, data } = input;
  const pinPlan = documentPinPlan(input);
  const referencePlan = basicReferenceSourcePlan();
  const variant = stackVariant(input);
  if (
    referencePlan.referenceSerializerSymbol !== "_cad_basic_reference_ref_root"
  )
    throw new Error("fastener.stack requires a root-only reference serializer");
  const receptacle = variant.receptacleSymbol
    ? [
        `receptacle = ${variant.receptacleSymbol}(data.get('receptacle'), ${pythonTupleLiteral(variant.receptacleOptionalFields)})`,
        "result['receptacle'] = receptacle",
        ...(variant.validateReceptacleThread
          ? ["_fastener_mm(ctx, receptacle['threadLength'])"]
          : []),
        ...(variant.computeBottoming
          ? [
              "result['bottoming'] = _fastener_stack_bottoming(ctx, length, total, receptacle)",
            ]
          : []),
      ]
    : [];
  const tool = variant.toolSymbol
    ? [
        `result['toolAccess'] = ${variant.toolSymbol}(ctx, data.get('tool'), ${pythonTupleLiteral(variant.toolOptionalFields)})`,
      ]
    : [];
  const app = pinPlan.conditions.documentPinNarrowNameCID
    ? "app"
    : "_fastener_cast('_CadPinApplication[_CadPinDocument]', app)";
  const dataSource = JSON.stringify(JSON.stringify(data));

  return [
    "import json",
    "import adsk.core",
    `data = _fastener_cast('JsonObject', json.loads(${dataSource}))`,
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${JSON.stringify(document)}`,
    ...pinPlan.selectionLines({ app, pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    referencePlan.resolverSource,
    [
      "ctx = _CadQueryContext(",
      "    _fastener_cast('adsk.core.Document', doc), design,",
      "    _cad_basic_reference_ref_root)",
    ].join("\n"),
    "ctx.assert_identity()",
    `result, length, total, status, warnings = _fastener_stack_core(ctx, data, ${selectedFieldArguments(variant)})`,
    ...receptacle,
    ...tool,
    "ctx.assert_identity()",
    "result = _fastener_contract(",
    "    ctx, 'fastener.stack', result, status=status, warnings=warnings,",
    "    limitations=['Bottoming and access are reported only when the receptacle depth / tool diameter are declared.'])",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "fastener.stack",
  resultMode: "none",
  activateDocument: false,
  roots: (input) => [
    "_fastener_stack_core",
    "_fastener_contract",
    ...variantRoots(stackVariant(input)),
    ...basicReferenceSourcePlan().roots,
    ...documentRoots(input),
  ],
  conditions: (input) => ({
    ...documentPinPlan(input).conditions,
    ...basicReferenceSourcePlan().conditions,
  }),
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadFastenerStackCoreDefinitions,
    ...cadFastenerStackReceptacleDefinitions,
    ...cadFastenerStackBottomingDefinitions,
    ...cadFastenerStackToolDefinitions,
  ],
  sources: [
    ...cadDocumentPinSources,
    ...cadFastenerStackCoreSources,
    ...cadFastenerStackReceptacleSources,
    ...cadFastenerStackBottomingSources,
    ...cadFastenerStackToolSources,
  ],
  typeCheckSources: () =>
    uniqueTypingImports([
      ...documentTypingSources,
      ...basicReferenceSourcePlan().typeCheckSources,
      ...cadFastenerStackTypingSources,
    ]),
  selectSourcePlan: (input) => ({
    definitions: [
      ...cadDocumentPinDefinitions,
      ...basicReferenceSourcePlan().definitions,
      ...selectedStackDefinitions(stackVariant(input)),
    ],
    sources: [
      ...cadDocumentPinSources,
      ...basicReferenceSourcePlan().sources,
      ...selectedStackSources(stackVariant(input)),
    ],
  }),
  buildWrapper,
};
