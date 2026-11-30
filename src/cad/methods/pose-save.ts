import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/pose-save.py";
const optionalFields = [
  "revision",
  "joints",
  "parameters",
  "visibility",
  "fillState",
  "springState",
  "routeVariant",
  "service",
  "onExisting",
  "confirm",
] as const;
const requiredFields = ["schemaVersion", "frame", "name"] as const;
const allowedFields = new Set<string>([...requiredFields, ...optionalFields]);
const pythonWhitespace = new Set(
  " \t\n\v\f\r\u001c\u001d\u001e\u001f\u0085\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000"
);

type PoseSaveInput = {
  readonly data: { readonly [key: string]: JsonValue };
  readonly name: string;
  readonly revision: number;
  readonly hasRevision: boolean;
  readonly policy: "error" | "update";
  readonly confirmed: boolean;
};

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const pythonList = (values: readonly string[]) =>
  `[${values.map((value) => `'${value}'`).join(", ")}]`;

const readInput = (value: JsonValue): PoseSaveInput => {
  if (!isRecord(value)) throw new Error("Command data must be an object");

  const schemaVersion = value["schemaVersion"];
  if (
    (schemaVersion !== 1 && schemaVersion !== true) ||
    value["frame"] !== "component"
  )
    throw new Error(
      "GM18 pose operations require schemaVersion:1 and frame:component"
    );

  const missing = requiredFields.filter(
    (field) => !Object.hasOwn(value, field)
  );
  const unknown = Object.keys(value)
    .filter((field) => !allowedFields.has(field))
    .sort();
  if (missing.length || unknown.length)
    throw new Error(
      `Missing inputs: ${pythonList(missing)}; unsupported inputs: ${pythonList(unknown)}`
    );

  const name = value["name"];
  if (
    typeof name !== "string" ||
    name.length === 0 ||
    [...name].every((character) => pythonWhitespace.has(character))
  )
    throw new Error("name must be a nonempty string");

  for (const field of ["joints", "parameters", "visibility"] as const) {
    if (Object.hasOwn(value, field) && !Array.isArray(value[field]))
      throw new Error(`${field} must be an array`);
  }
  if (
    Object.hasOwn(value, "fillState") &&
    value["fillState"] !== null &&
    value["fillState"] !== "FULL" &&
    value["fillState"] !== "EMPTY"
  )
    throw new Error("fillState must be FULL or EMPTY");
  if (
    Object.hasOwn(value, "springState") &&
    value["springState"] !== null &&
    value["springState"] !== "FREE" &&
    value["springState"] !== "COCKED" &&
    value["springState"] !== "COMPRESSED"
  )
    throw new Error("springState must be FREE, COCKED or COMPRESSED");
  if (
    Object.hasOwn(value, "routeVariant") &&
    typeof value["routeVariant"] !== "string"
  )
    throw new Error("routeVariant must be text");
  if (Object.hasOwn(value, "service")) {
    const service = value["service"];
    if (
      service === undefined ||
      !isRecord(service) ||
      !Object.hasOwn(service, "disconnections") ||
      !Array.isArray(service["disconnections"])
    )
      throw new Error("service requires a disconnections array");
  }

  const hasPolicy = Object.hasOwn(value, "onExisting");
  const policy = hasPolicy ? value["onExisting"] : "error";
  if (policy !== "error" && policy !== "update")
    throw new Error("onExisting must be error or update");

  const hasRevision = Object.hasOwn(value, "revision");
  const revision = hasRevision ? value["revision"] : 1;
  const serializedRevision = JSON.stringify(revision);
  if (
    typeof revision !== "number" ||
    !Number.isFinite(revision) ||
    revision < 1 ||
    serializedRevision === undefined ||
    !/^\d+$/.test(serializedRevision)
  )
    throw new Error("revision must be a positive integer");

  return {
    data: value,
    name,
    revision,
    hasRevision,
    policy,
    confirmed: value["confirm"] === true,
  };
};

const pinPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const poseSaveDefinitions = [
  {
    symbol: "_POSE_SAVE_GROUP",
    sourceId: "pose.save.group",
    dependencies: [],
  },
  {
    symbol: "_POSE_SAVE_INDEX",
    sourceId: "pose.save.index-name",
    dependencies: [],
  },
  {
    symbol: "_pose_save_datetime",
    sourceId: "pose.save.datetime",
    dependencies: [],
  },
  {
    symbol: "_pose_save_json",
    sourceId: "pose.save.json",
    dependencies: [],
  },
  {
    symbol: "_pose_save_cast",
    sourceId: "pose.save.cast",
    dependencies: [],
  },
  {
    symbol: "_pose_save_identity",
    sourceId: "pose.save.identity",
    dependencies: [],
  },
  {
    symbol: "_pose_save_attributes",
    sourceId: "pose.save.attributes",
    dependencies: [{ symbol: "_pose_save_cast" }],
  },
  {
    symbol: "_pose_save_index_read",
    sourceId: "pose.save.index-read",
    dependencies: [
      { symbol: "_POSE_SAVE_GROUP" },
      { symbol: "_POSE_SAVE_INDEX" },
      { symbol: "_pose_save_attributes" },
      { symbol: "_pose_save_cast" },
      { symbol: "_pose_save_json" },
    ],
  },
  {
    symbol: "_pose_save_index_write",
    sourceId: "pose.save.index-write",
    dependencies: [
      { symbol: "_POSE_SAVE_GROUP" },
      { symbol: "_POSE_SAVE_INDEX" },
      { symbol: "_pose_save_attributes" },
      { symbol: "_pose_save_json" },
    ],
  },
  {
    symbol: "_pose_save_manifest_data",
    sourceId: "pose.save.manifest-data",
    dependencies: [],
  },
  {
    symbol: "_pose_save_next_revision",
    sourceId: "pose.save.next-revision",
    dependencies: [{ symbol: "_pose_save_cast" }],
  },
  {
    symbol: "_pose_save_commit",
    sourceId: "pose.save.commit",
    dependencies: [
      { symbol: "_pose_save_datetime" },
      { symbol: "_pose_save_identity" },
      { symbol: "_pose_save_manifest_data" },
      { symbol: "_pose_save_index_write" },
    ],
  },
  ...cadDocumentPinDefinitions,
];

const poseSaveSources = [
  {
    id: "pose.save.group",
    filename,
    symbol: "_POSE_SAVE_GROUP",
  },
  {
    id: "pose.save.index-name",
    filename,
    symbol: "_POSE_SAVE_INDEX",
  },
  {
    id: "pose.save.datetime",
    filename,
    symbol: "_pose_save_datetime",
    importName: "datetime",
  },
  {
    id: "pose.save.json",
    filename,
    symbol: "_pose_save_json",
    importName: "json",
  },
  {
    id: "pose.save.cast",
    filename,
    symbol: "_pose_save_cast",
    importName: "typing.cast",
  },
  {
    id: "pose.save.identity",
    filename,
    symbol: "_pose_save_identity",
  },
  {
    id: "pose.save.attributes",
    filename,
    symbol: "_pose_save_attributes",
  },
  {
    id: "pose.save.index-read",
    filename,
    symbol: "_pose_save_index_read",
  },
  {
    id: "pose.save.index-write",
    filename,
    symbol: "_pose_save_index_write",
  },
  {
    id: "pose.save.manifest-data",
    filename,
    symbol: "_pose_save_manifest_data",
  },
  {
    id: "pose.save.next-revision",
    filename,
    symbol: "_pose_save_next_revision",
  },
  {
    id: "pose.save.commit",
    filename,
    symbol: "_pose_save_commit",
  },
  {
    id: "pose.save.adsk.core",
    filename,
    symbol: "adsk",
    importName: "adsk.core",
  },
  ...cadDocumentPinSources,
];

const typingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(
    ({ id }) =>
      id === "shared.document.type.design" ||
      id === "shared.document.type.callable" ||
      id === "shared.document.type._CadProducts"
  ),
];

export const cadMethod: CadMethodModule = {
  operation: "pose.save",
  resultMode: "none",
  roots: ({ data, document }) => {
    const input = readInput(data);
    return [
      "_pose_save_commit",
      "_pose_save_index_read",
      ...(input.policy === "update" && !input.hasRevision
        ? ["_pose_save_next_revision"]
        : []),
      "_cad_document_design",
      ...pinPlan(document).roots,
    ];
  },
  conditions: ({ document }) => pinPlan(document).conditions,
  definitions: poseSaveDefinitions,
  sources: poseSaveSources,
  typingSources,
  buildWrapper: ({ data, document }) => {
    const input = readInput(data);
    const pin = JSON.stringify(document);
    if (!pin) throw new Error("pose.save requires an exact document pin");

    const documentPlan = pinPlan(document);
    const narrowNameCID =
      documentPlan.conditions.documentPinNarrowNameCID === true;
    const selectionLines = documentPlan.selectionLines({
      pin: narrowNameCID ? pin : "pin",
    });
    const nameLiteral = JSON.stringify(input.name);
    const revisionLiteral = JSON.stringify(input.revision);
    const stateLiteral = JSON.stringify(
      JSON.stringify({
        joints: input.data["joints"] ?? [],
        parameters: input.data["parameters"] ?? [],
        visibility: input.data["visibility"] ?? [],
        fillState: input.data["fillState"] ?? null,
        springState: input.data["springState"] ?? null,
        routeVariant: input.data["routeVariant"] ?? null,
        service: input.data["service"] ?? null,
      })
    );
    if (
      nameLiteral === undefined ||
      revisionLiteral === undefined ||
      stateLiteral === undefined
    )
      throw new Error("pose.save input could not be serialized");

    const updateLines: string[] = [];
    if (input.policy === "error") {
      updateLines.push(
        "if name in _index:",
        "    raise ValueError('Pose already exists: ' + name + '; choose onExisting:update with confirm')"
      );
    } else {
      const existingLines: string[] = [];
      if (!input.confirmed)
        existingLines.push(
          "raise ValueError('This operation requires confirm: true')"
        );
      if (!input.hasRevision)
        existingLines.push("revision = _pose_save_next_revision(_index[name])");
      if (existingLines.length)
        updateLines.push(
          "if name in _index:",
          ...existingLines.map((line) => `    ${line}`)
        );
    }

    return [
      "import adsk.core",
      "app = adsk.core.Application.get()",
      ...(narrowNameCID
        ? selectionLines
        : [`pin: dict[str, object] = ${pin}`, ...selectionLines]),
      "design = _cad_document_design(doc)",
      "if not getattr(doc, 'isValid', False) or doc.creationId != cad_document_creation_id:",
      "    raise RuntimeError('Pinned document identity changed during entity reference resolution')",
      "if design.parentDocument != doc:",
      "    raise RuntimeError('Design no longer belongs to the pinned document')",
      "root = design.rootComponent",
      `name = ${nameLiteral}`,
      `revision = ${revisionLiteral}`,
      `_state = _pose_save_cast("dict[str, object]", _pose_save_json.loads(${stateLiteral}))`,
      "_index = _pose_save_index_read(root)",
      ...updateLines,
      "result = _pose_save_commit(root, doc, _state, _index, name, revision)",
      "print(_pose_save_json.dumps(result, allow_nan=False))",
      "",
    ].join("\n");
  },
};
