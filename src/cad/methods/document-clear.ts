import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/document-clear.py";

interface DocumentClearInput {
  readonly fileId: string;
  readonly confirm: true;
  readonly dryRun: boolean;
}

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const readInput = (value: JsonValue): DocumentClearInput => {
  if (!isRecord(value))
    throw new Error("document.clear inputs must be an object");
  const missing = ["fileId", "confirm"].filter(
    (key) => !Object.hasOwn(value, key)
  );
  const unsupported = Object.keys(value)
    .filter((key) => !["fileId", "confirm", "dryRun"].includes(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing.sort().join(", ")}]; unsupported inputs: [${unsupported.join(", ")}]`
    );
  const fileId = value["fileId"];
  if (
    typeof fileId !== "string" ||
    !fileId ||
    /\s/.test(fileId) ||
    fileId.startsWith("-")
  )
    throw new Error("fileId must be an exact DataFile.id");
  if (value["confirm"] !== true) throw new Error("confirm must be true");
  const dryRun = value["dryRun"] ?? false;
  if (typeof dryRun !== "boolean") throw new Error("dryRun must be boolean");
  return { fileId, confirm: true, dryRun };
};

const pinPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(
    {
      name: document.name,
      creationId: document.creationId,
      ...(document.fileId === undefined ? {} : { fileId: document.fileId }),
    },
    { knownPinDictionary: true }
  );

const roots = ({ data, document }: CadMethodBuildInput): readonly string[] => {
  const input = readInput(data);
  if (document.fileId !== input.fileId)
    throw new Error(
      "document.clear requires --doc-file-id to match data.fileId"
    );
  return [
    input.dryRun ? "_document_clear_inspect" : "_document_clear",
    "_document_clear_core",
    ...(input.dryRun ? [] : ["_document_clear_json"]),
    "_cad_document_cast",
    "_cad_document_fusion",
    "_cad_document_design",
    ...pinPlan(document).roots,
  ];
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const input = readInput(data);
  if (document.fileId !== input.fileId)
    throw new Error(
      "document.clear requires --doc-file-id to match data.fileId"
    );
  const pinPlanForDocument = pinPlan(document);
  const pinLiteral = JSON.stringify({
    name: document.name,
    creationId: document.creationId,
    fileId: document.fileId,
  });
  const dataLiteral = JSON.stringify(input);
  const jsonModule = input.dryRun ? "json" : "_document_clear_json";
  const handler = input.dryRun ? "_document_clear_inspect" : "_document_clear";
  const result = input.dryRun
    ? `${handler}(doc, design, root, data, ${JSON.stringify(input.fileId)}, cad_document_name, cad_document_creation_id)`
    : `${handler}(_cad_document_cast("_DocumentClearApplication", app), doc, design, root, data, ${JSON.stringify(input.fileId)}, cad_document_name, cad_document_creation_id)`;

  return [
    ...(input.dryRun ? ["import json"] : []),
    "app = _document_clear_core.Application.get()",
    `pin: dict[str, object] = _cad_document_cast("dict[str, object]", ${jsonModule}.loads(${JSON.stringify(pinLiteral)}))`,
    ...pinPlanForDocument.selectionLines({ app: "app", pin: "pin" }),
    'doc = _cad_document_cast("_DocumentClearObject", doc)',
    `data = _cad_document_cast("dict[str, object]", ${jsonModule}.loads(` +
      JSON.stringify(dataLiteral) +
      "))",
    'design = _cad_document_cast("_DocumentClearObject", _cad_document_design(doc))',
    "root = design.rootComponent",
    `print(${jsonModule}.dumps(${result}, allow_nan=False))`,
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "document.clear",
  resultMode: "none",
  roots,
  conditions: (input) => pinPlan(input.document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    {
      symbol: "_document_clear_type",
      sourceId: "document.clear.type",
      dependencies: [],
    },
    {
      symbol: "_document_clear_items",
      sourceId: "document.clear.items",
      dependencies: [
        { symbol: "_document_clear_type" },
        { symbol: "_cad_document_cast" },
      ],
    },
    {
      symbol: "_document_clear_fields",
      sourceId: "document.clear.fields",
      dependencies: [{ symbol: "_cad_document_cast" }],
    },
    {
      symbol: "_document_clear_guard",
      sourceId: "document.clear.guard",
      dependencies: [],
    },
    {
      symbol: "_document_clear_require_result",
      sourceId: "document.clear.require-result",
      dependencies: [],
    },
    {
      symbol: "_document_clear_audit",
      sourceId: "document.clear.audit",
      dependencies: [
        { symbol: "_document_clear_items" },
        { symbol: "_document_clear_type" },
        { symbol: "_DOCUMENT_CLEAR_TIMELINE_TYPES" },
        { symbol: "_DOCUMENT_CLEAR_COMPONENT_COLLECTIONS" },
        { symbol: "_cad_document_fusion" },
      ],
    },
    {
      symbol: "_document_clear_prepare",
      sourceId: "document.clear.prepare",
      dependencies: [
        { symbol: "_document_clear_fields" },
        { symbol: "_document_clear_guard" },
        { symbol: "_document_clear_audit" },
      ],
    },
    {
      symbol: "_document_clear_inspect",
      sourceId: "document.clear.inspect",
      dependencies: [
        { symbol: "_document_clear_prepare" },
        { symbol: "_DOCUMENT_CLEAR_RETAINED" },
      ],
    },
    {
      symbol: "_document_clear_activate",
      sourceId: "document.clear.activate",
      dependencies: [{ symbol: "_document_clear_guard" }],
    },
    {
      symbol: "_document_clear",
      sourceId: "document.clear.mutate",
      dependencies: [
        { symbol: "_document_clear_prepare" },
        { symbol: "_document_clear_activate" },
        { symbol: "_document_clear_require_result" },
        { symbol: "_document_clear_items" },
        { symbol: "_DOCUMENT_CLEAR_RETAINED" },
        { symbol: "_document_clear_json" },
      ],
    },
    {
      symbol: "_DOCUMENT_CLEAR_TIMELINE_TYPES",
      sourceId: "document.clear.timeline-types",
      dependencies: [],
    },
    {
      symbol: "_DOCUMENT_CLEAR_COMPONENT_COLLECTIONS",
      sourceId: "document.clear.component-collections",
      dependencies: [],
    },
    {
      symbol: "_DOCUMENT_CLEAR_RETAINED",
      sourceId: "document.clear.retained",
      dependencies: [],
    },
    {
      symbol: "_document_clear_json",
      sourceId: "document.clear.json",
      dependencies: [],
    },
    {
      symbol: "_document_clear_core",
      sourceId: "document.clear.core",
      dependencies: [],
    },
  ],
  sources: [
    ...cadDocumentPinSources,
    ...[
      ["document.clear.type", "_document_clear_type"],
      ["document.clear.items", "_document_clear_items"],
      ["document.clear.fields", "_document_clear_fields"],
      ["document.clear.guard", "_document_clear_guard"],
      ["document.clear.require-result", "_document_clear_require_result"],
      ["document.clear.audit", "_document_clear_audit"],
      ["document.clear.prepare", "_document_clear_prepare"],
      ["document.clear.inspect", "_document_clear_inspect"],
      ["document.clear.activate", "_document_clear_activate"],
      ["document.clear.mutate", "_document_clear"],
      ["document.clear.timeline-types", "_DOCUMENT_CLEAR_TIMELINE_TYPES"],
      [
        "document.clear.component-collections",
        "_DOCUMENT_CLEAR_COMPONENT_COLLECTIONS",
      ],
      ["document.clear.retained", "_DOCUMENT_CLEAR_RETAINED"],
    ].map(([id, symbol]) => ({
      id: id!,
      filename,
      symbol: symbol!,
    })),
    {
      id: "document.clear.json",
      filename,
      symbol: "_document_clear_json",
      importName: "json",
    },
    {
      id: "document.clear.core",
      filename,
      symbol: "_document_clear_core",
      importName: "adsk.core",
    },
  ],
  typingSources: (input) => [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(
      ({ symbol }) => symbol === "Callable" || symbol === "_CadProducts"
    ),
    {
      id: "document.clear.type.iterable",
      filename,
      symbol: "_DOCUMENT_CLEAR_ITERABLE",
      importName: "collections.abc.Iterable",
      typeOnly: true,
    },
    {
      id: "document.clear.type.collection",
      filename,
      symbol: "_DocumentClearCollection",
      typeOnly: true,
    },
    {
      id: "document.clear.type.object",
      filename,
      symbol: "_DocumentClearObject",
      typeOnly: true,
    },
    ...(readInput(input.data).dryRun
      ? []
      : [
          {
            id: "document.clear.type.application",
            filename,
            symbol: "_DocumentClearApplication",
            typeOnly: true as const,
          },
          {
            id: "document.clear.type.activatable-document",
            filename,
            symbol: "_DocumentClearActivatableDocument",
            typeOnly: true as const,
          },
          {
            id: "document.clear.type.mutable-timeline",
            filename,
            symbol: "_DocumentClearMutableTimeline",
            typeOnly: true as const,
          },
        ]),
  ],
  buildWrapper,
};
