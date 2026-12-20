import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { extname, isAbsolute, resolve } from "node:path";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import type { JsonValue } from "../../contracts";
import { cadMethod as parameterApplyMethod } from "./param-apply";
import {
  composeCadParameterTransactionSources,
  type CadSourcePlanFragment,
} from "./shared/parameter-transaction";

const filename = "src/cad/methods/param-import.py";
const sourceLimit = 32 * 1024 * 1024;
const parameterFields = [
  "name",
  "expression",
  "unit",
  "comment",
  "status",
  "source",
  "derivation",
] as const;
const inputFields = [
  "version",
  "source",
  "records",
  "baseDir",
  "schema",
  "owner",
  "revision",
  "onExisting",
  "expectedRevision",
  "maxItems",
  "budgetMs",
  "inspectModel",
  "observed",
] as const;

type RecordValue = Record<string, unknown>;
type ExistingPolicy = "error" | "reuse" | "update";

const existingPolicy = (value: unknown): ExistingPolicy => {
  if (value === "error" || value === "reuse" || value === "update")
    return value;
  throw new Error("Invalid param.import onExisting policy");
};

const existingSymbol = (policy: ExistingPolicy): string =>
  `_param_import_existing_${policy}`;

const object = (value: unknown, label: string): RecordValue => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`${label} must be an object`);
  return value as RecordValue;
};

const fields = (
  value: unknown,
  allowed: readonly string[],
  label: string
): RecordValue => {
  const record = object(value, label);
  const extra = Object.keys(record).filter((key) => !allowed.includes(key));
  if (extra.length)
    throw new Error(`${label}: unknown fields ${extra.join(", ")}`);
  return record;
};

const text = (value: unknown, label: string): string => {
  if (typeof value !== "string" || !value.trim())
    throw new Error(`${label} must be nonempty text`);
  return value;
};

const integer = (value: unknown, label: string, minimum: number): number => {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum
  )
    throw new Error(`${label} must be an integer >= ${minimum}`);
  return value;
};

const stable = (value: unknown): string => {
  if (value === null || typeof value !== "object") {
    const encoded = JSON.stringify(value);
    if (encoded === undefined)
      throw new Error("Value is not JSON serializable");
    return encoded;
  }
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
    .join(",")}}`;
};

const sha256 = (value: string | Buffer): string =>
  createHash("sha256").update(value).digest("hex");

const at = (value: unknown, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (current, key) =>
        current && Object.hasOwn(Object(current), key)
          ? (Object(current) as Record<string, unknown>)[key]
          : undefined,
      value
    );

const csv = (
  source: string,
  delimiter: unknown
): { readonly value: Record<string, string>; readonly line: number }[] => {
  if (
    typeof delimiter !== "string" ||
    delimiter.length !== 1 ||
    /["\r\n]/.test(delimiter)
  )
    throw new Error("Invalid CSV delimiter");
  source = source.replace(/^\uFEFF/, "");
  const rows: { cells: string[]; line: number }[] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closed = false;
  let line = 1;
  let start = 1;
  const emit = () => {
    row.push(cell);
    cell = "";
    closed = false;
  };
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]!;
    if (quoted) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
          closed = true;
        }
      } else {
        cell += character;
        if (character === "\n") line += 1;
      }
    } else if (character === '"' && !cell && !closed) {
      quoted = true;
    } else if (character === delimiter) {
      emit();
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      emit();
      rows.push({ cells: row, line: start });
      row = [];
      line += 1;
      start = line;
    } else {
      if (closed || character === '"')
        throw new Error(`Malformed CSV quoting at line ${line}`);
      cell += character;
    }
  }
  if (quoted) throw new Error("Unterminated CSV quoted field");
  if (cell || closed || row.length) {
    emit();
    rows.push({ cells: row, line: start });
  }
  if (!rows.length) throw new Error("CSV has no header");
  const headers = rows.shift()!.cells;
  if (
    headers.some((header) => !header) ||
    new Set(headers).size !== headers.length
  )
    throw new Error("CSV headers must be nonempty and unique");
  return rows.map(({ cells, line: rowLine }) => {
    if (cells.length !== headers.length)
      throw new Error(`CSV column count at line ${rowLine}`);
    return {
      value: Object.fromEntries(
        headers.map((header, index) => [header, cells[index]!])
      ),
      line: rowLine,
    };
  });
};

interface LoadedRows {
  readonly rows: readonly {
    readonly row: RecordValue;
    readonly number: number;
  }[];
  readonly provenance: RecordValue;
  readonly hasSourcePath: boolean;
}

const loadRows = (
  data: RecordValue,
  limit: number,
  revision: unknown
): LoadedRows => {
  if ((data["source"] !== undefined) === (data["records"] !== undefined))
    throw new Error("Provide exactly one of source or records");
  if (
    data["baseDir"] !== undefined &&
    (typeof data["baseDir"] !== "string" || !isAbsolute(data["baseDir"]))
  )
    throw new Error("baseDir must be an absolute CLI-host directory");
  const baseDir = (data["baseDir"] as string | undefined) ?? process.cwd();
  const schemaInput = data["schema"] || {};
  const schema = fields(
    schemaInput,
    ["recordsPath", "columns", "defaults", "values", "delimiter"],
    "schema"
  );
  let columns: RecordValue | undefined;
  if (schema["columns"]) {
    columns = object(schema["columns"], "schema.columns");
    for (const columnPath of Object.values(columns))
      text(columnPath, "column path");
  }
  const defaults = schema["defaults"]
    ? object(schema["defaults"], "schema.defaults")
    : {};
  let valueMaps: Record<string, RecordValue> | undefined;
  if (schema["values"]) {
    const values = object(schema["values"], "schema.values");
    valueMaps = Object.fromEntries(
      Object.entries(values).map(([key, value]) => [
        key,
        object(value, "schema value map"),
      ])
    );
  }

  let rows: unknown;
  let provenance: RecordValue;
  let csvRows:
    | readonly {
        readonly value: Record<string, string>;
        readonly line: number;
      }[]
    | undefined;
  if (data["source"] !== undefined) {
    const sourcePath = resolve(baseDir, text(data["source"], "source"));
    const stat = statSync(sourcePath);
    if (!stat.isFile() || stat.size > sourceLimit)
      throw new Error("Source must be a regular file <=32 MiB");
    const bytes = readFileSync(sourcePath);
    if (bytes.length > sourceLimit)
      throw new Error("Source must be a regular file <=32 MiB");
    const sourceText = bytes.toString("utf8");
    const extension = extname(sourcePath).toLowerCase();
    provenance = {
      path: sourcePath,
      sha256: sha256(bytes),
      revision: revision ?? null,
      pathHost: "CLI",
    };
    if (extension === ".csv") {
      if (schema["recordsPath"])
        throw new Error("recordsPath applies only to JSON");
      csvRows = csv(sourceText, schema["delimiter"] ?? ",");
      rows = csvRows;
    } else {
      if (extension !== ".json") throw new Error("Source must be CSV or JSON");
      const parsed: unknown = JSON.parse(sourceText.replace(/^\uFEFF/, ""));
      rows = schema["recordsPath"]
        ? at(parsed, text(schema["recordsPath"], "recordsPath"))
        : parsed;
    }
  } else {
    rows = data["records"];
    provenance = {
      path: null,
      sha256: sha256(stable(rows)),
      revision: revision ?? null,
      pathHost: "inline",
    };
  }
  if (!Array.isArray(rows) || !rows.length || rows.length > limit)
    throw new Error(`records must contain 1..${limit} entries`);
  const mappedRows = (rows as unknown[]).map(
    (entry: unknown, index: number) => {
      const csvEntry = csvRows
        ? (entry as (typeof csvRows)[number])
        : undefined;
      const source = object(
        csvRows ? csvEntry!.value : entry,
        `row ${index + 1}`
      );
      const mapped = columns
        ? Object.fromEntries(
            Object.entries(columns)
              .map(([key, columnPath]) => [
                key,
                at(source, columnPath as string),
              ])
              .filter(([, value]) => value !== undefined)
          )
        : { ...source };
      if (csvRows) {
        for (const [key, value] of Object.entries(mapped)) {
          if (value === "") {
            if (key !== "unit") delete mapped[key];
            continue;
          }
          if (key === "derivation") {
            try {
              mapped[key] = JSON.parse(value as string);
            } catch {
              throw new Error(`row ${csvEntry!.line}: derivation must be JSON`);
            }
          }
        }
      }
      const record = { ...defaults, ...mapped };
      for (const [key, values] of Object.entries(valueMaps ?? {})) {
        if (record[key] === undefined) continue;
        const sourceValue = String(record[key]);
        if (!Object.hasOwn(values, sourceValue))
          throw new Error(`row ${index + 1}: unmapped ${key} value`);
        record[key] = values[sourceValue];
      }
      return {
        row: record,
        number: csvEntry?.line ?? index + 1,
      };
    }
  );
  return {
    rows: mappedRows,
    provenance,
    hasSourcePath: data["source"] !== undefined,
  };
};

const preparePlan = (input: JsonValue): RecordValue => {
  const data = fields(input, inputFields, "param.import");
  if (data["version"] !== 1)
    throw new Error("Unsupported data adapter version; expected 1");
  const limit = integer(data["maxItems"] ?? 10000, "maxItems", 1);
  if (limit > 100000) throw new Error("maxItems exceeds 100000");
  const budgetMs = integer(data["budgetMs"] ?? 120000, "budgetMs", 1);
  if (
    data["baseDir"] !== undefined &&
    (typeof data["baseDir"] !== "string" || !isAbsolute(data["baseDir"]))
  )
    throw new Error("baseDir must be an absolute CLI-host directory");
  const check = false;
  if (
    data["inspectModel"] !== undefined &&
    (typeof data["inspectModel"] !== "boolean" || !check)
  )
    throw new Error("inspectModel is a boolean for check operations only");
  if (data["observed"] !== undefined && (!check || data["inspectModel"]))
    throw new Error("observed is for offline checks only");
  const onExisting = data["onExisting"] ?? "error";
  if (!["error", "reuse", "update"].includes(String(onExisting)))
    throw new Error("onExisting must be error|reuse|update");
  const owner = text(data["owner"], "owner");
  const revision = text(data["revision"], "revision");
  if (
    data["expectedRevision"] != null &&
    typeof data["expectedRevision"] !== "string"
  )
    throw new Error("expectedRevision must be text or null");
  const expectedRevision =
    onExisting === "update"
      ? text(data["expectedRevision"], "expectedRevision")
      : undefined;

  const loaded = loadRows(data, limit, revision);
  const unresolved: RecordValue[] = [];
  const parameters = loaded.rows.map(({ row, number }, index) => {
    const parameter = fields(row, parameterFields, `parameter ${index + 1}`);
    if (
      typeof parameter["name"] !== "string" ||
      !/^[A-Za-z_][A-Za-z_0-9]*$/.test(parameter["name"])
    )
      throw new Error("Invalid parameter name");
    if (
      typeof parameter["unit"] !== "string" ||
      parameter["unit"].toLowerCase() === "text"
    )
      throw new Error(
        "Explicit numeric parameter unit required (empty string for unitless)"
      );
    let expression = parameter["expression"];
    if (typeof expression === "number" && Number.isFinite(expression))
      expression = `${expression}${parameter["unit"] ? " " + parameter["unit"] : ""}`;
    if (
      typeof expression === "string" &&
      parameter["unit"] &&
      /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(expression.trim())
    )
      expression = `${expression.trim()} ${parameter["unit"]}`;
    const checkedExpression = text(expression, "parameter expression");
    if (
      parameter["comment"] !== undefined &&
      typeof parameter["comment"] !== "string"
    )
      throw new Error("comment must be text");
    const status = parameter["status"];
    if (
      status !== undefined &&
      !["CONFIRMED", "ESTIMATED", "OPEN", "DERIVED"].includes(String(status))
    )
      throw new Error(`${parameter["name"]}: invalid source status`);
    if (status === undefined || status === "OPEN")
      unresolved.push({
        id: parameter["name"],
        field: "status",
        status: "unknown",
      });
    if (status === "DERIVED" && !parameter["derivation"])
      throw new Error(
        `${parameter["name"]}: DERIVED requires derivation evidence`
      );
    if (!parameter["source"] && !loaded.hasSourcePath)
      unresolved.push({
        id: parameter["name"],
        field: "source",
        status: "unknown",
      });
    const recordProvenance = {
      ...loaded.provenance,
      row: number,
      status: parameter["status"] || "OPEN",
      source: parameter["source"] ?? null,
      derivation: parameter["derivation"] ?? null,
    };
    return {
      name: parameter["name"],
      expression: checkedExpression,
      unit: parameter["unit"],
      ...(parameter["comment"] === undefined
        ? {}
        : { comment: parameter["comment"] }),
      provenance: recordProvenance,
    };
  });
  if (new Set(parameters.map(({ name }) => name)).size !== parameters.length)
    throw new Error("Duplicate parameter name");
  const warnings = [
    "Fusion validates expression grammar, units and the complete dependency graph before param.apply writes; offline preflight does not evaluate Fusion expressions.",
  ];
  const result = { parameters };
  const digest = sha256(
    stable({ operation: "param.import", result, owner, revision })
  );
  return {
    version: 1,
    operation: "param.import",
    owner,
    revision,
    ...(expectedRevision === undefined ? {} : { expectedRevision }),
    onExisting,
    digest,
    provenance: loaded.provenance,
    result,
    unresolved,
    warnings,
    maxItems: limit,
    budgetMs,
  };
};

const paramImportDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_PARAM_IMPORT_GROUP",
    sourceId: "param.import.group",
    dependencies: [],
  },
  {
    symbol: "_param_import_budget",
    sourceId: "param.import.budget",
    dependencies: [{ symbol: "_param_import_time" }],
  },
  {
    symbol: "_param_import_time",
    sourceId: "param.import.time",
    dependencies: [],
  },
  {
    symbol: "_param_import_get",
    sourceId: "param.import.get",
    dependencies: [{ symbol: "_PARAM_IMPORT_GROUP" }, { symbol: "json" }],
  },
  {
    symbol: "_param_import_put",
    sourceId: "param.import.put",
    dependencies: [
      { symbol: "_PARAM_IMPORT_GROUP" },
      { symbol: "_param_apply_require_result" },
      { symbol: "json" },
    ],
  },
  {
    symbol: "_param_import_validate",
    sourceId: "param.import.validate",
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_param_import_validate_update",
    sourceId: "param.import.validate.update",
    dependencies: [],
  },
  {
    symbol: "_param_import_owned",
    sourceId: "param.import.owned",
    dependencies: [
      { symbol: "_param_import_get" },
      { symbol: "_cad_parameter_numeric_snapshot" },
    ],
  },
  {
    symbol: "_param_import_existing_error",
    sourceId: "param.import.existing.error",
    dependencies: [],
  },
  {
    symbol: "_param_import_existing_reuse",
    sourceId: "param.import.existing.reuse",
    dependencies: [{ symbol: "_param_import_owned" }],
  },
  {
    symbol: "_param_import_existing_update",
    sourceId: "param.import.existing.update",
    dependencies: [{ symbol: "_param_import_owned" }],
  },
  {
    symbol: "_param_import_prepare",
    sourceId: "param.import.prepare",
    dependencies: [
      { symbol: "_param_import_budget" },
      { symbol: "_param_import_validate" },
      { symbol: "_cad_document_cast" },
      { symbol: "json" },
    ],
  },
  {
    symbol: "_param_import_write",
    sourceId: "param.import.write",
    dependencies: [{ symbol: "_param_import_budget" }],
  },
  {
    symbol: "_param_import_execute",
    sourceId: "param.import.execute",
    dependencies: [
      { symbol: "_param_import_prepare" },
      { symbol: "_param_import_budget" },
      { symbol: "_param_import_put" },
      { symbol: "_param_import_write" },
      { symbol: "_cad_parameter_numeric_snapshot" },
    ],
  },
];

const paramImportSources: readonly CadSourceReference[] = [
  {
    id: "param.import.group",
    filename,
    symbol: "_PARAM_IMPORT_GROUP",
  },
  {
    id: "param.import.budget",
    filename,
    symbol: "_param_import_budget",
  },
  {
    id: "param.import.get",
    filename,
    symbol: "_param_import_get",
  },
  {
    id: "param.import.put",
    filename,
    symbol: "_param_import_put",
  },
  {
    id: "param.import.validate",
    filename,
    symbol: "_param_import_validate",
  },
  {
    id: "param.import.validate.update",
    filename,
    symbol: "_param_import_validate_update",
  },
  {
    id: "param.import.owned",
    filename,
    symbol: "_param_import_owned",
  },
  {
    id: "param.import.existing.error",
    filename,
    symbol: "_param_import_existing_error",
  },
  {
    id: "param.import.existing.reuse",
    filename,
    symbol: "_param_import_existing_reuse",
  },
  {
    id: "param.import.existing.update",
    filename,
    symbol: "_param_import_existing_update",
  },
  {
    id: "param.import.prepare",
    filename,
    symbol: "_param_import_prepare",
  },
  {
    id: "param.import.write",
    filename,
    symbol: "_param_import_write",
  },
  {
    id: "param.import.execute",
    filename,
    symbol: "_param_import_execute",
  },
  {
    id: "param.import.time",
    filename,
    symbol: "_param_import_time",
    importName: "time",
  },
];

const parameterTransactionDefinition: CadSourceDefinition = {
  symbol: "_param_apply_transaction",
  sourceId: "shared.parameter-transaction.apply",
  dependencies: [
    { symbol: "_param_apply_plan" },
    { symbol: "_param_apply_expand" },
    { symbol: "_param_apply_validate" },
    { symbol: "_param_apply_write" },
  ],
};

const parameterTransactionSource: CadSourceReference = {
  id: "shared.parameter-transaction.apply",
  filename: "src/cad/methods/shared/parameter-transaction.py",
  symbol: "_param_apply_transaction",
};

const importTypes: readonly CadSourceReference[] = [
  {
    id: "param.import.type.type-checking",
    filename,
    symbol: "_PARAM_IMPORT_TYPE_CHECKING",
    importName: "typing.TYPE_CHECKING",
    typeOnly: true,
  },
  {
    id: "param.import.type.protocol",
    filename,
    symbol: "_PARAM_IMPORT_PROTOCOL",
    importName: "typing.Protocol",
    typeOnly: true,
  },
  ...["_ParamImportAttributes", "_ParamImportEntity"].map((symbol) => ({
    id: `param.import.type.${symbol}`,
    filename,
    symbol,
    guard: "_PARAM_IMPORT_TYPE_CHECKING",
    typeOnly: true,
  })),
];

const readableImportTypes: readonly CadSourceReference[] = [
  "_ParamImportAttribute",
  "_ParamImportReadableAttributes",
  "_ParamImportReadableEntity",
].map((symbol) => ({
  id: `param.import.type.${symbol}`,
  filename,
  symbol,
  guard: "_PARAM_IMPORT_TYPE_CHECKING",
  typeOnly: true,
}));

const parameterApplyTypingSources =
  typeof parameterApplyMethod.typingSources === "function"
    ? []
    : (parameterApplyMethod.typingSources ?? []);

const importTypingSources = (
  policy: ExistingPolicy
): readonly CadSourceReference[] => [
  ...parameterApplyTypingSources,
  ...importTypes,
  ...(policy === "error" ? [] : readableImportTypes),
];

const baseDefinitions: readonly CadSourceDefinition[] = [
  ...parameterApplyMethod.definitions,
  parameterTransactionDefinition,
  ...paramImportDefinitions,
];

const baseSources: readonly CadSourceReference[] = [
  ...parameterApplyMethod.sources,
  parameterTransactionSource,
  ...paramImportSources,
];

const baseSourcePlan = (policy: ExistingPolicy): CadSourcePlanFragment => ({
  roots: [
    "_cad_document_design",
    "_param_import_execute",
    ...(policy === "update" ? ["_param_import_validate_update"] : []),
    existingSymbol(policy),
  ],
  conditions: {},
  definitions: baseDefinitions,
  sources: baseSources,
  typingSources: importTypingSources(policy),
});

const transactionWriter = (
  roots: readonly string[]
): "_param_apply_create" | "_param_apply_upsert" => {
  const matches = roots.filter(
    (symbol) =>
      symbol === "_param_apply_create" || symbol === "_param_apply_upsert"
  );
  if (matches.length !== 1)
    throw new Error("Expected one selected parameter import writer");
  return matches[0] as "_param_apply_create" | "_param_apply_upsert";
};

const preparedPlans = new WeakMap<CadMethodBuildInput, RecordValue>();
const selectedPlan = (input: CadMethodBuildInput): RecordValue => {
  const existing = preparedPlans.get(input);
  if (existing) return existing;
  const plan = preparePlan(input.data);
  preparedPlans.set(input, plan);
  return plan;
};

const transactionFor = (input: CadMethodBuildInput, plan: RecordValue) => {
  const parameters = (plan["result"] as RecordValue)["parameters"];
  const transactionInput = {
    ...input,
    data: {
      parameters: parameters as JsonValue,
      ...(plan["onExisting"] === "update" ? { overwrite: true } : {}),
    } as JsonValue,
  };
  return composeCadParameterTransactionSources(
    baseSourcePlan(existingPolicy(plan["onExisting"])),
    transactionInput
  );
};

export const cadMethod: CadMethodModule = {
  operation: "param.import",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: (input) => transactionFor(input, selectedPlan(input)).roots,
  conditions: {},
  definitions: baseDefinitions,
  sources: baseSources,
  typingSources: (input) =>
    importTypingSources(existingPolicy(selectedPlan(input)["onExisting"])),
  buildWrapper: (input: CadMethodBuildInput) => {
    const plan = selectedPlan(input);
    try {
      const policy = existingPolicy(plan["onExisting"]);
      const transaction = transactionFor(input, plan);
      const writer = transactionWriter(transaction.roots);
      const applyCall = transaction.applyCall("design", "values");
      const writerSuffix = `, ${writer})`;
      if (!applyCall.endsWith(writerSuffix))
        throw new Error(
          "Parameter import writer does not match its source plan"
        );
      const applyTransaction = `${applyCall.slice(0, -writerSuffix.length)}, write)`;
      const encodedPlan = JSON.stringify(plan);
      if (encodedPlan === undefined)
        throw new Error("param.import plan must be JSON serializable");
      return [
        "import adsk.core",
        'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
        "design = _cad_document_design(doc)",
        `plan = _cad_document_cast("dict[str, object]", json.loads(${JSON.stringify(encodedPlan)}))`,
        'deadline = _param_import_time.monotonic() + _cad_document_cast("int", plan["budgetMs"]) / 1000',
        "writes: list[str] = []",
        "created: list[dict[str, object]] = []",
        "def write_parameter(",
        '    target_design: "_cad_document_fusion.Design",',
        '    specification: "dict[str, object]",',
        ') -> "_cad_document_fusion.Parameter":',
        `    return _param_import_write(target_design, specification, deadline, writes, created, ${writer})`,
        "def apply_parameters(",
        '    values: "list[dict[str, object]]",',
        '    write: "Callable[[_cad_document_fusion.Design, dict[str, object]], _cad_document_fusion.Parameter]",',
        ') -> "dict[str, object]":',
        "    return " + applyTransaction,
        "try:",
        ...(policy === "update"
          ? ["    _param_import_validate_update(plan)"]
          : []),
        `    result = _param_import_execute(plan, design, deadline, apply_parameters, write_parameter, ${JSON.stringify(policy)}, ${existingSymbol(policy)})`,
        "    result.update(",
        '        operation="param.import",',
        '        documentIdentity={"name": doc.name, "creationId": doc.creationId},',
        "        atomic=False,",
        '        units="per parameter; internal cm,rad,kg,s",',
        '        frame="explicit per row",',
        '        provenance=plan["provenance"],',
        '        warnings=plan["warnings"],',
        '        unresolved=plan["unresolved"],',
        '        method="data adapter through existing CAD handlers",',
        '        limitations=["Native kernel and API failures are non-atomic; no automatic retry or save."],',
        "    )",
        '    result.setdefault("status", "unknown" if plan["unresolved"] else "pass")',
        "except Exception as error:",
        "    result = {",
        '        "status": "blocked" if not writes else "fail",',
        '        "error": str(error),',
        '        "atomic": False,',
        '        "created": created,',
        '        "mutationMayHaveOccurred": True,',
        '        "notExecuted": "Inspect current document before retry; mutations are not automatically replayed",',
        '        "documentIdentity": {"name": doc.name, "creationId": doc.creationId},',
        '        "provenance": plan["provenance"],',
        '        "operation": "param.import",',
        '        "units": "cm",',
        '        "frame": "explicit per row",',
        '        "warnings": plan["warnings"],',
        '        "unresolved": plan["unresolved"],',
        '        "method": "data adapter through existing CAD handlers",',
        '        "limitations": ["No global rollback. No automatic retry or save."],',
        "    }",
        "print(json.dumps(result, allow_nan=False))",
        "",
      ].join("\n");
    } finally {
      preparedPlans.delete(input);
    }
  },
};
