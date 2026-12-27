import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/animation-sequence";
import type {
  CadMethodBuildInput,
  PreparedCadOperation,
} from "../src/cad/types";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { decodeBrokerIpcRequest } from "../src/ipc/protocol";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import type { CadObservedRoot } from "../src/cad/observed-advance";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Animation sequence offline fixture",
  creationId: "animation-sequence-owned",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const pythonAdmission = createPythonAdmission({
  typingRoot: join(sourceRoot, "runtime/python/typing"),
});

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "animation.sequence",
    data,
    document,
    requestId: "animation-sequence-offline",
  });

const cameraTrack: JsonValue = {
  type: "camera",
  phase: "intro",
  from: {
    eye: ["0 cm", "0 cm", "30 cm"],
    target: ["0 cm", "0 cm", "0 cm"],
    up: [0, 0, 1],
  },
  to: {
    eye: ["10 cm", "0 cm", "30 cm"],
    target: ["0 cm", "0 cm", "0 cm"],
    up: [0, 0, 1],
  },
};

const sequence = (
  tracks: readonly JsonValue[],
  additions: Record<string, JsonValue> = {}
): JsonValue => ({
  schemaVersion: 1,
  tracks,
  duration: "2 s",
  fps: 4,
  ...additions,
});

const moduleSymbols = (source: string): readonly string[] => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `import ast, json, sys
tree = ast.parse(sys.stdin.read())
symbols = []
for node in tree.body:
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
        symbols.append(node.name)
    elif isinstance(node, ast.Import):
        symbols.extend(alias.asname or alias.name.split('.')[0] for alias in node.names)
    elif isinstance(node, ast.ImportFrom):
        symbols.extend(alias.asname or alias.name for alias in node.names)
print(json.dumps(sorted(symbols)))`,
    ],
    { encoding: "utf8", input: source, timeout: 15_000 }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const assertPayloadSymbols = (
  prepared: ReturnType<typeof prepare>,
  expected: readonly string[]
): void => {
  assert.deepEqual(moduleSymbols(prepared.request.code), [...expected].sort());
};

const offlineHarness = (
  code: string,
  native = false,
  aliasValues: Readonly<Record<string, string>> = {}
): string => String.raw`
import contextlib, io, json, math, re, sys, types

alias_values = json.loads(${JSON.stringify(JSON.stringify(aliasValues))})
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

class Items:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

class UnitsManager:
    def isValidExpression(self, expression, units):
        text = expression.strip()
        if units == "cm/cm":
            return not any(unit in text for unit in ("cm", "mm", "rad", "deg"))
        if units == "cm":
            return text.endswith(("cm", "mm"))
        if units == "rad":
            return text.endswith(("rad", "deg"))
        return False
    def evaluateExpression(self, expression, units):
        match = re.fullmatch(r"\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(cm|mm|rad|deg)\s*", expression)
        if match is None:
            raise ValueError("unsupported offline expression")
        value = float(match.group(1))
        unit = match.group(2)
        if units == "cm" and unit == "mm":
            return value / 10
        if units == "rad" and unit == "deg":
            return value * math.pi / 180
        return value

root_component = types.SimpleNamespace(
    entityToken="root-token",
    name="Root",
)
matrix_values = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 3, 0, 0, 0, 1]
occurrence = types.SimpleNamespace(
    objectType="adsk::fusion::Occurrence",
    entityToken="occ-token",
    name="Occurrence1",
    fullPathName="Root:Occurrence1",
    component=root_component,
    transform2=types.SimpleNamespace(asArray=lambda: list(matrix_values)),
)
root_component.allOccurrences = Items([occurrence])
class Attributes:
    def itemByName(self, group, name):
        if name not in alias_values:
            return None
        return types.SimpleNamespace(value=alias_values[name])
root_component.attributes = Attributes()

class Design:
    def __init__(self):
        self.parentDocument = None
        self.rootComponent = root_component
        self.unitsManager = UnitsManager()
    def findEntityByToken(self, token):
        return [occurrence] if token == "occ-token" else []

design = Design()
adsk.fusion.Design = types.SimpleNamespace(cast=lambda value: value if value is design else None)

class Document:
    def __init__(self, name, creation_id, product):
        self.name = name
        self.creationId = creation_id
        self.isValid = True
        self.products = types.SimpleNamespace(
            itemByProductType=lambda kind: product if kind == "DesignProductType" else None
        )
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.saved = False
        self.saveCalls = 0
        self.closeFlags = []
    def close(self, save_changes):
        self.closeFlags.append(save_changes)
        self.saved = self.saved or save_changes
        self.isValid = False

target = Document(
    "Animation sequence offline fixture",
    "animation-sequence-owned",
    design,
)
design.parentDocument = target
peer = Document("Peer", "peer-document", types.SimpleNamespace())
app = types.SimpleNamespace(
    documents=Items([peer, target]),
    activeDocument=peer,
)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)

before = {
    "target": (target.name, target.creationId, target.isValid),
    "peer": (peer.name, peer.creationId, peer.isValid),
    "matrix": list(matrix_values),
    "active": app.activeDocument.creationId,
}
captured = io.StringIO()
scope = {"__swarm_document__": target}
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(${JSON.stringify(code)}, "<animation-sequence-offline>", "exec"), scope)
    result = json.loads(captured.getvalue())
    receipt = json.loads(scope["_mcp_result"]) if ${native ? "True" : "False"} else None
    outcome = {"result": result, "receipt": receipt}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}

after = {
    "target": (target.name, target.creationId, target.isValid),
    "peer": (peer.name, peer.creationId, peer.isValid),
    "matrix": list(matrix_values),
    "active": app.activeDocument.creationId,
    "saveCalls": target.saveCalls,
    "saved": target.saved,
}
if target.isValid and target.creationId == "animation-sequence-owned":
    target.close(False)
outcome["before"] = before
outcome["after"] = after
outcome["closeFlags"] = target.closeFlags
outcome["closed"] = not target.isValid
print(json.dumps(outcome))
`;

const runPython = (
  code: string,
  native = false,
  aliasValues: Readonly<Record<string, string>> = {}
) =>
  spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", offlineHarness(code, native, aliasValues)],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 8 * 1024 * 1024 }
  );

test("animation.sequence is registered as one public read-only CAD method", () => {
  const methods = loadCadMethodModules(
    resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "animation.sequence")
      .length,
    1
  );
  assert.equal(
    methods.some((method) => method.operation === "animation.export"),
    false
  );
  assert.equal(cadMethod.activateDocument, false);
  assert.equal(cadMethod.documentBinding, "__swarm_document__");
});

test("animation.sequence emits exact per-input track and easing closures", () => {
  const camera = prepare(
    sequence(
      [
        cameraTrack,
        { type: "visibility", phase: "reveal", ref: "Sketch1", visible: false },
      ],
      {
        phases: ["intro", "reveal"],
      }
    )
  );
  assertPayloadSymbols(camera, [
    "_ANIMATION_SEQUENCE_LIMITATIONS",
    "_animation_sequence",
    "_animation_sequence_camera",
    "_animation_sequence_cast",
    "_animation_sequence_dimension",
    "_animation_sequence_direction",
    "_animation_sequence_ease_linear",
    "_animation_sequence_lerp",
    "_animation_sequence_point",
    "_animation_sequence_ref_key",
    "_animation_sequence_visibility",
    "_animation_sequence_design",
    "json",
    "math",
    "re",
    "TYPE_CHECKING",
  ]);
  assert.doesNotMatch(
    camera.request.code,
    /animation\.export|def _animation_sequence_occurrence\(|def _animation_sequence_section\(/
  );

  const rotation = prepare(
    sequence([
      {
        type: "joint",
        ref: { token: "joint-token" },
        rotation: { from: "0 deg", to: "90 deg" },
      },
    ])
  );
  assertPayloadSymbols(rotation, [
    "_ANIMATION_SEQUENCE_LIMITATIONS",
    "_animation_sequence",
    "_animation_sequence_cast",
    "_animation_sequence_dimension",
    "_animation_sequence_ease_linear",
    "_animation_sequence_joint",
    "_animation_sequence_joint_rotation",
    "_animation_sequence_ref_key",
    "_animation_sequence_design",
    "json",
    "math",
    "re",
    "TYPE_CHECKING",
  ]);
  assert.doesNotMatch(rotation.request.code, /_animation_sequence_joint_slide/);
  assert.doesNotMatch(rotation.request.code, /_animation_sequence_point\(/);
  assert.doesNotMatch(
    rotation.request.code,
    /_animation_sequence_occurrence\(/
  );

  const slide = prepare(
    sequence(
      [
        {
          type: "joint",
          ref: { token: "joint-token" },
          slide: { from: "0 mm", to: "20 mm" },
        },
      ],
      { easing: "easeOut" }
    )
  );
  assertPayloadSymbols(slide, [
    "_ANIMATION_SEQUENCE_LIMITATIONS",
    "_animation_sequence",
    "_animation_sequence_cast",
    "_animation_sequence_dimension",
    "_animation_sequence_ease_out",
    "_animation_sequence_joint",
    "_animation_sequence_joint_slide",
    "_animation_sequence_ref_key",
    "_animation_sequence_design",
    "json",
    "math",
    "re",
    "TYPE_CHECKING",
  ]);
  assert.doesNotMatch(slide.request.code, /_animation_sequence_joint_rotation/);
  assert.doesNotMatch(slide.request.code, /_animation_sequence_ease_linear/);

  const section = prepare(
    sequence([{ type: "section", name: "Cut", isLightBulbOn: false }])
  );
  assertPayloadSymbols(section, [
    "_ANIMATION_SEQUENCE_LIMITATIONS",
    "_animation_sequence",
    "_animation_sequence_cast",
    "_animation_sequence_section",
    "json",
    "math",
    "TYPE_CHECKING",
  ]);
  assert.doesNotMatch(
    section.request.code,
    /_animation_sequence_design|import re/
  );
  assert.doesNotMatch(section.request.code, /_animation_sequence_ease_/);
});

test("animation.sequence occurrence tracks retain exact-token readback and manifest semantics", () => {
  const prepared = prepare(
    sequence(
      [
        {
          type: "occurrence",
          ref: {
            token: "occ-token",
            kind: "occurrence",
            path: "Root:Occurrence1",
          },
          axis: [0, 0, 1],
          distance: "20 mm",
        },
        {
          type: "section",
          phase: "finish",
          name: "Cut",
          isLightBulbOn: false,
        },
      ],
      { phases: ["finish"], easing: "smoothstep" }
    )
  );
  assertPayloadSymbols(prepared, [
    "_ANIMATION_SEQUENCE_LIMITATIONS",
    "_animation_sequence",
    "_animation_sequence_cast",
    "_animation_sequence_direction",
    "_animation_sequence_dimension",
    "_animation_sequence_ease_smoothstep",
    "_animation_sequence_occurrence",
    "_animation_sequence_occurrence_apply",
    "_animation_sequence_occurrence_reference",
    "_animation_sequence_ref_key",
    "_animation_sequence_section",
    "_animation_sequence_design",
    "json",
    "math",
    "re",
    "TYPE_CHECKING",
  ]);
  assert.doesNotMatch(
    prepared.request.code,
    /_animation_sequence_camera\(|_animation_sequence_joint\(/
  );

  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", offlineHarness(prepared.request.code)],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 8 * 1024 * 1024 }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const outcome = JSON.parse(result.stdout) as {
    errorType?: string;
    error?: string;
    result?: {
      frameCount: number;
      frames: readonly {
        occurrences: Readonly<Record<string, readonly number[]>>;
        sections: Readonly<Record<string, boolean>>;
      }[];
      nativeStoryboardActionsCreated: boolean;
    };
    before: { matrix: readonly number[]; active: string };
    after: {
      matrix: readonly number[];
      active: string;
      saveCalls: number;
      saved: boolean;
    };
    closeFlags: readonly boolean[];
    closed: boolean;
  };
  assert.equal(outcome.errorType, undefined, outcome.error);
  assert.equal(outcome.result?.frameCount, 9);
  assert.deepEqual(
    outcome.result?.frames[0]?.occurrences["occ-token"],
    [0, 0, 3]
  );
  assert.deepEqual(
    outcome.result?.frames.at(-1)?.occurrences["occ-token"],
    [0, 0, 5]
  );
  assert.equal(outcome.result?.frames.at(-1)?.sections["Cut"], false);
  assert.equal(outcome.result?.nativeStoryboardActionsCreated, false);
  assert.deepEqual(outcome.before.matrix, outcome.after.matrix);
  assert.equal(outcome.before.active, "peer-document");
  assert.equal(outcome.after.active, "peer-document");
  assert.equal(outcome.after.saveCalls, 0);
  assert.equal(outcome.after.saved, false);
  assert.deepEqual(outcome.closeFlags, [false]);
  assert.equal(outcome.closed, true);
});

const observedRoot = (data: JsonValue, requestId: string): CadObservedRoot => ({
  clientId: "animation-sequence-observed-client",
  requestId,
  buildId: "animation-sequence-build",
  input: { operation: "animation.sequence", data, document },
});

const aliasObservation = (
  aliases: Readonly<Record<string, string | null>>
): JsonValue => ({
  stdout: JSON.stringify({
    version: 1,
    document,
    aliases,
  }),
  stderr: "",
  returnValue: null,
});

const observedPlanner = () => {
  const createPlanner = cadMethod.createObservedPlanner;
  assert.ok(
    createPlanner,
    "non-token occurrence refs require observed planning"
  );
  return createPlanner({
    sourceRoot,
    build: createCadObservedBuildFence("animation-sequence-build"),
  });
};

type PreparedObservedAdmission = {
  readonly request: PreparedCadOperation["request"];
  readonly typeCheckPrelude?: string;
};

const strictAdmit = async (
  prepared: PreparedObservedAdmission,
  requirePrelude = true
) => {
  if (requirePrelude) assert.ok(prepared.typeCheckPrelude);
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const checked = await pythonAdmission.check(
    pythonAdmission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
};

test("animation.sequence observes object and string names with only their resolver", async () => {
  const planner = observedPlanner();
  let nameSymbols: readonly string[] | undefined;
  for (const { label, ref } of [
    { label: "object", ref: { kind: "occurrence", name: "Occurrence1" } },
    { label: "string", ref: "Occurrence1" },
  ]) {
    const root = observedRoot(
      sequence([
        {
          type: "occurrence",
          ref,
          axis: [0, 0, 1],
          distance: "2 cm",
        },
      ]),
      `animation-sequence-occurrence-name-${label}`
    );
    const first = planner.next(root, []);
    assert.equal(first.kind, "observe");
    assert.match(first.prepared.request.code, /"Occurrence1"/);
    assert.match(first.prepared.request.code, /assert_identity/);
    assert.doesNotMatch(first.prepared.request.code, /reference_query_variant/);

    const final = planner.next(root, [aliasObservation({ Occurrence1: null })]);
    assert.equal(final.kind, "execute");
    assert.match(
      final.prepared.request.code,
      /def _cad_basic_reference_name_candidates_occurrences\(/
    );
    assert.match(
      final.prepared.request.code,
      /_animation_sequence_occurrence_resolved/
    );
    assert.match(
      final.prepared.request.code,
      /_cad_basic_reference_name_absent_snapshot/
    );
    assert.doesNotMatch(
      final.prepared.request.code,
      /_reference_query_variant_/
    );
    assert.doesNotMatch(
      final.prepared.request.code,
      /def _animation_sequence_occurrence\(/
    );
    const symbols = moduleSymbols(final.prepared.request.code);
    if (nameSymbols === undefined) nameSymbols = symbols;
    else assert.deepEqual(symbols, nameSymbols);

    const result = runPython(final.prepared.request.code);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const outcome = JSON.parse(result.stdout) as {
      errorType?: string;
      error?: string;
      result?: {
        frames: readonly {
          occurrences: Readonly<Record<string, readonly number[]>>;
        }[];
      };
    };
    assert.equal(outcome.errorType, undefined, outcome.error);
    assert.deepEqual(
      outcome.result?.frames[0]?.occurrences["occ-token"],
      [0, 0, 3]
    );
    await strictAdmit(final.prepared);
  }
});

test("animation.sequence guards every step of an occurrence alias chain", async () => {
  const root = observedRoot(
    sequence([
      {
        type: "occurrence",
        ref: { kind: "occurrence", name: "AliasOccurrence" },
        axis: [0, 0, 1],
        distance: "2 cm",
      },
    ]),
    "animation-sequence-occurrence-alias-chain"
  );
  const planner = observedPlanner();
  const first = planner.next(root, []);
  assert.equal(first.kind, "observe");
  const aliasTarget = JSON.stringify({
    kind: "occurrence",
    name: "Occurrence1",
  });
  const second = planner.next(root, [
    aliasObservation({ AliasOccurrence: aliasTarget }),
  ]);
  assert.equal(second.kind, "observe");
  assert.match(second.prepared.request.code, /_cad_alias_assert_current/);
  await strictAdmit(second.prepared);
  const final = planner.next(root, [
    aliasObservation({ AliasOccurrence: aliasTarget }),
    aliasObservation({ Occurrence1: null }),
  ]);
  assert.equal(final.kind, "execute");
  assert.match(
    final.prepared.request.code,
    /_cad_basic_reference_name_present_snapshot/
  );
  assert.match(
    final.prepared.request.code,
    /_cad_basic_reference_name_absent_snapshot/
  );
  const result = runPython(final.prepared.request.code, false, {
    AliasOccurrence: aliasTarget,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const outcome = JSON.parse(result.stdout) as {
    errorType?: string;
    error?: string;
    result?: {
      frames: readonly {
        occurrences: Readonly<Record<string, readonly number[]>>;
      }[];
    };
  };
  assert.equal(outcome.errorType, undefined, outcome.error);
  assert.deepEqual(
    outcome.result?.frames.at(-1)?.occurrences["occ-token"],
    [0, 0, 5]
  );
  await strictAdmit(final.prepared);
});

test("animation.sequence composes an occurrence query and an observed query alias", async () => {
  const query = {
    kind: "occurrence",
    filters: { name: "Occurrence1" },
  };
  const queryInput = (reference: JsonValue): JsonValue =>
    sequence([
      {
        type: "occurrence",
        ref: reference,
        axis: [0, 0, 1],
        distance: "2 cm",
      },
    ]);

  const directRoot = observedRoot(
    queryInput({ query }),
    "animation-sequence-occurrence-query"
  );
  const planner = observedPlanner();
  const direct = planner.next(directRoot, []);
  assert.equal(direct.kind, "execute");
  assert.match(direct.prepared.request.code, /_reference_query_variant_0/);
  assert.match(
    direct.prepared.request.code,
    /Reference query changed after observed planning/
  );
  assert.doesNotMatch(
    direct.prepared.request.code,
    /_reference_query_filter_radius_reasons/
  );
  assert.doesNotMatch(
    direct.prepared.request.code,
    /def _cad_basic_reference_resolver\(/
  );
  assert.doesNotMatch(
    direct.prepared.request.code,
    /_cad_basic_reference_name_candidates_/
  );
  assert.doesNotMatch(
    direct.prepared.request.code,
    /def _animation_sequence_occurrence\(/
  );
  assert.match(
    direct.prepared.request.code,
    /def _animation_sequence_occurrence_resolved\(/
  );

  const aliasRoot = observedRoot(
    queryInput({ kind: "occurrence", name: "AliasOccurrence" }),
    "animation-sequence-occurrence-query-alias"
  );
  const aliasFirst = planner.next(aliasRoot, []);
  assert.equal(aliasFirst.kind, "observe");
  const alias = planner.next(aliasRoot, [
    aliasObservation({
      AliasOccurrence: JSON.stringify({ query }),
    }),
  ]);
  assert.equal(alias.kind, "execute");
  assert.match(
    alias.prepared.request.code,
    /_cad_basic_reference_name_present_snapshot/
  );
  assert.match(alias.prepared.request.code, /_reference_query_variant_0/);
  assert.match(
    alias.prepared.request.code,
    /def _cad_basic_reference_name_candidates_occurrences\(/
  );
  assert.doesNotMatch(
    alias.prepared.request.code,
    /_cad_basic_reference_name_candidates_bodies/
  );
  const result = runPython(alias.prepared.request.code, false, {
    AliasOccurrence: JSON.stringify({ query }),
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const outcome = JSON.parse(result.stdout) as {
    errorType?: string;
    error?: string;
    result?: {
      frames: readonly {
        occurrences: Readonly<Record<string, readonly number[]>>;
      }[];
    };
  };
  assert.equal(outcome.errorType, undefined, outcome.error);
  assert.deepEqual(
    outcome.result?.frames.at(-1)?.occurrences["occ-token"],
    [0, 0, 5]
  );

  for (const stage of [direct.prepared, aliasFirst.prepared, alias.prepared])
    await strictAdmit(stage);
});

test("animation.sequence observed name and query resolvers preserve occurrence manifests", () => {
  const root = observedRoot(
    sequence([
      {
        type: "occurrence",
        ref: {
          query: { kind: "occurrence", filters: { name: "Occurrence1" } },
        },
        axis: [0, 0, 1],
        distance: "2 cm",
      },
    ]),
    "animation-sequence-occurrence-query-offline"
  );
  const prepared = observedPlanner().next(root, []).prepared;
  const result = runPython(prepared.request.code);
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const outcome = JSON.parse(result.stdout) as {
    errorType?: string;
    error?: string;
    result?: {
      frames: readonly {
        occurrences: Readonly<Record<string, readonly number[]>>;
      }[];
    };
  };
  assert.equal(outcome.errorType, undefined, outcome.error);
  assert.deepEqual(
    outcome.result?.frames[0]?.occurrences["occ-token"],
    [0, 0, 3]
  );
  assert.deepEqual(
    outcome.result?.frames.at(-1)?.occurrences["occ-token"],
    [0, 0, 5]
  );
});

test("animation.sequence joint rotation and slide ranges interpolate in declared units", () => {
  const prepared = prepare(
    sequence(
      [
        {
          type: "joint",
          ref: { token: "joint-token" },
          rotation: { from: "0 deg", to: "90 deg" },
          slide: { from: "0 mm", to: "20 mm" },
        },
      ],
      { duration: "1 s", fps: 2, easing: "easeInOut" }
    )
  );
  const result = runPython(prepared.request.code);
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const outcome = JSON.parse(result.stdout) as {
    errorType?: string;
    error?: string;
    result?: {
      frames: readonly {
        joints: Readonly<Record<string, { rotation?: number; slide?: number }>>;
      }[];
    };
  };
  assert.equal(outcome.errorType, undefined, outcome.error);
  assert.equal(outcome.result?.frames[0]?.joints["joint-token"]?.rotation, 0);
  assert.equal(
    outcome.result?.frames[1]?.joints["joint-token"]?.rotation,
    0.785398163
  );
  assert.equal(outcome.result?.frames[1]?.joints["joint-token"]?.slide, 1);
  assert.equal(
    outcome.result?.frames.at(-1)?.joints["joint-token"]?.rotation,
    1.570796327
  );
  assert.equal(outcome.result?.frames.at(-1)?.joints["joint-token"]?.slide, 2);
});

test("animation.sequence combined track payload passes strict Python admission", async () => {
  await strictAdmit(
    prepare(
      sequence(
        [
          cameraTrack,
          {
            type: "joint",
            phase: "reveal",
            ref: { token: "joint-token" },
            rotation: { from: "0 deg", to: "90 deg" },
            slide: { from: "0 mm", to: "20 mm" },
          },
          {
            type: "occurrence",
            phase: "reveal",
            ref: { token: "occ-token", kind: "occurrence" },
            axis: [0, 0, 1],
            distance: "2 cm",
          },
          {
            type: "visibility",
            phase: "reveal",
            ref: "Sketch1",
            visible: false,
          },
          { type: "section", name: "Cut", isLightBulbOn: false },
        ],
        { phases: ["intro", "reveal"] }
      )
    ),
    false
  );
});

test("animation.sequence offline qualification binds caller, Native, and RPC hashes without a live grant", async () => {
  const prepared = prepare(
    sequence(
      [
        cameraTrack,
        { type: "visibility", phase: "reveal", ref: "Sketch1", visible: false },
      ],
      { phases: ["intro", "reveal"] }
    )
  );
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  const callerHash = createHash("sha256")
    .update(prepared.request.code, "utf8")
    .digest("hex");
  const nativeHash = createHash("sha256")
    .update(native.code, "utf8")
    .digest("hex");
  const clientId = "animation-sequence-offline-client";
  const rpcPayload = `${JSON.stringify({
    version: 1,
    method: "submit",
    clientId,
    input: prepared.request,
  })}\n`;
  const rpcHash = createHash("sha256").update(rpcPayload, "utf8").digest("hex");
  const decoded = decodeBrokerIpcRequest(JSON.parse(rpcPayload));
  assert.equal(decoded.method, "submit");
  if (decoded.method !== "submit")
    throw new Error("expected Native submit payload");
  assert.equal(decoded.input.code, prepared.request.code);
  assert.equal(prepared.sourceHash, callerHash);
  assert.equal(native.sourceHash, callerHash);
  assert.equal(native.wireHash, nativeHash);
  assert.ok(native.code.includes(JSON.stringify(prepared.request.code)));
  assert.equal(
    nativeHash,
    createHash("sha256").update(native.code).digest("hex")
  );
  assert.notEqual(rpcHash, callerHash);

  const rpcEvidence = {
    caller: { algorithm: "sha256", hash: callerHash },
    native: { algorithm: "sha256", hash: nativeHash },
    rpc: { algorithm: "sha256", hash: rpcHash },
  } as const;
  const liveQualification = {
    status: "PENDING",
    approved: false,
    grantBinding: null,
  } as const;
  assert.deepEqual(Object.keys(rpcEvidence).sort(), [
    "caller",
    "native",
    "rpc",
  ]);
  assert.equal(liveQualification.status, "PENDING");
  assert.equal(liveQualification.approved, false);
  assert.equal(liveQualification.grantBinding, null);

  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", offlineHarness(native.code, true)],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 8 * 1024 * 1024 }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const outcome = JSON.parse(result.stdout) as {
    errorType?: string;
    error?: string;
    result?: {
      documentIdentity: { creationId: string; name: string };
      frames: readonly {
        camera: { eye: readonly number[] } | null;
        visibility: Readonly<Record<string, boolean>>;
      }[];
      phaseSchedule: readonly { name: string }[];
      nativeStoryboardActionsCreated: boolean;
    };
    receipt?: {
      document: { creationId: string; name: string };
      returnValue: null;
    };
    before: { target: readonly unknown[]; peer: readonly unknown[] };
    after: {
      target: readonly unknown[];
      peer: readonly unknown[];
      active: string;
      saveCalls: number;
      saved: boolean;
    };
    closeFlags: readonly boolean[];
    closed: boolean;
  };
  assert.equal(outcome.errorType, undefined, outcome.error);
  assert.deepEqual(outcome.result?.documentIdentity, {
    creationId: document.creationId,
    name: document.name,
  });
  assert.deepEqual(outcome.receipt?.document, {
    creationId: document.creationId,
    name: document.name,
  });
  assert.equal(outcome.receipt?.returnValue, null);
  assert.deepEqual(
    outcome.result?.phaseSchedule.map(({ name }) => name),
    ["intro", "reveal"]
  );
  assert.deepEqual(outcome.result?.frames[0]?.camera?.eye, [0, 0, 30]);
  assert.deepEqual(outcome.result?.frames.at(-1)?.camera?.eye, [10, 0, 30]);
  assert.deepEqual(outcome.result?.frames[0]?.visibility, {});
  assert.deepEqual(outcome.result?.frames.at(-1)?.visibility, {
    Sketch1: false,
  });
  assert.equal(outcome.result?.nativeStoryboardActionsCreated, false);
  assert.deepEqual(outcome.before.target, [
    "Animation sequence offline fixture",
    "animation-sequence-owned",
    true,
  ]);
  assert.deepEqual(outcome.before.peer, ["Peer", "peer-document", true]);
  assert.equal(outcome.after.active, "peer-document");
  assert.equal(outcome.after.saveCalls, 0);
  assert.equal(outcome.after.saved, false);
  assert.deepEqual(outcome.closeFlags, [false]);
  assert.equal(outcome.closed, true);

  const admission = createPythonAdmission({
    typingRoot: join(sourceRoot, "runtime/python/typing"),
  });
  const sdkPointer = join(sourceRoot, "runtime/python/typing/current.json");
  if (existsSync(sdkPointer)) {
    await admission.check(admission.prepare(native.admissionCode));
  } else {
    await assert.rejects(
      admission.check(admission.prepare(native.admissionCode)),
      (error: unknown) => {
        assert.ok(error !== null && typeof error === "object");
        const blocked = error as {
          readonly notStarted?: boolean;
          readonly userScriptSubmitted?: boolean;
          readonly mayHaveMutated?: boolean;
          readonly code?: string;
        };
        assert.equal(blocked.code, "PYTHON_CHECK_REJECTED");
        assert.equal(blocked.notStarted, true);
        assert.equal(blocked.userScriptSubmitted, false);
        assert.equal(blocked.mayHaveMutated, false);
        return true;
      }
    );
  }
});

test("animation.sequence rejects unqualified occurrence refs and invalid declared inputs before preparation", () => {
  assert.throws(
    () =>
      prepare(
        sequence([
          {
            type: "occurrence",
            ref: "Occurrence1",
            axis: [0, 0, 1],
            distance: "2 cm",
          },
        ])
      ),
    /host-owned observed planning/
  );
  const invalidCases: readonly {
    readonly data: JsonValue;
    readonly reason: RegExp;
  }[] = [
    { data: sequence([]), reason: /tracks must be a nonempty array/ },
    { data: sequence([{ type: "unknown" }]), reason: /track type/ },
    {
      data: sequence([{ type: "camera" }], { fps: 0 }),
      reason: /fps must be a positive integer/,
    },
    {
      data: sequence([{ type: "joint", ref: { token: "j1" } }]),
      reason: /joint tracks require rotation and\/or slide ranges/,
    },
    {
      data: sequence([
        {
          type: "occurrence",
          ref: { token: "o1" },
          axis: [0, 0, 0],
          distance: "1 mm",
        },
      ]),
      reason: /axis must be three finite unitless numbers and nonzero/,
    },
    {
      data: sequence([{ type: "visibility", ref: "Sketch1", visible: 1 }]),
      reason: /visibility tracks require ref and a boolean visible/,
    },
    {
      data: sequence([
        { type: "section", name: "Cut", isLightBulbOn: "false" },
      ]),
      reason: /section tracks require name and a boolean isLightBulbOn/,
    },
  ];
  for (const { data, reason } of invalidCases)
    assert.throws(() => prepare(data), reason);
});

test("animation.sequence exact-payload oracle detects a missing required helper and an injected sibling helper", () => {
  const camera = prepare(sequence([cameraTrack], { phases: ["intro"] }));
  const sourcePath = join(sourceRoot, "src/cad/methods/animation-sequence.py");
  const original = readFileSync(sourcePath, "utf8");
  const withoutPoint = original.replace(
    /def _animation_sequence_point\([\s\S]*?(?=\n\ndef )/,
    ""
  );
  assert.notEqual(withoutPoint, original);

  const temporaryRoot = mkdtempSync(
    join(tmpdir(), "animation-sequence-mutation-")
  );
  try {
    const copy = (relativePath: string) => {
      const target = join(temporaryRoot, relativePath);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(sourceRoot, relativePath), target);
      return target;
    };
    copy("src/cad/payload_definitions.py");
    const mutatedSourcePath = copy("src/cad/methods/animation-sequence.py");
    copy("src/cad/methods/shared/document.py");
    writeFileSync(mutatedSourcePath, withoutPoint);
    const missingHelperRuntime = createCadRuntime({
      sourceRoot: temporaryRoot,
      methods: [cadMethod],
    });
    assert.throws(
      () =>
        missingHelperRuntime.prepare({
          operation: "animation.sequence",
          data: sequence([cameraTrack], { phases: ["intro"] }),
          document,
        }),
      /Expected one unambiguous canonical definition: _animation_sequence_point/
    );
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }

  const withSiblingRoot = {
    ...cadMethod,
    roots: (input: CadMethodBuildInput) => [
      ...(typeof cadMethod.roots === "function"
        ? cadMethod.roots(input)
        : cadMethod.roots),
      "_animation_sequence_section",
    ],
  };
  const siblingRuntime = createCadRuntime({
    sourceRoot,
    methods: [withSiblingRoot],
  });
  const siblingPrepared = siblingRuntime.prepare({
    operation: "animation.sequence",
    data: sequence([cameraTrack], { phases: ["intro"] }),
    document,
  });
  assert.notDeepEqual(
    moduleSymbols(siblingPrepared.request.code),
    moduleSymbols(camera.request.code)
  );
  assert.throws(() =>
    assertPayloadSymbols(siblingPrepared, moduleSymbols(camera.request.code))
  );
  assert.match(
    siblingPrepared.request.code,
    /def _animation_sequence_section\(/
  );
  assert.doesNotMatch(camera.request.code, /def _animation_sequence_section\(/);
});
