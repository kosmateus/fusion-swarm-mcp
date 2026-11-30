import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createCadRuntime } from "../src/cad/compiler";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import {
  cadStylePropertyCollectionPlan,
  cadStylePropertyValueDefinitions,
  cadStylePropertyValueSources,
  cadStylePropertyValueTypingSources,
  type CadStylePropertyShape,
} from "../src/cad/methods/shared/style-properties";

const density: CadStylePropertyShape = {
  id: "density",
  name: "Density",
  type: "FloatProperty",
  pythonClass: "FloatProperty",
  objectType: "adsk::core::FloatProperty",
  units: true,
  texture: false,
  limits: false,
  valueShape: "number",
  valueClass: "builtins.float",
  valueObjectType: null,
  valueObjectTypePresent: false,
};

const label: CadStylePropertyShape = {
  ...density,
  id: "label",
  name: "Label",
  type: "StringProperty",
  pythonClass: "StringProperty",
  objectType: "adsk::core::StringProperty",
  units: false,
  valueShape: "string",
  valueClass: "builtins.str",
};

test("exact SDK identity guards omit sibling cast dispatch and prefix data", () => {
  // Autodesk's Property/StringProperty contracts identify the actual concrete
  // type by objectType; these property types derive directly from Property.
  // https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/core_Property.htm
  // https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/core_StringProperty.htm
  const plan = cadStylePropertyCollectionPlan([density, label]);
  const code = plan.code("_copied_properties");
  assert.ok(!plan.roots.includes("_cad_style_property_type"));
  assert.doesNotMatch(
    code,
    /_cad_style_property_type\(|expected_type_names|type_prefixes|IntegerProperty|BooleanProperty|ChoiceProperty/
  );
  assert.match(code, /_cad_style_property_class != expected_python_class/);
  assert.match(code, /_cad_style_property_object_type != expected_object_type/);
});

test("non-exact SDK observations retain only their canonical first-match prefix", () => {
  const unusual = {
    ...label,
    pythonClass: "DerivedStringProperty",
    objectType: "vendor::DerivedStringProperty",
  };
  const plan = cadStylePropertyCollectionPlan([density, unusual]);
  assert.ok(plan.roots.includes("_cad_style_property_type"));
  const code = plan.code("_copied_properties");
  assert.match(
    code,
    /_cad_style_property_type\(property, \("FloatProperty", "IntegerProperty", "BooleanProperty", "StringProperty"\)\)/
  );
  assert.doesNotMatch(code, /type_prefixes|expected_type_names|ChoiceProperty/);
  assert.equal(code.match(/if _cad_style_property_type\(/g)?.length, 1);
});

test("captured style collection selects shape/value guards without resource lookup", () => {
  const plan = cadStylePropertyCollectionPlan([density]);
  const code = plan.code("_copied_properties");
  assert.match(code, /_cad_style_properties = _copied_properties/);
  assert.match(code, /_cad_style_properties\.count != 1/);
  assert.match(code, /expected_python_class/);
  assert.match(code, /type\(_cad_style_property_value\) is float/);
  assert.match(code, /_style_math\.isfinite/);
  assert.match(
    code,
    /_cad_style_final_snapshots != _cad_style_property_snapshots/
  );
  assert.doesNotMatch(
    code,
    /_mcp_result|owned_resource|document|resourceId|materialProperties/
  );
  assert.ok(!plan.roots.includes("_cad_style_property_owned_resource"));
});

test("actual prepared collection payload is strictly admitted without ownership or classifier code", async () => {
  const sourceRoot = path.resolve(__dirname, "../..");
  const admission = createPythonAdmission({
    typingRoot: path.join(sourceRoot, "runtime/python/typing"),
  });
  for (const shapes of [[], [density], [density, label]]) {
    const plan = cadStylePropertyCollectionPlan(shapes);
    const runtime = createCadRuntime({
      sourceRoot,
      detachTypeCheckSources: true,
      methods: [
        {
          operation: "fixture.style-collection",
          roots: plan.roots,
          conditions: {},
          definitions: cadStylePropertyValueDefinitions,
          sources: cadStylePropertyValueSources,
          typeCheckSources: [
            ...cadStylePropertyValueTypingSources,
            ...cadStylePropertyValueSources.filter(
              ({ symbol }) => symbol === "adsk"
            ),
          ],
          buildWrapper: () =>
            [
              'def selected(_copied_properties: "_CadStylePropertyCollection") -> list[dict[str, object]]:',
              ...plan
                .code("_copied_properties")
                .trimEnd()
                .split("\n")
                .map((line) => "    " + line),
              "    return _cad_style_property_snapshots",
              "",
            ].join("\n"),
        },
      ],
    });
    const document = {
      name: "Collection fixture",
      creationId: "collection-fixture",
    };
    const prepared = runtime.prepare({
      operation: "fixture.style-collection",
      data: {},
      document,
    });
    const code = prepared.request.code;
    const pinned = preparePinnedPython(
      code,
      document,
      "none",
      false,
      undefined,
      [],
      prepared.typeCheckPrelude
    );
    await admission
      .check(admission.prepare(pinned.admissionCode))
      .catch((error: unknown) => {
        throw new Error(JSON.stringify(error), { cause: error });
      });
    assert.doesNotMatch(
      code,
      /owned_resource|itemByProductType|materialProperties|def _cad_style_property_shape|def _cad_style_property_value_shape|from collections\.abc import Callable/
    );
    if (!shapes.length)
      assert.doesNotMatch(code, /\bimport\b|\bfor\b|_cad_cast/);
    else
      assert.doesNotMatch(
        code,
        /def _cad_style_property_type|_cad_style_property_type_prefixes|expected_type_names/
      );
    if (shapes.length)
      assert.match(prepared.typeCheckPrelude ?? "", /import Callable/);
  }
});

test("collection projection rejects changed ordered identity, capabilities and post-pass values", () => {
  const code = cadStylePropertyCollectionPlan([density]).code(
    "_copied_properties"
  );
  const run = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import json, math, types
class FloatProperty:
    id = "density"
    name = "Density"
    objectType = "adsk::core::FloatProperty"
    isReadOnly = False
    @property
    def units(self): return "kg/m^3"
    @property
    def value(self):
        self.reads += 1
        return self.amount if self.reads == 1 else self.final_amount
    def __init__(self):
        self.reads = 0
        self.amount = 7.8
        self.final_amount = 7.8
    @staticmethod
    def cast(value):
        return value if isinstance(value, FloatProperty) else None
class Collection:
    def __init__(self, prop): self.prop = prop
    @property
    def count(self): return 1
    def item(self, index):
        assert index == 0
        return self.prop
def execute(prop):
    scope = {
        "_copied_properties": Collection(prop),
        "_cad_cast": lambda annotation, item: item,
        "_cad_style_property_type": lambda prop, names: type(prop).__name__,
        "_cad_style_property_float_units": lambda prop: prop.units,
        "_style_math": math,
        "adsk": types.SimpleNamespace(core=types.SimpleNamespace(FloatProperty=FloatProperty)),
    }
    exec(${JSON.stringify(code)}, scope)
    return scope["_cad_style_property_snapshots"]
assert execute(FloatProperty()) == [{
    "id": "density", "name": "Density", "isReadOnly": False,
    "type": "FloatProperty", "units": "kg/m^3", "value": 7.8,
}]
for field, value in [("id", "other"), ("name", "Renamed"), ("objectType", "other"), ("amount", True), ("amount", math.nan), ("final_amount", 8.0)]:
    prop = FloatProperty()
    setattr(prop, field, value)
    try:
        execute(prop)
    except RuntimeError:
        pass
    else:
        raise AssertionError("Accepted changed " + field)
print("collection identity/capability/value guards PASS")
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(run.status, 0, run.stderr);
  assert.equal(
    run.stdout.trim(),
    "collection identity/capability/value guards PASS"
  );
});

test("an empty captured collection emits no unreachable readers or SDK imports", () => {
  const plan = cadStylePropertyCollectionPlan([]);
  const code = plan.code("_copied_properties");
  assert.deepEqual(plan.roots, []);
  assert.match(code, /_copied_properties\.count != 0/);
  assert.match(code, /_cad_style_property_snapshots.*= \[\]/);
  assert.doesNotMatch(
    code,
    /\bfor\b|\bdef\b|adsk|_cad_cast|_cad_style_property_rows/
  );
});

test("captured collection plans detach shapes and reject code-like bindings", () => {
  const shapes = [{ ...density }];
  const plan = cadStylePropertyCollectionPlan(shapes);
  const before = plan.code("_copied_properties");
  shapes[0]!.id = "changed";
  assert.equal(plan.code("_copied_properties"), before);
  for (const invalid of [
    "",
    "x; mutate()",
    "created.materialProperties",
    "__import__('os')",
    "while",
    "None",
    "_cad_style_properties",
  ])
    assert.throws(() => plan.code(invalid), /collection binding/);
  assert.throws(
    () => cadStylePropertyCollectionPlan([density, density]),
    /Invalid observed/
  );
});
