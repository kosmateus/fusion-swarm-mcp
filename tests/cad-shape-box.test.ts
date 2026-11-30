import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = process.cwd();
const methods = loadCadMethodModules(resolve(__dirname, "../src/cad/methods"));
const shapeBoxMethod = methods.find(
  ({ operation }) => operation === "shape.box"
);
assert.ok(shapeBoxMethod);

const runtime = createCadRuntime({
  sourceRoot,
  methods: [shapeBoxMethod],
});
const document: DocumentPin = {
  name: "Shape box fixture",
  creationId: "shape-box-creation",
};
const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "shape.box",
    data,
    document,
    requestId: "shape-box-offline",
  });

const inspectPayload = (code: string) => {
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "print(json.dumps({",
        '  "functions": sorted(node.name for node in tree.body if isinstance(node, ast.FunctionDef) and node.name.startswith("_shape_box_")),',
        '  "classes": sorted(node.name for node in ast.walk(tree) if isinstance(node, ast.ClassDef)),',
        '  "imports": sorted(ast.unparse(node) for node in tree.body if isinstance(node, (ast.Import, ast.ImportFrom))),',
        "}))",
        "",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    functions: string[];
    classes: string[];
    imports: string[];
  };
};

const runPython = (
  code: string,
  options: {
    readonly existingNames?: readonly string[];
    readonly aliases?: Readonly<Record<string, string>>;
  } = {}
) => {
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", resolve("tests/fixtures/cad-shape-box-execute.py")],
    {
      encoding: "utf8",
      input: JSON.stringify({ code, ...options }),
    }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    result?: Record<string, unknown>;
    error?: { type: string; message: string };
    trace: string[];
    sketchCount: number;
    createdSketchCount: number;
    featureCount: number;
    dimensionExpressions: string[];
    heightExpression: string | null;
    extrudeOperation: number | null;
    extentDirection: number | null;
    selectedPlane: string | null;
  };
};

test("shape.box emits only the source closure required by each declared plane reference", () => {
  const expectedShapeFunctions = {
    XY: [
      "_shape_box_create",
      "_shape_box_length",
      "_shape_box_plane_xy",
      "_shape_box_preflight",
      "_shape_box_profile",
      "_shape_box_ref",
      "_shape_box_reserve",
    ],
    XZ: [
      "_shape_box_create",
      "_shape_box_length",
      "_shape_box_plane_xz",
      "_shape_box_preflight",
      "_shape_box_profile",
      "_shape_box_ref",
      "_shape_box_reserve",
    ],
    YZ: [
      "_shape_box_create",
      "_shape_box_length",
      "_shape_box_plane_yz",
      "_shape_box_preflight",
      "_shape_box_profile",
      "_shape_box_ref",
      "_shape_box_reserve",
    ],
    named: [
      "_shape_box_create",
      "_shape_box_length",
      "_shape_box_plane_name",
      "_shape_box_plane_token",
      "_shape_box_preflight",
      "_shape_box_profile",
      "_shape_box_ref",
      "_shape_box_reserve",
    ],
    token: [
      "_shape_box_create",
      "_shape_box_length",
      "_shape_box_plane_token",
      "_shape_box_preflight",
      "_shape_box_profile",
      "_shape_box_ref",
      "_shape_box_reserve",
    ],
  } as const;
  const inputs = [
    ["XY", { name: "Block", width: "40 mm", depth: "20 mm", height: "10 mm" }],
    [
      "XZ",
      {
        name: "Block",
        width: "40 mm",
        depth: "20 mm",
        height: "10 mm",
        plane: "XZ",
      },
    ],
    [
      "YZ",
      {
        name: "Block",
        width: "40 mm",
        depth: "20 mm",
        height: "10 mm",
        plane: "YZ",
      },
    ],
    [
      "named",
      {
        name: "Block",
        width: "40 mm",
        depth: "20 mm",
        height: "10 mm",
        plane: {
          name: "Custom",
          kind: "plane",
          component: { kind: "component", name: "root" },
          occurrence: null,
        },
      },
    ],
    [
      "token",
      {
        name: "Block",
        width: "40 mm",
        depth: "20 mm",
        height: "10 mm",
        plane: { token: "token-custom", kind: "plane" },
      },
    ],
  ] as const;

  for (const [variant, data] of inputs) {
    const prepared = prepare(data);
    const payload = inspectPayload(prepared.request.code);
    assert.deepEqual(
      payload.functions,
      expectedShapeFunctions[variant],
      `unexpected shape.box closure for ${variant}`
    );
    assert.deepEqual(payload.classes, [
      "_CadPinDocument",
      "_CadPinDocumentReferences",
      "_CadProducts",
    ]);
    assert.equal(
      payload.imports.some((line) => line.includes("geometry_model")),
      false
    );
    assert.equal(
      payload.imports.some((line) => line.includes("geometry_shapes")),
      false
    );
    assert.equal(
      prepared.artifact.sha256,
      createHash("sha256").update(prepared.request.code).digest("hex")
    );
    assert.doesNotMatch(
      prepared.request.code,
      /_CadPinApplication|Generic|TypeVar/
    );
  }

  const xyCode = prepare(inputs[0]![1]).request.code;
  assert.doesNotMatch(xyCode, /_shape_box_plane_name|_shape_box_plane_token/);
  const namedCode = prepare(inputs[3]![1]).request.code;
  assert.match(namedCode, /_shape_box_json\.loads/);
  assert.match(namedCode, /fmcad\.aliases/);
  const tokenCode = prepare(inputs[4]![1]).request.code;
  assert.doesNotMatch(tokenCode, /_shape_box_json|fmcad\.aliases/);
});

test("shape.box returns a dimension-driven new-body recipe with exact references", () => {
  const prepared = prepare({
    name: "Block",
    width: "wall",
    depth: "20 mm",
    height: "10 mm",
  });
  const execution = runPython(prepared.request.code);

  assert.equal(execution.error, null);
  assert.deepEqual(Object.keys(execution.result ?? {}).sort(), [
    "bodies",
    "feature",
    "healthState",
    "helpers",
    "message",
    "recipe",
  ]);
  assert.equal(execution.result?.["recipe"], "box");
  assert.equal(execution.result?.["healthState"], 0);
  assert.equal(execution.result?.["message"], "");
  assert.deepEqual(execution.dimensionExpressions, ["wall", "20 mm"]);
  assert.equal(execution.heightExpression, "10 mm");
  assert.equal(execution.extrudeOperation, 3);
  assert.equal(execution.extentDirection, 0);
  assert.equal(execution.selectedPlane, "XY");
  assert.deepEqual(execution.result?.["feature"], {
    token: "token-feature",
    kind: "feature",
    name: "Block",
    component: { kind: "component", name: "root" },
  });
  assert.deepEqual(execution.result?.["bodies"], [
    {
      token: "token-body",
      kind: "body",
      name: "Block body",
      component: { kind: "component", name: "root" },
    },
  ]);
  assert.deepEqual(execution.result?.["helpers"], [
    {
      token: "token-sketch",
      kind: "sketch",
      name: "Block__section",
      component: { kind: "component", name: "root" },
    },
  ]);
  assert.ok(
    execution.trace.indexOf("dimension:width") <
      execution.trace.indexOf("dimension:depth")
  );
  assert.ok(
    execution.trace.indexOf("dimension:depth") <
      execution.trace.indexOf("extrude:add")
  );
});

test("shape.box resolves native construction planes, aliases, and token references", () => {
  const base = {
    name: "Block",
    width: "40 mm",
    depth: "20 mm",
    height: "10 mm",
  };
  const aliasReference = JSON.stringify({
    token: "token-custom",
    kind: "plane",
    name: "Custom",
    component: { kind: "component", name: "root" },
  });
  const alias = runPython(
    prepare({ ...base, plane: "PlanarAlias" }).request.code,
    { aliases: { PlanarAlias: aliasReference } }
  );
  assert.equal(alias.error, null);
  assert.equal(alias.selectedPlane, "Custom");

  const token = runPython(
    prepare({
      ...base,
      plane: {
        token: "token-custom",
        kind: "plane",
        component: { kind: "component", name: "root" },
        occurrence: null,
      },
    }).request.code
  );
  assert.equal(token.error, null);
  assert.equal(token.selectedPlane, "Custom");

  const yz = runPython(prepare({ ...base, plane: "YZ" }).request.code);
  assert.equal(yz.error, null);
  assert.equal(yz.selectedPlane, "YZ");

  const foreignComponent = runPython(
    prepare({
      ...base,
      plane: {
        token: "token-custom",
        kind: "plane",
        component: { kind: "component", name: "other" },
      },
    }).request.code
  );
  assert.match(
    foreignComponent.error?.message ?? "",
    /component does not match/
  );
  assert.equal(foreignComponent.createdSketchCount, 0);

  const proxy = runPython(
    prepare({
      ...base,
      plane: {
        token: "token-custom",
        kind: "plane",
        occurrence: { kind: "occurrence", name: "root:part" },
      },
    }).request.code
  );
  assert.match(proxy.error?.message ?? "", /native geometry/);
  assert.equal(proxy.createdSketchCount, 0);

  const aliasTargetIsFace = runPython(
    prepare({ ...base, plane: "FaceAlias" }).request.code,
    {
      aliases: {
        FaceAlias: JSON.stringify({
          token: "token-face",
          kind: "face",
          component: { kind: "component", name: "root" },
        }),
      },
    }
  );
  assert.match(aliasTargetIsFace.error?.message ?? "", /construction plane/);
  assert.equal(aliasTargetIsFace.createdSketchCount, 0);
});

test("shape.box does not resolve a path-bearing name to a same-named root plane", () => {
  const execution = runPython(
    prepare({
      name: "Block",
      width: "40 mm",
      depth: "20 mm",
      height: "10 mm",
      plane: {
        name: "Custom",
        kind: "plane",
        path: "Part:1",
      },
    }).request.code
  );

  assert.equal(execution.selectedPlane, null);
  assert.match(execution.error?.message ?? "", /path.*token/);
});

test("shape.box rejects a named plane path before any Fusion mutation", () => {
  const execution = runPython(
    prepare({
      name: "Block",
      width: "40 mm",
      depth: "20 mm",
      height: "10 mm",
      plane: {
        name: "Custom",
        kind: "plane",
        path: "Part:1",
      },
    }).request.code
  );

  assert.match(execution.error?.message ?? "", /path.*token/);
  assert.equal(execution.sketchCount, 0);
  assert.equal(execution.createdSketchCount, 0);
  assert.equal(execution.featureCount, 0);
  assert.deepEqual(execution.trace, []);
});

test("shape.box rejects invalid dimensions and name collisions before creating geometry", () => {
  const base = {
    name: "Block",
    width: "40 mm",
    depth: "20 mm",
    height: "10 mm",
  };
  for (const data of [
    { ...base, width: 40 },
    { ...base, width: "0 mm" },
    { ...base, height: "-2 mm" },
    { ...base, extra: true },
    { name: "Block", width: "40 mm", depth: "20 mm" },
  ]) {
    const execution = runPython(prepare(data).request.code);
    assert.equal(execution.error, null);
    assert.equal(execution.result?.["status"], "failed");
    assert.equal(
      (execution.result?.["error"] as Record<string, unknown>)["code"],
      "INVALID_INPUT"
    );
    assert.equal(execution.sketchCount, 0);
    assert.equal(execution.featureCount, 0);
  }

  const reservedFeature = runPython(prepare(base).request.code, {
    existingNames: ["Block"],
  });
  assert.match(reservedFeature.error?.message ?? "", /Reserved shape name/);
  assert.equal(reservedFeature.createdSketchCount, 0);

  const reservedHelper = runPython(prepare(base).request.code, {
    existingNames: ["Block__section"],
  });
  assert.match(reservedHelper.error?.message ?? "", /Reserved shape name/);
  assert.equal(reservedHelper.createdSketchCount, 0);
  assert.equal(reservedHelper.trace.includes("sketch:add"), false);
});

test("shape.box rejects foreign and non-plane token targets before creating geometry", () => {
  const base = {
    name: "Block",
    width: "40 mm",
    depth: "20 mm",
    height: "10 mm",
  };
  const foreign = runPython(
    prepare({ ...base, plane: { token: "token-foreign", kind: "plane" } })
      .request.code
  );
  assert.match(foreign.error?.message ?? "", /native geometry/);
  assert.equal(foreign.sketchCount, 0);

  const face = runPython(
    prepare({ ...base, plane: { token: "token-face" } }).request.code
  );
  assert.match(face.error?.message ?? "", /construction plane/);
  assert.equal(face.sketchCount, 0);
});

test("shape.box payload tests detect removal of helper reservation and driving expressions", () => {
  const code = prepare({
    name: "Block",
    width: "40 mm",
    depth: "20 mm",
    height: "10 mm",
  }).request.code;
  const reservation =
    "    _shape_box_reserve(component, [name, helper_name])\n";
  assert.ok(code.includes(reservation));
  const withoutHelperReservation = runPython(code.replace(reservation, ""), {
    existingNames: ["Block__section"],
  });
  assert.equal(withoutHelperReservation.error, null);
  assert.equal(withoutHelperReservation.createdSketchCount, 1);

  const expressionAssignment =
    "        dimension.parameter.expression = expression\n";
  assert.ok(code.includes(expressionAssignment));
  const withoutDrivingExpressions = runPython(
    code.replaceAll(expressionAssignment, "")
  );
  assert.deepEqual(withoutDrivingExpressions.dimensionExpressions, []);
});

test("shape.box caller and Native payloads pass strict Python admission", async () => {
  const base = {
    name: "Block",
    width: "40 mm",
    depth: "20 mm",
    height: "10 mm",
  };
  const admission = createPythonAdmission({
    typingRoot: resolve("runtime/python/typing"),
  });
  for (const data of [
    base,
    { ...base, plane: "XZ" },
    { ...base, plane: "YZ" },
    { ...base, plane: "Custom" },
    {
      ...base,
      plane: {
        name: "Custom",
        kind: "plane",
        component: { kind: "component", name: "root" },
        occurrence: null,
      },
    },
    {
      ...base,
      plane: {
        name: "Custom",
        kind: "plane",
        path: "Part:1",
      },
    },
    {
      ...base,
      plane: {
        token: "token-custom",
        kind: "plane",
        component: { kind: "component", name: "root" },
        occurrence: null,
      },
    },
  ]) {
    const prepared = prepare(data);
    await admission.check(admission.prepare(prepared.request.code));
  }
  const prepared = prepare(base);
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode
  );

  await admission.check(admission.prepare(prepared.request.code));
  await admission.check(admission.prepare(native.code));
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.equal(native.sourceHash, prepared.artifact.sha256);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code).digest("hex")
  );
});
