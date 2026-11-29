import type { CadMethodModule, CadSourceReference } from "../types";
import type { JsonValue } from "../../contracts";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityParameterSnapshotTypingSources,
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
} from "./shared/entity-query";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
} from "./shared/entity-context";

const filename = "src/cad/methods/param-apply.py";

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const applyMode = (data: JsonValue) => {
  if (!isRecord(data))
    return {
      guard: "_param_apply_reject_existing",
      writer: "_param_apply_create",
    };
  if (
    Object.hasOwn(data, "overwrite") &&
    typeof data["overwrite"] !== "boolean"
  )
    throw new Error("overwrite must be boolean");
  if (Object.hasOwn(data, "confirm") && typeof data["confirm"] !== "boolean")
    throw new Error("confirm must be boolean");

  const overwrite = data["overwrite"] === true;
  const confirm = data["confirm"] === true;
  return overwrite
    ? {
        ...(confirm ? {} : { guard: "_param_apply_require_confirm" }),
        writer: "_param_apply_upsert",
      }
    : {
        guard: "_param_apply_reject_existing",
        writer: "_param_apply_create",
      };
};

const documentDesignTypingSources: readonly CadSourceReference[] =
  cadDocumentTypingSources.filter(({ symbol }) =>
    ["_CAD_FUSION", "Callable", "_CadProducts"].includes(symbol)
  );

const parameterSnapshotContextTypingSources: readonly CadSourceReference[] =
  cadEntityContextTypingSources.filter(({ symbol }) =>
    ["Mapping", "Sequence", "TypeAlias", "JsonValue", "JsonRecord"].includes(
      symbol
    )
  );

export const cadMethod: CadMethodModule = {
  operation: "param.apply",
  roots: ({ data, document }) => {
    const mode = applyMode(data);
    const documentPinPlan = cadDocumentPinPlan(document, {
      narrowNameCID: true,
    });
    return [
      "_cad_document_design",
      "_param_apply_plan",
      "_param_apply_expand",
      "_param_apply_validate",
      "_param_apply_write",
      ...(mode.guard ? [mode.guard] : []),
      mode.writer,
      ...documentPinPlan.roots,
    ];
  },
  conditions: ({ document }) =>
    cadDocumentPinPlan(document, { narrowNameCID: true }).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadEntityContextDefinitions,
    ...cadEntityQueryDefinitions,
    {
      symbol: "_param_apply_plan",
      sourceId: "param.apply.plan",
      dependencies: [
        { symbol: "_param_apply_items" },
        { symbol: "_cad_parameter_snapshot" },
        { symbol: "_ENTITY_PARAMETER_GROUP" },
        { symbol: "cast" },
        { symbol: "math" },
        { symbol: "re" },
      ],
    },
    {
      symbol: "_param_apply_expand",
      sourceId: "param.apply.expand",
      dependencies: [{ symbol: "cast" }, { symbol: "re" }],
    },
    {
      symbol: "_param_apply_validate",
      sourceId: "param.apply.validate",
      dependencies: [{ symbol: "_param_apply_expression" }, { symbol: "cast" }],
    },
    {
      symbol: "_param_apply_reject_existing",
      sourceId: "param.apply.reject-existing",
      dependencies: [],
    },
    {
      symbol: "_param_apply_require_confirm",
      sourceId: "param.apply.require-confirm",
      dependencies: [{ symbol: "cast" }],
    },
    {
      symbol: "_param_apply_write",
      sourceId: "param.apply.write",
      dependencies: [
        { symbol: "_param_apply_parameter_result" },
        { symbol: "cast" },
      ],
    },
    {
      symbol: "_param_apply_create",
      sourceId: "param.apply.create",
      dependencies: [
        { symbol: "_param_apply_require_result" },
        { symbol: "cast" },
      ],
    },
    {
      symbol: "_param_apply_upsert",
      sourceId: "param.apply.upsert",
      dependencies: [{ symbol: "_param_apply_create" }, { symbol: "cast" }],
    },
    {
      symbol: "_param_apply_parameter_result",
      sourceId: "param.apply.parameter-result",
      dependencies: [
        { symbol: "_cad_parameter_snapshot" },
        { symbol: "_ENTITY_PARAMETER_GROUP" },
        { symbol: "_param_apply_require_result" },
        { symbol: "cast" },
        { symbol: "json" },
      ],
    },
    {
      symbol: "_param_apply_items",
      sourceId: "param.apply.items",
      dependencies: [{ symbol: "cast" }],
    },
    {
      symbol: "_param_apply_require_result",
      sourceId: "param.apply.require-result",
      dependencies: [],
    },
    {
      symbol: "_param_apply_expression",
      sourceId: "param.apply.expression",
      dependencies: [{ symbol: "cast" }, { symbol: "math" }, { symbol: "re" }],
    },
    { symbol: "cast", sourceId: "param.apply.cast", dependencies: [] },
    { symbol: "math", sourceId: "param.apply.math", dependencies: [] },
    { symbol: "re", sourceId: "param.apply.re", dependencies: [] },
  ],
  sources: [
    ...cadDocumentPinSources,
    ...cadEntityContextSources,
    ...cadEntityQuerySources,
    {
      id: "param.apply.plan",
      filename,
      symbol: "_param_apply_plan",
    },
    {
      id: "param.apply.validate",
      filename,
      symbol: "_param_apply_validate",
    },
    {
      id: "param.apply.expand",
      filename,
      symbol: "_param_apply_expand",
    },
    {
      id: "param.apply.reject-existing",
      filename,
      symbol: "_param_apply_reject_existing",
    },
    {
      id: "param.apply.require-confirm",
      filename,
      symbol: "_param_apply_require_confirm",
    },
    {
      id: "param.apply.write",
      filename,
      symbol: "_param_apply_write",
    },
    {
      id: "param.apply.create",
      filename,
      symbol: "_param_apply_create",
    },
    {
      id: "param.apply.upsert",
      filename,
      symbol: "_param_apply_upsert",
    },
    {
      id: "param.apply.parameter-result",
      filename,
      symbol: "_param_apply_parameter_result",
    },
    {
      id: "param.apply.items",
      filename,
      symbol: "_param_apply_items",
    },
    {
      id: "param.apply.require-result",
      filename,
      symbol: "_param_apply_require_result",
    },
    {
      id: "param.apply.expression",
      filename,
      symbol: "_param_apply_expression",
    },
    {
      id: "param.apply.cast",
      filename,
      symbol: "cast",
      importName: "typing.cast",
    },
    {
      id: "param.apply.math",
      filename,
      symbol: "math",
      importName: "math",
    },
    {
      id: "param.apply.re",
      filename,
      symbol: "re",
      importName: "re",
    },
  ],
  buildWrapper: ({ data, document }) => {
    if (
      !isRecord(data) ||
      Object.keys(data).some(
        (key) => !["parameters", "overwrite", "confirm"].includes(key)
      )
    )
      throw new Error(
        "param.apply accepts parameters, overwrite, confirm only"
      );
    const mode = applyMode(data);
    const documentPinPlan = cadDocumentPinPlan(document, {
      narrowNameCID: true,
    });
    const serializedData = JSON.stringify({
      parameters: data["parameters"],
    });
    if (serializedData === undefined)
      throw new Error("param.apply data must be JSON serializable");
    const serializedPin = JSON.stringify(document);
    if (serializedPin === undefined)
      throw new Error("param.apply document pin must be JSON serializable");

    return [
      "import adsk.core",
      "import adsk.fusion",
      "app = adsk.core.Application.get()",
      `pin = cast("dict[str, object]", json.loads(${JSON.stringify(serializedPin)}))`,
      ...documentPinPlan.selectionLines({
        app: "app",
        pin: "pin",
        document: "doc",
      }),
      "design = _cad_document_design(doc)",
      `data = cast("object", json.loads(${JSON.stringify(serializedData)}))`,
      "parameter_plan = _param_apply_plan(design, data)",
      ...(mode.guard ? [`${mode.guard}(parameter_plan)`] : []),
      "parameter_plan = _param_apply_expand(design, parameter_plan)",
      "_param_apply_validate(design, parameter_plan)",
      `print(json.dumps(_param_apply_write(design, parameter_plan, ${mode.writer}), allow_nan=False))`,
      "",
    ].join("\n");
  },
  typingSources: [
    ...documentDesignTypingSources,
    ...cadDocumentPinTypingSources.filter(({ symbol }) =>
      [
        "_CAD_PROTOCOL",
        "_CAD_GENERIC",
        "_CAD_TYPEVAR",
        "_CadPinDocumentReferences",
        "_CadPinDocument",
        "_CadPinFileDataFile",
        "_CadPinVersionDataFile",
        "_CadPinDocumentT",
        "_CadPinApplicationT",
        "_CadPinDocuments",
        "_CadPinApplication",
        "_CadPinFileIdDocument",
        "_CadPinVersionDocument",
      ].includes(symbol)
    ),
    ...parameterSnapshotContextTypingSources,
    ...cadEntityParameterSnapshotTypingSources,
  ],
};
