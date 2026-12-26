import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/assembly-sequence.py";

const assemblySequenceDefinitions = [
  {
    symbol: "_assembly_sequence_deque",
    sourceId: "assembly.sequence.import.deque",
    dependencies: [],
  },
  {
    symbol: "_assembly_sequence_dependencies",
    sourceId: "assembly.sequence.dependencies",
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_assembly_sequence_media",
    sourceId: "assembly.sequence.media",
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_assembly_sequence_service_states",
    sourceId: "assembly.sequence.service-states",
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_assembly_sequence_service_states_validate",
    sourceId: "assembly.sequence.service-states.validate",
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_assembly_sequence_phases",
    sourceId: "assembly.sequence.phases",
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_assembly_sequence_order",
    sourceId: "assembly.sequence.order",
    dependencies: [{ symbol: "_assembly_sequence_deque" }],
  },
] as const;

const assemblySequenceSources = [
  {
    id: "assembly.sequence.import.deque",
    filename,
    symbol: "_assembly_sequence_deque",
    importName: "collections.deque",
  },
  {
    id: "assembly.sequence.dependencies",
    filename,
    symbol: "_assembly_sequence_dependencies",
  },
  {
    id: "assembly.sequence.media",
    filename,
    symbol: "_assembly_sequence_media",
  },
  {
    id: "assembly.sequence.service-states",
    filename,
    symbol: "_assembly_sequence_service_states",
  },
  {
    id: "assembly.sequence.service-states.validate",
    filename,
    symbol: "_assembly_sequence_service_states_validate",
  },
  {
    id: "assembly.sequence.phases",
    filename,
    symbol: "_assembly_sequence_phases",
  },
  {
    id: "assembly.sequence.order",
    filename,
    symbol: "_assembly_sequence_order",
  },
] as const;

const supportedFields = new Set([
  "schemaVersion",
  "parts",
  "dependencies",
  "removedParts",
  "disconnectedMedia",
  "serviceStates",
  "phases",
  "frame",
]);

type InputRecord = { readonly [key: string]: JsonValue };

interface AssemblySequencePlan {
  readonly data: InputRecord;
  readonly dependencies: boolean;
  readonly media: boolean;
  readonly serviceStates: boolean;
  readonly phases: boolean;
  readonly removedParts: boolean;
  readonly mediaHasRigid: boolean;
}

const isRecord = (value: JsonValue): value is InputRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const needsArrayHelper = (data: InputRecord, field: string): boolean => {
  if (!Object.hasOwn(data, field)) return false;
  const value = data[field];
  return !Array.isArray(value) || value.length > 0;
};

const readInput = (value: JsonValue): AssemblySequencePlan => {
  if (!isRecord(value)) throw new TypeError("Operation data must be an object");

  const missing = Object.hasOwn(value, "parts") ? [] : ["parts"];
  const unsupported = Object.keys(value)
    .filter((key) => !supportedFields.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing.map((key) => `'${key}'`).join(", ")}]; unsupported inputs: [${unsupported
        .map((key) => `'${key}'`)
        .join(", ")}]`
    );

  const schemaVersion = Object.hasOwn(value, "schemaVersion")
    ? value["schemaVersion"]
    : 1;
  if (schemaVersion !== 1)
    throw new Error("assembly.sequence requires schemaVersion 1");

  const rawParts = value["parts"];
  if (
    !Array.isArray(rawParts) ||
    rawParts.length === 0 ||
    rawParts.some((part) => typeof part !== "string")
  )
    throw new Error("parts must be a nonempty array of names");
  const parts = rawParts.map((part) => {
    if (typeof part !== "string")
      throw new Error("parts must be a nonempty array of names");
    return part;
  });
  if (new Set(parts).size !== parts.length)
    throw new Error("part names must be unique");

  const dependencies = needsArrayHelper(value, "dependencies");
  const media = needsArrayHelper(value, "disconnectedMedia");
  const serviceStates = needsArrayHelper(value, "serviceStates");
  const phases = needsArrayHelper(value, "phases");
  const removedParts = needsArrayHelper(value, "removedParts");
  const rawMedia = value["disconnectedMedia"];
  const mediaHasRigid =
    Array.isArray(rawMedia) &&
    rawMedia.some((item) => isRecord(item) && Object.hasOwn(item, "rigid"));

  const data: Record<string, JsonValue> = { parts };
  for (const [field, needed] of [
    ["dependencies", dependencies],
    ["disconnectedMedia", media],
    ["serviceStates", serviceStates],
    ["phases", phases],
    ["removedParts", removedParts],
  ] as const) {
    if (needed) {
      const fieldValue = value[field];
      if (fieldValue !== undefined) data[field] = fieldValue;
    }
  }

  return {
    data,
    dependencies,
    media,
    serviceStates,
    phases,
    removedParts,
    mediaHasRigid,
  };
};

const roots = ({ data }: CadMethodBuildInput): readonly string[] => {
  const plan = readInput(data);
  return [
    "_cad_document_design",
    ...(plan.dependencies ? ["_assembly_sequence_order"] : []),
    ...(plan.dependencies ? ["_assembly_sequence_dependencies"] : []),
    ...(plan.media ? ["_assembly_sequence_media"] : []),
    ...(plan.serviceStates
      ? [
          plan.removedParts
            ? "_assembly_sequence_service_states"
            : "_assembly_sequence_service_states_validate",
        ]
      : []),
    ...(plan.phases ? ["_assembly_sequence_phases"] : []),
  ];
};

const buildWrapper = ({ data }: CadMethodBuildInput): string => {
  const plan = readInput(data);
  const serializedData = JSON.stringify(plan.data);
  if (serializedData === undefined)
    throw new Error("assembly.sequence input must be JSON data");

  const mediaProjection = plan.media
    ? plan.mediaHasRigid
      ? `[
    {
        "name": media["name"],
        "connects": list(_cad_document_cast(list[object] | tuple[object, ...], media["connects"])),
        "rigid": bool(media.get("rigid", False)),
    }
    for media in media_items
]`
      : `[
    {
        "name": media["name"],
        "connects": list(_cad_document_cast(list[object] | tuple[object, ...], media["connects"])),
        "rigid": False,
    }
    for media in media_items
]`
    : "[]";
  const phaseAssignments = plan.phases ? "phase_assignments" : "{}";
  const unphased = plan.phases
    ? "[part for part in parts if part not in phase_assignments]"
    : "parts";
  const removals = plan.removedParts
    ? [
        'removed = data["removedParts"]',
        "if not isinstance(removed, list):",
        '    raise ValueError("removedParts must reference known parts")',
        'removed_parts = _cad_document_cast("list[str]", removed)',
        "if any(part not in parts for part in removed_parts):",
        '    raise ValueError("removedParts must reference known parts")',
        "removals: list[dict[str, object]] = []",
        "for part in removed_parts:",
        '    row: dict[str, object] = {"part": part}',
        `    row["removeBlockers"] = ${plan.dependencies ? "[dependent for prerequisite, dependent in edges if prerequisite == part]" : "[]"}`,
        `    row["disconnections"] = ${plan.media ? '[media["name"] for media in media_items if part in _cad_document_cast("list[object] | tuple[object, ...]", media["connects"])]' : "[]"}`,
        `    row["servicePrerequisites"] = ${plan.serviceStates ? "service_by_part.get(part, [])" : "[]"}`,
        "    removals.append(row)",
        "removals.sort(key=lambda row: (disassembly_order.index(_cad_document_cast(str, row['part'])) if _cad_document_cast(str, row['part']) in disassembly_order else 0))",
      ]
    : ["removals: list[dict[str, object]] = []"];
  const lines = [
    "import json",
    "if TYPE_CHECKING:",
    "    import adsk.core",
    'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
    `data = _cad_document_cast("dict[str, object]", json.loads(${JSON.stringify(serializedData)}))`,
    `parts = _cad_document_cast("list[str]", data["parts"])`,
    plan.dependencies
      ? "edges = _assembly_sequence_dependencies(data.get('dependencies'), parts)"
      : undefined,
    plan.media
      ? "media_items = _assembly_sequence_media(data.get('disconnectedMedia'), parts)"
      : undefined,
    plan.serviceStates
      ? plan.removedParts
        ? "service_by_part = _assembly_sequence_service_states(data.get('serviceStates'), parts)"
        : "_assembly_sequence_service_states_validate(data.get('serviceStates'), parts)"
      : undefined,
    plan.phases
      ? "phase_assignments = _assembly_sequence_phases(data.get('phases'), parts)"
      : undefined,
    ...(plan.dependencies
      ? [
          "[order, cycles, blockers, disassembly_order] = _assembly_sequence_order(parts, edges)",
        ]
      : [
          "order = parts",
          "cycles: list[str] = []",
          "blockers: dict[str, list[str]] = {part: [] for part in parts}",
          "disassembly_order = list(reversed(order))",
        ]),
    ...removals,
    "result: dict[str, object] = {",
    '    "order": order,',
    '    "disassemblyOrder": disassembly_order,',
    '    "blockers": blockers,',
    '    "removals": removals,',
    '    "cycles": cycles,',
    '    "mediaRigidized": False,',
    `    "mediaDisconnections": ${mediaProjection},`,
    `    "phaseAssignments": ${phaseAssignments},`,
    `    "unphased": ${unphased},`,
    "}",
    'status = "fail" if cycles else "pass"',
    'document_name = _cad_document_cast("object | None", getattr(doc, "name", None))',
    "try:",
    "    _cad_document_design(doc)",
    '    frame_component: dict[str, object] | None = {"kind": "component", "name": "root"}',
    "except Exception:",
    "    frame_component = None",
    "envelope: dict[str, object] = {",
    '    "schemaVersion": 1,',
    '    "operation": "assembly.sequence",',
    '    "documentIdentity": {"name": document_name} if document_name is not None else None,',
    '    "units": {"length": "cm", "angle": "rad"},',
    '    "frame": {"space": "component", "component": frame_component},',
    '    "associativity": "snapshot",',
    '    "warnings": [],',
    '    "method": "GM27 local assembly-sequence/service/tool/fixture geometry recipe",',
    '    "limitations": [',
    '        "An exploded endpoint is not a feasible insertion path; swept access is sampled along the withdrawal and reported as bounds, never a continuous proof.",',
    '        "Flexible media (wires/hoses) are never rigidized into assembly joints; they are recorded as disconnection prerequisites only.",',
    '        "A cylindrical tool envelope is a simplification, not a full fingers/grip model.",',
    "    ],",
    '    "provenance": {"requirement": "GM27", "source": "docs/ASSEMBLY_SEQUENCE.md"},',
    '    "affected": [],',
    "}",
    "envelope.update(result)",
    'envelope["status"] = status',
    'envelope["success"] = status == "pass"',
    "print(json.dumps(envelope, allow_nan=False))",
    "",
  ];
  return lines.filter((line): line is string => line !== undefined).join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "assembly.sequence",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots,
  conditions: {},
  definitions: [...cadDocumentPinDefinitions, ...assemblySequenceDefinitions],
  sources: [...cadDocumentPinSources, ...assemblySequenceSources],
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(
      ({ symbol }) => symbol === "Callable" || symbol === "_CadProducts"
    ),
  ],
  buildWrapper,
};
