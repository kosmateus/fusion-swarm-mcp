import type { JsonValue } from "../../contracts";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";

const filename = "src/cad/methods/animation-sequence.py";
const sourceId = (symbol: string) => `animation.sequence.${symbol}`;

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

const occurrenceTokenReference = (value: JsonValue): void => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error(
      "animation.sequence occurrence refs require an exact token reference"
    );
  const reference = value as JsonObject;
  const allowed = ["token", "kind", "path"];
  if (
    Object.keys(reference).some((key) => !allowed.includes(key)) ||
    typeof reference["token"] !== "string" ||
    !reference["token"].trim() ||
    (reference["kind"] !== undefined && reference["kind"] !== "occurrence") ||
    (reference["path"] !== undefined &&
      (typeof reference["path"] !== "string" || !reference["path"].trim()))
  )
    throw new Error(
      "animation.sequence occurrence refs require a token, with optional occurrence kind and exact path"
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
      occurrenceTokenReference(track["ref"]!);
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

const buildWrapper = ({ data }: CadMethodBuildInput): string => {
  const parsed = parseSequence(data);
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
            ? "_animation_sequence_occurrence"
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
    } else {
      args.push(String(parsed.fps));
    }
    return `(${sourceFunction}, ${pythonLiteral(track)}, ${phase}, (${args.join(", ")}${args.length === 1 ? "," : ""}))`;
  });

  return [
    "import json",
    'doc = globals()["__swarm_document__"]',
    ...(needsDesign
      ? ["design = _animation_sequence_design(doc)"]
      : ["design = None"]),
    `result = _animation_sequence(doc, design, ${parsed.duration}, ${parsed.fps}, ${pythonLiteral(parsed.phaseNames as unknown as JsonValue)}, ${JSON.stringify(parsed.easing)}, [${trackSpecs.join(", ")}])`,
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "animation.sequence",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: (input) => {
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
                  ? "_animation_sequence_occurrence"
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
          if (kind === "occurrence")
            symbols.push(easingFunction(parsed.easing));
          return symbols;
        })
      ),
    ];
  },
  conditions: {},
  definitions,
  sources,
  typingSources: [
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
