import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/mechanism-inspect.py";

type JsonRecord = { readonly [key: string]: JsonValue };

type MechanismInspectInput = {
  readonly root: string;
  readonly type: "rotation" | "screw";
  readonly driverValue: string;
  readonly drivenValue: string;
  readonly zeroPhase: string;
  readonly drivenZero: string;
  readonly ratio?: number;
  readonly lead?: string;
  readonly sign: number;
  readonly tolerance?: string;
};

const isRecord = (value: unknown): value is JsonRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const renderKeys = (keys: readonly string[]): string =>
  `[${keys.map((key) => `'${key}'`).join(", ")}]`;

const requireFields = (
  value: JsonRecord,
  required: readonly string[],
  optional: readonly string[]
): void => {
  const allowed = new Set([...required, ...optional]);
  const missing = required.filter((key) => !Object.hasOwn(value, key));
  const unsupported = Object.keys(value)
    .filter((key) => !allowed.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: ${renderKeys(missing)}; unsupported inputs: ${renderKeys(unsupported)}`
    );
};

const requireExpression = (
  value: JsonValue | undefined,
  label: string
): string => {
  if (typeof value !== "string" || !value.trim())
    throw new Error(`${label} must be a nonempty dimension expression`);
  return value;
};

const optionalExpression = (
  value: JsonRecord,
  name: string,
  fallback: string
): string =>
  Object.hasOwn(value, name)
    ? requireExpression(value[name], `coupling.${name}`)
    : fallback;

const readInput = (data: JsonValue): MechanismInspectInput => {
  if (!isRecord(data))
    throw new Error("mechanism.inspect input must be an object");
  requireFields(
    data,
    ["schemaVersion", "frame", "coupling", "driverValue", "drivenValue"],
    ["tolerance"]
  );
  if (
    data["schemaVersion"] !== 1 ||
    !Number.isInteger(data["schemaVersion"]) ||
    data["frame"] !== "component"
  )
    throw new Error(
      "GM17 mechanism operations require schemaVersion:1 and frame:component"
    );

  const couplingValue = data["coupling"];
  if (!isRecord(couplingValue)) throw new Error("coupling must be an object");
  const kind = Object.hasOwn(couplingValue, "type")
    ? couplingValue["type"]
    : "rotation";
  if (kind !== "rotation" && kind !== "screw")
    throw new Error("coupling.type must be rotation or screw");

  const driverValue = requireExpression(data["driverValue"], "driverValue");
  const drivenValue = requireExpression(data["drivenValue"], "drivenValue");
  const zeroPhase = optionalExpression(couplingValue, "zeroPhase", "0 deg");
  const tolerance = Object.hasOwn(data, "tolerance")
    ? requireExpression(data["tolerance"], "tolerance")
    : undefined;

  if (kind === "screw") {
    const lead = requireExpression(couplingValue["lead"], "coupling.lead");
    const drivenZero = optionalExpression(couplingValue, "drivenZero", "0 mm");
    return {
      root:
        tolerance === undefined
          ? "_mechanism_inspect_screw"
          : "_mechanism_inspect_screw_tolerance",
      type: "screw",
      driverValue,
      drivenValue,
      zeroPhase,
      drivenZero,
      lead,
      sign: 1,
      ...(tolerance === undefined ? {} : { tolerance }),
    };
  }

  const drivenZero = optionalExpression(couplingValue, "drivenZero", "0 deg");
  let ratio: number;
  let sign: number;
  if (Object.hasOwn(couplingValue, "ratio")) {
    const value = couplingValue["ratio"];
    if (typeof value !== "number" || !Number.isFinite(value))
      throw new Error("ratio must be a finite number");
    ratio = value;
    sign = ratio < 0 ? -1 : 1;
  } else if (
    Object.hasOwn(couplingValue, "driverTeeth") ||
    Object.hasOwn(couplingValue, "drivenTeeth")
  ) {
    const driverTeeth = couplingValue["driverTeeth"];
    const drivenTeeth = couplingValue["drivenTeeth"];
    if (driverTeeth === undefined || drivenTeeth === undefined)
      throw new Error("Provide both driverTeeth and drivenTeeth");
    if (
      typeof driverTeeth !== "number" ||
      !Number.isSafeInteger(driverTeeth) ||
      driverTeeth < 1 ||
      typeof drivenTeeth !== "number" ||
      !Number.isSafeInteger(drivenTeeth) ||
      drivenTeeth < 1
    )
      throw new Error("driverTeeth and drivenTeeth must be positive integers");
    const external = couplingValue["external"] ?? true;
    if (typeof external !== "boolean")
      throw new Error("external must be boolean");
    sign = external ? -1 : 1;
    ratio = (driverTeeth / drivenTeeth) * sign;
  } else {
    throw new Error(
      "rotation coupling requires ratio, or driverTeeth/drivenTeeth"
    );
  }

  return {
    root:
      tolerance === undefined
        ? "_mechanism_inspect_rotation"
        : "_mechanism_inspect_rotation_tolerance",
    type: "rotation",
    driverValue,
    drivenValue,
    zeroPhase,
    drivenZero,
    ratio,
    sign,
    ...(tolerance === undefined ? {} : { tolerance }),
  };
};

const pythonString = (value: string): string => JSON.stringify(value);

const pythonNumber = (value: number): string => {
  if (!Number.isFinite(value))
    throw new Error("mechanism.inspect numeric inputs must be finite");
  return String(value);
};

const wrapper = ({ data }: CadMethodBuildInput): string => {
  const input = readInput(data);
  const arguments_ = [
    pythonString(input.driverValue),
    pythonString(input.drivenValue),
    input.type === "rotation"
      ? pythonNumber(input.ratio!)
      : pythonString(input.lead!),
    pythonNumber(input.sign),
    pythonString(input.zeroPhase),
    pythonString(input.drivenZero),
    ...(input.tolerance === undefined ? [] : [pythonString(input.tolerance)]),
  ];
  return [
    'doc = _cad_document_cast("object", globals()["__swarm_document__"])',
    "design = _cad_document_design(doc)",
    `result = ${input.root}(design, doc, ${arguments_.join(", ")})`,
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const handlerDefinitions = [
  {
    symbol: "_mechanism_inspect_isfinite",
    sourceId: "mechanism.inspect.math.isfinite",
    dependencies: [],
  },
  {
    symbol: "_mechanism_inspect_pi",
    sourceId: "mechanism.inspect.math.pi",
    dependencies: [],
  },
  {
    symbol: "json",
    sourceId: "mechanism.inspect.json",
    dependencies: [],
  },
  {
    symbol: "_mechanism_inspect_expression",
    sourceId: "mechanism.inspect.expression",
    dependencies: [{ symbol: "_mechanism_inspect_isfinite" }],
  },
  {
    symbol: "_mechanism_inspect_result",
    sourceId: "mechanism.inspect.result",
    dependencies: [],
  },
  {
    symbol: "_mechanism_inspect_rotation",
    sourceId: "mechanism.inspect.rotation",
    dependencies: [
      { symbol: "_mechanism_inspect_expression" },
      { symbol: "_mechanism_inspect_result" },
    ],
  },
  {
    symbol: "_mechanism_inspect_rotation_tolerance",
    sourceId: "mechanism.inspect.rotation.tolerance",
    dependencies: [
      { symbol: "_mechanism_inspect_expression" },
      { symbol: "_mechanism_inspect_result" },
    ],
  },
  {
    symbol: "_mechanism_inspect_screw",
    sourceId: "mechanism.inspect.screw",
    dependencies: [
      { symbol: "_mechanism_inspect_expression" },
      { symbol: "_mechanism_inspect_result" },
      { symbol: "_mechanism_inspect_pi" },
    ],
  },
  {
    symbol: "_mechanism_inspect_screw_tolerance",
    sourceId: "mechanism.inspect.screw.tolerance",
    dependencies: [
      { symbol: "_mechanism_inspect_expression" },
      { symbol: "_mechanism_inspect_result" },
      { symbol: "_mechanism_inspect_pi" },
    ],
  },
] as const;

const documentDesignSymbols = [
  "_cad_document_cast",
  "_cad_document_fusion",
  "_cad_document_design",
] as const;

export const cadMethod: CadMethodModule = {
  operation: "mechanism.inspect",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: (input) => [
    readInput(input.data).root,
    "_cad_document_design",
    "json",
  ],
  conditions: {},
  definitions: [
    ...cadDocumentDefinitions.filter(({ symbol }) =>
      documentDesignSymbols.includes(
        symbol as (typeof documentDesignSymbols)[number]
      )
    ),
    ...handlerDefinitions,
  ],
  sources: [
    ...cadDocumentSources.filter(({ symbol }) =>
      documentDesignSymbols.includes(
        symbol as (typeof documentDesignSymbols)[number]
      )
    ),
    ...handlerDefinitions.map(({ symbol, sourceId }) => ({
      id: sourceId,
      filename,
      symbol,
      ...(symbol === "_mechanism_inspect_isfinite"
        ? { importName: "math.isfinite" }
        : symbol === "_mechanism_inspect_pi"
          ? { importName: "math.pi" }
          : symbol === "json"
            ? { importName: "json" }
            : {}),
    })),
  ],
  typingSources: cadDocumentTypingSources.filter(({ id }) =>
    [
      "shared.document.type.callable",
      "shared.document.type.protocol",
      "shared.document.type._CadProducts",
    ].includes(id)
  ),
  buildWrapper: wrapper,
};
