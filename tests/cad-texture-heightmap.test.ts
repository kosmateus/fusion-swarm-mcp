import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { inflateSync } from "node:zlib";
import test, { after } from "node:test";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { preparePinnedPython } from "../src/runtime/python";

interface OracleCase {
  readonly id: string;
  readonly pattern: "strips" | "grooves" | "waves" | "noise";
  readonly tileable: boolean;
}

interface Oracle {
  readonly cases: readonly OracleCase[];
}

interface HeightmapResult {
  readonly file: {
    readonly path: string;
    readonly exists: boolean;
    readonly bytes: number;
    readonly pathHost: string;
    readonly geometryVerified: boolean;
  };
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly sha256: string;
  readonly deterministic: boolean;
  readonly limitations: readonly string[];
}

interface ExecutionOutcome {
  readonly result?: HeightmapResult;
  readonly nativeResult?: Readonly<Record<string, unknown>>;
  readonly errorType?: string;
  readonly error?: string;
}

const root = process.cwd();
const python =
  process.env["FMCAD_PYTHON"] ?? process.env["PYTHON"] ?? "python3";
const fixture = JSON.parse(
  readFileSync(
    resolve(root, "tests/fixtures/texture-heightmap/oracle.json"),
    "utf8"
  )
) as Oracle;
const document: DocumentPin = {
  name: "Texture heightmap offline fixture",
  creationId: "texture-heightmap-offline-fixture",
};
const method = loadCadMethodModules(
  resolve(__dirname, "../src/cad/methods")
).find((candidate) => candidate.operation === "texture.heightmap");
assert.ok(method);
const runtime = createCadRuntime({
  sourceRoot: root,
  methods: [method],
});
const fixtureDirectory = mkdtempSync(join(tmpdir(), "cad-texture-heightmap-"));
after(() => rmSync(fixtureDirectory, { recursive: true, force: true }));

const inputFor = (
  item: OracleCase,
  path: string,
  extra: Readonly<Record<string, JsonValue>> = {}
): JsonValue => ({
  path,
  width: 4,
  height: 3,
  seed: 7,
  amplitude: 0.5,
  period: 2,
  pattern: item.pattern,
  tileable: item.tileable,
  ...extra,
});

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "texture.heightmap",
    data,
    document,
    requestId: "texture-heightmap-semantics",
  });

const pythonHarness = (
  code: string,
  creationId: string,
  nativeEnvelope: boolean
): string => `
import contextlib, io, json, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")

class Document:
    name = ${JSON.stringify(document.name)}
    creationId = ${JSON.stringify(creationId)}
    isValid = True
    dataFile = None
    allDocumentReferences = types.SimpleNamespace(count=0)
    def activate(self):
        app.activeDocument = self
        return True

document = Document()
class Documents:
    count = 1
    def item(self, index):
        if index != 0:
            raise IndexError(index)
        return document

app = types.SimpleNamespace(documents=Documents(), activeDocument=document)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core})

captured = io.StringIO()
scope = {}
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(${JSON.stringify(code)}, "<texture-heightmap>", "exec"), scope)
    outcome = {"result": json.loads(captured.getvalue())}
    ${
      nativeEnvelope
        ? 'outcome["nativeResult"] = json.loads(scope["_mcp_result"])'
        : ""
    }
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
print(json.dumps(outcome, allow_nan=False))
`;

const runPython = (
  code: string,
  creationId = document.creationId!,
  nativeEnvelope = false
): ExecutionOutcome => {
  const execution = spawnSync(
    python,
    ["-I", "-S", "-B", "-c", pythonHarness(code, creationId, nativeEnvelope)],
    {
      encoding: "utf8",
      timeout: 30_000,
      maxBuffer: 8 * 1024 * 1024,
    }
  );
  assert.equal(execution.status, 0, execution.stderr);
  return JSON.parse(execution.stdout) as ExecutionOutcome;
};

const referenceHash01 = (x: number, y: number, seed: number): number => {
  const mask = (1n << 64n) - 1n;
  let value = BigInt(seed) & mask;
  value ^= (BigInt(x) + 0x9e3779b97f4a7c15n) & mask;
  value ^= (BigInt(y) + 0xd1b54a32d192ed03n) & mask;
  value = ((value ^ (value >> 30n)) * 0xbf58476d1ce4e5b9n) & mask;
  value = ((value ^ (value >> 27n)) * 0x94d049bb133111ebn) & mask;
  value ^= value >> 31n;
  return Number(value) / 18446744073709551616;
};

const referenceValueNoise = (x: number, y: number, seed: number): number => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = referenceHash01(xi, yi, seed);
  const b = referenceHash01(xi + 1, yi, seed);
  const c = referenceHash01(xi, yi + 1, seed);
  const d = referenceHash01(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

const referenceRows = (
  item: OracleCase,
  width: number,
  height: number,
  seed: number,
  amplitude: number,
  period: number
): number[][] => {
  const rows: number[][] = [];
  for (let y = 0; y < height; y++) {
    const v = item.tileable ? y / period : y;
    const row: number[] = [];
    for (let x = 0; x < width; x++) {
      const u = item.tileable ? x / period : x;
      let value: number;
      switch (item.pattern) {
        case "strips":
          value = 0.5 + amplitude * (0.5 - v);
          break;
        case "grooves": {
          const fraction = u - Math.floor(u);
          value =
            0.5 + amplitude * (0.5 - Math.min(fraction, 1 - fraction) / 0.5);
          break;
        }
        case "waves":
          value = 0.5 + amplitude * 0.5 * Math.sin(2 * Math.PI * (u + v));
          break;
        case "noise": {
          const noise =
            referenceValueNoise(u, v, seed) +
            0.5 * referenceValueNoise(2 * u, 2 * v, seed + 7);
          value = 0.5 + amplitude * (noise / 1.5 - 0.5);
          break;
        }
      }
      row.push(Math.round(Math.max(0, Math.min(1, value)) * 255));
    }
    rows.push(row);
  }
  return rows;
};

const decodePng = (
  path: string
): {
  readonly bytes: Buffer;
  readonly width: number;
  readonly height: number;
  readonly pixels: readonly (readonly number[])[];
} => {
  const bytes = readFileSync(path);
  assert.deepEqual(
    bytes.subarray(0, 8),
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  );
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = -1;
  let bitDepth = -1;
  const imageData: Buffer[] = [];
  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8]!;
      colorType = data[9]!;
    }
    if (type === "IDAT") imageData.push(data);
    offset += length + 12;
    if (type === "IEND") break;
  }
  assert.equal(offset, bytes.length);
  assert.equal(bitDepth, 8);
  assert.equal(colorType, 0);
  const raw = inflateSync(Buffer.concat(imageData));
  const pixels = Array.from({ length: height }, (_, y) => {
    const start = y * (width + 1);
    assert.equal(raw[start], 0);
    return [...raw.subarray(start + 1, start + width + 1)];
  });
  return { bytes, width, height, pixels };
};

test("all four documented patterns and both tiling modes render the reference pixels", () => {
  for (const item of fixture.cases) {
    const path = join(fixtureDirectory, `${item.id}.png`);
    const input = inputFor(item, path);
    const prepared = prepare(input);
    const outcome = runPython(prepared.request.code);
    assert.equal(outcome.error, undefined, outcome.error);
    assert.ok(outcome.result);
    const png = decodePng(path);
    assert.equal(png.width, 4);
    assert.equal(png.height, 3);
    assert.deepEqual(png.pixels, referenceRows(item, 4, 3, 7, 0.5, 2), item.id);
    assert.equal(outcome.result.file.path, path);
    assert.equal(outcome.result.file.exists, true);
    assert.equal(outcome.result.file.bytes, png.bytes.length);
    assert.equal(outcome.result.file.pathHost, "machine running Fusion");
    assert.equal(outcome.result.file.geometryVerified, false);
    assert.equal(outcome.result.parameters["pattern"], item.pattern);
    assert.equal(outcome.result.parameters["tileable"], item.tileable);
    assert.equal(
      outcome.result.sha256,
      createHash("sha256").update(png.bytes).digest("hex")
    );
    assert.equal(outcome.result.deterministic, true);

    const repeatedPath = join(fixtureDirectory, `${item.id}-repeat.png`);
    const repeated = runPython(
      prepare(inputFor(item, repeatedPath)).request.code
    );
    assert.equal(repeated.error, undefined, repeated.error);
    assert.deepEqual(readFileSync(repeatedPath), png.bytes);
  }
});

test("output target validation and overwrite permission precede parameter checks", () => {
  const waves = fixture.cases.find((item) => item.id === "waves-tiled");
  assert.ok(waves);

  const missingPath = runPython(prepare({ width: 0 }).request.code);
  assert.equal(missingPath.errorType, "ValueError");
  assert.match(missingPath.error ?? "", /Missing inputs: \['path'\]/);

  const unsupported = runPython(
    prepare({ path: "", unexpected: true }).request.code
  );
  assert.equal(unsupported.errorType, "ValueError");
  assert.match(unsupported.error ?? "", /unsupported inputs: \['unexpected'\]/);

  const relativePath = runPython(
    prepare(inputFor(waves, "relative.png", { width: 0 })).request.code
  );
  assert.equal(relativePath.errorType, "ValueError");
  assert.match(relativePath.error ?? "", /Use an absolute path/);

  const wrongSuffix = runPython(
    prepare(inputFor(waves, join(fixtureDirectory, "wrong.txt"), { width: 0 }))
      .request.code
  );
  assert.equal(wrongSuffix.errorType, "ValueError");
  assert.equal(wrongSuffix.error, "Expected extension: .png");

  const existingPath = join(fixtureDirectory, "existing.png");
  writeFileSync(existingPath, "keep until both permissions are explicit");
  const existingWithoutPermission = runPython(
    prepare(inputFor(waves, existingPath, { width: 0 })).request.code
  );
  assert.equal(existingWithoutPermission.errorType, "ValueError");
  assert.equal(
    existingWithoutPermission.error,
    "Existing output requires overwrite: true and confirm: true"
  );
  assert.equal(
    readFileSync(existingPath, "utf8"),
    "keep until both permissions are explicit"
  );

  const overwriteWithoutConfirm = runPython(
    prepare(
      inputFor(waves, existingPath, {
        overwrite: true,
        confirm: false,
        width: 0,
      })
    ).request.code
  );
  assert.equal(overwriteWithoutConfirm.errorType, "ValueError");
  assert.equal(
    overwriteWithoutConfirm.error,
    "This operation requires confirm: true"
  );
  assert.equal(
    readFileSync(existingPath, "utf8"),
    "keep until both permissions are explicit"
  );

  const overwrite = runPython(
    prepare(
      inputFor(waves, existingPath, {
        overwrite: true,
        confirm: true,
      })
    ).request.code
  );
  assert.equal(overwrite.error, undefined, overwrite.error);
  assert.equal(decodePng(existingPath).width, 4);
});

test("all input values retain their contract validation without writing on error", () => {
  const waves = fixture.cases.find((item) => item.id === "waves-tiled");
  assert.ok(waves);
  const invalidCases: readonly {
    readonly id: string;
    readonly data: JsonValue;
    readonly message: RegExp;
  }[] = [
    {
      id: "width-zero",
      data: inputFor(waves, join(fixtureDirectory, "width-zero.png"), {
        width: 0,
      }),
      message: /width\/height must be integers from 1 to 16384/,
    },
    {
      id: "height-fraction",
      data: inputFor(waves, join(fixtureDirectory, "height-fraction.png"), {
        height: 1.5,
      }),
      message: /width\/height must be integers from 1 to 16384/,
    },
    {
      id: "seed-fraction",
      data: inputFor(waves, join(fixtureDirectory, "seed-fraction.png"), {
        seed: 1.5,
      }),
      message: /seed must be an integer/,
    },
    {
      id: "amplitude-out-of-range",
      data: inputFor(waves, join(fixtureDirectory, "amplitude-range.png"), {
        amplitude: 1.01,
      }),
      message: /amplitude must be a finite number between 0 and 1/,
    },
    {
      id: "period-zero",
      data: inputFor(waves, join(fixtureDirectory, "period-zero.png"), {
        period: 0,
      }),
      message: /period must be a positive pixel count/,
    },
    {
      id: "unknown-pattern",
      data: inputFor(waves, join(fixtureDirectory, "unknown-pattern.png"), {
        pattern: "custom",
      }),
      message: /pattern must be one of strips, grooves, waves, noise/,
    },
    {
      id: "tileable-not-boolean",
      data: inputFor(waves, join(fixtureDirectory, "bad-tileable.png"), {
        tileable: 1,
      }),
      message: /tileable must be boolean/,
    },
  ];

  for (const item of invalidCases) {
    const path = (item.data as Record<string, JsonValue>)["path"];
    if (typeof path !== "string")
      throw new Error("Fixture path is not a string");
    const outcome = runPython(prepare(item.data).request.code);
    assert.equal(outcome.errorType, "ValueError", item.id);
    assert.match(outcome.error ?? "", item.message, item.id);
    assert.throws(() => readFileSync(path));
  }

  const missingParent = join(fixtureDirectory, "does-not-exist", "out.png");
  const missingParentResult = runPython(
    prepare(inputFor(waves, missingParent)).request.code
  );
  assert.equal(missingParentResult.errorType, "ValueError");
  assert.equal(
    missingParentResult.error,
    "Output parent directory must already exist on the Fusion machine"
  );
});

test("an exact target mismatch prevents the caller from writing its file", () => {
  const waves = fixture.cases.find((item) => item.id === "waves-tiled");
  assert.ok(waves);
  const path = join(fixtureDirectory, "identity-guard.png");
  const prepared = prepare(inputFor(waves, path));
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode ?? "capture",
    prepared.request.activateDocument ?? true,
    prepared.request.documentBinding
  );
  const outcome = runPython(native.code, "changed-document-identity", true);
  assert.equal(outcome.errorType, "ValueError");
  assert.equal(outcome.error, "DOCUMENT_IDENTITY_MISMATCH");
  assert.throws(() => readFileSync(path));
});
