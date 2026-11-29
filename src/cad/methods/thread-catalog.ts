import type { DocumentPin, JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/thread-catalog.py";

const curatedThreads = [
  { designation: "M3", symbol: "_THREAD_CATALOG_M3" },
  { designation: "M4", symbol: "_THREAD_CATALOG_M4" },
  { designation: "M5", symbol: "_THREAD_CATALOG_M5" },
  { designation: "M6", symbol: "_THREAD_CATALOG_M6" },
  { designation: "M8", symbol: "_THREAD_CATALOG_M8" },
  { designation: "M10", symbol: "_THREAD_CATALOG_M10" },
  { designation: "M12", symbol: "_THREAD_CATALOG_M12" },
  { designation: "M16", symbol: "_THREAD_CATALOG_M16" },
  { designation: "M20", symbol: "_THREAD_CATALOG_M20" },
  { designation: "M24", symbol: "_THREAD_CATALOG_M24" },
] as const;

type ThreadCatalogRow = (typeof curatedThreads)[number];

type ThreadCatalogInput = {
  readonly rows: readonly ThreadCatalogRow[];
  readonly starts: number | boolean;
};

const rowDefinitions = curatedThreads.map(({ designation, symbol }) => ({
  symbol,
  sourceId: `thread.catalog.data.${designation.toLowerCase()}`,
  dependencies: [],
}));

const rowSources = curatedThreads.map(({ designation, symbol }) => ({
  id: `thread.catalog.data.${designation.toLowerCase()}`,
  filename,
  symbol,
}));

const isRecord = (
  data: JsonValue
): data is { readonly [key: string]: JsonValue } =>
  data !== null && typeof data === "object" && !Array.isArray(data);

const pythonList = (values: readonly string[]) =>
  `[${values.map((value) => pythonRepr(value)).join(", ")}]`;

const pythonString = (value: JsonValue): string => {
  if (value === null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "string" || typeof value === "number")
    return String(value);
  if (Array.isArray(value)) return `[${value.map(pythonRepr).join(", ")}]`;
  return `{${Object.entries(value)
    .map(([key, item]) => `${pythonRepr(key)}: ${pythonRepr(item)}`)
    .join(", ")}}`;
};

const pythonRepr = (value: JsonValue): string => {
  if (typeof value === "string")
    return `'${value.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`;
  return pythonString(value);
};

const readInput = (data: JsonValue): ThreadCatalogInput => {
  if (!isRecord(data))
    throw new Error("thread.catalog input must be an object");

  const keys = Object.keys(data);
  const allowed = new Set([
    "schemaVersion",
    "frame",
    "system",
    "query",
    "starts",
  ]);
  const missing = ["schemaVersion", "frame"].filter(
    (key) => !Object.hasOwn(data, key)
  );
  const unsupported = keys.filter((key) => !allowed.has(key)).sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: ${pythonList(missing)}; unsupported inputs: ${pythonList(unsupported)}`
    );

  if (data["schemaVersion"] !== 1 || data["frame"] !== "component")
    throw new Error(
      "GM13 thread catalog requires schemaVersion:1 and frame:component"
    );

  if (Object.hasOwn(data, "system") && data["system"] !== "iso-metric-coarse")
    throw new Error("Only the iso-metric-coarse curated table is available");

  const starts = Object.hasOwn(data, "starts") ? data["starts"] : 1;
  if (
    !(
      typeof starts === "number" &&
      Number.isSafeInteger(starts) &&
      starts >= 1
    ) &&
    starts !== true
  )
    throw new Error("starts must be a positive integer");

  const query = data["query"];
  const rows =
    query === undefined
      ? curatedThreads
      : typeof query === "string"
        ? curatedThreads.filter(({ designation }) => designation === query)
        : [];
  if (query !== undefined && !rows.length)
    throw new Error(
      "Unknown designation in curated table: " + pythonString(query)
    );

  return {
    rows,
    starts,
  };
};

const documentPinPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const roots = ({ data, document }: CadMethodBuildInput): readonly string[] => {
  const input = readInput(data);
  return [
    "thread_catalog",
    ...input.rows.map(({ symbol }) => symbol),
    "_cad_document_design",
    "_thread_catalog_application",
    ...documentPinPlan(document).roots,
  ];
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const input = readInput(data);
  const pin = JSON.stringify(document);
  if (!pin) throw new Error("thread.catalog requires an exact document pin");
  const pinPlan = documentPinPlan(document);
  const narrowNameCID = pinPlan.conditions.documentPinNarrowNameCID === true;
  const rowLiteral = `[${input.rows.map(({ symbol }) => symbol).join(", ")}]`;
  const startsLiteral =
    typeof input.starts === "boolean"
      ? input.starts
        ? "True"
        : "False"
      : String(input.starts);

  return [
    "import json",
    "application = _thread_catalog_application.get()",
    ...(narrowNameCID ? [] : [`pin: dict[str, object] = ${pin}`]),
    ...pinPlan.selectionLines({
      app: "application",
      pin: narrowNameCID ? pin : "pin",
    }),
    "design = _cad_document_design(doc)",
    `print(json.dumps(thread_catalog(doc, design, ${rowLiteral}, ${startsLiteral}), allow_nan=False))`,
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "thread.catalog",
  resultMode: "none",
  roots,
  conditions: ({ document }) => documentPinPlan(document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...rowDefinitions,
    {
      symbol: "thread_catalog",
      sourceId: "thread.catalog.handler",
      dependencies: [{ symbol: "_thread_catalog_entry" }],
    },
    {
      symbol: "_thread_catalog_entry",
      sourceId: "thread.catalog.entry",
      dependencies: [],
    },
    {
      symbol: "_thread_catalog_application",
      sourceId: "thread.catalog.adsk",
      dependencies: [],
    },
  ],
  sources: [
    ...cadDocumentPinSources,
    ...rowSources,
    {
      id: "thread.catalog.handler",
      filename,
      symbol: "thread_catalog",
    },
    {
      id: "thread.catalog.entry",
      filename,
      symbol: "_thread_catalog_entry",
    },
    {
      id: "thread.catalog.adsk",
      filename,
      symbol: "_thread_catalog_application",
      importName: "adsk.core.Application",
    },
  ],
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(
      ({ id }) =>
        id === "shared.document.type.design" ||
        id === "shared.document.type.callable" ||
        id === "shared.document.type._CadProducts"
    ),
  ],
  buildWrapper,
};
