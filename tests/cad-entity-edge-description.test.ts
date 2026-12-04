import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod as documentBinding } from "../src/cad/methods/document-status-readback";
import {
  cadEntityArcGeometryDescriptionPlan,
  cadEntityCircleGeometryDescriptionPlan,
  cadEntityEllipseGeometryDescriptionPlan,
  cadEntityEllipticalArcGeometryDescriptionPlan,
  cadEntityLineGeometryDescriptionPlan,
  cadEntityNativeEdgeDescriptionPlan,
  cadEntityNurbsCurveGeometryDescriptionPlan,
} from "../src/cad/methods/shared/entity-description-profiles";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

test("native edge snapshot preserves the canonical description and refuses capability drift", () => {
  const source = fs.readFileSync(
    "src/cad/methods/shared/entity-description-profiles.py",
    "utf8"
  );
  const oracle = fs.readFileSync(
    "tests/fixtures/cad-component-description-oracle.py",
    "utf8"
  );
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast, types
tree = ast.parse(${JSON.stringify(source)})
functions = [node for node in tree.body if isinstance(node, ast.FunctionDef)
             and node.name == '_cad_entity_native_edge_snapshot']
assert len(functions) == 1, 'missing edge snapshot'
namespace = {}
exec(compile(ast.Module(body=functions, type_ignores=[]), '<edge>', 'exec'), namespace)
oracle = {}
exec(${JSON.stringify(oracle)}, oracle)
geometry_calls = []
def geometry_description(geometry):
    geometry_calls.append(geometry)
    if geometry is None:
        raise ValueError('Edge geometry shape changed')
    return {'type': 'Arc3D', 'radius': float(geometry.radius),
            'lengthUnits': 'cm', 'angleUnits': 'rad'}
oracle['_cad_geometry'] = geometry_description
def point(x, y, z):
    return types.SimpleNamespace(x=x, y=y, z=z)
reference = {'kind': 'edge', 'token': 'owned-edge', 'component': {'name': 'root'}}
def edge():
    return types.SimpleNamespace(
        objectType='adsk::fusion::BRepEdge', isValid=True,
        boundingBox=types.SimpleNamespace(objectType='adsk::core::BoundingBox3D',
                                         minPoint=point(-1, -2, -3), maxPoint=point(4, 5, 6)),
        geometry=types.SimpleNamespace(radius=0.25), length=1.5, assemblyContext=None)
context = types.SimpleNamespace(ref=lambda entity: dict(reference))
entity = edge()
expected = oracle['canonical_describe'](context, entity)
geometry_calls.clear()
actual = namespace['_cad_entity_native_edge_snapshot'](entity, reference, geometry_description)
assert actual == expected, (actual, expected)
assert geometry_calls == [entity.geometry]
assert reference == {'kind': 'edge', 'token': 'owned-edge', 'component': {'name': 'root'}}
for prop, value in [
    ('isValid', False), ('isValid', 1), ('objectType', 'adsk::fusion::BRepFace'),
    ('isVisible', True), ('isSolid', False), ('isSuppressed', False),
    ('errorOrWarningMessage', ''), ('healthState', 0), ('worldGeometry', object()),
    ('area', 1.0), ('volume', 2.0), ('assemblyContext', object()),
    ('geometry', None),
]:
    entity = edge()
    setattr(entity, prop, value)
    geometry_calls.clear()
    try:
        namespace['_cad_entity_native_edge_snapshot'](entity, reference, geometry_description)
    except ValueError:
        pass
    else:
        raise AssertionError(('accepted changed shape', prop, value))
    expected_calls = [None] if prop == 'geometry' else [entity.geometry] if prop == 'assemblyContext' else []
    assert geometry_calls == expected_calls, ('serialized changed shape', prop)
entity = edge()
entity.boundingBox.objectType = 'adsk::core::Matrix3D'
try:
    namespace['_cad_entity_native_edge_snapshot'](entity, reference, geometry_description)
except ValueError:
    pass
else:
    raise AssertionError('accepted changed box shape')
print('canonical native edge snapshot and drift guards passed')
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

for (const { plan: geometryPlan, sdkType, fields } of [
  { plan: undefined, sdkType: undefined, fields: [] },
  {
    plan: cadEntityArcGeometryDescriptionPlan,
    sdkType: "Arc3D",
    fields: [
      "center",
      "normal",
      "startPoint",
      "endPoint",
      "radius",
      "startAngle",
      "endAngle",
    ],
  },
  {
    plan: cadEntityLineGeometryDescriptionPlan,
    sdkType: "Line3D",
    fields: ["startPoint", "endPoint", "direction"],
  },
  {
    plan: cadEntityCircleGeometryDescriptionPlan,
    sdkType: "Circle3D",
    fields: ["center", "normal", "radius"],
  },
  {
    plan: cadEntityEllipseGeometryDescriptionPlan,
    sdkType: "Ellipse3D",
    fields: ["center", "normal", "majorRadius", "minorRadius"],
  },
  {
    plan: cadEntityEllipticalArcGeometryDescriptionPlan,
    sdkType: "EllipticalArc3D",
    fields: [
      "center",
      "normal",
      "majorRadius",
      "minorRadius",
      "startAngle",
      "endAngle",
    ],
  },
  {
    plan: cadEntityNurbsCurveGeometryDescriptionPlan,
    sdkType: "NurbsCurve3D",
    fields: [],
  },
] as const) {
  test(`the prepared edge ${geometryPlan?.roots[0] ?? "callback"} fragment excludes unrelated descriptions and admits detached types`, async () => {
    const fragment = cadEntityNativeEdgeDescriptionPlan;
    const runtime = createCadRuntime({
      sourceRoot: process.cwd(),
      detachTypeCheckSources: true,
      methods: [
        {
          operation: "test.native-edge-description",
          conditions: {},
          resultMode: "none",
          activateDocument: false,
          documentBinding: "__swarm_document__",
          roots: [...fragment.roots, ...(geometryPlan?.roots ?? [])],
          definitions: [
            ...fragment.definitions,
            ...(geometryPlan?.definitions ?? []),
          ],
          sources: [...fragment.sources, ...(geometryPlan?.sources ?? [])],
          typeCheckSources: (input) => [
            ...fragment.typeCheckSources,
            ...(typeof documentBinding.typeCheckSources === "function"
              ? documentBinding.typeCheckSources(input)
              : (documentBinding.typeCheckSources ?? [])),
          ],
          // This unregistered test consumer checks the fragment's typed callback,
          // not a public method or a qualified geometry serializer.
          buildWrapper: () =>
            [
              ...(geometryPlan ? [] : ["import adsk.core"]),
              "import adsk.fusion",
              "import json",
              ...(geometryPlan
                ? []
                : [
                    "def _offline_geometry(geometry: object) -> dict[str, object]:",
                    "    if not isinstance(geometry, adsk.core.Curve3D):",
                    "        raise ValueError('Offline callback guard')",
                    "    return {'type': geometry.objectType}",
                  ]),
              "def _read_edge() -> dict[str, object]:",
              "    design = __swarm_document__.products.itemByProductType('DesignProductType')",
              "    if not isinstance(design, adsk.fusion.Design):",
              "        raise RuntimeError('No Fusion Design product in pinned document')",
              "    edge = design.rootComponent.bRepBodies.item(0).edges.item(0)",
              `    return _cad_entity_native_edge_snapshot(edge, {'kind': 'edge', 'token': edge.entityToken}, ${geometryPlan?.roots[0] ?? "_offline_geometry"})`,
              "print(json.dumps(_read_edge()))",
            ].join("\n"),
        },
      ],
    });
    const prepared = runtime.prepare({
      operation: "test.native-edge-description",
      data: {},
      document: { name: "Offline edge", creationId: "offline-edge" },
    });
    const code = prepared.request.code;
    assert.match(code, /def _cad_entity_native_edge_snapshot/);
    assert.doesNotMatch(
      code,
      /def _cad_geometry|_CadQueryContext|_cad_kind|TYPE_CHECKING|import Callable|import Mapping|FeatureHealthStates|areaProperties|profileLoops|startVertex|endVertex|\.faces\b/
    );
    assert.match(prepared.typeCheckPrelude ?? "", /import.*Callable/);
    if (geometryPlan) {
      assert.match(
        code,
        new RegExp(`isinstance\\(geometry, adsk\\.core\\.${sdkType}\\)`)
      );
      assert.doesNotMatch(code, /_offline_geometry|\bPlane\b|\bSphere\b/);
      for (const other of [
        "Arc3D",
        "Line3D",
        "Circle3D",
        "Ellipse3D",
        "EllipticalArc3D",
        "NurbsCurve3D",
      ]) {
        if (other !== sdkType)
          assert.doesNotMatch(code, new RegExp(`\\b${other}\\b`));
      }
      for (const field of [
        "origin",
        "center",
        "normal",
        "axis",
        "direction",
        "startPoint",
        "endPoint",
        "radius",
        "majorRadius",
        "minorRadius",
        "halfAngle",
        "startAngle",
        "endAngle",
      ]) {
        const key = new RegExp(`['"]${field}['"]\\s*:`);
        if (fields.some((expected) => expected === field))
          assert.match(code, key);
        else assert.doesNotMatch(code, key);
      }
      if (sdkType !== "Line3D") assert.doesNotMatch(code, /import math|math\./);
      if (sdkType === "NurbsCurve3D")
        assert.doesNotMatch(code, /_cad_xyz|Point3D|Vector3D/);
      assert.equal((code.match(/import adsk\.core/g) ?? []).length, 1);
    }
    const native = preparePinnedPython(
      code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    const admission = createPythonAdmission({
      typingRoot: path.resolve("runtime/python/typing"),
    });
    const checked = await admission
      .check(admission.prepare(native.admissionCode))
      .catch((error: unknown) => {
        throw new Error(JSON.stringify(error, null, 2), { cause: error });
      });
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  });
}

test("the Arc3D fragment preserves canonical geometry without unrelated members", () => {
  const source = fs.readFileSync(
    "src/cad/methods/shared/entity-description-profiles.py",
    "utf8"
  );
  const oracle = fs.readFileSync(
    "tests/fixtures/cad-geometry-description-oracle.py",
    "utf8"
  );
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast, types
oracle = {}
exec(${JSON.stringify(oracle)}, oracle)
class Arc:
    objectType = 'adsk::core::Arc3D'
    center = types.SimpleNamespace(x=1, y=2, z=3)
    normal = types.SimpleNamespace(x=0, y=0, z=1)
    startPoint = types.SimpleNamespace(x=4, y=2, z=3)
    endPoint = types.SimpleNamespace(x=1, y=5, z=3)
    radius, startAngle, endAngle = 3, 0, 1.5707963267948966
namespace = dict(oracle, adsk=types.SimpleNamespace(core=types.SimpleNamespace(Arc3D=Arc)))
functions = [node for node in ast.parse(${JSON.stringify(source)}).body
             if isinstance(node, ast.FunctionDef) and node.name == '_cad_entity_arc_geometry_snapshot']
assert len(functions) == 1, 'missing Arc3D description'
exec(compile(ast.Module(body=functions, type_ignores=[]), '<arc>', 'exec'), namespace)
describe = namespace['_cad_entity_arc_geometry_snapshot']
assert describe(Arc()) == oracle['canonical_geometry'](Arc())
assert describe(Arc())['center'] == [1.0, 2.0, 3.0]
for field in ('origin', 'axis', 'direction', 'majorRadius', 'minorRadius', 'halfAngle'):
    geometry = Arc()
    setattr(geometry, field, object())
    try:
        describe(geometry)
    except ValueError:
        pass
    else:
        raise AssertionError(('accepted changed Arc3D shape', field))
for geometry in (None, object()):
    try:
        describe(geometry)
    except ValueError:
        pass
    else:
        raise AssertionError('accepted non-Arc3D')
print('canonical Arc3D description and drift guards passed')
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test("the Line3D fragment preserves canonical direction and finite-value failures", () => {
  const source = fs.readFileSync(
    "src/cad/methods/shared/entity-description-profiles.py",
    "utf8"
  );
  const oracle = fs.readFileSync(
    "tests/fixtures/cad-geometry-description-oracle.py",
    "utf8"
  );
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast, math, types
oracle = {}
exec(${JSON.stringify(oracle)}, oracle)
class Line:
    objectType = 'adsk::core::Line3D'
    def __init__(self, end):
        self.startPoint = types.SimpleNamespace(x=0.0, y=0.0, z=0.0)
        self.endPoint = types.SimpleNamespace(x=end[0], y=end[1], z=end[2])
namespace = dict(oracle, math=math, adsk=types.SimpleNamespace(core=types.SimpleNamespace(Line3D=Line)))
functions = [node for node in ast.parse(${JSON.stringify(source)}).body
             if isinstance(node, ast.FunctionDef) and node.name == '_cad_entity_line_geometry_snapshot']
assert len(functions) == 1, 'missing Line3D description'
exec(compile(ast.Module(body=functions, type_ignores=[]), '<line>', 'exec'), namespace)
describe = namespace['_cad_entity_line_geometry_snapshot']
assert describe(Line([3, 4, 0])) == oracle['canonical_geometry'](Line([3, 4, 0]))
assert describe(Line([3, 4, 0]))['direction'] == [0.6, 0.8, 0.0]
for end in ([0, 0, 0], [float('nan'), 1, 0], [float('inf'), 1, 0], [1.7e308, 1.7e308, 0]):
    errors = []
    for callback in (describe, oracle['canonical_geometry']):
        try:
            callback(Line(end))
        except ValueError as error:
            errors.append(str(error))
    assert len(errors) == 2 and errors[0] == errors[1], (end, errors)
for field in ('origin', 'center', 'normal', 'axis', 'direction', 'radius',
              'majorRadius', 'minorRadius', 'halfAngle', 'startAngle', 'endAngle'):
    geometry = Line([3, 4, 0])
    setattr(geometry, field, object())
    try:
        describe(geometry)
    except ValueError:
        pass
    else:
        raise AssertionError(('accepted changed Line3D shape', field))
for geometry in (None, object()):
    try:
        describe(geometry)
    except ValueError:
        pass
    else:
        raise AssertionError('accepted non-Line3D')
print('canonical Line3D direction, failure and drift cases passed')
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test("remaining edge curve profiles preserve canonical fields and reject shape drift", () => {
  const source = fs.readFileSync(
    "src/cad/methods/shared/entity-description-profiles.py",
    "utf8"
  );
  const oracle = fs.readFileSync(
    "tests/fixtures/cad-geometry-description-oracle.py",
    "utf8"
  );
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast, types
oracle = {}
exec(${JSON.stringify(oracle)}, oracle)
point = types.SimpleNamespace(x=1, y=2, z=3)
normal = types.SimpleNamespace(x=0, y=0, z=1)
# Pinned SDK members; expected serialization comes from the independent oracle.
cases = [
    ('Circle3D', '_cad_entity_circle_geometry_snapshot', dict(center=point, normal=normal, radius=3)),
    ('Ellipse3D', '_cad_entity_ellipse_geometry_snapshot', dict(center=point, normal=normal, majorRadius=4, minorRadius=2)),
    ('EllipticalArc3D', '_cad_entity_elliptical_arc_geometry_snapshot',
     dict(center=point, normal=normal, majorRadius=4, minorRadius=2, startAngle=0, endAngle=1.5)),
    ('NurbsCurve3D', '_cad_entity_nurbs_curve_geometry_snapshot', {}),
]
classes = {name: type(name, (), dict(objectType='adsk::core::' + name, **fields))
           for name, _, fields in cases}
namespace = dict(oracle, adsk=types.SimpleNamespace(core=types.SimpleNamespace(**classes)))
symbols = {symbol for _, symbol, _ in cases}
functions = [node for node in ast.parse(${JSON.stringify(source)}).body
             if isinstance(node, ast.FunctionDef) and node.name in symbols]
assert len(functions) == 4, 'missing edge curve descriptions'
exec(compile(ast.Module(body=functions, type_ignores=[]), '<curves>', 'exec'), namespace)
all_fields = {'origin', 'center', 'normal', 'axis', 'direction', 'startPoint', 'endPoint',
              'radius', 'majorRadius', 'minorRadius', 'halfAngle', 'startAngle', 'endAngle'}
for name, symbol, fields in cases:
    describe = namespace[symbol]
    assert describe(classes[name]()) == oracle['canonical_geometry'](classes[name]()), name
    for field in all_fields - fields.keys():
        geometry = classes[name]()
        setattr(geometry, field, object())
        try:
            describe(geometry)
        except ValueError:
            pass
        else:
            raise AssertionError(('accepted changed shape', name, field))
    for geometry in [None, object()] + [cls() for other, cls in classes.items() if other != name]:
        try:
            describe(geometry)
        except ValueError:
            pass
        else:
            raise AssertionError(('accepted wrong SDK curve type', name))
print('4 canonical curve profiles and capability/type drift cases passed')
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});
