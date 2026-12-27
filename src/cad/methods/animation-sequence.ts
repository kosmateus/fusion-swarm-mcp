import type { JsonValue } from "../../contracts";
import { createCadRuntime } from "../compiler";
import { cadAliasObservationGuardLines } from "../alias-observation-preparer";
import {
  cadObservedBasicReferenceSourcePlan,
  type CadBasicReferenceSourcePlan,
} from "../basic-reference-plan";
import {
  cadObservedChildRequestId,
  type CadObservedPlanner,
  type CadObservedRoot,
} from "../observed-advance";
import type { CadObservedBuildFence } from "../observed-build";
import { reduceCadObservedAliasBatchPrefix } from "../observed-alias-prefix";
import {
  cadObservedReferenceQueryComposition,
  type CadReferenceQueryComposition,
} from "./shared/reference-query-composer";
import {
  cadEntityContextMethodProjection,
  type CadEntityContextProjection,
} from "./shared/entity-context";
import { planPayloadDependencies } from "../source-registry";
import type { CadAliasSnapshot } from "../routing/alias-observations";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinSources,
} from "./shared/document";
import {
  cadEntityAliasDefinitions,
  cadEntityAliasSources,
  cadEntityRootBodyContextPlan,
} from "./shared/entity-context";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";

const filename = "src/cad/methods/animation-sequence.py";
const sourceId = (symbol: string) => `animation.sequence.${symbol}`;
const animationSequenceTypingSources: readonly CadSourceReference[] = [
  {
    id: sourceId("type.adsk-core"),
    filename,
    symbol: "adsk",
    importName: "adsk.core",
    guard: "_ANIMATION_SEQUENCE_TYPE_CHECKING",
    typeOnly: true,
  },
  {
    id: sourceId("type.adsk-fusion"),
    filename,
    symbol: "adsk",
    importName: "adsk.fusion",
    guard: "_ANIMATION_SEQUENCE_TYPE_CHECKING",
    typeOnly: true,
  },
];

type JsonObject = { readonly [key: string]: JsonValue };
type TrackKind = "camera" | "visibility" | "section" | "joint" | "occurrence";
type ParsedTrack = {
  readonly kind: TrackKind;
  readonly track: JsonObject;
  readonly phase: number;
  readonly jointAxes?: readonly ("rotation" | "slide")[];
};
type ParsedSequence = {
  readonly duration: number;
  readonly fps: number;
  readonly easing: string;
  readonly phaseNames: readonly string[];
  readonly tracks: readonly ParsedTrack[];
};

const easings = [
  "linear",
  "smoothstep",
  "easeIn",
  "easeOut",
  "easeInOut",
] as const;
const trackKinds = [
  "camera",
  "visibility",
  "section",
  "joint",
  "occurrence",
] as const;

const isJsonObject = (value: JsonValue): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const objectValue = (value: JsonValue, label: string): JsonObject => {
  if (!isJsonObject(value)) throw new Error(`${label} must be an object`);
  return value;
};

const requireKeys = (
  value: JsonObject,
  required: readonly string[],
  allowed: readonly string[],
  label: string
): void => {
  if (
    required.some((key) => !Object.hasOwn(value, key)) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    throw new Error(`${label} has missing or unknown fields`);
};

const durationSeconds = (value: JsonValue): number => {
  let seconds: number;
  if (typeof value === "string") {
    const parts = value.trim().split(/\s+/);
    if (
      parts.length !== 2 ||
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(parts[0]!)
    )
      throw new Error(
        'duration must be a finite positive number of seconds or "<n> s"/"<n> ms"'
      );
    const number = Number(parts[0]);
    if (!Number.isFinite(number))
      throw new Error("duration must be a finite number");
    if (parts[1] === "s") seconds = number;
    else if (parts[1] === "ms") seconds = number / 1000;
    else throw new Error("duration unit must be s or ms");
  } else if (typeof value === "number" && Number.isFinite(value)) {
    seconds = value;
  } else {
    throw new Error("duration must be a finite number");
  }
  if (seconds <= 0) throw new Error("duration must be positive");
  return seconds;
};

const unitExpression = (value: JsonValue, label: string): void => {
  if (typeof value !== "string" || !value.trim())
    throw new Error(`${label} must be a nonempty dimensional expression`);
};

const direction = (value: JsonValue, label: string): void => {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    value.some(
      (component) =>
        typeof component !== "number" || !Number.isFinite(component)
    ) ||
    Math.hypot(...value) === 0
  )
    throw new Error(
      `${label} must be three finite unitless numbers and nonzero`
    );
};

const point = (value: JsonValue, label: string): void => {
  if (!Array.isArray(value) || value.length !== 3)
    throw new Error(`${label} requires three length expressions`);
  value.forEach((coordinate, index) =>
    unitExpression(coordinate, `${label}[${index}]`)
  );
};

const occurrenceReference = (value: JsonValue): void => {
  if ((typeof value === "string" && value.trim()) || isJsonObject(value))
    return;
  throw new Error(
    "animation.sequence occurrence refs require a name or reference object"
  );
};

const isExactOccurrenceTokenReference = (value: JsonValue): boolean => {
  if (!isJsonObject(value)) return false;
  const allowed = ["token", "kind", "path"];
  return (
    Object.keys(value).every((key) => allowed.includes(key)) &&
    typeof value["token"] === "string" &&
    Boolean(value["token"].trim()) &&
    (value["kind"] === undefined || value["kind"] === "occurrence") &&
    (value["path"] === undefined ||
      (typeof value["path"] === "string" && Boolean(value["path"].trim())))
  );
};

const parseSequence = (data: JsonValue): ParsedSequence => {
  const input = objectValue(data, "animation.sequence data");
  requireKeys(
    input,
    ["schemaVersion", "tracks", "duration", "fps"],
    ["schemaVersion", "tracks", "phases", "duration", "fps", "easing", "frame"],
    "animation.sequence data"
  );
  if (input["schemaVersion"] !== 1)
    throw new Error("GM36 animation operations require schemaVersion:1");
  const tracksValue = input["tracks"];
  if (!Array.isArray(tracksValue) || tracksValue.length === 0)
    throw new Error("tracks must be a nonempty array");
  const duration = durationSeconds(input["duration"]!);
  const fpsValue = input["fps"];
  if (
    typeof fpsValue !== "number" ||
    !Number.isInteger(fpsValue) ||
    fpsValue < 1
  )
    throw new Error("fps must be a positive integer");

  const easingValue = Object.hasOwn(input, "easing")
    ? input["easing"]!
    : "linear";
  if (
    typeof easingValue !== "string" ||
    !easings.includes(easingValue as (typeof easings)[number])
  )
    throw new Error(`easing must be one of: ${easings.join(", ")}`);
  const phaseValue = Object.hasOwn(input, "phases") ? input["phases"]! : [];
  if (!Array.isArray(phaseValue))
    throw new Error("phases must be an array of names");
  const phaseValues: readonly JsonValue[] =
    phaseValue.length === 0 ? ["sequence"] : phaseValue;
  if (phaseValues.some((phase) => typeof phase !== "string" || !phase.trim()))
    throw new Error("phases entries must be nonempty names");
  const phaseNames = phaseValues as readonly string[];
  if (new Set(phaseNames).size !== phaseNames.length)
    throw new Error("phase names must be unique");

  const tracks = tracksValue.map((value, index): ParsedTrack => {
    const track = objectValue(value, `tracks[${index}]`);
    const kindValue = track["type"];
    if (
      typeof kindValue !== "string" ||
      !trackKinds.includes(kindValue as TrackKind)
    )
      throw new Error(`track type must be one of: ${trackKinds.join(", ")}`);
    const kind = kindValue as TrackKind;
    const phaseName = Object.hasOwn(track, "phase")
      ? track["phase"]!
      : phaseNames.at(-1)!;
    if (typeof phaseName !== "string" || !phaseNames.includes(phaseName))
      throw new Error(
        `track phase references an unknown phase: ${String(phaseName)}`
      );
    const phase = phaseNames.indexOf(phaseName);

    if (kind === "camera") {
      for (const endpoint of ["from", "to"] as const) {
        const state = objectValue(track[endpoint]!, `camera ${endpoint}`);
        for (const key of ["eye", "target", "up"] as const) {
          if (!Object.hasOwn(state, key))
            throw new Error(`camera ${endpoint} requires ${key}`);
        }
        point(state["eye"]!, `camera ${endpoint}.eye`);
        point(state["target"]!, `camera ${endpoint}.target`);
        direction(state["up"]!, `camera ${endpoint}.up`);
      }
    } else if (kind === "joint") {
      if (!Object.hasOwn(track, "ref"))
        throw new Error("joint tracks require a ref");
      const jointAxes: ("rotation" | "slide")[] = [];
      for (const axis of ["rotation", "slide"] as const) {
        if (!Object.hasOwn(track, axis)) continue;
        const range = objectValue(track[axis]!, `joint ${axis}`);
        requireKeys(range, ["from", "to"], ["from", "to"], `joint ${axis}`);
        unitExpression(range["from"]!, `joint ${axis}.from`);
        unitExpression(range["to"]!, `joint ${axis}.to`);
        jointAxes.push(axis);
      }
      if (jointAxes.length === 0)
        throw new Error("joint tracks require rotation and/or slide ranges");
      return { kind, track, phase, jointAxes };
    } else if (kind === "occurrence") {
      for (const key of ["ref", "axis", "distance"] as const) {
        if (!Object.hasOwn(track, key))
          throw new Error(`occurrence tracks require ref, axis and distance`);
      }
      occurrenceReference(track["ref"]!);
      direction(track["axis"]!, "occurrence axis");
      unitExpression(track["distance"]!, "occurrence distance");
    } else if (kind === "visibility") {
      if (!Object.hasOwn(track, "ref") || typeof track["visible"] !== "boolean")
        throw new Error("visibility tracks require ref and a boolean visible");
    } else {
      if (
        typeof track["name"] !== "string" ||
        typeof track["isLightBulbOn"] !== "boolean"
      )
        throw new Error(
          "section tracks require name and a boolean isLightBulbOn"
        );
    }
    return { kind, track, phase };
  });

  return {
    duration,
    fps: fpsValue,
    easing: easingValue,
    phaseNames,
    tracks,
  };
};

const pythonLiteral = (value: JsonValue): string => {
  if (value === null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new Error("animation.sequence data must contain finite numbers");
    return JSON.stringify(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(pythonLiteral).join(", ")}]`;
  return `{${Object.entries(value)
    .map(([key, item]) => `${JSON.stringify(key)}: ${pythonLiteral(item)}`)
    .join(", ")}}`;
};

const functions: Readonly<Record<string, string>> = {
  _animation_sequence: sourceId("_animation_sequence"),
  _animation_sequence_design: sourceId("_animation_sequence_design"),
  _ANIMATION_SEQUENCE_LIMITATIONS: sourceId("_ANIMATION_SEQUENCE_LIMITATIONS"),
  _animation_sequence_dimension: sourceId("_animation_sequence_dimension"),
  _animation_sequence_point: sourceId("_animation_sequence_point"),
  _animation_sequence_direction: sourceId("_animation_sequence_direction"),
  _animation_sequence_lerp: sourceId("_animation_sequence_lerp"),
  _animation_sequence_ease_linear: sourceId("_animation_sequence_ease_linear"),
  _animation_sequence_ease_smoothstep: sourceId(
    "_animation_sequence_ease_smoothstep"
  ),
  _animation_sequence_ease_in: sourceId("_animation_sequence_ease_in"),
  _animation_sequence_ease_out: sourceId("_animation_sequence_ease_out"),
  _animation_sequence_ease_in_out: sourceId("_animation_sequence_ease_in_out"),
  _animation_sequence_camera: sourceId("_animation_sequence_camera"),
  _animation_sequence_joint_rotation: sourceId(
    "_animation_sequence_joint_rotation"
  ),
  _animation_sequence_joint_slide: sourceId("_animation_sequence_joint_slide"),
  _animation_sequence_ref_key: sourceId("_animation_sequence_ref_key"),
  _animation_sequence_joint: sourceId("_animation_sequence_joint"),
  _animation_sequence_occurrence: sourceId("_animation_sequence_occurrence"),
  _animation_sequence_occurrence_apply: sourceId(
    "_animation_sequence_occurrence_apply"
  ),
  _animation_sequence_occurrence_resolved: sourceId(
    "_animation_sequence_occurrence_resolved"
  ),
  _animation_sequence_occurrence_reference: sourceId(
    "_animation_sequence_occurrence_reference"
  ),
  _animation_sequence_visibility: sourceId("_animation_sequence_visibility"),
  _animation_sequence_section: sourceId("_animation_sequence_section"),
  math: sourceId("math"),
  re: sourceId("re"),
  _animation_sequence_cast: sourceId("_animation_sequence_cast"),
};

const sourceFor = (symbol: string): string => {
  const id = functions[symbol];
  if (!id) throw new Error(`Unknown animation.sequence source: ${symbol}`);
  return id;
};

const definitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_animation_sequence_design",
    sourceId: sourceFor("_animation_sequence_design"),
    dependencies: [],
  },
  {
    symbol: "_animation_sequence",
    sourceId: sourceFor("_animation_sequence"),
    dependencies: [
      { symbol: "math" },
      { symbol: "_ANIMATION_SEQUENCE_LIMITATIONS" },
    ],
  },
  {
    symbol: "_ANIMATION_SEQUENCE_LIMITATIONS",
    sourceId: sourceFor("_ANIMATION_SEQUENCE_LIMITATIONS"),
    dependencies: [],
  },
  {
    symbol: "math",
    sourceId: sourceFor("math"),
    dependencies: [],
  },
  {
    symbol: "re",
    sourceId: sourceFor("re"),
    dependencies: [],
  },
  {
    symbol: "_animation_sequence_cast",
    sourceId: sourceFor("_animation_sequence_cast"),
    dependencies: [],
  },
  {
    symbol: "_animation_sequence_dimension",
    sourceId: sourceFor("_animation_sequence_dimension"),
    dependencies: [{ symbol: "math" }, { symbol: "re" }],
  },
  {
    symbol: "_animation_sequence_point",
    sourceId: sourceFor("_animation_sequence_point"),
    dependencies: [{ symbol: "_animation_sequence_dimension" }],
  },
  {
    symbol: "_animation_sequence_direction",
    sourceId: sourceFor("_animation_sequence_direction"),
    dependencies: [{ symbol: "math" }],
  },
  {
    symbol: "_animation_sequence_lerp",
    sourceId: sourceFor("_animation_sequence_lerp"),
    dependencies: [],
  },
  ...[
    ["linear", "_animation_sequence_ease_linear"],
    ["smoothstep", "_animation_sequence_ease_smoothstep"],
    ["in", "_animation_sequence_ease_in"],
    ["out", "_animation_sequence_ease_out"],
    ["in-out", "_animation_sequence_ease_in_out"],
  ].map(([, symbol]) => {
    if (typeof symbol !== "string")
      throw new Error("Missing animation.sequence easing symbol");
    return {
      symbol,
      sourceId: sourceFor(symbol),
      dependencies: [],
    };
  }),
  {
    symbol: "_animation_sequence_camera",
    sourceId: sourceFor("_animation_sequence_camera"),
    dependencies: [
      { symbol: "_animation_sequence_cast" },
      { symbol: "_animation_sequence_point" },
      { symbol: "_animation_sequence_direction" },
      { symbol: "_animation_sequence_lerp" },
    ],
  },
  {
    symbol: "_animation_sequence_joint_rotation",
    sourceId: sourceFor("_animation_sequence_joint_rotation"),
    dependencies: [
      { symbol: "_animation_sequence_cast" },
      { symbol: "_animation_sequence_dimension" },
    ],
  },
  {
    symbol: "_animation_sequence_joint_slide",
    sourceId: sourceFor("_animation_sequence_joint_slide"),
    dependencies: [
      { symbol: "_animation_sequence_cast" },
      { symbol: "_animation_sequence_dimension" },
    ],
  },
  {
    symbol: "_animation_sequence_ref_key",
    sourceId: sourceFor("_animation_sequence_ref_key"),
    dependencies: [],
  },
  {
    symbol: "_animation_sequence_joint",
    sourceId: sourceFor("_animation_sequence_joint"),
    dependencies: [
      { symbol: "_animation_sequence_ref_key" },
      { symbol: "_animation_sequence_cast" },
    ],
  },
  {
    symbol: "_animation_sequence_occurrence",
    sourceId: sourceFor("_animation_sequence_occurrence"),
    dependencies: [
      { symbol: "_animation_sequence_cast" },
      { symbol: "_animation_sequence_direction" },
      { symbol: "_animation_sequence_dimension" },
      { symbol: "_animation_sequence_occurrence_reference" },
      { symbol: "_animation_sequence_ref_key" },
      { symbol: "_animation_sequence_occurrence_apply" },
    ],
  },
  {
    symbol: "_animation_sequence_occurrence_apply",
    sourceId: sourceFor("_animation_sequence_occurrence_apply"),
    dependencies: [
      { symbol: "_animation_sequence_cast" },
      { symbol: "_animation_sequence_direction" },
      { symbol: "_animation_sequence_dimension" },
      { symbol: "_animation_sequence_occurrence_reference" },
      { symbol: "_animation_sequence_ref_key" },
    ],
  },
  {
    symbol: "_animation_sequence_occurrence_resolved",
    sourceId: sourceFor("_animation_sequence_occurrence_resolved"),
    dependencies: [
      { symbol: "_animation_sequence_cast" },
      { symbol: "_animation_sequence_direction" },
      { symbol: "_animation_sequence_dimension" },
      { symbol: "_animation_sequence_occurrence_reference" },
      { symbol: "_animation_sequence_ref_key" },
      { symbol: "_animation_sequence_occurrence_apply" },
    ],
  },
  {
    symbol: "_animation_sequence_occurrence_reference",
    sourceId: sourceFor("_animation_sequence_occurrence_reference"),
    dependencies: [],
  },
  {
    symbol: "_animation_sequence_visibility",
    sourceId: sourceFor("_animation_sequence_visibility"),
    dependencies: [
      { symbol: "_animation_sequence_cast" },
      { symbol: "_animation_sequence_ref_key" },
    ],
  },
  {
    symbol: "_animation_sequence_section",
    sourceId: sourceFor("_animation_sequence_section"),
    dependencies: [{ symbol: "_animation_sequence_cast" }],
  },
];

const sources: readonly CadSourceReference[] = [
  ...Object.entries(functions).map(([symbol, id]) => ({
    id,
    filename,
    symbol,
    ...(symbol === "math" || symbol === "re"
      ? { importName: symbol }
      : symbol === "_animation_sequence_cast"
        ? { importName: "typing.cast" }
        : {}),
  })),
];

const easingFunction = (name: string): string => {
  switch (name) {
    case "linear":
      return "_animation_sequence_ease_linear";
    case "smoothstep":
      return "_animation_sequence_ease_smoothstep";
    case "easeIn":
      return "_animation_sequence_ease_in";
    case "easeOut":
      return "_animation_sequence_ease_out";
    case "easeInOut":
      return "_animation_sequence_ease_in_out";
    default:
      throw new Error(`Unsupported animation sequence easing: ${name}`);
  }
};

interface OccurrenceReferenceResolution {
  readonly basicPlan?: CadBasicReferenceSourcePlan;
  readonly queryComposition?: CadReferenceQueryComposition;
  readonly contextProjection: CadEntityContextProjection;
}

const buildWrapper = (
  { data }: CadMethodBuildInput,
  referenceResolution?: OccurrenceReferenceResolution
): string => {
  const parsed = parseSequence(data);
  const occurrenceReferences = parsed.tracks
    .filter(({ kind }) => kind === "occurrence")
    .map(({ track }) => track["ref"]!);
  if (
    referenceResolution === undefined &&
    occurrenceReferences.some(
      (reference) => !isExactOccurrenceTokenReference(reference)
    )
  )
    throw new Error(
      "Non-token animation.sequence occurrence refs require host-owned observed planning."
    );
  const needsDesign = parsed.tracks.some(({ kind }) =>
    ["camera", "joint", "occurrence"].includes(kind)
  );
  const trackSpecs = parsed.tracks.map((parsedTrack) => {
    const { kind, track, phase } = parsedTrack;
    const sourceFunction =
      kind === "camera"
        ? "_animation_sequence_camera"
        : kind === "joint"
          ? "_animation_sequence_joint"
          : kind === "occurrence"
            ? referenceResolution === undefined
              ? "_animation_sequence_occurrence"
              : "_animation_sequence_occurrence_resolved"
            : kind === "visibility"
              ? "_animation_sequence_visibility"
              : "_animation_sequence_section";
    const args: string[] = [];
    if (kind === "joint") {
      args.push(
        `[${parsedTrack
          .jointAxes!.map(
            (axis) =>
              `(${JSON.stringify(axis)}, _animation_sequence_joint_${axis})`
          )
          .join(", ")}]`,
        easingFunction(parsed.easing)
      );
    } else if (kind === "camera" || kind === "occurrence") {
      args.push(easingFunction(parsed.easing));
      if (kind === "occurrence" && referenceResolution !== undefined)
        args.push("ctx.resolve");
    } else {
      args.push(String(parsed.fps));
    }
    return `(${sourceFunction}, ${pythonLiteral(track)}, ${phase}, (${args.join(", ")}${args.length === 1 ? "," : ""}))`;
  });

  const hasBasicResolver = referenceResolution?.basicPlan !== undefined;
  const hasQueryResolver = referenceResolution?.queryComposition !== undefined;
  const referenceClosure =
    referenceResolution === undefined
      ? new Set<string>()
      : new Set(
          planPayloadDependencies(
            uniqueDefinitions(
              referenceResolution.basicPlan?.definitions ?? [],
              referenceResolution.queryComposition?.definitions ?? [],
              referenceResolution.contextProjection.definitions
            ),
            [
              ...(referenceResolution.basicPlan?.roots ?? []),
              ...(referenceResolution.queryComposition?.roots ?? []),
              ...referenceResolution.contextProjection.roots,
            ],
            referenceResolution.basicPlan?.conditions ?? {}
          )
        );
  const hasJsonImport = hasQueryResolver || referenceClosure.has("json");
  const referencePrelude =
    referenceResolution === undefined
      ? []
      : [
          referenceResolution.basicPlan?.resolverSource ?? "",
          referenceResolution.queryComposition?.resolverSource ?? "",
          ...(hasBasicResolver && hasQueryResolver
            ? [
                [
                  "def _animation_sequence_reference_resolver(ctx: 'CadContext', reference: object, kind: 'str | None') -> 'CadEntity':",
                  "    reference_value = _animation_sequence_cast('JsonValue', reference)",
                  "    if isinstance(reference_value, dict) and 'query' in reference_value:",
                  "        return _reference_query_resolve_composed(ctx, reference_value, kind)",
                  "    return _cad_basic_reference_resolver(ctx, reference_value, kind)",
                  "",
                ].join("\n"),
              ]
            : []),
          ...(hasQueryResolver
            ? [
                [
                  "def _animation_sequence_reference_serializer(ctx: 'CadContext', entity: 'adsk.core.Base') -> 'JsonRecord':",
                  "    return {'token': _animation_sequence_cast('str | None', getattr(entity, 'entityToken', None))}",
                  "",
                ].join("\n"),
              ]
            : []),
        ];
  const contextClass =
    referenceResolution?.contextProjection.roots[0] ?? "CadContext";
  const resolverArgument =
    hasBasicResolver && hasQueryResolver
      ? "_animation_sequence_reference_resolver"
      : hasBasicResolver
        ? "_cad_basic_reference_resolver"
        : "_animation_sequence_cast('Callable[[CadContext, object, str | None], CadEntity]', _reference_query_resolve_composed)";
  const serializerArgument = !hasQueryResolver
    ? "_animation_sequence_cast('Callable[[CadContext, adsk.core.Base], JsonRecord]', None)"
    : "_animation_sequence_reference_serializer";
  const contextArguments =
    referenceResolution === undefined
      ? []
      : [
          resolverArgument,
          serializerArgument,
          ...(referenceResolution.basicPlan?.aliasSnapshotExpression ===
            undefined && !referenceResolution.basicPlan?.trackProfileSelections
            ? []
            : [
                referenceResolution.basicPlan?.aliasSnapshotExpression ??
                  "None",
              ]),
          ...(referenceResolution.basicPlan?.trackProfileSelections
            ? ["True"]
            : []),
        ];
  return [
    ...(hasJsonImport ? [] : ["import json"]),
    ...referencePrelude,
    'doc = _animation_sequence_cast("adsk.core.Document", globals()["__swarm_document__"])',
    ...(needsDesign
      ? ["design = _animation_sequence_design(doc)"]
      : ["design = None"]),
    ...(referenceResolution === undefined
      ? []
      : [
          `ctx = ${contextClass}(doc, design, ${contextArguments.join(", ")})`,
          "ctx.assert_identity()",
        ]),
    `result = _animation_sequence(doc, design, ${parsed.duration}, ${parsed.fps}, ${pythonLiteral(parsed.phaseNames as unknown as JsonValue)}, ${JSON.stringify(parsed.easing)}, [${trackSpecs.join(", ")}])`,
    ...(referenceResolution === undefined ? [] : ["ctx.assert_identity()"]),
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const animationRoots = (
  input: CadMethodBuildInput,
  resolveOccurrences = false
): readonly string[] => {
  const parsed = parseSequence(input.data);
  return [
    "_animation_sequence",
    ...(parsed.tracks.some(({ kind }) =>
      ["camera", "joint", "occurrence"].includes(kind)
    )
      ? ["_animation_sequence_design"]
      : []),
    ...new Set(
      parsed.tracks.flatMap(({ kind, jointAxes }) => {
        const symbols = [
          kind === "camera"
            ? "_animation_sequence_camera"
            : kind === "joint"
              ? "_animation_sequence_joint"
              : kind === "occurrence"
                ? resolveOccurrences
                  ? "_animation_sequence_occurrence_resolved"
                  : "_animation_sequence_occurrence"
                : kind === "visibility"
                  ? "_animation_sequence_visibility"
                  : "_animation_sequence_section",
        ];
        if (kind === "camera") symbols.push(easingFunction(parsed.easing));
        if (kind === "joint") {
          symbols.push(easingFunction(parsed.easing));
          for (const axis of jointAxes ?? [])
            symbols.push(`_animation_sequence_joint_${axis}`);
        }
        if (kind === "occurrence") symbols.push(easingFunction(parsed.easing));
        return symbols;
      })
    ),
  ];
};

const uniqueDefinitions = (
  ...groups: readonly (readonly CadSourceDefinition[])[]
): readonly CadSourceDefinition[] => {
  const selected = new Map<string, CadSourceDefinition>();
  for (const definition of groups.flat())
    selected.set(definition.symbol, definition);
  return [...selected.values()];
};

const uniqueSources = (
  ...groups: readonly (readonly CadSourceReference[])[]
): readonly CadSourceReference[] => {
  const selected = new Map<string, CadSourceReference>();
  for (const source of groups.flat()) selected.set(source.id, source);
  return [...selected.values()];
};

const aliasObservationMethod = (
  names: readonly string[],
  previous: CadAliasSnapshot
): CadMethodModule => {
  const previousValues = Object.values(previous);
  const aliasRoots = [
    "_cad_alias_snapshot",
    ...(previousValues.some((value) => value !== null)
      ? ["_cad_alias_assert_current"]
      : []),
    ...(previousValues.includes(null) ? ["_cad_alias_assert_absent"] : []),
  ];
  const identityDefinitions = cadEntityRootBodyContextPlan.definitions.filter(
    ({ symbol }) => symbol === "_CadDocumentContext"
  );
  const identitySources = cadEntityRootBodyContextPlan.sources.filter(
    ({ symbol }) => symbol === "_CadDocumentContext"
  );
  const wrapper = [
    "import json",
    'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
    'product = _cad_document_cast("adsk.core.Product | None", doc.products.itemByProductType("DesignProductType"))',
    "if product is None:",
    "    raise ValueError('Document has no Fusion Design product: ' + doc.name)",
    'design = _cad_document_cast("adsk.fusion.Design", product)',
    "ctx = _CadDocumentContext(doc, design)",
    "ctx.assert_identity()",
    ...cadAliasObservationGuardLines(previous),
    `aliases = {${names
      .map(
        (name) =>
          `${JSON.stringify(name)}: _cad_alias_snapshot(ctx.root, ${JSON.stringify(name)})`
      )
      .join(", ")}}`,
    "ctx.assert_identity()",
    "print(json.dumps({'version': 1, 'document': {'name': doc.name, 'creationId': doc.creationId}, 'aliases': aliases}, allow_nan=False))",
    "",
  ].join("\n");
  return {
    operation: "cad.alias.observe",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: ["_cad_document_cast", "_CadDocumentContext", ...aliasRoots],
    conditions: {},
    definitions: uniqueDefinitions(
      cadDocumentPinDefinitions,
      cadEntityAliasDefinitions,
      identityDefinitions
    ),
    sources: uniqueSources(
      cadDocumentPinSources,
      cadEntityAliasSources,
      identitySources
    ),
    typeCheckSources: uniqueSources(cadEntityRootBodyContextPlan.typingSources),
    buildWrapper: () => wrapper,
  };
};

const createOccurrenceReferenceResolution = (
  references: readonly JsonValue[],
  snapshot: CadAliasSnapshot,
  queries: readonly JsonValue[]
): OccurrenceReferenceResolution => {
  const referenceSlots = references.map((reference) => ({
    reference,
    expectedKind: "occurrence",
  }));
  const queryComposition =
    queries.length === 0
      ? undefined
      : cadObservedReferenceQueryComposition(referenceSlots, snapshot, {
          occurrence: "none",
        });
  const queryClosure =
    queryComposition === undefined
      ? new Set<string>()
      : new Set(
          planPayloadDependencies(
            [...queryComposition.definitions],
            queryComposition.roots,
            {}
          )
        );
  const contextMembers = new Set(["resolve"]);
  if (queryComposition !== undefined) contextMembers.add("ref");
  if (queryClosure.has("_cad_context_scope")) contextMembers.add("_scope");
  if (queryClosure.has("_cad_context_proxy")) contextMembers.add("proxy");
  if (queryClosure.has("_cad_context_entities")) contextMembers.add("entities");
  const queryContextMethods = [
    ...(queryClosure.has("_reference_query_context_length") ? ["length"] : []),
    ...(queryClosure.has("_reference_query_context_angle") ? ["angle"] : []),
    ...(queryClosure.has("_reference_query_context_point") ? ["point"] : []),
  ];
  let contextProjection: CadEntityContextProjection | undefined;
  const projectContext = (
    requestedMembers: readonly string[],
    constructorBindings: Readonly<Record<string, null>> = {}
  ): CadEntityContextProjection => {
    const adjustedBindings = { ...constructorBindings };
    if (queryComposition !== undefined || contextMembers.has("_scope"))
      delete adjustedBindings["track_reference_scope"];
    const projection = cadEntityContextMethodProjection(
      [...new Set([...requestedMembers, ...contextMembers])],
      adjustedBindings,
      queryContextMethods
    );
    contextProjection = projection;
    return projection;
  };
  const candidatePlan =
    references.length === 0
      ? undefined
      : cadObservedBasicReferenceSourcePlan(
          references,
          snapshot,
          projectContext,
          "occurrence",
          false,
          { useRootCandidateSources: true }
        );
  const basicPlan =
    candidatePlan !== undefined && candidatePlan.branches.length > 0
      ? candidatePlan
      : undefined;
  contextProjection ??= projectContext(
    ["resolve", ...(queryComposition === undefined ? [] : ["ref"])],
    {}
  );
  return {
    ...(basicPlan === undefined ? {} : { basicPlan }),
    ...(queryComposition === undefined ? {} : { queryComposition }),
    contextProjection,
  };
};

const createAnimationSequenceObservedPlanner = (
  sourceRoot: string,
  build: CadObservedBuildFence,
  baseMethod: CadMethodModule
): CadObservedPlanner => {
  const compile = (
    root: CadObservedRoot,
    index: number,
    method: CadMethodModule
  ) => {
    const prepared = createCadRuntime({
      sourceRoot,
      methods: [method],
      detachTypeCheckSources: true,
    }).prepare({
      operation: method.operation,
      data: root.input.data,
      document: root.input.document,
      requestId: cadObservedChildRequestId(root, index),
      ...(root.input.timeoutMs === undefined
        ? {}
        : { timeoutMs: root.input.timeoutMs }),
    });
    return {
      request: prepared.request,
      sourceHash: prepared.sourceHash,
      ...(prepared.typeCheckPrelude === undefined
        ? {}
        : { typeCheckPrelude: prepared.typeCheckPrelude }),
    };
  };
  return {
    currentBuildId: () => build.currentBuildId(),
    withBuild: (expected, admit) => build.withBuild(expected, admit),
    next: (root, observations) => {
      if (root.input.operation !== baseMethod.operation)
        throw new Error(
          "Observed input is not the catalog animation.sequence operation."
        );
      if (!root.input.document.creationId?.trim())
        throw new Error(
          "animation.sequence observed planning requires a creationId-pinned document."
        );
      const parsed = parseSequence(root.input.data);
      const references = parsed.tracks
        .filter(({ kind }) => kind === "occurrence")
        .map(({ track }) => track["ref"]!);
      const slots = references.map((reference) => ({
        reference,
        expectedKind: "occurrence",
      }));
      const prefix = reduceCadObservedAliasBatchPrefix(
        slots,
        root.input.document,
        observations
      );
      if (prefix.kind === "observe")
        return {
          kind: "observe",
          prepared: compile(
            root,
            observations.length,
            aliasObservationMethod(prefix.names, prefix.snapshot)
          ),
        };
      if (prefix.consumed !== observations.length)
        throw new Error(
          "animation.sequence received an unexpected observed alias suffix."
        );
      if (
        references.every(isExactOccurrenceTokenReference) ||
        references.length === 0
      )
        return {
          kind: "execute",
          prepared: compile(root, prefix.consumed, baseMethod),
        };

      const resolution = createOccurrenceReferenceResolution(
        references,
        prefix.snapshot,
        prefix.queries
      );
      const baseTypeCheckSources =
        typeof baseMethod.typeCheckSources === "function"
          ? baseMethod.typeCheckSources({
              data: root.input.data,
              document: root.input.document,
            })
          : (baseMethod.typeCheckSources ?? []);
      const baseTypingSources =
        typeof baseMethod.typingSources === "function"
          ? baseMethod.typingSources({
              data: root.input.data,
              document: root.input.document,
            })
          : (baseMethod.typingSources ?? []);
      const method: CadMethodModule = {
        ...baseMethod,
        roots: (input) => [
          ...animationRoots(input, true),
          ...(resolution.basicPlan?.roots ?? []),
          ...(resolution.queryComposition?.roots ?? []),
          ...resolution.contextProjection.roots,
        ],
        definitions: uniqueDefinitions(
          baseMethod.definitions,
          resolution.queryComposition?.definitions ?? [],
          resolution.basicPlan?.definitions ?? [],
          resolution.contextProjection.definitions
        ),
        sources: uniqueSources(
          baseMethod.sources,
          resolution.queryComposition?.sources ?? [],
          resolution.basicPlan?.sources ?? [],
          resolution.contextProjection.sources
        ),
        typeCheckSources: uniqueSources(
          baseTypingSources,
          baseTypeCheckSources,
          animationSequenceTypingSources,
          resolution.queryComposition?.typingSources ?? [],
          resolution.basicPlan?.typeCheckSources ?? [],
          resolution.contextProjection.typeCheckSources
        ),
        typingSources: [],
        buildWrapper: (input) => buildWrapper(input, resolution),
      };
      const prepared = compile(root, prefix.consumed, method);
      if (prepared.typeCheckPrelude === undefined)
        throw new Error(
          "animation.sequence observed references require host-owned Python type admission."
        );
      return { kind: "execute", prepared };
    },
  };
};

export const cadMethod: CadMethodModule = {
  operation: "animation.sequence",
  createObservedPlanner: ({ sourceRoot, build }) =>
    createAnimationSequenceObservedPlanner(sourceRoot, build, cadMethod),
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: animationRoots,
  conditions: {},
  definitions,
  sources,
  typingSources: [
    ...animationSequenceTypingSources,
    {
      id: sourceId("type.callable"),
      filename,
      symbol: "Callable",
      importName: "collections.abc.Callable",
      typeOnly: true,
    },
  ],
  buildWrapper,
};
