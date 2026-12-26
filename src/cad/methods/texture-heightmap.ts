import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
} from "./shared/document";
import {
  cadOutputFileDefinitions,
  cadOutputFilePlan,
  cadOutputFileSources,
} from "./shared/file-output";

const filename = "src/cad/methods/texture-heightmap.py";
const pathSourceId = "texture.heightmap.pathlib.Path";

const typeOnlySources = [
  {
    id: "texture.heightmap.type.callable",
    filename,
    symbol: "Callable",
    importName: "collections.abc.Callable",
  },
] as const;

const methodDefinitions = [
  {
    symbol: "Path",
    sourceId: pathSourceId,
    dependencies: [],
  },
  {
    symbol: "_texture_heightmap_math",
    sourceId: "texture.heightmap.math",
    dependencies: [],
  },
  {
    symbol: "_texture_heightmap_hashlib",
    sourceId: "texture.heightmap.hashlib",
    dependencies: [],
  },
  {
    symbol: "_texture_heightmap_struct",
    sourceId: "texture.heightmap.struct",
    dependencies: [],
  },
  {
    symbol: "_texture_heightmap_binascii",
    sourceId: "texture.heightmap.binascii",
    dependencies: [],
  },
  {
    symbol: "_texture_heightmap_zlib",
    sourceId: "texture.heightmap.zlib",
    dependencies: [],
  },
  {
    symbol: "_texture_heightmap_cast",
    sourceId: "texture.heightmap.cast",
    dependencies: [],
  },
  {
    symbol: "_HEIGHTMAP_PATTERNS",
    sourceId: "texture.heightmap.patterns",
    dependencies: [],
  },
  {
    symbol: "_texture_heightmap_fields",
    sourceId: "texture.heightmap.fields",
    dependencies: [{ symbol: "_texture_heightmap_cast" }],
  },
  {
    symbol: "_texture_heightmap_path",
    sourceId: "texture.heightmap.path",
    dependencies: [{ symbol: "Path" }],
  },
  {
    symbol: "texture_heightmap",
    sourceId: "texture.heightmap.handler",
    dependencies: [
      { symbol: "_HEIGHTMAP_PATTERNS" },
      { symbol: "_texture_heightmap_math" },
      { symbol: "_texture_heightmap_cast" },
    ],
  },
  {
    symbol: "_texture_heightmap_sample_strips",
    sourceId: "texture.heightmap.sample.strips",
    dependencies: [],
  },
  {
    symbol: "_texture_heightmap_sample_grooves",
    sourceId: "texture.heightmap.sample.grooves",
    dependencies: [{ symbol: "_texture_heightmap_math" }],
  },
  {
    symbol: "_texture_heightmap_sample_waves",
    sourceId: "texture.heightmap.sample.waves",
    dependencies: [{ symbol: "_texture_heightmap_math" }],
  },
  {
    symbol: "_texture_heightmap_hash01",
    sourceId: "texture.heightmap.hash01",
    dependencies: [],
  },
  {
    symbol: "_texture_heightmap_value_noise",
    sourceId: "texture.heightmap.value-noise",
    dependencies: [
      { symbol: "_texture_heightmap_math" },
      { symbol: "_texture_heightmap_hash01" },
    ],
  },
  {
    symbol: "_texture_heightmap_sample_noise",
    sourceId: "texture.heightmap.sample.noise",
    dependencies: [{ symbol: "_texture_heightmap_value_noise" }],
  },
  {
    symbol: "_texture_heightmap_rows_tiled",
    sourceId: "texture.heightmap.rows.tiled",
    dependencies: [],
  },
  {
    symbol: "_texture_heightmap_rows_untiled",
    sourceId: "texture.heightmap.rows.untiled",
    dependencies: [],
  },
  {
    symbol: "_texture_heightmap_rows_tiled_noise",
    sourceId: "texture.heightmap.rows.tiled-noise",
    dependencies: [{ symbol: "_texture_heightmap_sample_noise" }],
  },
  {
    symbol: "_texture_heightmap_rows_untiled_noise",
    sourceId: "texture.heightmap.rows.untiled-noise",
    dependencies: [{ symbol: "_texture_heightmap_sample_noise" }],
  },
  {
    symbol: "_texture_heightmap_png",
    sourceId: "texture.heightmap.png",
    dependencies: [
      { symbol: "_texture_heightmap_struct" },
      { symbol: "_texture_heightmap_binascii" },
      { symbol: "_texture_heightmap_zlib" },
    ],
  },
  {
    symbol: "_texture_heightmap_output",
    sourceId: "texture.heightmap.output",
    dependencies: [
      { symbol: "_texture_heightmap_png" },
      { symbol: "_texture_heightmap_hashlib" },
    ],
  },
] as const;

const methodSources = [
  {
    id: pathSourceId,
    filename,
    symbol: "Path",
    importName: "pathlib.Path",
  },
  {
    id: "texture.heightmap.math",
    filename,
    symbol: "_texture_heightmap_math",
    importName: "math",
  },
  {
    id: "texture.heightmap.hashlib",
    filename,
    symbol: "_texture_heightmap_hashlib",
    importName: "hashlib",
  },
  {
    id: "texture.heightmap.struct",
    filename,
    symbol: "_texture_heightmap_struct",
    importName: "struct",
  },
  {
    id: "texture.heightmap.binascii",
    filename,
    symbol: "_texture_heightmap_binascii",
    importName: "binascii",
  },
  {
    id: "texture.heightmap.zlib",
    filename,
    symbol: "_texture_heightmap_zlib",
    importName: "zlib",
  },
  {
    id: "texture.heightmap.cast",
    filename,
    symbol: "_texture_heightmap_cast",
    importName: "typing.cast",
  },
  {
    id: "texture.heightmap.patterns",
    filename,
    symbol: "_HEIGHTMAP_PATTERNS",
  },
  {
    id: "texture.heightmap.fields",
    filename,
    symbol: "_texture_heightmap_fields",
  },
  {
    id: "texture.heightmap.path",
    filename,
    symbol: "_texture_heightmap_path",
  },
  {
    id: "texture.heightmap.handler",
    filename,
    symbol: "texture_heightmap",
  },
  {
    id: "texture.heightmap.sample.strips",
    filename,
    symbol: "_texture_heightmap_sample_strips",
  },
  {
    id: "texture.heightmap.sample.grooves",
    filename,
    symbol: "_texture_heightmap_sample_grooves",
  },
  {
    id: "texture.heightmap.sample.waves",
    filename,
    symbol: "_texture_heightmap_sample_waves",
  },
  {
    id: "texture.heightmap.hash01",
    filename,
    symbol: "_texture_heightmap_hash01",
  },
  {
    id: "texture.heightmap.value-noise",
    filename,
    symbol: "_texture_heightmap_value_noise",
  },
  {
    id: "texture.heightmap.sample.noise",
    filename,
    symbol: "_texture_heightmap_sample_noise",
  },
  {
    id: "texture.heightmap.rows.tiled",
    filename,
    symbol: "_texture_heightmap_rows_tiled",
  },
  {
    id: "texture.heightmap.rows.untiled",
    filename,
    symbol: "_texture_heightmap_rows_untiled",
  },
  {
    id: "texture.heightmap.rows.tiled-noise",
    filename,
    symbol: "_texture_heightmap_rows_tiled_noise",
  },
  {
    id: "texture.heightmap.rows.untiled-noise",
    filename,
    symbol: "_texture_heightmap_rows_untiled_noise",
  },
  {
    id: "texture.heightmap.png",
    filename,
    symbol: "_texture_heightmap_png",
  },
  {
    id: "texture.heightmap.output",
    filename,
    symbol: "_texture_heightmap_output",
  },
] as const;

const patterns = new Set(["strips", "grooves", "waves", "noise"]);
const inputKeys = new Set([
  "path",
  "width",
  "height",
  "seed",
  "amplitude",
  "period",
  "pattern",
  "tileable",
  "overwrite",
  "confirm",
]);
type HeightmapPattern = "strips" | "grooves" | "waves" | "noise";

const isInputRecord = (
  data: JsonValue
): data is Readonly<Record<string, JsonValue>> =>
  data !== null && typeof data === "object" && !Array.isArray(data);

const inputRecord = (
  data: JsonValue
): Readonly<Record<string, JsonValue>> | undefined =>
  isInputRecord(data) ? data : undefined;

const renderSelection = (data: JsonValue) => {
  const record = inputRecord(data);
  if (!record) return undefined;
  const path = record["path"];
  if (typeof path !== "string" || !path.trim()) return undefined;
  if (Object.keys(record).some((key) => !inputKeys.has(key))) return undefined;

  const width = Object.hasOwn(record, "width") ? record["width"] : 256;
  const height = Object.hasOwn(record, "height") ? record["height"] : 256;
  if (
    typeof width !== "number" ||
    !Number.isInteger(width) ||
    width < 1 ||
    width > 16384 ||
    typeof height !== "number" ||
    !Number.isInteger(height) ||
    height < 1 ||
    height > 16384
  )
    return undefined;
  const seed = Object.hasOwn(record, "seed") ? record["seed"] : 0;
  if (
    typeof seed !== "number" ||
    !Number.isInteger(seed) ||
    /e/i.test(String(seed))
  )
    return undefined;
  const amplitude = Object.hasOwn(record, "amplitude")
    ? record["amplitude"]
    : 1;
  if (
    typeof amplitude !== "number" ||
    !Number.isFinite(amplitude) ||
    amplitude < 0 ||
    amplitude > 1
  )
    return undefined;
  const period = Object.hasOwn(record, "period") ? record["period"] : 16;
  if (typeof period !== "number" || !Number.isFinite(period) || period <= 0)
    return undefined;
  const pattern = Object.hasOwn(record, "pattern")
    ? record["pattern"]
    : "waves";
  const tileable = Object.hasOwn(record, "tileable")
    ? record["tileable"]
    : true;
  if (typeof pattern !== "string" || !patterns.has(pattern)) return undefined;
  if (typeof tileable !== "boolean") return undefined;
  return {
    pattern: pattern as HeightmapPattern,
    tileable,
  };
};

const documentPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const methodRoots = (input: CadMethodBuildInput): readonly string[] => {
  const data = inputRecord(input.data) ?? {};
  const selection = renderSelection(input.data);
  const roots = [
    ...documentPlan(input.document).roots,
    ...cadOutputFilePlan(data).roots,
    "_texture_heightmap_fields",
    "_texture_heightmap_path",
    "texture_heightmap",
  ];
  if (!selection) return roots;
  roots.push("_texture_heightmap_output");
  if (selection.pattern === "noise") {
    roots.push(
      selection.tileable
        ? "_texture_heightmap_rows_tiled_noise"
        : "_texture_heightmap_rows_untiled_noise"
    );
    return roots;
  }
  roots.push(
    selection.tileable
      ? "_texture_heightmap_rows_tiled"
      : "_texture_heightmap_rows_untiled",
    `_texture_heightmap_sample_${selection.pattern}`
  );
  return roots;
};

const buildWrapper = (input: CadMethodBuildInput): string => {
  const encodedData = JSON.stringify(input.data);
  const encodedPin = JSON.stringify(input.document);
  if (encodedData === undefined || encodedPin === undefined)
    throw new Error("texture.heightmap requires JSON-compatible inputs");

  const pin = documentPlan(input.document);
  const selectionLines = pin.selectionLines({
    app: "application",
    pin: encodedPin,
  });
  const outputPlan = cadOutputFilePlan(inputRecord(input.data) ?? {});
  const selection = renderSelection(input.data);
  const lines = [
    "import adsk.core",
    "import json",
    "application = adsk.core.Application.get()",
    ...selectionLines,
    `data = _texture_heightmap_cast("object", json.loads(${JSON.stringify(encodedData)}))`,
    "data = _texture_heightmap_fields(data)",
    "path = _texture_heightmap_path(data)",
    ...outputPlan.guardLines("path"),
  ];

  if (!selection) {
    lines.push("texture_heightmap(data)", "");
    return lines.join("\n");
  }

  lines.push(
    "width, height, seed, amplitude, period, pattern, tileable = texture_heightmap(data)"
  );
  if (selection.pattern === "noise") {
    lines.push(
      selection.tileable
        ? "rows = _texture_heightmap_rows_tiled_noise(width, height, period, seed, amplitude)"
        : "rows = _texture_heightmap_rows_untiled_noise(width, height, seed, amplitude)"
    );
  } else {
    const sampler = `_texture_heightmap_sample_${selection.pattern}`;
    lines.push(
      selection.tileable
        ? `rows = _texture_heightmap_rows_tiled(width, height, period, amplitude, ${sampler})`
        : `rows = _texture_heightmap_rows_untiled(width, height, amplitude, ${sampler})`
    );
  }
  lines.push(
    "result = _texture_heightmap_output(path, width, height, seed, amplitude, period, pattern, tileable, rows)",
    "print(json.dumps(result, allow_nan=False))",
    ""
  );
  return lines.join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "texture.heightmap",
  resultMode: "none",
  activateDocument: false,
  roots: methodRoots,
  conditions: (input) => documentPlan(input.document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadOutputFileDefinitions,
    ...methodDefinitions,
  ],
  sources: [
    ...cadDocumentPinSources,
    ...cadOutputFileSources,
    ...methodSources,
  ],
  typingSources: [...cadDocumentPinTypingSources, ...typeOnlySources],
  buildWrapper,
};
