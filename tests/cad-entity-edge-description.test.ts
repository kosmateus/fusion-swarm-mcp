import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod as documentBinding } from "../src/cad/methods/document-status-readback";
import {
  cadEntityArcGeometryDescriptionPlan,
  cadEntityNativeEdgeDescriptionPlan,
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
    assert geometry_calls == ([None] if prop == 'geometry' else []), ('serialized changed shape', prop)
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

for (const geometryPlan of [
  undefined,
  cadEntityArcGeometryDescriptionPlan,
] as const) {
  test(`the prepared edge ${geometryPlan ? "Arc3D" : "callback"} fragment excludes unrelated descriptions and admits detached types`, async () => {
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
              `    return _cad_entity_native_edge_snapshot(edge, {'kind': 'edge', 'token': edge.entityToken}, ${geometryPlan ? "_cad_entity_arc_geometry_snapshot" : "_offline_geometry"})`,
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
      assert.match(code, /isinstance\(geometry, adsk\.core\.Arc3D\)/);
      assert.doesNotMatch(
        code,
        /_offline_geometry|Line3D|Ellipse3D|Plane|Sphere|['"]majorRadius['"]\s*:|['"]minorRadius['"]\s*:/
      );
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
