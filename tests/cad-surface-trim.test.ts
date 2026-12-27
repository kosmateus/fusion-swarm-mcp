import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/surface-trim";
import type { CadMethodBuildInput, CadMethodModule } from "../src/cad/types";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

interface OracleCase {
  readonly input: JsonValue;
  readonly result: Record<string, unknown>;
  readonly trace: readonly string[];
}

const sourceRoot = resolve(__dirname, "../..");
const oracle = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/surface-trim/oracle.json"),
    "utf8"
  )
) as {
  readonly document: DocumentPin;
  readonly cases: Readonly<Record<string, OracleCase>>;
};
const document = oracle.document;
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

const pythonHarness = String.raw`
import contextlib, io, json, sys, types

request = json.load(sys.stdin)
parameters = request.get("parameters", {})
trace = []
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")

class Collection:
    def __init__(self, values=()):
        self.values = list(values)
        self.count = len(self.values)
    def item(self, index):
        return self.values[index]

class Entity:
    def __init__(self, kind, name, token):
        self.objectType = "adsk::fusion::" + kind
        self.name, self.entityToken = name, token
        self.assemblyContext = None

class BRepBody(Entity):
    def __init__(self, name, token, component):
        super().__init__("BRepBody", name, token)
        self.parentComponent, self.faces = component, Collection()
    @staticmethod
    def cast(value):
        return value if isinstance(value, BRepBody) else None

class BRepFace(Entity):
    def __init__(self, name, token, body):
        super().__init__("BRepFace", name, token)
        self.body = body
    @staticmethod
    def cast(value):
        return value if isinstance(value, BRepFace) else None

class ConstructionPlane(Entity):
    def __init__(self, name, token, component):
        super().__init__("ConstructionPlane", name, token)
        self.component = component
    @staticmethod
    def cast(value):
        return value if isinstance(value, ConstructionPlane) else None

class SketchCurve(Entity):
    def __init__(self, name, token, sketch):
        super().__init__("SketchLine", name, token)
        self.parentSketch = sketch
    @staticmethod
    def cast(value):
        if isinstance(value, Entity) and value.objectType.split("::")[-1].startswith("Sketch") and value.objectType.split("::")[-1] != "SketchPoint":
            return value
        return None

class Sketch(Entity):
    def __init__(self, component, curves=()):
        self.parentComponent = component
        self.sketchCurves = Collection(curves)
    @staticmethod
    def cast(value):
        return value if isinstance(value, Sketch) else None

class Cell:
    def __init__(self, index):
        self.index, self._selected = index, False
    @property
    def isSelected(self):
        return self._selected
    @isSelected.setter
    def isSelected(self, value):
        self._selected = value
        if value:
            trace.append("select:" + str(self.index))

class TrimFeatureInput:
    def __init__(self, tool, count):
        self.tool = tool
        self.bRepCells = Collection(Cell(index) for index in range(count))
    def cancel(self):
        trace.append("cancel")
        return parameters.get("cancelResult", True)

class TrimFeature(Entity):
    def __init__(self, tool):
        super().__init__("TrimFeature", "Trim feature", "trim-feature")
        self.bodies = Collection([BRepBody("Trimmed body", "trimmed-body", tool.component if isinstance(tool, ConstructionPlane) else tool.parentComponent)])
        self.healthState, self.errorOrWarningMessage = 0, ""

class TrimFeatures:
    def __init__(self):
        self.input_count = 0
    def createInput(self, tool):
        trace.append("createInput")
        counts = parameters.get("cellCounts", [2])
        count = counts[min(self.input_count, len(counts) - 1)]
        self.input_count += 1
        return TrimFeatureInput(tool, count)
    def add(self, inp):
        trace.append("add")
        return TrimFeature(inp.tool)

class Component:
    def __init__(self):
        self.name = "Root Component"
        self.bRepBodies = Collection()
        self.constructionPlanes = Collection()
        self.sketches = Collection()
        self.features = types.SimpleNamespace(trimFeatures=TrimFeatures())

root = Component()
root.xYConstructionPlane = ConstructionPlane("XY", "plane-xy", root)
root.xZConstructionPlane = ConstructionPlane("XZ", "plane-xz", root)
root.yZConstructionPlane = ConstructionPlane("YZ", "plane-yz", root)
body = BRepBody("Cutting body", "body-cut", root)
face = BRepFace("Cutting face", "face-cut", body)
body.faces = Collection([face])
curve = SketchCurve("Cutting curve", "curve-cut", None)
sketch = Sketch(root, [curve])
curve.parentSketch = sketch
root.bRepBodies = Collection([body])
root.constructionPlanes = Collection([root.xYConstructionPlane, root.xZConstructionPlane, root.yZConstructionPlane])
root.sketches = Collection([sketch])

class Design:
    def __init__(self):
        self.rootComponent = root
        self.tokens = {entity.entityToken: entity for entity in [
            body, face, curve, root.xYConstructionPlane, root.xZConstructionPlane, root.yZConstructionPlane
        ]}
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None
    def findEntityByToken(self, token):
        entity = self.tokens.get(token)
        return [] if entity is None else [entity]

design = Design()
class Products:
    def itemByProductType(self, kind):
        return design if kind == "DesignProductType" else None

class Document:
    def __init__(self):
        self.name = "Surface trim oracle"
        self.creationId = "surface-trim-oracle"
        self.isValid = parameters.get("documentValid", True)
        self.products = Products()
        self.allDocumentReferences = types.SimpleNamespace(count=0)

doc = Document()
class Documents(Collection):
    pass

app = types.SimpleNamespace(documents=Documents([doc]), activeDocument=None)
core.Application = types.SimpleNamespace(get=lambda: app)
fusion.Design = Design
fusion.BRepBody = BRepBody
fusion.BRepFace = BRepFace
fusion.ConstructionPlane = ConstructionPlane
fusion.SketchCurve = SketchCurve
fusion.Sketch = Sketch
adsk.core, adsk.fusion = core, fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

captured = io.StringIO()
outcome = {}
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(request["code"], "<surface-trim-native>", "exec"), {"__name__": "__main__"})
    outcome["result"] = json.loads(captured.getvalue())
except Exception as error:
    outcome["errorType"] = type(error).__name__
    outcome["error"] = str(error)
outcome["trace"] = trace
print(json.dumps(outcome))
`;

const prepare = (data: JsonValue, requestId = "surface-trim-offline") =>
  runtime.prepare({
    operation: "surface.trim",
    data,
    document,
    requestId,
  });

const runPython = (
  code: string,
  parameters: Readonly<Record<string, unknown>> = {}
): Record<string, unknown> => {
  const result = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["FMCAD_PYTHON"] ??
      "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({ code, parameters }),
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const selectedNative = (prepared: ReturnType<typeof prepare>) =>
  preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );

const checkAdmission = async (code: string): Promise<void> => {
  try {
    await admission.check(admission.prepare(code));
  } catch (error: unknown) {
    const detail =
      error instanceof Error && "pythonCheck" in error
        ? error.pythonCheck
        : error;
    throw new Error(JSON.stringify(detail, null, 2), { cause: error });
  }
};

const sourceFunctions = (source: string): string[] =>
  [
    ...source.matchAll(
      /^def (_(?:cad_document|surface_trim)_[A-Za-z_0-9]+)\(/gm
    ),
  ]
    .map((match) => match[1] ?? "")
    .sort();

const sourceClasses = (source: string): string[] =>
  [
    ...source.matchAll(
      /^\s*class (_(?:CadPin|CadProducts|SurfaceTrim)[A-Za-z_0-9]*)\(/gm
    ),
  ]
    .map((match) => match[1] ?? "")
    .sort();

const pythonFunction = (source: string, name: string): string => {
  const lines = source.split("\n");
  const start = lines.findIndex((line) =>
    line.trimStart().startsWith(`def ${name}(`)
  );
  if (start < 0) return "";
  const functionLine = lines[start];
  if (functionLine === undefined) return "";
  const indent = functionLine.length - functionLine.trimStart().length;
  const next = lines.findIndex(
    (line, index) =>
      index > start &&
      line.length - line.trimStart().length === indent &&
      line.trimStart().startsWith("def ")
  );
  return lines.slice(start, next < 0 ? undefined : next).join("\n");
};

test("surface.trim is registered as exactly one public CAD method", () => {
  const methods = loadCadMethodModules(
    resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "surface.trim").length,
    1
  );
});

test("surface.trim matches the independent plan and apply oracle through Caller and Native", async () => {
  const cases = ["origin_plan", "origin_apply"] as const;
  for (const name of cases) {
    const oracleCase = oracle.cases[name];
    assert.ok(oracleCase);
    const prepared = prepare(oracleCase.input, `surface-trim-${name}`);
    const caller = prepared.request.code;
    const native = selectedNative(prepared);

    assert.deepEqual(runPython(caller), {
      result: oracleCase.result,
      trace: oracleCase.trace,
    });
    assert.deepEqual(runPython(native.code), {
      result: oracleCase.result,
      trace: oracleCase.trace,
    });
    assert.equal(prepared.operation, "surface.trim");
    assert.equal(prepared.request.resultMode, "none");
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.equal(
      native.sourceHash,
      createHash("sha256").update(caller, "utf8").digest("hex")
    );
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code, "utf8").digest("hex")
    );
    assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
    assert.match(native.code, /_swarm_assert_target\(\)/);
    assert.match(native.code, /"returnValue": None/);
    assert.ok(native.code.includes(JSON.stringify(caller)));
    await checkAdmission(caller);
    await checkAdmission(native.admissionCode);
  }
});

test("surface.trim selects only the concrete reference resolver closure", () => {
  const planBase = [
    "_cad_document_design",
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
    "_surface_trim_assert_identity",
    "_surface_trim_blocked",
    "_surface_trim_cancel_plan",
    "_surface_trim_check_budget",
    "_surface_trim_contract",
    "_surface_trim_deadline",
    "_surface_trim_identity",
    "_surface_trim_items",
    "_surface_trim_ok",
    "_surface_trim_plan",
    "_surface_trim_ref",
  ];
  const withPlan = (...symbols: string[]) =>
    [...new Set([...planBase, ...symbols])].sort();
  const allOwners = [
    "_surface_trim_owner_body",
    "_surface_trim_owner_curve",
    "_surface_trim_owner_face",
    "_surface_trim_owner_plane",
  ];
  const expectedFunctions: Readonly<Record<string, readonly string[]>> = {
    "origin plane": withPlan("_surface_trim_origin_xz"),
    "named body": withPlan(
      "_surface_trim_owner_body",
      "_surface_trim_resolve_body_name",
      "_surface_trim_unique_tool"
    ),
    "untyped token": withPlan(
      ...allOwners,
      "_surface_trim_resolve_token_any",
      "_surface_trim_tool_kind",
      "_surface_trim_unique_tool"
    ),
    "named face": withPlan(
      "_surface_trim_owner_face",
      "_surface_trim_resolve_face_name",
      "_surface_trim_unique_tool"
    ),
    "named plane": withPlan("_surface_trim_origin_xz"),
    "named sketch curve": withPlan(
      "_surface_trim_owner_curve",
      "_surface_trim_resolve_curve_name",
      "_surface_trim_unique_tool"
    ),
    "untyped name": withPlan(
      ...allOwners,
      "_surface_trim_resolve_name_any",
      "_surface_trim_tool_kind",
      "_surface_trim_unique_tool"
    ),
    "protected input": [
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_surface_trim_assert_identity",
      "_surface_trim_blocked",
      "_surface_trim_contract",
      "_surface_trim_identity",
    ],
  };
  const cases = [
    {
      name: "origin plane",
      input: {
        schemaVersion: 1,
        frame: "component",
        tool: "XZ",
        mode: "plan",
      },
      includes: ["_surface_trim_origin_xz"],
      excludes: [
        "_surface_trim_origin_xy",
        "_surface_trim_origin_yz",
        "_surface_trim_resolve_name_any",
        "_surface_trim_resolve_token_any",
        "_surface_trim_owner_body",
        "_surface_trim_owner_face",
        "_surface_trim_owner_plane",
        "_surface_trim_owner_curve",
      ],
    },
    {
      name: "named body",
      input: {
        schemaVersion: 1,
        frame: "component",
        tool: { kind: "body", name: "Cutting body" },
        mode: "plan",
      },
      includes: ["_surface_trim_owner_body", "_surface_trim_resolve_body_name"],
      excludes: [
        "_surface_trim_resolve_name_any",
        "_surface_trim_resolve_token_any",
        "_surface_trim_owner_face",
        "_surface_trim_owner_plane",
        "_surface_trim_owner_curve",
      ],
    },
    {
      name: "untyped token",
      input: {
        schemaVersion: 1,
        frame: "component",
        tool: { token: "body-cut" },
        mode: "plan",
      },
      includes: [
        "_surface_trim_resolve_token_any",
        "_surface_trim_tool_kind",
        "_surface_trim_owner_body",
        "_surface_trim_owner_face",
        "_surface_trim_owner_plane",
        "_surface_trim_owner_curve",
      ],
      excludes: [
        "_surface_trim_resolve_name_any",
        "_surface_trim_resolve_body_name",
        "_surface_trim_resolve_face_name",
        "_surface_trim_resolve_plane_name",
        "_surface_trim_resolve_curve_name",
      ],
    },
    {
      name: "named face",
      input: {
        schemaVersion: 1,
        frame: "component",
        tool: { kind: "face", name: "Cutting face" },
        mode: "plan",
      },
      includes: ["_surface_trim_owner_face", "_surface_trim_resolve_face_name"],
      excludes: [
        "_surface_trim_resolve_name_any",
        "_surface_trim_resolve_token_any",
        "_surface_trim_owner_body",
        "_surface_trim_owner_plane",
        "_surface_trim_owner_curve",
      ],
    },
    {
      name: "named plane",
      input: {
        schemaVersion: 1,
        frame: "component",
        tool: { kind: "plane", name: "XZ" },
        mode: "plan",
      },
      includes: ["_surface_trim_origin_xz"],
      excludes: [
        "_surface_trim_resolve_name_any",
        "_surface_trim_resolve_token_any",
        "_surface_trim_owner_body",
        "_surface_trim_owner_face",
        "_surface_trim_owner_plane",
        "_surface_trim_owner_curve",
      ],
    },
    {
      name: "named sketch curve",
      input: {
        schemaVersion: 1,
        frame: "component",
        tool: { kind: "curve", name: "Cutting curve" },
        mode: "plan",
      },
      includes: [
        "_surface_trim_owner_curve",
        "_surface_trim_resolve_curve_name",
      ],
      excludes: [
        "_surface_trim_resolve_name_any",
        "_surface_trim_resolve_token_any",
        "_surface_trim_owner_body",
        "_surface_trim_owner_face",
        "_surface_trim_owner_plane",
      ],
    },
    {
      name: "untyped name",
      input: {
        schemaVersion: 1,
        frame: "component",
        tool: "Cutting curve",
        mode: "plan",
      },
      includes: [
        "_surface_trim_resolve_name_any",
        "_surface_trim_tool_kind",
        "_surface_trim_owner_body",
        "_surface_trim_owner_face",
        "_surface_trim_owner_plane",
        "_surface_trim_owner_curve",
      ],
      excludes: [
        "_surface_trim_resolve_token_any",
        "_surface_trim_resolve_body_name",
        "_surface_trim_resolve_face_name",
        "_surface_trim_resolve_plane_name",
        "_surface_trim_resolve_curve_name",
      ],
    },
    {
      name: "protected input",
      input: {
        schemaVersion: 1,
        frame: "component",
        tool: "XZ",
        mode: "plan",
        protected: ["Cutting body"],
      },
      includes: ["_surface_trim_blocked", "_surface_trim_contract"],
      excludes: [
        "_cad_document_design",
        "_surface_trim_plan",
        "_surface_trim_origin_xz",
        "_surface_trim_apply",
        "_surface_trim_deadline",
        "_surface_trim_time",
      ],
    },
  ] as const;

  for (const entry of cases) {
    const input = entry.input satisfies JsonValue;
    const prepared = prepare(input, `surface-trim-minimum-${entry.name}`);
    const caller = prepared.request.code;
    const functions = sourceFunctions(caller);
    assert.deepEqual(functions, expectedFunctions[entry.name], entry.name);
    assert.deepEqual(
      sourceClasses(caller),
      entry.name === "protected input"
        ? ["_CadPinDocument", "_CadPinDocumentReferences"]
        : [
            "_CadPinDocument",
            "_CadPinDocumentReferences",
            "_CadProducts",
            "_SurfaceTrimCollection",
            ...(entry.name === "named body"
              ? ["_SurfaceTrimBodyCaster"]
              : entry.name === "named face"
                ? ["_SurfaceTrimBodyCaster", "_SurfaceTrimFaceCaster"]
                : entry.name === "named sketch curve"
                  ? ["_SurfaceTrimCurveCaster", "_SurfaceTrimSketchCaster"]
                  : entry.name === "untyped token"
                    ? [
                        "_SurfaceTrimBodyCaster",
                        "_SurfaceTrimCurveCaster",
                        "_SurfaceTrimFaceCaster",
                        "_SurfaceTrimPlaneCaster",
                      ]
                    : entry.name === "untyped name"
                      ? [
                          "_SurfaceTrimBodyCaster",
                          "_SurfaceTrimCurveCaster",
                          "_SurfaceTrimFaceCaster",
                          "_SurfaceTrimPlaneCaster",
                          "_SurfaceTrimSketchCaster",
                        ]
                      : []),
          ].sort(),
      `${entry.name}: exact typing closure`
    );
    assert.deepEqual(
      caller.match(/^(?:import|from) .*$/gm) ?? [],
      entry.name === "protected input"
        ? [
            "from typing import TYPE_CHECKING",
            "import adsk.core",
            "import json",
          ]
        : [
            "from typing import TYPE_CHECKING",
            "from typing import cast as _cad_document_cast",
            "import adsk.fusion as _cad_document_fusion",
            "import time as _surface_trim_time",
            "import adsk.core",
            "import json",
          ],
      `${entry.name}: exact imports`
    );
    for (const symbol of entry.includes)
      assert.ok(
        functions.includes(symbol),
        `${entry.name}: required ${symbol}`
      );
    for (const symbol of entry.excludes)
      assert.ok(
        !functions.includes(symbol),
        `${entry.name}: unnecessary ${symbol}`
      );
    assert.doesNotMatch(
      caller,
      /_surface_(?:patch|stitch|extend|offset|check)/
    );
    assert.doesNotMatch(caller, /_SURFACE_EXTEND_ENUM|_surface_seam_measure/);
  }
});

test("surface.trim resolves each supported tool kind in Caller and Native", async () => {
  const cases: ReadonlyArray<{
    readonly name: string;
    readonly tool: JsonValue;
    readonly expected: {
      readonly token: string;
      readonly kind: string;
      readonly name: string;
    };
  }> = [
    {
      name: "body",
      tool: { kind: "body", name: "Cutting body" },
      expected: { token: "body-cut", kind: "BRepBody", name: "Cutting body" },
    },
    {
      name: "face",
      tool: { kind: "face", name: "Cutting face" },
      expected: { token: "face-cut", kind: "BRepFace", name: "Cutting face" },
    },
    {
      name: "plane",
      tool: { kind: "plane", name: "XZ" },
      expected: { token: "plane-xz", kind: "ConstructionPlane", name: "XZ" },
    },
    {
      name: "sketch curve",
      tool: { kind: "curve", name: "Cutting curve" },
      expected: {
        token: "curve-cut",
        kind: "SketchLine",
        name: "Cutting curve",
      },
    },
    {
      name: "untyped name",
      tool: "Cutting curve",
      expected: {
        token: "curve-cut",
        kind: "SketchLine",
        name: "Cutting curve",
      },
    },
    {
      name: "untyped token",
      tool: { token: "body-cut" },
      expected: { token: "body-cut", kind: "BRepBody", name: "Cutting body" },
    },
  ];

  for (const entry of cases) {
    const prepared = prepare(
      {
        schemaVersion: 1,
        frame: "component",
        tool: entry.tool,
        mode: "plan",
      },
      `surface-trim-resolver-${entry.name}`
    );
    const native = selectedNative(prepared);
    assert.equal(native.sourceHash, prepared.sourceHash, entry.name);
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code, "utf8").digest("hex"),
      entry.name
    );
    assert.ok(
      native.code.includes(JSON.stringify(prepared.request.code)),
      entry.name
    );
    for (const code of [prepared.request.code, native.code]) {
      const outcome = runPython(code);
      assert.deepEqual(outcome["trace"], ["createInput", "cancel"], entry.name);
      const result = outcome["result"];
      assert.ok(result !== null && typeof result === "object");
      const plan = (result as Record<string, unknown>)["plan"];
      assert.ok(plan !== null && typeof plan === "object");
      assert.deepEqual(
        (plan as Record<string, unknown>)["tool"],
        entry.expected,
        entry.name
      );
    }
    await checkAdmission(prepared.request.code);
    await checkAdmission(native.admissionCode);
  }
});

test("surface.trim blocks protected zones without starting a native trim input", () => {
  const prepared = prepare({
    schemaVersion: 1,
    frame: "component",
    tool: "XZ",
    mode: "plan",
    protected: ["Cutting body"],
  });
  for (const code of [prepared.request.code, selectedNative(prepared).code]) {
    const outcome = runPython(code);
    assert.deepEqual(outcome["trace"], []);
    const result = outcome["result"];
    assert.ok(result !== null && typeof result === "object");
    assert.equal((result as Record<string, unknown>)["status"], "blocked");
  }
});

test("surface.trim reference variants retain only their exact initializer and helper bodies", () => {
  const origin = prepare(oracle.cases["origin_plan"]!.input).request.code;
  assert.match(origin, /tool = _surface_trim_origin_xz\(root\)/);
  assert.doesNotMatch(origin, /_surface_trim_resolve_(?:name_any|token_any)/);
  assert.doesNotMatch(
    origin,
    /_surface_trim_owner_(?:body|face|plane|curve)\(/
  );

  const named = prepare({
    schemaVersion: 1,
    frame: "component",
    tool: { kind: "body", name: "Cutting body" },
    mode: "plan",
  }).request.code;
  const namedResolver = pythonFunction(
    named,
    "_surface_trim_resolve_body_name"
  );
  assert.match(namedResolver, /root\.bRepBodies/);
  assert.doesNotMatch(
    namedResolver,
    /\.faces|constructionPlanes|sketches|findEntityByToken/
  );
  assert.doesNotMatch(
    named,
    /def _surface_trim_resolve_(?:face|plane|curve)_name\(/
  );
  assert.doesNotMatch(named, /def _surface_trim_tool_kind\(/);

  const token = prepare({
    schemaVersion: 1,
    frame: "component",
    tool: { token: "body-cut" },
    mode: "plan",
  }).request.code;
  const tokenResolver = pythonFunction(
    token,
    "_surface_trim_resolve_token_any"
  );
  assert.match(tokenResolver, /design\.findEntityByToken\(token\)/);
  assert.match(tokenResolver, /_surface_trim_tool_kind\(entity, root\)/);
  assert.doesNotMatch(
    tokenResolver,
    /root\.(?:bRepBodies|sketches|constructionPlanes)/
  );
  assert.match(
    pythonFunction(token, "_surface_trim_owner_body"),
    /body\.parentComponent == root/
  );
  assert.match(
    pythonFunction(token, "_surface_trim_owner_face"),
    /face\.body\.parentComponent == root/
  );
  assert.match(
    pythonFunction(token, "_surface_trim_owner_plane"),
    /plane\.component == root/
  );
  assert.match(
    pythonFunction(token, "_surface_trim_owner_curve"),
    /curve\.parentSketch\.parentComponent == root/
  );
});

test("surface.trim preserves cancellation, stale-plan and document identity guards", () => {
  const plan = prepare(oracle.cases["origin_plan"]!.input);
  const nativePlan = selectedNative(plan);
  assert.deepEqual(runPython(nativePlan.code), {
    result: oracle.cases["origin_plan"]!.result,
    trace: ["createInput", "cancel"],
  });

  const applyInput = oracle.cases["origin_apply"]!.input;
  const stale = runPython(selectedNative(prepare(applyInput)).code, {
    cellCounts: [3],
  });
  assert.equal(stale["errorType"], "ValueError");
  assert.match(
    String(stale["error"]),
    /Cell count changed since the plan was made/
  );
  assert.deepEqual(stale["trace"], ["createInput", "cancel"]);

  const invalidDocument = runPython(
    prepare(oracle.cases["origin_plan"]!.input).request.code,
    { documentValid: false }
  );
  assert.equal(invalidDocument["errorType"], "RuntimeError");
  assert.match(
    String(invalidDocument["error"]),
    /Pinned document identity changed/
  );
  assert.deepEqual(invalidDocument["trace"], []);

  const invalidNativeDocument = runPython(
    selectedNative(prepare(oracle.cases["origin_plan"]!.input)).code,
    { documentValid: false }
  );
  assert.equal(invalidNativeDocument["errorType"], "ValueError");
  assert.deepEqual(invalidNativeDocument["trace"], []);
});

test("surface.trim rejects invalid contract inputs before compiling an SDK request", () => {
  const invalid: readonly [JsonValue, RegExp][] = [
    [null, /surface\.trim inputs must be an object/],
    [
      { schemaVersion: 1, frame: "component", tool: "XZ" },
      /Missing inputs: \[mode\]/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        tool: "XZ",
        mode: "plan",
        maxItems: null,
      },
      /Invalid maxItems budget/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        tool: "XZ",
        mode: "plan",
        budgetMs: 120001,
      },
      /Invalid budgetMs budget/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        tool: "XZ",
        mode: "plan",
        removeCells: [0],
      },
      /Plan mode cannot select cells/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        tool: "XZ",
        mode: "apply",
        plan: {},
        removeCells: [0, 0],
      },
      /Apply requires reviewed plan and unique removeCells/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        tool: { kind: "body", token: "body-cut", occurrence: "Root:1" },
        mode: "plan",
      },
      /unsupported fields: occurrence/,
    ],
  ];

  for (const [data, message] of invalid)
    assert.throws(() => prepare(data), message);
});

test("surface.trim rejects changed and out-of-plan cell selections with cancellation", () => {
  const input = oracle.cases["origin_apply"]!.input;
  const truncated = JSON.parse(JSON.stringify(input)) as Record<
    string,
    JsonValue
  >;
  const truncatedPlan = truncated["plan"];
  assert.ok(
    truncatedPlan !== null &&
      typeof truncatedPlan === "object" &&
      !Array.isArray(truncatedPlan)
  );
  const firstCell = (truncatedPlan as Record<string, JsonValue>)["cells"];
  assert.ok(Array.isArray(firstCell));
  (truncatedPlan as Record<string, JsonValue>)["cells"] = [firstCell[0]!];
  const staleSelection = runPython(selectedNative(prepare(truncated)).code, {
    cellCounts: [2],
  });
  assert.equal(staleSelection["errorType"], "ValueError");
  assert.match(String(staleSelection["error"]), /outside the planned cells/);
  assert.deepEqual(staleSelection["trace"], ["createInput", "cancel"]);

  const malformedPlan = JSON.parse(JSON.stringify(input)) as Record<
    string,
    JsonValue
  >;
  const plan = malformedPlan["plan"];
  assert.ok(plan !== null && typeof plan === "object" && !Array.isArray(plan));
  (plan as Record<string, JsonValue>)["cellCount"] = 1;
  const changedCount = runPython(selectedNative(prepare(malformedPlan)).code, {
    cellCounts: [2],
  });
  assert.equal(changedCount["errorType"], "ValueError");
  assert.match(String(changedCount["error"]), /Apply requires a reviewed plan/);
  assert.deepEqual(changedCount["trace"], []);
});

test("surface.trim payload hashes and exact Caller/Native symbol sets stay pinned", async () => {
  const expected: Readonly<Record<string, readonly string[]>> = {
    origin_plan: [
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_surface_trim_assert_identity",
      "_surface_trim_blocked",
      "_surface_trim_cancel_plan",
      "_surface_trim_check_budget",
      "_surface_trim_contract",
      "_surface_trim_deadline",
      "_surface_trim_identity",
      "_surface_trim_items",
      "_surface_trim_ok",
      "_surface_trim_origin_xz",
      "_surface_trim_plan",
      "_surface_trim_ref",
    ],
    origin_apply: [
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_surface_trim_apply",
      "_surface_trim_assert_identity",
      "_surface_trim_blocked",
      "_surface_trim_check_budget",
      "_surface_trim_contract",
      "_surface_trim_deadline",
      "_surface_trim_identity",
      "_surface_trim_items",
      "_surface_trim_ok",
      "_surface_trim_origin_xz",
      "_surface_trim_plan_tool_matches",
      "_surface_trim_ref",
    ],
  };
  for (const name of ["origin_plan", "origin_apply"] as const) {
    const prepared = prepare(
      oracle.cases[name]!.input,
      `surface-trim-payload-${name}`
    );
    const caller = prepared.request.code;
    const native = selectedNative(prepared);
    assert.deepEqual(sourceFunctions(caller), expected[name], name);
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(caller, "utf8").digest("hex")
    );
    assert.equal(native.sourceHash, prepared.sourceHash);
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code, "utf8").digest("hex")
    );
  }
});

test("surface.trim refuses missing dependencies and detects an overbuilt root", () => {
  const planInput = oracle.cases["origin_plan"]!.input;
  const missingCancel: CadMethodModule = {
    ...cadMethod,
    definitions: cadMethod.definitions.filter(
      ({ symbol }) => symbol !== "_surface_trim_cancel_plan"
    ),
  };
  assert.throws(
    () =>
      createCadRuntime({ sourceRoot, methods: [missingCancel] }).prepare({
        operation: "surface.trim",
        data: planInput,
        document,
      }),
    /definition|dependency|source/i
  );

  const originalRoots = cadMethod.roots;
  if (typeof originalRoots !== "function")
    throw new Error("surface.trim requires input-specific roots");
  const overbuilt: CadMethodModule = {
    ...cadMethod,
    roots: (input: CadMethodBuildInput) => [
      ...originalRoots(input),
      "_surface_trim_resolve_face_name",
    ],
  };
  const overbuiltPayload = createCadRuntime({
    sourceRoot,
    methods: [overbuilt],
  }).prepare({
    operation: "surface.trim",
    data: planInput,
    document,
  }).request.code;
  assert.notDeepEqual(
    sourceFunctions(overbuiltPayload),
    sourceFunctions(prepare(planInput).request.code)
  );
  assert.match(overbuiltPayload, /def _surface_trim_resolve_face_name\(/);
});
