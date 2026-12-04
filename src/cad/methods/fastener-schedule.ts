import type { JsonValue } from "../../contracts";
import { cadObservedBasicReferenceSourcePlan } from "../basic-reference-plan";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinSources,
  cadDocumentTypingSources,
} from "./shared/document";
import { cadEntityContextMethodProjection } from "./shared/entity-context";
import {
  cadRootExpressionReferencePlan,
  type CadRootExpressionContextProjector,
} from "./shared/root-expression-facet";
import {
  cadFastenerContractDefinitions,
  cadFastenerContractSources,
  cadFastenerContractTypingSources,
} from "./shared/fastener-contract";
import {
  cadFastenerStackDefinitions,
  cadFastenerStackSources,
  cadFastenerStackTypingSources,
} from "./shared/fastener-stack";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import type { CadAliasSnapshot } from "../routing/alias-observations";

type JsonObject = { readonly [key: string]: JsonValue };

const filename = "src/cad/methods/fastener-schedule.py";
const rootReference: JsonValue = { name: "root" };
const emptyAliasSnapshot: CadAliasSnapshot = Object.freeze({});

const isRecord = (value: unknown): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const pythonRepr = (value: string): string =>
  `'${value.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`;

const pythonList = (values: readonly string[]): string =>
  `[${values.map(pythonRepr).join(", ")}]`;

const validateFields = (
  data: JsonObject,
  required: readonly string[],
  optional: readonly string[]
): void => {
  const allowed = new Set([...required, ...optional]);
  const missing = required.filter((key) => !Object.hasOwn(data, key)).sort();
  const unsupported = Object.keys(data)
    .filter((key) => !allowed.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: ${pythonList(missing)}; unsupported inputs: ${pythonList(unsupported)}`
    );
};

const readFasteners = (data: JsonValue): readonly JsonObject[] => {
  if (!isRecord(data)) throw new Error("Command data must be an object");
  validateFields(data, ["schemaVersion", "frame", "fasteners"], []);
  if (
    (data["schemaVersion"] !== 1 && data["schemaVersion"] !== true) ||
    data["frame"] !== "component"
  )
    throw new Error(
      "fastener.schedule requires schemaVersion:1 and frame:component"
    );
  const fasteners = data["fasteners"];
  if (!Array.isArray(fasteners) || !fasteners.length)
    throw new Error("fasteners must be a nonempty array");

  const rows: JsonObject[] = [];
  for (const fastener of fasteners) {
    if (!isRecord(fastener)) throw new Error("each fastener must be an object");
    validateFields(
      fastener,
      ["id"],
      ["torque", "process", "material", "vendor", "stack", "screw"]
    );
    rows.push(fastener);
  }
  return rows;
};

const usesStackHelper = (fasteners: readonly JsonObject[]): boolean =>
  fasteners.some(
    (fastener) =>
      Object.hasOwn(fastener, "stack") && Object.hasOwn(fastener, "screw")
  );

const needsMissingScrewRow = (fasteners: readonly JsonObject[]): boolean =>
  fasteners.some(
    (fastener) =>
      Object.hasOwn(fastener, "stack") && !Object.hasOwn(fastener, "screw")
  );

const rootOnlyContextProjector: CadRootExpressionContextProjector = (
  requestedMembers,
  constructorBindings = {}
) =>
  cadEntityContextMethodProjection(
    requestedMembers.filter((member) => member !== "resolve"),
    constructorBindings
  );

const referencePlan = (stack: boolean) => {
  const plan = stack
    ? cadRootExpressionReferencePlan(
        rootReference,
        emptyAliasSnapshot,
        cadEntityContextMethodProjection,
        cadObservedBasicReferenceSourcePlan,
        ["length"],
        "component"
      )
    : cadObservedBasicReferenceSourcePlan(
        rootReference,
        emptyAliasSnapshot,
        rootOnlyContextProjector,
        "component",
        true
      );
  const contextRoot = plan.roots.find(
    (root) => root === "CadContext" || root === "_CadQueryContext"
  );
  if (
    contextRoot === undefined ||
    plan.referenceSerializerSymbol !== "_cad_basic_reference_ref_root"
  )
    throw new Error("fastener.schedule requires a root context and serializer");
  // The schedule serializes only ctx.root; no input invokes the resolver.
  return {
    ...plan,
    roots: [contextRoot, plan.referenceSerializerSymbol],
  };
};

const fastenerScheduleDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_fastener_schedule_row",
    sourceId: "fastener.schedule.row",
    dependencies: [],
  },
  {
    symbol: "_fastener_schedule_row_without_screw",
    sourceId: "fastener.schedule.row-without-screw",
    dependencies: [{ symbol: "_fastener_schedule_row" }],
  },
  {
    symbol: "_fastener_schedule_row_with_stack",
    sourceId: "fastener.schedule.row-with-stack",
    dependencies: [
      { symbol: "_fastener_schedule_row" },
      { symbol: "_fastener_stack" },
    ],
  },
  {
    symbol: "fastener_schedule",
    sourceId: "fastener.schedule.handler",
    dependencies: [{ symbol: "_fastener_contract" }],
  },
];

const fastenerScheduleSources: readonly CadSourceReference[] = [
  {
    id: "fastener.schedule.row",
    filename,
    symbol: "_fastener_schedule_row",
  },
  {
    id: "fastener.schedule.row-without-screw",
    filename,
    symbol: "_fastener_schedule_row_without_screw",
  },
  {
    id: "fastener.schedule.row-with-stack",
    filename,
    symbol: "_fastener_schedule_row_with_stack",
  },
  {
    id: "fastener.schedule.handler",
    filename,
    symbol: "fastener_schedule",
  },
];

const rootContextTypingSources = (
  plan: ReturnType<typeof referencePlan>
): readonly CadSourceReference[] => plan.typeCheckSources;

const scheduleInput = (input: CadMethodBuildInput) => {
  const fasteners = readFasteners(input.data);
  const stack = usesStackHelper(fasteners);
  const root = referencePlan(stack);
  return { fasteners, stack, root };
};

const selectedDefinitions = (input: CadMethodBuildInput) => {
  const plan = scheduleInput(input);
  return [
    ...cadDocumentPinDefinitions,
    ...plan.root.definitions,
    ...fastenerScheduleDefinitions,
    ...(plan.stack
      ? cadFastenerStackDefinitions
      : cadFastenerContractDefinitions),
  ];
};

const selectedSources = (input: CadMethodBuildInput) => {
  const plan = scheduleInput(input);
  return [
    ...cadDocumentPinSources,
    ...plan.root.sources,
    ...fastenerScheduleSources,
    ...(plan.stack ? cadFastenerStackSources : cadFastenerContractSources),
  ];
};

const buildWrapper = (input: CadMethodBuildInput): string => {
  const plan = scheduleInput(input);
  const serializer = plan.root.referenceSerializerSymbol;
  if (serializer !== "_cad_basic_reference_ref_root")
    throw new Error("fastener.schedule requires the root component serializer");
  const noReferenceResolver =
    '_cad_document_cast("Callable[[CadContext, object, str | None], CadEntity]", None)';
  const context = plan.stack
    ? [
        `runtime_ctx = _CadQueryContext(doc, design, ${noReferenceResolver}, ${serializer})`,
        'ctx: "_FastenerStackContext" = runtime_ctx',
      ]
    : [
        `ctx: "_FastenerContractContext" = CadContext(doc, design, ${noReferenceResolver}, ${serializer})`,
      ];
  const fastenerRows = plan.fasteners.map((fastener, index) => {
    const item = `fasteners[${index}]`;
    if (Object.hasOwn(fastener, "stack") && Object.hasOwn(fastener, "screw"))
      return `_fastener_schedule_row_with_stack(ctx, ${item})`;
    if (Object.hasOwn(fastener, "stack"))
      return `_fastener_schedule_row_without_screw(${item})`;
    return `_fastener_schedule_row(${item})`;
  });
  const data = JSON.stringify(JSON.stringify(input.data));
  if (!data) throw new Error("Could not encode fastener.schedule input");
  return [
    'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
    "design = _cad_document_design(doc)",
    ...context,
    "ctx.assert_identity()",
    `fasteners: list["JsonObject"] = _cad_document_cast("list[JsonObject]", json.loads(${data})["fasteners"])`,
    `rows: list["JsonObject"] = [${fastenerRows.join(", ")}]`,
    "result = fastener_schedule(ctx, rows)",
    "ctx.assert_identity()",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const scheduleTypingSources = (
  input: CadMethodBuildInput
): readonly CadSourceReference[] => {
  const plan = scheduleInput(input);
  const fastenerTypes = plan.stack
    ? cadFastenerStackTypingSources
    : cadFastenerContractTypingSources;
  return [
    ...cadDocumentTypingSources.filter(
      ({ symbol }) => symbol === "_CAD_PROTOCOL" || symbol === "_CadProducts"
    ),
    ...rootContextTypingSources(plan.root),
    ...fastenerTypes,
  ];
};

export const cadMethod: CadMethodModule = {
  operation: "fastener.schedule",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: (input) => {
    const plan = scheduleInput(input);
    return [
      "json",
      "_cad_document_cast",
      "_cad_document_design",
      ...plan.root.roots,
      "_fastener_schedule_row",
      "fastener_schedule",
      ...(needsMissingScrewRow(plan.fasteners)
        ? ["_fastener_schedule_row_without_screw"]
        : []),
      ...(plan.stack ? ["_fastener_schedule_row_with_stack"] : []),
    ];
  },
  conditions: (input) => {
    const plan = scheduleInput(input);
    return plan.root.conditions;
  },
  definitions: [],
  sources: [],
  selectSourcePlan: (input) => ({
    definitions: selectedDefinitions(input),
    sources: selectedSources(input),
  }),
  typingSources: scheduleTypingSources,
  buildWrapper,
};
