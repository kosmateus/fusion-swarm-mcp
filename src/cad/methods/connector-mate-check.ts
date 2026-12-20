import type { DocumentPin, JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/connector-mate-check.py";

type JsonRecord = { readonly [key: string]: JsonValue };
type Connector = {
  readonly name: string;
  readonly gender: "male" | "female";
  readonly pinCount: number;
  readonly key: JsonValue;
  readonly shroud: JsonValue;
};
type ConnectorPair = readonly [string, string];
type ConnectorMatePlan = {
  readonly connectors: readonly Connector[];
  readonly intendedPairs: readonly ConnectorPair[];
  readonly forbiddenPairs: readonly ConnectorPair[];
  readonly insertionOrientations: JsonRecord;
  readonly checkScope: "declared-pairs" | "full";
  readonly hasInsertionOrientations: boolean;
};

const isRecord = (value: JsonValue): value is JsonRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const parseConnector = (value: JsonValue): Connector => {
  if (!isRecord(value))
    throw new Error("connectors must contain connector objects");

  const allowed = new Set(["name", "gender", "pinCount", "key", "shroud"]);
  const missing = ["name", "pinCount"]
    .filter((key) => !Object.hasOwn(value, key))
    .sort();
  const unsupported = Object.keys(value)
    .filter((key) => !allowed.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Invalid connector inputs: missing [${missing.join(", ")}]; unsupported [${unsupported.join(", ")}]`
    );

  const name = value["name"];
  if (typeof name !== "string")
    throw new Error("connector name must be a string");

  const gender = Object.hasOwn(value, "gender") ? value["gender"] : "male";
  if (gender !== "male" && gender !== "female")
    throw new Error("connector gender must be male or female");

  const pinCount = value["pinCount"];
  if (
    typeof pinCount !== "number" ||
    !Number.isSafeInteger(pinCount) ||
    pinCount < 1
  )
    throw new Error("connector pinCount must be a positive integer");

  const key = Object.hasOwn(value, "key") ? value["key"]! : "unkeyed";
  const shroud = Object.hasOwn(value, "shroud") ? value["shroud"]! : key;
  return { name, gender, pinCount, key, shroud };
};

const parsePairs = (
  value: JsonValue,
  field: string,
  required: boolean
): readonly ConnectorPair[] => {
  if (!Array.isArray(value) || (required && value.length === 0))
    throw new Error(
      `${field} must be ${required ? "a nonempty" : "an"} array of [name, name] pairs`
    );
  return value.map((pair) => {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      typeof pair[0] !== "string" ||
      typeof pair[1] !== "string"
    )
      throw new Error(`${field} must contain [name, name] pairs`);
    return [pair[0], pair[1]];
  });
};

const readInput = (data: JsonValue): ConnectorMatePlan => {
  if (!isRecord(data)) throw new Error("Operation data must be an object");

  const allowed = new Set([
    "schemaVersion",
    "connectors",
    "intendedPairs",
    "forbiddenPairs",
    "insertionOrientations",
    "checkScope",
    "frame",
  ]);
  const missing = ["connectors", "intendedPairs"]
    .filter((key) => !Object.hasOwn(data, key))
    .sort();
  const unsupported = Object.keys(data)
    .filter((key) => !allowed.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing.map((key) => `'${key}'`).join(", ")}]; unsupported inputs: [${unsupported
        .map((key) => `'${key}'`)
        .join(", ")}]`
    );

  const schemaVersion = Object.hasOwn(data, "schemaVersion")
    ? data["schemaVersion"]
    : 1;
  if (schemaVersion !== 1)
    throw new Error("mate-check requires schemaVersion 1");

  const connectorsValue = data["connectors"];
  if (!Array.isArray(connectorsValue) || connectorsValue.length === 0)
    throw new Error("connectors must be a nonempty array");
  const connectors = connectorsValue.map(parseConnector);
  const connectorNames = new Set<string>();
  for (const connector of connectors) {
    if (connectorNames.has(connector.name))
      throw new Error(`duplicate connector name: ${connector.name}`);
    connectorNames.add(connector.name);
  }

  const intendedPairs = parsePairs(
    data["intendedPairs"]!,
    "intendedPairs",
    true
  );
  const forbiddenPairs = parsePairs(
    Object.hasOwn(data, "forbiddenPairs") ? data["forbiddenPairs"]! : [],
    "forbiddenPairs",
    false
  );
  for (const [field, pairs] of [
    ["intendedPairs", intendedPairs],
    ["forbiddenPairs", forbiddenPairs],
  ] as const)
    for (const [aName, bName] of pairs)
      if (!connectorNames.has(aName) || !connectorNames.has(bName))
        throw new Error(`${field} references an unknown connector`);

  const insertionOrientations = Object.hasOwn(data, "insertionOrientations")
    ? data["insertionOrientations"]!
    : {};
  if (!isRecord(insertionOrientations))
    throw new Error("insertionOrientations must be an object");

  const checkScope = Object.hasOwn(data, "checkScope")
    ? data["checkScope"]!
    : "declared-pairs";
  if (checkScope !== "declared-pairs" && checkScope !== "full")
    throw new Error("checkScope must be declared-pairs or full");

  if (Object.hasOwn(data, "frame") && typeof data["frame"] !== "string")
    throw new Error("frame must be a string");

  return {
    connectors,
    intendedPairs,
    forbiddenPairs,
    insertionOrientations,
    checkScope,
    hasInsertionOrientations: Object.keys(insertionOrientations).length > 0,
  };
};

const pythonLiteral = (value: JsonValue): string => {
  if (value === null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new Error(
        "connector.mate-check inputs must contain finite numbers"
      );
    return String(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(pythonLiteral).join(", ")}]`;
  return `{${Object.entries(value)
    .map(([key, item]) => `${JSON.stringify(key)}: ${pythonLiteral(item)}`)
    .join(", ")}}`;
};

const documentPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const roots = ({ data, document }: CadMethodBuildInput): readonly string[] => {
  const input = readInput(data);
  return [
    input.hasInsertionOrientations
      ? "_connector_mate_intended_oriented"
      : "_connector_mate_intended_aligned",
    ...(input.forbiddenPairs.length > 0 ? ["_connector_mate_forbidden"] : []),
    "connector_mate_check",
    ...documentPlan(document).roots,
  ];
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const input = readInput(data);
  const pin = JSON.stringify(document);
  if (!pin)
    throw new Error("connector.mate-check requires an exact document pin");
  const pinPlan = documentPlan(document);
  const connectors = Object.fromEntries(
    input.connectors.map((connector) => [connector.name, connector])
  );

  const lines = [
    "import adsk.core",
    "import json",
    `pin: dict[str, object] = ${pin}`,
    "application = adsk.core.Application.get()",
    ...pinPlan.selectionLines({
      app: "application",
      pin: "pin",
    }),
    `connectors: dict[str, dict[str, object]] = ${pythonLiteral(connectors)}`,
    `intended_pairs: list[list[str]] = ${pythonLiteral(input.intendedPairs)}`,
  ];

  if (input.hasInsertionOrientations) {
    lines.push(
      `insertion_orientations: dict[str, object] = ${pythonLiteral(input.insertionOrientations)}`,
      "intended_rows, intended_ok = _connector_mate_intended_oriented(connectors, intended_pairs, insertion_orientations)"
    );
  } else {
    lines.push(
      "insertion_orientations: dict[str, object] = {}",
      "intended_rows, intended_ok = _connector_mate_intended_aligned(connectors, intended_pairs)"
    );
  }

  if (input.forbiddenPairs.length > 0) {
    lines.push(
      `forbidden_pairs: list[list[str]] = ${pythonLiteral(input.forbiddenPairs)}`,
      "forbidden_rows, hazard = _connector_mate_forbidden(connectors, forbidden_pairs)"
    );
  } else {
    lines.push(
      "forbidden_rows: list[dict[str, object]] = []",
      "hazard = False"
    );
  }

  lines.push(
    `report = connector_mate_check(intended_rows, intended_ok, forbidden_rows, hazard, ${JSON.stringify(input.checkScope)}, insertion_orientations, doc.name)`,
    "print(json.dumps(report, allow_nan=False))",
    ""
  );
  return lines.join("\n");
};

const methodDefinitions = [
  {
    symbol: "_can_seat",
    sourceId: "connector.mate-check.can-seat",
    dependencies: [],
  },
  {
    symbol: "_connector_mate_intended_aligned",
    sourceId: "connector.mate-check.intended-aligned",
    dependencies: [{ symbol: "_can_seat" }],
  },
  {
    symbol: "_connector_mate_intended_oriented",
    sourceId: "connector.mate-check.intended-oriented",
    dependencies: [{ symbol: "_can_seat" }],
  },
  {
    symbol: "_connector_mate_forbidden",
    sourceId: "connector.mate-check.forbidden",
    dependencies: [{ symbol: "_can_seat" }],
  },
  {
    symbol: "connector_mate_check",
    sourceId: "connector.mate-check.report",
    dependencies: [],
  },
] as const;

const methodSources = methodDefinitions.map(({ symbol, sourceId }) => ({
  id: sourceId,
  filename,
  symbol,
}));

export const cadMethod: CadMethodModule = {
  operation: "connector.mate-check",
  resultMode: "none",
  activateDocument: false,
  roots,
  conditions: ({ document }) => documentPlan(document).conditions,
  definitions: [...cadDocumentPinDefinitions, ...methodDefinitions],
  sources: [...cadDocumentPinSources, ...methodSources],
  typeCheckSources: cadDocumentPinTypingSources,
  buildWrapper,
};
