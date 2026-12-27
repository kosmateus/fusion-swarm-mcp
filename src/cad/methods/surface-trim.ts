import type { JsonValue } from "../../contracts";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import type { CadMethodBuildInput, CadMethodModule } from "../types";

const filename = "src/cad/methods/surface-trim.py";

type InputRecord = { readonly [key: string]: JsonValue };
type TrimToolKind = "body" | "face" | "plane" | "curve";

const pythonLiteral = (value: JsonValue): string => {
  if (value === null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number" || typeof value === "string")
    return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${value.map((item) => pythonLiteral(item)).join(", ")}]`;
  return `{${Object.entries(value)
    .map(([key, item]) => `${JSON.stringify(key)}: ${pythonLiteral(item)}`)
    .join(", ")}}`;
};

interface SurfaceTrimInput {
  readonly mode: "plan" | "apply";
  readonly tool?: string | InputRecord;
  readonly resolver?: string;
  readonly resolverArguments?: readonly string[];
  readonly plan?: InputRecord;
  readonly removeCells?: readonly number[];
  readonly name?: JsonValue;
  readonly maxItems: number;
  readonly budgetMs: number;
  readonly protected: boolean;
}

const isRecord = (value: JsonValue | undefined): value is InputRecord =>
  value !== undefined &&
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value);

const fields = new Set([
  "schemaVersion",
  "frame",
  "representation",
  "name",
  "onExisting",
  "protected",
  "maxItems",
  "budgetMs",
  "tool",
  "mode",
  "plan",
  "removeCells",
]);

const toolKind = (value: JsonValue | undefined): TrimToolKind | undefined => {
  if (value === undefined) return undefined;
  if (value === "body" || value === "BRepBody") return "body";
  if (value === "face" || value === "BRepFace") return "face";
  if (value === "plane" || value === "ConstructionPlane") return "plane";
  if (
    value === "curve" ||
    value === "SketchCurve" ||
    (typeof value === "string" &&
      value.startsWith("Sketch") &&
      value !== "SketchPoint")
  )
    return "curve";
  throw new Error(
    "surface.trim tool kind must be body, face, plane, or sketch curve"
  );
};

const resolverFor = (
  value: string | InputRecord
): { readonly symbol: string; readonly arguments: readonly string[] } => {
  if (typeof value === "string") {
    const origins: Readonly<Record<string, string>> = {
      XY: "_surface_trim_origin_xy",
      XZ: "_surface_trim_origin_xz",
      YZ: "_surface_trim_origin_yz",
    };
    const origin = origins[value];
    if (origin) return { symbol: origin, arguments: ["root"] };
  }

  const reference = typeof value === "string" ? { name: value } : value;
  const kind = toolKind(reference["kind"]);
  const token = reference["token"];
  const name = reference["name"];
  const tokenValue =
    typeof token === "string" && token.length > 0 ? token : undefined;
  const nameValue = typeof name === "string" ? name : undefined;
  if (tokenValue === undefined && nameValue !== undefined) {
    const origins: Readonly<Record<string, string>> = {
      XY: "_surface_trim_origin_xy",
      XZ: "_surface_trim_origin_xz",
      YZ: "_surface_trim_origin_yz",
    };
    const origin = origins[nameValue];
    if (origin) {
      if (kind !== undefined && kind !== "plane")
        throw new Error("surface.trim origin tools must have kind plane");
      return { symbol: origin, arguments: ["root"] };
    }
  }
  const symbol =
    tokenValue !== undefined
      ? `_surface_trim_resolve_${kind === undefined ? "token_any" : `${kind}_token`}`
      : `_surface_trim_resolve_${kind === undefined ? "name_any" : `${kind}_name`}`;
  if (tokenValue !== undefined) {
    return {
      symbol,
      arguments: ["design", "root", JSON.stringify(tokenValue)],
    };
  }
  if (nameValue === undefined)
    throw new Error("surface.trim tool requires a name or exact token");
  return {
    symbol,
    arguments: ["root", JSON.stringify(nameValue)],
  };
};

const readTool = (
  value: JsonValue
): Pick<SurfaceTrimInput, "tool" | "resolver" | "resolverArguments"> => {
  if (typeof value === "string") {
    if (!value) throw new Error("surface.trim tool name must be nonempty");
    const resolver = resolverFor(value);
    return {
      tool: value,
      resolver: resolver.symbol,
      resolverArguments: resolver.arguments,
    };
  }
  if (!isRecord(value))
    throw new Error("surface.trim tool must be a name or exact reference");
  const unsupported = Object.keys(value)
    .filter((key) => !["kind", "token", "name", "component"].includes(key))
    .sort();
  if (unsupported.length)
    throw new Error(
      `surface.trim tool reference has unsupported fields: ${unsupported.join(", ")}`
    );
  const token = value["token"];
  const name = value["name"];
  if (token !== undefined && token !== null && typeof token !== "string")
    throw new Error("surface.trim tool token must be a string");
  if (name !== undefined && typeof name !== "string")
    throw new Error("surface.trim tool name must be a string");
  if (
    value["component"] !== undefined &&
    (!isRecord(value["component"]) ||
      value["component"]["kind"] !== "component" ||
      value["component"]["name"] !== "root" ||
      Object.keys(value["component"]).some(
        (key) => key !== "kind" && key !== "name"
      ))
  )
    throw new Error("surface.trim tool must belong to the root component");
  const resolver = resolverFor(value);
  return {
    tool: value,
    resolver: resolver.symbol,
    resolverArguments: resolver.arguments,
  };
};

const readInput = (value: JsonValue): SurfaceTrimInput => {
  if (!isRecord(value))
    throw new Error("surface.trim inputs must be an object");
  const missing = ["schemaVersion", "frame", "tool", "mode"].filter(
    (key) => !Object.hasOwn(value, key)
  );
  const unsupported = Object.keys(value)
    .filter((key) => !fields.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing.sort().join(", ")}]; unsupported inputs: [${unsupported.join(", ")}]`
    );
  if (value["schemaVersion"] !== 1 || value["frame"] !== "component")
    throw new Error(
      "GM08 surface commands require schemaVersion:1 and frame:component"
    );
  if (
    value["representation"] !== undefined &&
    value["representation"] !== "native"
  )
    throw new Error("Only native representation is implemented");
  if (value["onExisting"] !== undefined && value["onExisting"] !== "error")
    throw new Error("onExisting supports error only");
  const maxItems = Object.hasOwn(value, "maxItems") ? value["maxItems"] : 1000;
  const budgetMs = Object.hasOwn(value, "budgetMs") ? value["budgetMs"] : 10000;
  if (
    typeof maxItems !== "number" ||
    !Number.isInteger(maxItems) ||
    maxItems < 1 ||
    maxItems > 10000
  )
    throw new Error("Invalid maxItems budget");
  if (
    typeof budgetMs !== "number" ||
    !Number.isInteger(budgetMs) ||
    budgetMs < 1 ||
    budgetMs > 120000
  )
    throw new Error("Invalid budgetMs budget");

  const protectedValue = value["protected"];
  if (
    protectedValue !== undefined &&
    (!Array.isArray(protectedValue) || protectedValue.length === 0)
  )
    throw new Error("protected must be a nonempty reference array");
  const protected_ = Array.isArray(protectedValue) && protectedValue.length > 0;
  if (value["mode"] !== "plan" && value["mode"] !== "apply")
    throw new Error("trim mode must be plan or apply");
  if (value["mode"] === "plan") {
    if (Object.hasOwn(value, "plan") || Object.hasOwn(value, "removeCells"))
      throw new Error("Plan mode cannot select cells");
    if (protected_)
      return {
        mode: "plan",
        maxItems,
        budgetMs,
        protected: true,
      };
    const tool = readTool(value["tool"]!);
    return { ...tool, mode: "plan", maxItems, budgetMs, protected: false };
  }

  const plan = value["plan"];
  const rawRemoveCells = value["removeCells"];
  if (!isRecord(plan) || !Array.isArray(rawRemoveCells))
    throw new Error("Apply requires reviewed plan and unique removeCells");
  const removeCells: number[] = [];
  for (const index of rawRemoveCells) {
    if (typeof index !== "number" || !Number.isInteger(index) || index < 0)
      throw new Error("Apply requires reviewed plan and unique removeCells");
    removeCells.push(index);
  }
  if (
    removeCells.length === 0 ||
    new Set(removeCells).size !== removeCells.length
  )
    throw new Error("Apply requires reviewed plan and unique removeCells");
  if (protected_)
    return {
      mode: "apply",
      plan,
      removeCells,
      maxItems,
      budgetMs,
      protected: true,
    };
  const tool = readTool(value["tool"]!);
  return {
    ...tool,
    mode: "apply",
    plan,
    removeCells,
    ...(Object.hasOwn(value, "name") ? { name: value["name"] } : {}),
    maxItems,
    budgetMs,
    protected: false,
  };
};

const sourceDefinitions = [
  {
    symbol: "_SURFACE_TRIM_LIMITS",
    sourceId: "surface.trim.limits",
    dependencies: [],
  },
  {
    symbol: "_surface_trim_identity",
    sourceId: "surface.trim.identity",
    dependencies: [],
  },
  {
    symbol: "_surface_trim_assert_identity",
    sourceId: "surface.trim.assert-identity",
    dependencies: [],
  },
  {
    symbol: "_surface_trim_items",
    sourceId: "surface.trim.items",
    dependencies: [],
  },
  {
    symbol: "_surface_trim_unique_tool",
    sourceId: "surface.trim.unique-tool",
    dependencies: [],
  },
  ...(["body", "face", "plane", "curve"] as const).map((kind) => ({
    symbol: `_surface_trim_owner_${kind}`,
    sourceId: `surface.trim.owner-${kind}`,
    dependencies: [],
  })),
  ...(["body", "face", "plane", "curve"] as const).map((kind) => ({
    symbol: `_surface_trim_resolve_${kind}_token`,
    sourceId: `surface.trim.resolve-${kind}-token`,
    dependencies: [
      { symbol: `_surface_trim_owner_${kind}` },
      { symbol: "_surface_trim_unique_tool" },
    ],
  })),
  ...(["body", "face", "plane", "curve"] as const).map((kind) => ({
    symbol: `_surface_trim_resolve_${kind}_name`,
    sourceId: `surface.trim.resolve-${kind}-name`,
    dependencies: [
      { symbol: "_surface_trim_items" },
      { symbol: `_surface_trim_owner_${kind}` },
      { symbol: "_surface_trim_unique_tool" },
    ],
  })),
  {
    symbol: "_surface_trim_tool_kind",
    sourceId: "surface.trim.tool-kind",
    dependencies: [
      { symbol: "_surface_trim_owner_body" },
      { symbol: "_surface_trim_owner_face" },
      { symbol: "_surface_trim_owner_plane" },
      { symbol: "_surface_trim_owner_curve" },
    ],
  },
  {
    symbol: "_surface_trim_resolve_name_any",
    sourceId: "surface.trim.resolve-name-any",
    dependencies: [
      { symbol: "_surface_trim_items" },
      { symbol: "_surface_trim_tool_kind" },
      { symbol: "_surface_trim_unique_tool" },
    ],
  },
  {
    symbol: "_surface_trim_resolve_token_any",
    sourceId: "surface.trim.resolve-token-any",
    dependencies: [
      { symbol: "_surface_trim_tool_kind" },
      { symbol: "_surface_trim_unique_tool" },
    ],
  },
  ...(["xy", "xz", "yz"] as const).map((axis) => ({
    symbol: `_surface_trim_origin_${axis}`,
    sourceId: `surface.trim.origin-${axis}`,
    dependencies: [],
  })),
  {
    symbol: "_surface_trim_ref",
    sourceId: "surface.trim.ref",
    dependencies: [],
  },
  {
    symbol: "_surface_trim_time",
    sourceId: "surface.trim.time",
    dependencies: [],
  },
  {
    symbol: "_surface_trim_deadline",
    sourceId: "surface.trim.deadline",
    dependencies: [{ symbol: "_surface_trim_time" }],
  },
  {
    symbol: "_surface_trim_check_budget",
    sourceId: "surface.trim.check-budget",
    dependencies: [{ symbol: "_surface_trim_time" }],
  },
  {
    symbol: "_surface_trim_ok",
    sourceId: "surface.trim.ok",
    dependencies: [],
  },
  {
    symbol: "_surface_trim_cancel_plan",
    sourceId: "surface.trim.cancel-plan",
    dependencies: [{ symbol: "_surface_trim_ok" }],
  },
  {
    symbol: "_surface_trim_contract",
    sourceId: "surface.trim.contract",
    dependencies: [
      { symbol: "_SURFACE_TRIM_LIMITS" },
      { symbol: "_surface_trim_assert_identity" },
      { symbol: "_surface_trim_identity" },
    ],
  },
  {
    symbol: "_surface_trim_blocked",
    sourceId: "surface.trim.blocked",
    dependencies: [{ symbol: "_surface_trim_contract" }],
  },
  {
    symbol: "_surface_trim_plan",
    sourceId: "surface.trim.plan",
    dependencies: [
      { symbol: "_surface_trim_assert_identity" },
      { symbol: "_cad_document_cast" },
      { symbol: "_surface_trim_deadline" },
      { symbol: "_surface_trim_check_budget" },
      { symbol: "_surface_trim_ok" },
      { symbol: "_surface_trim_items" },
      { symbol: "_surface_trim_cancel_plan" },
      { symbol: "_surface_trim_contract" },
      { symbol: "_surface_trim_identity" },
      { symbol: "_surface_trim_ref" },
    ],
  },
  {
    symbol: "_surface_trim_plan_tool_matches",
    sourceId: "surface.trim.plan-tool-matches",
    dependencies: [
      { symbol: "_cad_document_cast" },
      { symbol: "_surface_trim_ref" },
    ],
  },
  {
    symbol: "_surface_trim_apply",
    sourceId: "surface.trim.apply",
    dependencies: [
      { symbol: "_surface_trim_assert_identity" },
      { symbol: "_surface_trim_identity" },
      { symbol: "_cad_document_cast" },
      { symbol: "_surface_trim_plan_tool_matches" },
      { symbol: "_surface_trim_deadline" },
      { symbol: "_surface_trim_check_budget" },
      { symbol: "_surface_trim_ok" },
      { symbol: "_surface_trim_items" },
      { symbol: "_surface_trim_contract" },
      { symbol: "_surface_trim_ref" },
    ],
  },
] as const;

const sourceReferences = sourceDefinitions.map(({ symbol, sourceId }) => ({
  id: sourceId,
  filename,
  symbol,
  ...(symbol === "_surface_trim_time" ? { importName: "time" } : {}),
}));

const documentPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const typeSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    ["Callable", "_CadProducts"].includes(symbol)
  ),
  {
    id: "surface.trim.type.checking",
    filename,
    symbol: "_SURFACE_TRIM_TYPE_CHECKING",
    importName: "typing.TYPE_CHECKING",
  },
  {
    id: "surface.trim.type.protocol",
    filename,
    symbol: "_SURFACE_TRIM_PROTOCOL",
    importName: "typing.Protocol",
    typeOnly: true,
    guard: "_SURFACE_TRIM_TYPE_CHECKING",
  },
  {
    id: "surface.trim.type.collection",
    filename,
    symbol: "_SurfaceTrimCollection",
    typeOnly: true,
    guard: "_SURFACE_TRIM_TYPE_CHECKING",
  },
  ...(
    [
      "_SurfaceTrimBodyCaster",
      "_SurfaceTrimFaceCaster",
      "_SurfaceTrimPlaneCaster",
      "_SurfaceTrimCurveCaster",
      "_SurfaceTrimSketchCaster",
    ] as const
  ).map((symbol) => ({
    id: `surface.trim.type.${symbol.slice(1).toLowerCase()}`,
    filename,
    symbol,
    typeOnly: true,
    guard: "_SURFACE_TRIM_TYPE_CHECKING",
  })),
] as const;

const roots = (input: CadMethodBuildInput): readonly string[] => {
  const selection = documentPlan(input);
  const methodInput = readInput(input.data);
  const common = [...selection.roots, "_cad_document_design"];
  if (methodInput.protected)
    return [...selection.roots, "_surface_trim_blocked"];
  return [
    ...common,
    methodInput.mode === "plan" ? "_surface_trim_plan" : "_surface_trim_apply",
    methodInput.resolver!,
    "_surface_trim_blocked",
  ];
};

const buildWrapper = (input: CadMethodBuildInput): string => {
  const methodInput = readInput(input.data);
  const pin = JSON.stringify(input.document);
  if (!pin) throw new Error("surface.trim requires an exact document pin");
  const documentSelection = documentPlan(input).selectionLines({
    app: "application",
    pin: "pin",
  });
  const lines = [
    "import adsk.core",
    "import json",
    `pin: dict[str, object] = ${pin}`,
    "application = adsk.core.Application.get()",
    ...documentSelection,
    "_surface_trim_result: dict[str, object]",
  ];
  if (methodInput.protected) {
    lines.push(
      "_surface_trim_result = _surface_trim_blocked(doc, " +
        `${JSON.stringify(input.document.name)}, ${JSON.stringify(input.document.creationId)}, ` +
        '"Protected zones have no native API on surface.trim; explicit unchained selections are the supported alternative")'
    );
  } else {
    lines.push(
      "design = _cad_document_design(doc)",
      "root = design.rootComponent",
      "features = root.features",
      "if not hasattr(features, 'trimFeatures'):",
      `    _surface_trim_result = _surface_trim_blocked(doc, ${JSON.stringify(input.document.name)}, ${JSON.stringify(input.document.creationId)}, 'trimFeatures is not available in the installed SDK')`,
      "else:",
      "    trim_features = features.trimFeatures",
      `    tool = ${methodInput.resolver}(${methodInput.resolverArguments!.join(", ")})`
    );
    if (methodInput.mode === "plan") {
      lines.push(
        `    _surface_trim_result = _surface_trim_plan(doc, trim_features, tool, ${methodInput.maxItems}, ${methodInput.budgetMs}, ${JSON.stringify(input.document.name)}, ${JSON.stringify(input.document.creationId)})`
      );
    } else {
      const name =
        methodInput.name === undefined
          ? "None"
          : pythonLiteral(methodInput.name);
      lines.push(
        `    _surface_trim_result = _surface_trim_apply(doc, trim_features, tool, ${pythonLiteral(methodInput.plan!)}, ${JSON.stringify(methodInput.removeCells)}, ${name}, ${methodInput.maxItems}, ${methodInput.budgetMs}, ${JSON.stringify(input.document.name)}, ${JSON.stringify(input.document.creationId)})`
      );
    }
  }
  lines.push("print(json.dumps(_surface_trim_result, allow_nan=False))", "");
  return lines.join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "surface.trim",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots,
  conditions: (input) => documentPlan(input).conditions,
  definitions: [...cadDocumentPinDefinitions, ...sourceDefinitions],
  sources: [...cadDocumentPinSources, ...sourceReferences],
  typeCheckSources: typeSources,
  buildWrapper,
};
