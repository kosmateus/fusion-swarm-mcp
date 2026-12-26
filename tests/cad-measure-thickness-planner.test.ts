import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import test from "node:test";
import type { DocumentPin, JsonValue } from "../src/contracts";
import {
  createCadObservedBuildFence,
  loadPackagedCadMethodModules,
} from "../src/cad";
import type {
  CadObservedRoot,
  CadObservedStep,
} from "../src/cad/observed-advance";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const python =
  process.env["REFERENCE_TEST_PYTHON"] ??
  process.env["FMCAD_REFERENCE_PYTHON"] ??
  process.env["FMCAD_PYTHON"] ??
  "python3";

const document: DocumentPin = {
  name: "Offline measure.thickness fixture",
  creationId: "measure-thickness-fixture",
};

const rootFor = (data: JsonValue): CadObservedRoot => ({
  clientId: "measure-thickness-test",
  requestId: "measure-thickness-root-request",
  buildId: "measure-thickness-build",
  input: {
    operation: "measure.thickness",
    document,
    data,
  },
});

const aliasResult = (aliases: Record<string, string | null>): JsonValue => ({
  stdout: JSON.stringify({ version: 1, document, aliases }),
  stderr: "",
  returnValue: null,
});

const method = loadPackagedCadMethodModules().find(
  ({ operation }) => operation === "measure.thickness"
);
assert.ok(method);
assert.equal(typeof method.createObservedPlanner, "function");

const plannerFor = () =>
  method.createObservedPlanner!({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence("measure-thickness-build"),
  });

const admission = createPythonAdmission({
  typingRoot: path.resolve("runtime/python/typing"),
});

const qualifyPayload = async (step: CadObservedStep) => {
  const { request } = step.prepared;
  const prelude = step.prepared.typeCheckPrelude;
  assert.ok(prelude);
  const native = preparePinnedPython(
    request.code,
    request.document,
    request.resultMode,
    request.activateDocument,
    request.documentBinding,
    [],
    prelude
  );
  assert.equal(native.sourceHash, step.prepared.sourceHash);
  assert.equal(
    native.sourceHash,
    createHash("sha256").update(request.code, "utf8").digest("hex")
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
  return { code: request.code, native };
};

const executeNamed = (
  data: JsonValue,
  aliases: Record<string, string | null>
) => {
  const planner = plannerFor();
  const root = rootFor(data);
  const observed = planner.next(root, []);
  assert.equal(observed.kind, "observe");
  const execution = planner.next(root, [aliasResult(aliases)]);
  assert.equal(execution.kind, "execute");
  return execution;
};

const runPython = (script: string, input?: string): string => {
  const result = spawnSync(python, ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input,
    timeout: 20_000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout.trim();
};

const classMethods = (code: string): Record<string, readonly string[]> =>
  JSON.parse(
    runPython(
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "print(json.dumps({node.name: [item.name for item in node.body if isinstance(item, ast.FunctionDef)] for node in tree.body if isinstance(node, ast.ClassDef)}))",
      ].join("\n"),
      code
    )
  ) as Record<string, readonly string[]>;

test("public operation exposes only its observed planner", () => {
  assert.deepEqual(method.roots, []);
  assert.throws(
    () =>
      method.buildWrapper({
        data: { a: "front", b: "back" },
        document,
      }),
    /host-owned observed reference planner/
  );
});

test("token face input emits only the face resolver closure and passes strict admission", async () => {
  const planner = plannerFor();
  const step = planner.next(
    rootFor({
      a: { kind: "face", token: "front-token" },
      b: { kind: "face", token: "back-token" },
    }),
    []
  );
  assert.equal(step.kind, "execute");
  const { code, native } = await qualifyPayload(step);

  assert.equal((code.match(/findEntityByToken/g) ?? []).length, 2);
  assert.match(code, /def _measure_thickness_manager_arguments\(/);
  assert.match(code, /def measure_thickness\(/);
  assert.match(
    code,
    /"0\.001 deg", "0\.001 mm", lambda entities: _measure_thickness_space\(ctx, entities\), _measure_thickness_geometry, _measure_thickness_manager_arguments\)/
  );
  assert.match(
    code,
    /result\["value"\] = _cad_cast\("float", result\["value"\]\) \* 10/
  );
  assert.doesNotMatch(code, /parallelPlanes|_MEASURE_THICKNESS_UNITS/);
  for (const unnecessary of [
    "def entities(",
    "_cad_basic_reference_name_candidates",
    "_cad_basic_reference_profile",
    "_cad_basic_reference_root",
    "_cad_resolve_basic_reference_full",
    "_cad_entity_native_body_snapshot",
    "def point(",
    "def ref(",
  ])
    assert.ok(!code.includes(unnecessary), unnecessary);

  const methods = classMethods(code);
  assert.deepEqual(methods["CadContext"], [
    "__init__",
    "assert_identity",
    "resolve",
    "_cad_resolve_basic_reference",
  ]);
  assert.deepEqual(methods["_CadQueryContext"], [
    "_expression_text",
    "_expression_require_explicit_units",
    "_expression_dimensional",
    "length",
    "angle",
  ]);
  assert.match(native.code, /exec\(compile\(/);
});

test("strict admission rejects a payload missing its required manager-frame guard", async () => {
  const step = plannerFor().next(
    rootFor({
      a: { kind: "face", token: "front-token" },
      b: { kind: "face", token: "back-token" },
    }),
    []
  );
  assert.equal(step.kind, "execute");
  const code = runPython(
    [
      "import ast, sys",
      "tree = ast.parse(sys.stdin.read())",
      "tree.body = [node for node in tree.body if not (isinstance(node, ast.FunctionDef) and node.name == '_measure_thickness_manager_arguments')]",
      "print(ast.unparse(tree))",
    ].join("\n"),
    step.prepared.request.code
  );
  const native = preparePinnedPython(
    code,
    step.prepared.request.document,
    step.prepared.request.resultMode,
    step.prepared.request.activateDocument,
    step.prepared.request.documentBinding,
    [],
    step.prepared.typeCheckPrelude
  );
  await assert.rejects(() =>
    admission.check(admission.prepare(native.admissionCode))
  );
});

test("host planner rejects unsupported modes before resolving references", () => {
  const planner = plannerFor();
  assert.throws(
    () =>
      planner.next(
        rootFor({
          a: { kind: "face", name: "unobserved front" },
          b: { kind: "face", name: "unobserved back" },
          mode: "minimumWall",
        }),
        []
      ),
    /Thickness supports selected parallel planar faces only/
  );
});

test("unsupported units fail after the exact face measurement, not during planning", async () => {
  const planner = plannerFor();
  const step = planner.next(
    rootFor({
      a: { kind: "face", token: "front-token" },
      b: { kind: "face", token: "back-token" },
      units: "ft",
    }),
    []
  );
  assert.equal(step.kind, "execute");
  const { code } = await qualifyPayload(step);
  const measurementIndex = code.indexOf("result = measure_thickness(");
  const unitErrorIndex = code.indexOf(
    "raise ValueError('Unsupported length units: %s' % \"ft\")"
  );
  assert.ok(measurementIndex >= 0);
  assert.ok(unitErrorIndex > measurementIndex);
  assert.doesNotMatch(
    code,
    /_MEASURE_THICKNESS_UNITS|_measure_thickness_value/
  );
});

test("per-input angle, length, and output-unit literals replace optional Python validation", () => {
  const planner = plannerFor();
  const step = planner.next(
    rootFor({
      a: { kind: "face", token: "front-token" },
      b: { kind: "face", token: "back-token" },
      angleTolerance: "0.2 deg",
      tolerance: "0.1 mm",
      units: "cm",
    }),
    []
  );
  assert.equal(step.kind, "execute");
  assert.match(
    step.prepared.request.code,
    /"0\.2 deg", "0\.1 mm", lambda entities: _measure_thickness_space\(ctx, entities\), _measure_thickness_geometry, _measure_thickness_manager_arguments\)/
  );
  assert.match(
    step.prepared.request.code,
    /result\["value"\] = _cad_cast\("float", result\["value"\]\) \* 1/
  );
  assert.match(step.prepared.request.code, /"units": "cm"/);
  assert.doesNotMatch(
    step.prepared.request.code,
    /parallelPlanes|_MEASURE_THICKNESS_UNITS/
  );
});

test("named faces observe both aliases and keep name-target compilation narrow", async () => {
  const execution = executeNamed(
    {
      a: { kind: "face", name: "Front face" },
      b: { kind: "face", name: "Back face" },
    },
    { "Front face": null, "Back face": null }
  );
  const { code } = await qualifyPayload(execution);
  assert.match(code, /_cad_basic_reference_name_absent_snapshot/);
  assert.match(code, /_cad_entity_candidate_bodies/);
  assert.match(code, /body\.faces/);
  assert.match(
    code,
    /lambda _entities: \{'space': 'assembly', 'component': \{'kind': 'component', 'name': 'root'\}\}/
  );
  assert.match(code, /lambda entity: entity\.geometry/);
  assert.match(code, /lambda _ctx, entities: \(entities, None\)/);
  assert.doesNotMatch(code, /def _measure_thickness_space\(/);
  assert.doesNotMatch(code, /def _measure_thickness_component_ref\(/);
  assert.doesNotMatch(code, /def _measure_thickness_face_owner\(/);
  assert.doesNotMatch(code, /def _measure_thickness_geometry\(/);
  assert.doesNotMatch(code, /def _measure_thickness_manager_arguments\(/);
  assert.doesNotMatch(code, /def _cad_entity_proxy\(/);
  assert.doesNotMatch(code, /def _cad_require_result\(/);
  assert.doesNotMatch(code, /def _cad_basic_reference_name_candidates\(/);
  assert.doesNotMatch(code, /def entities\(/);
  assert.doesNotMatch(code, /def _cad_basic_reference_token\(/);
  assert.doesNotMatch(code, /def _cad_basic_reference_profile\(/);
  assert.deepEqual(classMethods(code), {
    CadContext: [
      "__init__",
      "assert_identity",
      "resolve",
      "_cad_resolve_basic_reference",
    ],
    _CadQueryContext: [
      "_expression_text",
      "_expression_require_explicit_units",
      "_expression_dimensional",
      "length",
      "angle",
    ],
  });
  assert.equal((code.match(/from typing import cast as/g) ?? []).length, 1);
  assert.equal((code.match(/^import adsk\.fusion as /gm) ?? []).length, 1);
});

test("alias targets retain their observed token capability without shipping the generic resolver", async () => {
  const execution = executeNamed(
    {
      a: { kind: "face", name: "Front alias" },
      b: { kind: "face", name: "Back alias" },
    },
    {
      "Front alias": JSON.stringify({ kind: "face", token: "front-token" }),
      "Back alias": JSON.stringify({ kind: "face", token: "back-token" }),
    }
  );
  const { code } = await qualifyPayload(execution);
  assert.match(code, /def _cad_basic_reference_name_alias_target\(/);
  assert.match(code, /def _measure_thickness_space\(/);
  assert.match(code, /def _measure_thickness_geometry\(/);
  assert.match(code, /def _measure_thickness_manager_arguments\(/);
  assert.match(code, /def _cad_entity_proxy\(/);
  assert.match(
    code,
    /_cad_basic_reference_name_alias_target\(kind, component, occurrence, ctx\.resolve, alias_snapshot\)/
  );
  assert.match(code, /basic_reference_aliases/);
  assert.doesNotMatch(code, /def entities\(/);
  assert.doesNotMatch(code, /_cad_resolve_basic_reference_full/);
  assert.equal((code.match(/findEntityByToken/g) ?? []).length, 2);
  assert.deepEqual(classMethods(code), {
    CadContext: [
      "__init__",
      "assert_identity",
      "resolve",
      "_cad_resolve_basic_reference",
    ],
    _CadQueryContext: [
      "_expression_text",
      "_expression_require_explicit_units",
      "_expression_dimensional",
      "length",
      "angle",
    ],
  });
});

test("offline semantics preserve analytic plane distance, units, and finite-face guards", () => {
  const result = runPython(
    [
      "import copy, json, math, sys, types",
      "adsk = types.ModuleType('adsk'); adsk.__path__ = []",
      "core = types.ModuleType('adsk.core'); fusion = types.ModuleType('adsk.fusion')",
      "for name in ('Base', 'Plane', 'Point3D', 'Vector3D'): setattr(core, name, type(name, (), {}))",
      "for name in ('BRepFace', 'BRepBody', 'Component', 'Occurrence'): setattr(fusion, name, type(name, (), {}))",
      "adsk.core, adsk.fusion = core, fusion",
      "sys.modules.update({'adsk': adsk, 'adsk.core': core, 'adsk.fusion': fusion})",
      `namespace = __import__('runpy').run_path(${JSON.stringify(path.resolve("src/cad/methods/measure-thickness.py"))})`,
      "class Collection:",
      "    def __init__(self, values=()): self.values = list(values)",
      "    @property",
      "    def count(self): return len(self.values)",
      "    def item(self, index): return self.values[index]",
      "class Point:",
      "    def __init__(self, x=0, y=0, z=0): self.x, self.y, self.z = x, y, z",
      "class Component:",
      "    def __init__(self, name, token): self.name, self.entityToken = name, token",
      "class Body:",
      "    def __init__(self, owner): self.parentComponent = owner",
      "class Face:",
      "    objectType = 'adsk::fusion::BRepFace'",
      "    nativeObject = None",
      "    assemblyContext = None",
      "    def __init__(self, token, body, origin, normal):",
      "        self.entityToken, self.body = token, body",
      "        self.geometry = types.SimpleNamespace(objectType='adsk::core::Plane', origin=origin, normal=normal)",
      "    @property",
      "    def worldGeometry(self): return self.geometry",
      "events = []",
      "class Context:",
      "    def __init__(self, root, entities): self.root, self.entities = root, entities",
      "    def resolve(self, reference, kind): events.append('resolve'); return self.entities[reference['token']]",
      "    def length(self, value):",
      "        events.append('length')",
      "        number, units = value.split()",
      "        return float(number) * {'mm': 0.1, 'cm': 1.0, 'm': 100.0, 'in': 2.54}[units]",
      "    def angle(self, value):",
      "        events.append('angle')",
      "        number, units = value.split()",
      "        return math.radians(float(number)) if units == 'deg' else float(number)",
      "class Manager:",
      "    def __init__(self): self.value, self.calls = 0.5, []",
      "    def measureMinimumDistance(self, first, second):",
      "        events.append('manager')",
      "        self.calls.append((first, second))",
      "        return types.SimpleNamespace(value=self.value)",
      "root = Component('Root', 'root-token'); root.allOccurrences = Collection()",
      "def proxy(entity, occurrence):",
      "    result = copy.copy(entity); result.nativeObject = entity; result.assemblyContext = occurrence",
      "    return result",
      "body = Body(root)",
      "front = Face('front', body, Point(0, 0, 0), Point(0, 0, 2))",
      "back = Face('back', body, Point(0, 0, 0.5), Point(0, 0, -3))",
      "ctx = Context(root, {'front': front, 'back': back})",
      "namespace['measure_thickness'].__globals__['_cad_cast'] = lambda _type, value: value",
      "namespace['measure_thickness'].__globals__['_cad_entity_proxy'] = proxy",
      "manager = Manager(); app = types.SimpleNamespace(measureManager=manager)",
      "scales = {'mm': 10.0, 'cm': 1.0, 'm': 0.01, 'in': 1 / 2.54}",
      "def call(units='mm', angle='0.001 deg', tolerance='0.001 mm'):",
      "    events.clear()",
      "    result = namespace['measure_thickness'](ctx, app, {'token': 'front'}, {'token': 'back'}, angle, tolerance, lambda entities: namespace['_measure_thickness_space'](ctx, entities), namespace['_measure_thickness_geometry'], namespace['_measure_thickness_manager_arguments'])",
      "    if units not in scales: raise ValueError('Unsupported length units: %s' % units)",
      "    result['value'] = float(result['value']) * scales[units]",
      "    if not math.isfinite(result['value']): raise ValueError('Measurement is non-finite')",
      "    result.update({'units': units, 'dimension': 'length'})",
      "    return result",
      "value = call()",
      "assert value['value'] == 5 and value['units'] == 'mm'",
      "assert value['dimension'] == 'length' and value['method'] == 'selected parallel face separation'",
      "assert value['context']['space'] == 'assembly'",
      "assert events == ['resolve', 'resolve', 'angle', 'length', 'manager']",
      "assert manager.calls == [(front, back)]",
      "for units, expected in (('mm', 5), ('cm', 0.5), ('m', 0.005), ('in', 0.5 / 2.54)):",
      "    actual = call(units)",
      "    assert math.isclose(actual['value'], expected, rel_tol=1e-12)",
      "calls_before_bad_tolerance = len(manager.calls)",
      "try: call(angle='90 deg')",
      "except ValueError as error: assert 'Invalid thickness tolerances' in str(error)",
      "else: raise AssertionError('invalid angle tolerance was accepted')",
      "assert events == ['resolve', 'resolve', 'angle', 'length']",
      "assert len(manager.calls) == calls_before_bad_tolerance",
      "try: call(tolerance='-0.001 mm')",
      "except ValueError as error: assert 'Invalid thickness tolerances' in str(error)",
      "else: raise AssertionError('negative length tolerance was accepted')",
      "assert events == ['resolve', 'resolve', 'angle', 'length']",
      "assert len(manager.calls) == calls_before_bad_tolerance",
      "back.geometry.normal = Point(1, 0, 0)",
      "try: call()",
      "except ValueError as error: assert 'not parallel' in str(error)",
      "else: raise AssertionError('nonparallel faces were accepted')",
      "back.geometry.normal = Point(0, 0, -3)",
      "manager.value = 0.5003",
      "try: call()",
      "except ValueError as error: assert 'no normal overlap' in str(error)",
      "else: raise AssertionError('faces without finite overlap were accepted')",
      "manager.value = 0.0; back.geometry.origin = Point(0, 0, 0)",
      "try: call()",
      "except ValueError as error: assert 'coincident' in str(error)",
      "else: raise AssertionError('coincident faces were accepted')",
      "manager.value = 0.5; back.geometry.origin = Point(0, 0, 0.5)",
      "calls_before_bad_units = len(manager.calls)",
      "try: call('ft')",
      "except ValueError as error: assert 'Unsupported length units: ft' in str(error)",
      "else: raise AssertionError('unsupported units were accepted')",
      "assert len(manager.calls) == calls_before_bad_units + 1",
      "back.body = Body(root)",
      "try: call()",
      "except ValueError as error: assert 'same body' in str(error)",
      "else: raise AssertionError('faces from different bodies were accepted')",
      "child = Component('Child', 'child-token'); child_body = Body(child)",
      "back.body = child_body",
      "try: call()",
      "except ValueError as error: assert 'Mixed coordinate contexts' in str(error)",
      "else: raise AssertionError('mixed component frames were accepted')",
      "child_front = Face('child-front', child_body, Point(0, 0, 0), Point(0, 0, 2))",
      "child_back = Face('child-back', child_body, Point(0, 0, 0.5), Point(0, 0, -3))",
      "occurrence = types.SimpleNamespace(component=child, fullPathName='Root:1+Child:1')",
      "root.allOccurrences = Collection([occurrence])",
      "ctx.entities = {'front': child_front, 'back': child_back}",
      "child_result = call()",
      "assert child_result['context']['space'] == 'component local'",
      "assert child_result['context']['component']['token'] == 'child-token'",
      "assert manager.calls[-1][0].nativeObject is child_front",
      "assert manager.calls[-1][1].nativeObject is child_back",
      "assert manager.calls[-1][0].assemblyContext is occurrence",
      "assert manager.calls[-1][1].assemblyContext is occurrence",
      "root.allOccurrences = Collection([occurrence, types.SimpleNamespace(component=child, fullPathName='Root:2+Child:1')])",
      "calls_before_ambiguity = len(manager.calls)",
      "try: call()",
      "except ValueError as error: assert 'unique root-context occurrence; found 2' in str(error)",
      "else: raise AssertionError('ambiguous native child occurrence was accepted')",
      "assert len(manager.calls) == calls_before_ambiguity",
      "first_proxy, second_proxy = proxy(child_front, occurrence), proxy(child_back, occurrence)",
      "ctx.entities = {'front': first_proxy, 'back': second_proxy}",
      "assembly_result = call()",
      "assert assembly_result['context']['space'] == 'assembly'",
      "assert manager.calls[-1] == (first_proxy, second_proxy)",
      "print(json.dumps({'value': value['value'], 'units': value['units'], 'managerCalls': len(manager.calls)}))",
    ].join("\n")
  );
  assert.deepEqual(JSON.parse(result), {
    value: 5,
    units: "mm",
    managerCalls: 10,
  });
});
