import { createHash } from "node:crypto";
import { closeSync, openSync, readSync, statSync } from "node:fs";
import { extname, isAbsolute, resolve } from "node:path";
import type { JsonValue } from "../../contracts";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/sketch-profile-file.py";
const lengthFactors: Readonly<Record<string, number>> = {
  mm: 0.1,
  cm: 1,
  m: 100,
  in: 2.54,
  ft: 30.48,
};
const statuses = ["CONFIRMED", "ESTIMATED", "OPEN", "DERIVED"] as const;
const maximumSourceBytes = 16 * 1024 * 1024;
type SourceStatus = (typeof statuses)[number];
type InputRecord = Record<string, JsonValue>;
type Point = [number, number, number];
interface SourceRow {
  readonly value: unknown;
  readonly index?: number;
  readonly line?: number;
}
interface Sample {
  point: Point;
  readonly originalPoint: Point;
  readonly source: {
    readonly line?: number;
    readonly index?: number;
    readonly status: SourceStatus;
  };
}
interface LoopPlan {
  readonly id: string;
  readonly geometryIndexes: readonly number[];
  readonly closed: boolean;
  readonly closureGap: number;
}
interface ProfileGeometry {
  readonly type: "line" | "spline";
  readonly start?: Point;
  readonly end?: Point;
  readonly points?: readonly Point[];
}
interface SketchSelector {
  readonly token?: string;
  readonly name?: string;
}
interface ProfilePlan {
  readonly selector: SketchSelector;
  readonly geometry: readonly ProfileGeometry[];
  readonly inputIntersectionCheck: boolean;
  readonly loops: readonly LoopPlan[];
  readonly sampleMap: readonly Record<string, unknown>[];
  readonly provenance: Readonly<Record<string, unknown>>;
  readonly tolerance: number;
  readonly maximum: number;
  readonly budgetMs: number;
  readonly interpolation: "lines" | "spline";
  readonly closed: boolean;
}

export interface SketchProfileFileSourcePort {
  fileSize(filename: string): number;
  readFile(filename: string, maximumBytes: number): Uint8Array;
}

const isRecord = (value: unknown): value is InputRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const oneOf = <Value extends string>(
  choices: readonly Value[],
  value: unknown
): value is Value =>
  typeof value === "string" && choices.includes(value as Value);

const selectSketch = (value: unknown): SketchSelector => {
  if (typeof value === "string" && value.trim()) return { name: value };
  if (!isRecord(value))
    throw new Error("sketch must be a name or an existing sketch reference");
  const allowed = new Set(["token", "kind", "name", "component"]);
  const unsupported = Object.keys(value).filter((key) => !allowed.has(key));
  if (unsupported.length)
    throw new Error(
      `Unsupported sketch reference fields: ${unsupported.join(", ")}`
    );
  if (value["kind"] !== undefined && value["kind"] !== "sketch")
    throw new Error("sketch reference kind must be sketch");
  if (value["component"] !== undefined) {
    const component = value["component"];
    if (
      !isRecord(component) ||
      component["kind"] !== "component" ||
      component["name"] !== "root"
    )
      throw new Error("Sketch edits require a reference in the root component");
  }
  const token = value["token"];
  const name = value["name"];
  if (
    (token !== undefined &&
      token !== null &&
      (typeof token !== "string" || !token)) ||
    (name !== undefined &&
      name !== null &&
      (typeof name !== "string" || !name.trim())) ||
    (typeof token !== "string" && typeof name !== "string")
  )
    throw new Error("Sketch reference requires a token or name");
  return {
    ...(typeof token === "string" ? { token } : {}),
    ...(typeof name === "string" ? { name } : {}),
  };
};

const quantity = (value: unknown, unit?: unknown, angle = false): number => {
  const factors = angle ? { deg: Math.PI / 180, rad: 1 } : lengthFactors;
  const match = String(value)
    .trim()
    .match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]*)$/i);
  const selected = match && (match[2] || unit);
  const factor =
    typeof selected === "string" && Object.hasOwn(factors, selected)
      ? factors[selected as keyof typeof factors]
      : undefined;
  if (
    !match ||
    factor === undefined ||
    !Number.isFinite(Number(match[1]) * factor)
  )
    throw new Error("Sample requires finite compatible units");
  return Number(match[1]) * factor;
};

const parseCsv = (source: string, delimiter: unknown = ","): SourceRow[] => {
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
  for (let index = 0; index < source.length; index++) {
    const character = source[index]!;
    if (quoted) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index++;
        } else {
          quoted = false;
          closed = true;
        }
      } else {
        cell += character;
        if (character === "\n") line++;
      }
    } else if (character === '"' && !cell && !closed) {
      quoted = true;
    } else if (character === delimiter) {
      emit();
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && source[index + 1] === "\n") index++;
      emit();
      rows.push({ cells: row, line: start });
      row = [];
      line++;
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

const sourceProperty = (value: unknown, key: string): unknown =>
  value !== null && typeof value === "object" && Object.hasOwn(value, key)
    ? Reflect.get(value, key)
    : undefined;

const readFileBounded = (
  filename: string,
  maximumBytes: number
): Uint8Array => {
  const descriptor = openSync(filename, "r");
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (total <= maximumBytes) {
      const buffer = Buffer.alloc(
        Math.min(64 * 1024, maximumBytes + 1 - total)
      );
      const length = readSync(descriptor, buffer, 0, buffer.length, null);
      if (length === 0) break;
      chunks.push(buffer.subarray(0, length));
      total += length;
    }
    return Buffer.concat(chunks, total);
  } finally {
    closeSync(descriptor);
  }
};

const readSource = (
  data: InputRecord,
  sourcePort: SketchProfileFileSourcePort
): {
  readonly rows: readonly SourceRow[];
  readonly filename: string | null;
  readonly sha256: string;
} => {
  const baseDir = data["baseDir"];
  if (
    baseDir !== undefined &&
    (typeof baseDir !== "string" || !isAbsolute(baseDir))
  )
    throw new Error("baseDir must be absolute");
  const hasSource = Object.hasOwn(data, "source");
  const hasRecords = Object.hasOwn(data, "records");
  if (hasSource === hasRecords)
    throw new Error("Supply source or records exclusively");
  if (hasSource) {
    const source = data["source"];
    if (typeof source !== "string" || !source.trim())
      throw new Error("source must be a path");
    const filename = resolve(baseDir || process.cwd(), source);
    if (sourcePort.fileSize(filename) > maximumSourceBytes)
      throw new Error("Source exceeds 16 MiB budget");
    const bytes = sourcePort.readFile(filename, maximumSourceBytes);
    if (bytes.byteLength > maximumSourceBytes)
      throw new Error("Source exceeds 16 MiB budget");
    let raw: string;
    try {
      raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new Error("Source must be valid UTF-8");
    }
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const format = data["format"] || extname(filename).slice(1).toLowerCase();
    let rows: readonly SourceRow[];
    if (format === "csv") {
      rows = parseCsv(raw, data["delimiter"]);
    } else if (format === "json") {
      let value: unknown = JSON.parse(raw);
      const recordsPath = data["recordsPath"];
      if (
        recordsPath !== undefined &&
        recordsPath !== null &&
        recordsPath !== ""
      ) {
        if (typeof recordsPath !== "string")
          throw new Error("recordsPath must be text");
        for (const key of recordsPath.split(".")) {
          if (!key) throw new Error("recordsPath must be a dotted path");
          value = sourceProperty(value, key);
        }
      }
      if (!Array.isArray(value))
        throw new Error("JSON recordsPath must select an array");
      rows = value.map((record: unknown, index: number) => ({
        value: record,
        index,
      }));
    } else {
      throw new Error("format must be csv or json");
    }
    return {
      rows,
      filename,
      sha256,
    };
  }
  if (!Array.isArray(data["records"]))
    throw new Error("records must be an array");
  if (
    ["format", "recordsPath", "delimiter", "baseDir"].some((key) =>
      Object.hasOwn(data, key)
    )
  )
    throw new Error("File options require source");
  const raw = JSON.stringify(data["records"]);
  if (raw === undefined) throw new Error("records must be JSON values");
  return {
    rows: data["records"].map((record: JsonValue, index: number) => ({
      value: record,
      index,
    })),
    filename: null,
    sha256: createHash("sha256").update(raw).digest("hex"),
  };
};

const profileSegmentsOverlap = (
  start: Point,
  end: Point,
  otherStart: Point,
  otherEnd: Point,
  tolerance: number
): boolean => {
  const deltaX = end[0] - start[0];
  const deltaY = end[1] - start[1];
  const length = Math.hypot(deltaX, deltaY);
  if (length <= 1e-12) return false;
  const unitX = deltaX / length;
  const unitY = deltaY / length;
  const perpendicular = (point: Point) =>
    Math.abs(deltaX * (point[1] - start[1]) - deltaY * (point[0] - start[0])) /
    length;
  if (
    perpendicular(otherStart) > tolerance ||
    perpendicular(otherEnd) > tolerance
  )
    return false;
  const project = (point: Point) =>
    (point[0] - start[0]) * unitX + (point[1] - start[1]) * unitY;
  const otherFirst = project(otherStart);
  const otherLast = project(otherEnd);
  return (
    Math.min(length, Math.max(otherFirst, otherLast)) -
      Math.max(0, Math.min(otherFirst, otherLast)) >
    1e-12
  );
};

const needsInputIntersectionCheck = (
  loops: readonly (readonly Point[])[],
  closed: boolean,
  tolerance: number
): boolean => {
  for (let curve = 0; curve < loops.length; curve++) {
    const points = loops[curve]!;
    const segments = points.slice(1).map((end, index) => ({
      start: points[index]!,
      end,
    }));
    for (let first = 0; first < segments.length; first++) {
      for (let second = first + 1; second < segments.length; second++) {
        const adjacent =
          second - first === 1 ||
          (closed && first === 0 && second === segments.length - 1);
        const a = segments[first]!;
        const b = segments[second]!;
        if (adjacent) {
          if (profileSegmentsOverlap(a.start, a.end, b.start, b.end, tolerance))
            return true;
        } else {
          return true;
        }
      }
    }
    if (loops.slice(curve + 1).some((other) => other.length > 1)) return true;
  }
  return false;
};

const prepareProfile = (
  value: JsonValue,
  sourcePort: SketchProfileFileSourcePort
): ProfilePlan => {
  if (!isRecord(value)) throw new Error("Curve input must be an object");
  if (value["schemaVersion"] !== 1 || value["frame"] !== "sketch")
    throw new Error("GM07 requires schemaVersion:1 and frame:sketch");
  const maximum = value["maxSamples"] ?? 2000;
  const budgetMs = value["budgetMs"] ?? 10000;
  if (
    typeof maximum !== "number" ||
    !Number.isInteger(maximum) ||
    maximum < 2 ||
    maximum > 10000 ||
    typeof budgetMs !== "number" ||
    !Number.isInteger(budgetMs) ||
    budgetMs < 1 ||
    budgetMs > 120000
  )
    throw new Error("Invalid curve tolerance/work budget");
  const toleranceValue = value["tolerance"] ?? "0.001 mm";
  const tolerance = quantity(toleranceValue);
  if (!Number.isFinite(tolerance) || tolerance <= 0)
    throw new Error("tolerance must be positive");
  if (Object.hasOwn(value, "source") === Object.hasOwn(value, "records"))
    throw new Error("Supply source or records exclusively");
  if (value["plane"] !== "sketchXY")
    throw new Error(
      "Declare plane:sketchXY; spatial projection is not implicit"
    );
  if (typeof value["closed"] !== "boolean")
    throw new Error("closed must be boolean");
  const closed = value["closed"];
  const winding = value["winding"] ?? "preserve";
  if (
    !oneOf(["preserve", "cw", "ccw"], winding) ||
    (!closed && winding !== "preserve")
  )
    throw new Error("Winding requires closed loops");
  const interpolation = value["interpolation"] ?? "lines";
  if (!oneOf(["lines", "spline"], interpolation))
    throw new Error("interpolation must be lines or spline");
  const columns = value["columns"];
  if (!isRecord(columns)) throw new Error("columns must be an object");
  const axes = Object.keys(columns)
    .filter((key) => !["loop", "status"].includes(key))
    .sort()
    .join(",");
  if (
    !["x,y", "x,y,z", "angle,radius"].includes(axes) ||
    Object.values(columns).some(
      (column) =>
        !(
          (typeof column === "string" && column.length > 0) ||
          (typeof column === "number" &&
            Number.isInteger(column) &&
            column >= 0)
        )
    )
  )
    throw new Error("columns must explicitly map XY, XYZ, or angle/radius");
  const units = value["units"];
  if (
    !isRecord(units) ||
    typeof units["length"] !== "string" ||
    !Object.hasOwn(lengthFactors, units["length"]) ||
    Object.keys(units).some((key) => !["length", "angle"].includes(key)) ||
    (axes === "angle,radius" && !oneOf(["deg", "rad"], units["angle"]))
  )
    throw new Error("Invalid column units");
  const { rows, filename, sha256 } = readSource(value, sourcePort);
  if (rows.length < 2 || rows.length > maximum)
    throw new Error("Sample count exceeds bounds");
  const byLoop = new Map<string, Sample[]>();
  for (const row of rows) {
    const cell = (key: string): unknown => {
      const column = columns[key];
      if (
        row.value === null ||
        row.value === undefined ||
        (typeof column !== "string" && typeof column !== "number")
      )
        return undefined;
      return Reflect.get(Object(row.value), String(column));
    };
    let point: Point;
    if (axes === "angle,radius") {
      const angle = quantity(cell("angle"), units["angle"], true);
      const radius = quantity(cell("radius"), units["length"]);
      if (radius < 0) throw new Error("Polar radius cannot be negative");
      point = [radius * Math.cos(angle), radius * Math.sin(angle), 0];
    } else {
      point = [
        quantity(cell("x"), units["length"]),
        quantity(cell("y"), units["length"]),
        "z" in columns ? quantity(cell("z"), units["length"]) : 0,
      ];
    }
    if (Math.abs(point[2]) > tolerance)
      throw new Error("XYZ samples are not on declared sketchXY plane");
    point[2] = 0;
    const id = "loop" in columns ? String(cell("loop") ?? "") : "0";
    if (!id) throw new Error("Missing loop ID");
    const rawStatus = "status" in columns ? cell("status") : "OPEN";
    if (!oneOf(statuses, rawStatus)) throw new Error("Invalid source status");
    const samples = byLoop.get(id) ?? [];
    if (!byLoop.has(id)) byLoop.set(id, samples);
    const location = row.line
      ? { line: row.line }
      : row.index === undefined
        ? {}
        : { index: row.index };
    samples.push({
      point,
      originalPoint: [...point],
      source: { ...location, status: rawStatus },
    });
  }
  const geometry: ProfileGeometry[] = [];
  const loops: LoopPlan[] = [];
  const sampleMap: Record<string, unknown>[] = [];
  const inputPolylines: Point[][] = [];
  for (const [id, samples] of byLoop) {
    if (samples.length < (closed ? 4 : 2))
      throw new Error("Insufficient loop samples");
    const distance = (first: Point, second: Point) =>
      Math.hypot(
        first[0] - second[0],
        first[1] - second[1],
        first[2] - second[2]
      );
    for (let index = 1; index < samples.length; index++)
      if (distance(samples[index - 1]!.point, samples[index]!.point) <= 1e-12)
        throw new Error("Consecutive duplicate samples");
    const first = samples[0]!;
    const last = samples[samples.length - 1]!;
    const closureGap = distance(first.point, last.point);
    if (closed && closureGap > tolerance)
      throw new Error(
        "Closed input has missing endpoints; refusing to add a chord"
      );
    if (closed) last.point = [...first.point];
    let area = 0;
    for (let index = 1; index < samples.length; index++) {
      const previous = samples[index - 1]!.point;
      const current = samples[index]!.point;
      area += previous[0] * current[1] - current[0] * previous[1];
    }
    area /= 2;
    if (winding !== "preserve") {
      if (Math.abs(area) < 1e-15)
        throw new Error("Winding undefined for zero-area loop");
      if (area > 0 !== (winding === "ccw")) samples.reverse();
    }
    inputPolylines.push(samples.map(({ point }) => [...point]));
    const start = geometry.length;
    if (interpolation === "spline") {
      geometry.push({
        type: "spline",
        points: samples.map(({ point }) => [...point]),
      });
    } else {
      for (let index = 1; index < samples.length; index++)
        geometry.push({
          type: "line",
          start: [...samples[index - 1]!.point],
          end: [...samples[index]!.point],
        });
    }
    loops.push({
      id,
      geometryIndexes: Array.from(
        { length: geometry.length - start },
        (_, index) => start + index
      ),
      closed,
      closureGap,
    });
    samples.forEach((sample, index) =>
      sampleMap.push({
        loop: id,
        sample: index,
        point: sample.originalPoint,
        ...sample.source,
      })
    );
  }
  const selector = selectSketch(value["sketch"]);
  return {
    selector,
    geometry,
    inputIntersectionCheck: needsInputIntersectionCheck(
      inputPolylines,
      closed,
      tolerance
    ),
    loops,
    sampleMap,
    provenance: {
      path: filename,
      sha256,
      revision: value["revision"] ?? null,
      columns,
      units,
      status: "DERIVED",
    },
    tolerance,
    maximum,
    budgetMs,
    interpolation,
    closed,
  };
};

const profileDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_sketch_profile_math",
    sourceId: "sketch.profile-file.math",
    dependencies: [],
  },
  {
    symbol: "_sketch_profile_time",
    sourceId: "sketch.profile-file.time",
    dependencies: [],
  },
  {
    symbol: "_sketch_profile_cast",
    sourceId: "sketch.profile-file.cast",
    dependencies: [],
  },
  {
    symbol: "_sketch_profile_core",
    sourceId: "sketch.profile-file.core",
    dependencies: [],
  },
  {
    symbol: "_sketch_profile_fusion",
    sourceId: "sketch.profile-file.fusion",
    dependencies: [],
  },
  {
    symbol: "_sketch_profile_distance",
    sourceId: "sketch.profile-file.distance",
    dependencies: [{ symbol: "_sketch_profile_math" }],
  },
  {
    symbol: "_sketch_profile_segment_distance",
    sourceId: "sketch.profile-file.segment-distance",
    dependencies: [{ symbol: "_sketch_profile_distance" }],
  },
  {
    symbol: "_sketch_profile_intersections",
    sourceId: "sketch.profile-file.intersections",
    dependencies: [
      { symbol: "_sketch_profile_distance" },
      { symbol: "_sketch_profile_segment_distance" },
      { symbol: "_sketch_profile_segments_overlap" },
      { symbol: "_sketch_profile_time" },
    ],
  },
  {
    symbol: "_sketch_profile_segments_overlap",
    sourceId: "sketch.profile-file.segments-overlap",
    dependencies: [{ symbol: "_sketch_profile_math" }],
  },
  {
    symbol: "_sketch_profile_single_intersections",
    sourceId: "sketch.profile-file.single-intersections",
    dependencies: [
      { symbol: "_sketch_profile_distance" },
      { symbol: "_sketch_profile_segment_distance" },
      { symbol: "_sketch_profile_segments_overlap" },
      { symbol: "_sketch_profile_time" },
    ],
  },
  {
    symbol: "_sketch_profile_sketch_ref",
    sourceId: "sketch.profile-file.sketch-ref",
    dependencies: [{ symbol: "_sketch_profile_fusion" }],
  },
  {
    symbol: "_sketch_profile_entity_ref",
    sourceId: "sketch.profile-file.entity-ref",
    dependencies: [{ symbol: "_sketch_profile_fusion" }],
  },
  {
    symbol: "_sketch_profile_create_lines",
    sourceId: "sketch.profile-file.create-lines",
    dependencies: [
      { symbol: "_sketch_profile_core" },
      { symbol: "_sketch_profile_fusion" },
      { symbol: "_sketch_profile_cast" },
    ],
  },
  {
    symbol: "_sketch_profile_create_splines_open",
    sourceId: "sketch.profile-file.create-splines-open",
    dependencies: [
      { symbol: "_sketch_profile_core" },
      { symbol: "_sketch_profile_fusion" },
      { symbol: "_sketch_profile_cast" },
    ],
  },
  {
    symbol: "_sketch_profile_create_splines_closed",
    sourceId: "sketch.profile-file.create-splines-closed",
    dependencies: [
      { symbol: "_sketch_profile_core" },
      { symbol: "_sketch_profile_fusion" },
      { symbol: "_sketch_profile_cast" },
    ],
  },
  {
    symbol: "_sketch_profile_inspection",
    sourceId: "sketch.profile-file.inspection",
    dependencies: [
      { symbol: "_sketch_profile_core" },
      { symbol: "_sketch_profile_fusion" },
      { symbol: "_sketch_profile_cast" },
      { symbol: "_sketch_profile_math" },
      { symbol: "_sketch_profile_time" },
      { symbol: "_sketch_profile_distance" },
      { symbol: "_sketch_profile_intersections" },
      { symbol: "_sketch_profile_entity_ref" },
    ],
  },
  {
    symbol: "_sketch_profile_inspection_line",
    sourceId: "sketch.profile-file.inspection-line",
    dependencies: [
      { symbol: "_sketch_profile_core" },
      { symbol: "_sketch_profile_fusion" },
      { symbol: "_sketch_profile_time" },
      { symbol: "_sketch_profile_cast" },
      { symbol: "_sketch_profile_entity_ref" },
    ],
  },
  {
    symbol: "_sketch_profile_inspection_spline_single",
    sourceId: "sketch.profile-file.inspection-spline-single",
    dependencies: [
      { symbol: "_sketch_profile_core" },
      { symbol: "_sketch_profile_fusion" },
      { symbol: "_sketch_profile_cast" },
      { symbol: "_sketch_profile_math" },
      { symbol: "_sketch_profile_time" },
      { symbol: "_sketch_profile_distance" },
      { symbol: "_sketch_profile_single_intersections" },
      { symbol: "_sketch_profile_entity_ref" },
    ],
  },
];
const profileSources: readonly CadSourceReference[] = [
  {
    id: "sketch.profile-file.math",
    filename,
    symbol: "_sketch_profile_math",
    importName: "math",
  },
  {
    id: "sketch.profile-file.time",
    filename,
    symbol: "_sketch_profile_time",
    importName: "time",
  },
  {
    id: "sketch.profile-file.cast",
    filename,
    symbol: "_sketch_profile_cast",
    importName: "typing.cast",
  },
  {
    id: "sketch.profile-file.core",
    filename,
    symbol: "_sketch_profile_core",
    importName: "adsk.core",
  },
  {
    id: "sketch.profile-file.fusion",
    filename,
    symbol: "_sketch_profile_fusion",
    importName: "adsk.fusion",
  },
  ...[
    ["_sketch_profile_distance", "sketch.profile-file.distance"],
    [
      "_sketch_profile_segment_distance",
      "sketch.profile-file.segment-distance",
    ],
    [
      "_sketch_profile_segments_overlap",
      "sketch.profile-file.segments-overlap",
    ],
    [
      "_sketch_profile_single_intersections",
      "sketch.profile-file.single-intersections",
    ],
    ["_sketch_profile_intersections", "sketch.profile-file.intersections"],
    ["_sketch_profile_sketch_ref", "sketch.profile-file.sketch-ref"],
    ["_sketch_profile_entity_ref", "sketch.profile-file.entity-ref"],
    ["_sketch_profile_create_lines", "sketch.profile-file.create-lines"],
    [
      "_sketch_profile_create_splines_open",
      "sketch.profile-file.create-splines-open",
    ],
    [
      "_sketch_profile_create_splines_closed",
      "sketch.profile-file.create-splines-closed",
    ],
    ["_sketch_profile_inspection", "sketch.profile-file.inspection"],
    ["_sketch_profile_inspection_line", "sketch.profile-file.inspection-line"],
    [
      "_sketch_profile_inspection_spline_single",
      "sketch.profile-file.inspection-spline-single",
    ],
  ].map(([symbol, id]) => ({
    id: id!,
    filename,
    symbol: symbol!,
  })),
];

const documentPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const typeCheckSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    ["Callable", "_CAD_FUSION", "_CadProducts"].includes(symbol)
  ),
];

const pythonString = (value: string): string => JSON.stringify(value);

const geometryFunction = (plan: ProfilePlan): string =>
  plan.interpolation === "lines"
    ? "_sketch_profile_create_lines"
    : plan.closed
      ? "_sketch_profile_create_splines_closed"
      : "_sketch_profile_create_splines_open";

const inspectionFunction = (plan: ProfilePlan): string =>
  plan.geometry.length === 1
    ? plan.interpolation === "lines"
      ? "_sketch_profile_inspection_line"
      : "_sketch_profile_inspection_spline_single"
    : "_sketch_profile_inspection";

const buildWrapper = (
  { document }: CadMethodBuildInput,
  plan: ProfilePlan
): string => {
  const pin = JSON.stringify(document);
  const payload = JSON.stringify({
    geometry: plan.geometry,
    loops: plan.loops,
    sampleMap: plan.sampleMap,
    provenance: plan.provenance,
  });
  if (!pin || !payload)
    throw new Error("sketch.profile-file could not serialize prepared input");
  const pinPlan = documentPlan(document);
  const selector = [
    ...(plan.selector.token === undefined
      ? []
      : [`candidate.entityToken == ${pythonString(plan.selector.token)}`]),
    ...(plan.selector.name === undefined
      ? []
      : [`candidate.name == ${pythonString(plan.selector.name)}`]),
  ].join(" and ");
  const createGeometry = geometryFunction(plan);
  const inspection = inspectionFunction(plan);
  const operationLines = [
    `${createGeometry}(sketch, _profile_geometry, created)`,
    `inspection = ${inspection}(created, ${plan.tolerance / 10}, ${plan.maximum}, _sketch_profile_deadline)`,
    '_inspection_polylines = _sketch_profile_cast("list[list[list[float]]]", inspection["polylines"])',
    '_stroke_tolerance = _sketch_profile_cast(float, inspection["strokeTolerance"])',
    "deviations: list[dict[str, object]] = []",
    "for sample in _profile_samples:",
    "    loop = next(loop for loop in _profile_loops if loop['id'] == sample['loop'])",
    "    geometry_indexes = _sketch_profile_cast('list[int]', loop['geometryIndexes'])",
    "    segments = [",
    "        (start, end)",
    "        for geometry_index in geometry_indexes",
    "        for start, end in zip(_inspection_polylines[geometry_index], _inspection_polylines[geometry_index][1:])",
    "    ]",
    "    sample_point = _sketch_profile_cast('list[float]', sample['point'])",
    "    deviation = min(_sketch_profile_segment_distance(sample_point, start, end) for start, end in segments)",
    "    deviations.append(dict(sample, strokeDistance=deviation, upperBound=deviation + _stroke_tolerance))",
    "maximum_deviation = max(_sketch_profile_cast(float, sample['strokeDistance']) for sample in deviations)",
    "upper_bound = maximum_deviation + _stroke_tolerance",
    `fit_status = "pass" if upper_bound <= ${plan.tolerance} else "fail" if maximum_deviation - _stroke_tolerance > ${plan.tolerance} else "unknown"`,
    "fit_error: dict[str, object] = {",
    '    "status": fit_status,',
    '    "maximumStrokeDistance": maximum_deviation,',
    '    "upperBound": upper_bound,',
    `    "tolerance": ${plan.tolerance},`,
    '    "method": "Sample-to-tolerance-bounded-stroke distance",',
    "}",
    'if fit_status != "pass":',
    '    inspection["status"] = fit_status',
    '_inspection_status = _sketch_profile_cast(str, inspection["status"])',
    "sketch_reference = _sketch_profile_sketch_ref(sketch)",
    "if doc.name != pin['name'] or doc.creationId != pin['creationId']:",
    '    raise RuntimeError("DOCUMENT_IDENTITY_MISMATCH")',
    "result: dict[str, object] = {",
    '    "schemaVersion": 1,',
    '    "operation": "sketch.profile-file",',
    '    "status": _inspection_status,',
    '    "documentIdentity": {"creationId": doc.creationId, "name": doc.name},',
    '    "units": {"length": "cm", "angle": "rad"},',
    '    "frame": {"space": "sketch", "sketch": sketch_reference},',
    '    "associativity": "importedReference",',
    '    "warnings": [],',
    '    "method": inspection["method"],',
    '    "limitations": inspection["limitations"],',
    '    "provenance": _profile_payload["provenance"],',
    '    "affected": [],',
    '    "entities": [_sketch_profile_entity_ref(entity) for entity in created],',
    '    "sourceLoops": _profile_loops,',
    '    "sampleMap": deviations,',
    '    "fitError": fit_error,',
    '    "profiles": [',
    '        {"kind": "profile", "sketch": sketch_reference, "index": index}',
    "        for index in range(sketch.profiles.count)",
    "    ],",
    '    "inspection": inspection,',
    "}",
    "print(json.dumps(result, allow_nan=False))",
  ];
  const lines = [
    "import json",
    `pin: dict[str, object] = ${pin}`,
    "application = _sketch_profile_core.Application.get()",
    ...pinPlan.selectionLines({ app: "application", pin: "pin" }),
    "design = _cad_document_design(doc)",
    "root = design.rootComponent",
    "sketches = root.sketches",
    "sketch_matches: list[_sketch_profile_fusion.Sketch] = []",
    "for index in range(len(sketches)):",
    "    candidate = sketches.item(index)",
    `    if ${selector}:`,
    "        sketch_matches.append(candidate)",
    "if len(sketch_matches) != 1:",
    '    raise ValueError("Sketch reference must resolve to one root-component sketch")',
    "sketch = sketch_matches[0]",
    "if not sketch.isValid or sketch.parentComponent != root:",
    '    raise ValueError("Sketch edits require a native sketch in the selected component")',
    `_profile_payload = _sketch_profile_cast("dict[str, object]", json.loads(${pythonString(payload)}))`,
    '_profile_geometry = _sketch_profile_cast("list[dict[str, object]]", _profile_payload["geometry"])',
    '_profile_loops = _sketch_profile_cast("list[dict[str, object]]", _profile_payload["loops"])',
    '_profile_samples = _sketch_profile_cast("list[dict[str, object]]", _profile_payload["sampleMap"])',
    `_sketch_profile_deadline = _sketch_profile_time.monotonic() + ${budgetMsSeconds(plan.budgetMs)}`,
    ...(plan.inputIntersectionCheck
      ? [
          "input_lines = [",
          "    [_sketch_profile_cast('list[float]', sample['point']) for sample in _profile_samples if sample['loop'] == loop['id']]",
          "    for loop in _profile_loops",
          "]",
          `if _sketch_profile_intersections(input_lines, ${plan.tolerance}, _sketch_profile_deadline):`,
          '    raise ValueError("Input polyline contains self-intersections or near contacts")',
        ]
      : []),
    "created: list[_sketch_profile_fusion.SketchCurve] = []",
    "try:",
    ...operationLines.map((line) => `    ${line}`),
    "except Exception as error:",
    "    cleanup_failed = False",
    "    for entity in reversed(created):",
    "        try:",
    "            if entity.isValid and not entity.deleteMe():",
    "                cleanup_failed = True",
    "        except Exception:",
    "            cleanup_failed = True",
    "    if cleanup_failed:",
    '        raise RuntimeError("Could not remove all partially created sketch curves") from error',
    "    raise",
    "",
  ];
  return lines.join("\n");
};

const budgetMsSeconds = (budgetMs: number): string =>
  JSON.stringify(budgetMs / 1000);

export const createSketchProfileFileMethod = (
  sourcePort: SketchProfileFileSourcePort
): CadMethodModule => {
  const planCache = new WeakMap<CadMethodBuildInput, ProfilePlan>();
  const planFor = (input: CadMethodBuildInput): ProfilePlan => {
    const cached = planCache.get(input);
    if (cached) return cached;
    const plan = prepareProfile(input.data, sourcePort);
    planCache.set(input, plan);
    return plan;
  };
  return {
    operation: "sketch.profile-file",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: (input) => {
      const plan = planFor(input);
      return [
        ...documentPlan(input.document).roots,
        "_cad_document_design",
        "_sketch_profile_cast",
        "_sketch_profile_time",
        "_sketch_profile_segment_distance",
        "_sketch_profile_sketch_ref",
        "_sketch_profile_entity_ref",
        ...(plan.inputIntersectionCheck
          ? ["_sketch_profile_intersections"]
          : []),
        inspectionFunction(plan),
        geometryFunction(plan),
      ];
    },
    conditions: ({ document }) => documentPlan(document).conditions,
    definitions: [...cadDocumentPinDefinitions, ...profileDefinitions],
    sources: [...cadDocumentPinSources, ...profileSources],
    typeCheckSources,
    buildWrapper: (input) => buildWrapper(input, planFor(input)),
  };
};

export const cadMethod = createSketchProfileFileMethod({
  fileSize: (path) => statSync(path).size,
  readFile: (path, maximumBytes) => readFileBounded(path, maximumBytes),
});
