import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { createPythonAdmission } from "../src/python";
import {
  cadStylePropertyValueDefinitions,
  cadStylePropertyValuePlan,
  cadStylePropertyValueSources,
  cadStylePropertyValueTypingSources,
  cadStylePropertyInfoPlan,
  cadStylePropertyObservedPlan,
  cadStylePropertyValueGuardPlan,
  decodeCadStylePropertyObservation,
  decodeCadStylePropertyShapes,
} from "../src/cad/methods/shared/style-properties";

test("value change guards specialize primitives and reject shape changes", () => {
  const observation = {
    id: "density",
    name: "Density",
    type: "FloatProperty",
    pythonClass: "FloatProperty",
    objectType: "adsk::core::FloatProperty",
    units: true,
    texture: true,
    limits: true,
    valueShape: "number",
    valueClass: "builtins.float",
    valueObjectType: null,
    valueObjectTypePresent: false,
  };
  const numeric = cadStylePropertyValueGuardPlan(observation);
  assert.deepEqual(numeric.roots, ["_style_math"]);
  assert.equal(
    numeric.condition("value"),
    "type(value) is float and _style_math.isfinite(value)"
  );
  const nonfinite = cadStylePropertyValueGuardPlan({
    ...observation,
    valueShape: "repr",
  });
  const string = cadStylePropertyValueGuardPlan({
    ...observation,
    valueShape: "string",
    valueClass: "builtins.str",
  });
  assert.deepEqual(string.roots, []);
  assert.equal(string.condition("value"), "type(value) is str");
  const sdk = cadStylePropertyValueGuardPlan({
    ...observation,
    valueShape: "color",
    valueClass: "adsk.core.Color",
  });
  assert.deepEqual(sdk.roots, []);
  assert.doesNotMatch(sdk.condition("value"), /objectType|value_shape/);
  assert.throws(
    () =>
      cadStylePropertyValueGuardPlan({
        ...observation,
        valueShape: "boolean",
      }),
    /class and shape disagree/
  );
  const result = spawnSync(
    "python3",
    [
      "-c",
      [
        "import math as _style_math",
        `def numeric(value): return ${numeric.condition("value")}`,
        `def nonfinite(value): return ${nonfinite.condition("value")}`,
        `def string(value): return ${string.condition("value")}`,
        "assert numeric(2.5)",
        "assert not numeric(True) and not numeric(2) and not numeric('2')",
        "assert not numeric(float('nan')) and not numeric(float('inf'))",
        "assert nonfinite(float('nan')) and nonfinite(float('inf'))",
        "assert not nonfinite(1.5) and not nonfinite('nan')",
        "assert string('changed value is allowed') and not string(None)",
      ].join("\n"),
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
});

test("prepared primitive value guards exclude classifier and SDK dependencies", async () => {
  const sourceRoot = path.resolve(__dirname, "../..");
  const admission = createPythonAdmission({
    typingRoot: path.join(sourceRoot, "runtime/python/typing"),
  });
  for (const [valueClass, valueShape] of [
    ["builtins.float", "number"],
    ["builtins.float", "repr"],
    ["builtins.str", "string"],
    ["builtins.bool", "boolean"],
    ["builtins.NoneType", "null"],
  ]) {
    const plan = cadStylePropertyValueGuardPlan({
      id: "observed",
      name: "Observed",
      type: "Property",
      pythonClass: "Property",
      objectType: "adsk::core::Property",
      units: false,
      texture: false,
      limits: false,
      valueClass: valueClass!,
      valueShape: valueShape!,
      valueObjectType: null,
      valueObjectTypePresent: false,
    });
    const runtime = createCadRuntime({
      sourceRoot,
      methods: [
        {
          operation: "fixture.style-property-guard",
          roots: () => plan.roots,
          conditions: {},
          definitions: cadStylePropertyValueDefinitions,
          sources: cadStylePropertyValueSources,
          typingSources: cadStylePropertyValueTypingSources,
          buildWrapper: () =>
            `def check(value: object) -> bool:\n    return ${plan.condition("value")}\n`,
        },
      ],
    });
    const prepared = runtime.prepare({
      operation: "fixture.style-property-guard",
      data: {},
      document: { name: "Guard fields", creationId: "guard-fields" },
    });
    await admission.check(admission.prepare(prepared.request.code));
    assert.doesNotMatch(
      prepared.request.code,
      /adsk|Protocol|def _cad_style_property_value_shape|hasattr|__module__/
    );
    if (valueClass === "builtins.float")
      assert.match(prepared.request.code, /import math as _style_math/);
    else assert.doesNotMatch(prepared.request.code, /import math|isfinite/);
  }
});

test("property result fields follow the bound observation without generic branches", () => {
  const base = {
    id: "density",
    name: "Density",
    type: "FloatProperty",
    pythonClass: "FloatProperty",
    objectType: "adsk::core::FloatProperty",
    units: true,
    texture: true,
    limits: true,
    valueShape: "number",
    valueClass: "builtins.float",
    valueObjectType: null,
    valueObjectTypePresent: false,
  };
  const numeric = cadStylePropertyInfoPlan(base);
  assert.deepEqual(numeric.roots, ["_cad_style_property_float_units"]);
  assert.equal(numeric.propertyType, "adsk.core.FloatProperty");
  assert.equal(
    numeric.project("prop", "value"),
    '{"id": prop.id, "name": prop.name, "isReadOnly": prop.isReadOnly, "type": "FloatProperty", "units": _cad_style_property_float_units(prop), "value": value, "hasConnectedTexture": prop.hasConnectedTexture, "hasLimits": prop.hasLimits}'
  );
  assert.throws(() => numeric.project("prop"), /expression is required/);
  const string = cadStylePropertyInfoPlan({
    ...base,
    type: "StringProperty",
    units: false,
    texture: false,
    limits: false,
    valueShape: "string",
    valueClass: "builtins.str",
  });
  assert.deepEqual(string.roots, []);
  assert.doesNotMatch(
    string.project("prop", "value"),
    /units|Texture|Limits|hasattr|isinstance/
  );
  const noValue = cadStylePropertyInfoPlan({
    ...base,
    type: "Property",
    units: false,
    texture: false,
    limits: false,
    valueShape: null,
    valueClass: null,
  });
  assert.deepEqual(noValue.roots, []);
  assert.doesNotMatch(noValue.project("prop"), /value|units|Texture|Limits/);
});

test("prepared SDK property results admit only selected fields and units helper", async () => {
  const sourceRoot = path.resolve(__dirname, "../..");
  const admission = createPythonAdmission({
    typingRoot: path.join(sourceRoot, "runtime/python/typing"),
  });
  for (const type of ["FloatProperty", "StringProperty"]) {
    const numeric = type === "FloatProperty";
    const plan = cadStylePropertyInfoPlan({
      id: "observed-id",
      name: "Observed",
      type,
      pythonClass: type,
      objectType: `adsk::core::${type}`,
      units: numeric,
      texture: numeric,
      limits: numeric,
      valueShape: numeric ? "number" : "string",
      valueClass: numeric ? "builtins.float" : "builtins.str",
      valueObjectType: null,
      valueObjectTypePresent: false,
    });
    const runtime = createCadRuntime({
      sourceRoot,
      methods: [
        {
          operation: "fixture.style-property-info",
          roots: () => [...plan.roots, "adsk"],
          conditions: {},
          definitions: cadStylePropertyValueDefinitions,
          sources: cadStylePropertyValueSources,
          typingSources: cadStylePropertyValueTypingSources,
          buildWrapper: () =>
            [
              `def selected_property(prop: "${plan.propertyType}") -> object:`,
              `    return ${plan.project("prop", "prop.value")}`,
              "",
            ].join("\n"),
        },
      ],
    });
    const prepared = runtime.prepare({
      operation: "fixture.style-property-info",
      data: {},
      document: { name: "Property fields", creationId: "property-fields" },
    });
    const code = prepared.request.code;
    await admission.check(admission.prepare(code));
    assert.doesNotMatch(
      code,
      /def _cad_style_property_shape|def _cad_style_property_type|hasattr|isinstance|Protocol|import math/
    );
    if (numeric) {
      assert.match(code, /def _cad_style_property_float_units/);
      assert.doesNotMatch(code, /def _cad_style_property_units\(/);
    } else {
      assert.doesNotMatch(
        code,
        /units|hasConnectedTexture|hasLimits|FloatProperty/
      );
    }
  }
});

test("property observation decoding is exact, detached and rejects ambiguous IDs", () => {
  const property = {
    id: "density",
    name: "Density",
    type: "FloatProperty",
    pythonClass: "FloatProperty",
    objectType: "adsk::core::FloatProperty",
    units: true,
    texture: false,
    limits: true,
    valueShape: "number",
    valueClass: "builtins.float",
    valueObjectType: null,
    valueObjectTypePresent: false,
  };
  const decoded = decodeCadStylePropertyShapes([property]);
  assert.deepEqual(decoded, [property]);
  assert.ok(Object.isFrozen(decoded));
  assert.ok(Object.isFrozen(decoded[0]));
  property.id = "changed-after-decoding";
  assert.equal(decoded[0]?.id, "density");
  assert.deepEqual(decodeCadStylePropertyShapes([]), []);
  for (const input of [
    null,
    {},
    [null],
    [property, property],
    [{ ...property, units: "true" }],
    [{ ...property, type: "UnknownProperty" }],
    [{ ...property, valueShape: "whole-engine" }],
    [{ ...property, valueShape: null }],
    [{ ...property, valueClass: null }],
    [{ ...property, unexpected: true }],
  ])
    assert.throws(
      () => decodeCadStylePropertyShapes(input),
      /Invalid observed/
    );
  assert.equal(
    decodeCadStylePropertyShapes([
      {
        ...property,
        valueShape: null,
        valueClass: null,
        valueObjectType: null,
        valueObjectTypePresent: false,
      },
    ])[0]?.valueShape,
    null
  );
});

test("resource observations bind the pinned document and exact copy identity", () => {
  const property = {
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
  const observation = {
    documentCreationId: "document-1",
    resourceId: "copy-id",
    resourceName: "Copy",
    propertyCount: 1,
    properties: [property],
  };
  const decoded = decodeCadStylePropertyObservation(observation, "document-1");
  assert.deepEqual(decoded, observation);
  assert.ok(Object.isFrozen(decoded));
  assert.ok(Object.isFrozen(decoded.properties));
  assert.ok(Object.isFrozen(decoded.properties[0]));
  assert.throws(
    () => decodeCadStylePropertyObservation(observation, "document-2"),
    /Invalid observed/
  );
  for (const invalid of [
    { ...observation, resourceId: "" },
    { ...observation, resourceName: "" },
    { ...observation, propertyCount: 0 },
    { ...observation, extra: true },
  ])
    assert.throws(
      () => decodeCadStylePropertyObservation(invalid, "document-1"),
      /Invalid observed/
    );
});

test("observed property plan admits only the bound per-input projection", async () => {
  const sourceRoot = path.resolve(__dirname, "../..");
  const observation = {
    documentCreationId: "document-1",
    resourceId: "copy-id",
    resourceName: "Copy",
    propertyCount: 1,
    properties: [
      {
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
      },
    ],
  };
  const plan = cadStylePropertyObservedPlan(observation, "document-1");
  assert.ok(plan.roots.includes("adsk"));
  assert.ok(plan.roots.includes("_cad_cast"));
  assert.ok(plan.roots.includes("_style_math"));
  assert.ok(plan.roots.includes("_cad_style_property_float_units"));
  assert.ok(plan.roots.includes("_cad_style_property_type"));
  const source = plan.code("document", "resource");
  assert.match(source, /document\.creationId != "document-1"/);
  assert.match(source, /resource\.id != "copy-id"/);
  assert.match(source, /resource\.name != "Copy"/);
  assert.match(source, /resource\.materialProperties/);
  assert.match(source, /_cad_style_properties\.count != 1/);
  assert.match(source, /property\.id == "density"/);
  assert.match(source, /property\.name == "Density"/);
  assert.match(source, /def _cad_style_property_guard_0/);
  assert.match(source, /type\(_cad_style_property_guard_value_0\) is float/);
  assert.match(
    source,
    /_style_math\.isfinite\(_cad_style_property_guard_value_0\)/
  );
  assert.match(source, /_cad_style_property_type_names = \("FloatProperty",\)/);
  assert.doesNotMatch(
    source,
    /_cad_style_property_value_shape\(|AppearanceTextureProperty|IntegerProperty|_cad_style_property_(?:color|xyz|named)\(/
  );

  const typeOrder = [
    "FloatProperty",
    "IntegerProperty",
    "BooleanProperty",
    "StringProperty",
    "ColorProperty",
    "ChoiceProperty",
    "AppearanceTextureProperty",
  ];
  for (const type of ["FloatProperty", "StringProperty", "Property"]) {
    const typedObservation = {
      ...observation,
      properties: [
        {
          ...observation.properties[0]!,
          type,
          pythonClass: type,
          objectType: `adsk::core::${type}`,
          units: false,
          valueShape: null,
          valueClass: null,
          valueObjectType: null,
          valueObjectTypePresent: false,
        },
      ],
    };
    const typedSource = cadStylePropertyObservedPlan(
      typedObservation,
      "document-1"
    ).code("document", "resource");
    const count =
      type === "Property" ? typeOrder.length : typeOrder.indexOf(type) + 1;
    const names = typeOrder.slice(0, count);
    const namesSource = `(${names.map((name) => JSON.stringify(name)).join(", ")}${names.length === 1 ? "," : ""})`;
    assert.ok(
      typedSource.includes(`_cad_style_property_type_names = ${namesSource}`),
      `${type}: ${typedSource}`
    );
  }

  const runtime = createCadRuntime({
    sourceRoot,
    methods: [
      {
        operation: "fixture.style-property-observed",
        roots: () => plan.roots,
        conditions: {},
        definitions: cadStylePropertyValueDefinitions,
        sources: cadStylePropertyValueSources,
        typingSources: cadStylePropertyValueTypingSources,
        buildWrapper: () => {
          const body = plan
            .code("_cad_style_document", "resource")
            .trimEnd()
            .split("\n")
            .map((line) => `    ${line}`)
            .join("\n");
          return [
            'def selected(document: object, resource: "_CadStylePropertyResource") -> object:',
            '    _cad_style_document = _cad_cast("adsk.core.Document", document)',
            body,
            "    return _mcp_result",
            "",
          ].join("\n");
        },
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.style-property-observed",
    data: {},
    document: { name: "Observed style", creationId: "document-1" },
  });
  const code = prepared.request.code;
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  assert.match(code, /def _cad_style_property_float_units/);
  assert.match(
    code,
    /_cad_style_property_type\(property, _cad_style_property_type_names\)/
  );
  assert.match(code, /_cad_style_property_guards/);
  assert.match(code, /resource\.materialProperties/);
  assert.doesNotMatch(
    code,
    /def _cad_style_property_(?:shape|collection_shape|resource_shape|value_shape|color|xyz|named)\(|AppearanceTextureProperty|IntegerProperty|_CadStyleProperty(?:Color|Named|Typed|XYZ)/
  );
});

test("51 observed material properties stay strictly admissible and selective", async () => {
  const sourceRoot = path.resolve(__dirname, "../..");
  const types = [
    ...Array.from({ length: 15 }, () => "StringProperty"),
    ...Array.from({ length: 32 }, () => "FloatProperty"),
    ...Array.from({ length: 3 }, () => "ChoiceProperty"),
    "BooleanProperty",
  ];
  const properties = types.map((type, index) => {
    const floating = type === "FloatProperty";
    const boolean = type === "BooleanProperty";
    return {
      id: `property-${index}`,
      name: `Property ${index}`,
      type,
      pythonClass: type,
      objectType: `adsk::core::${type}`,
      units: floating,
      texture: floating,
      limits: floating,
      valueShape: floating ? "number" : boolean ? "boolean" : "string",
      valueClass: floating
        ? "builtins.float"
        : boolean
          ? "builtins.bool"
          : "builtins.str",
      valueObjectType: null,
      valueObjectTypePresent: false,
    };
  });
  const plan = cadStylePropertyObservedPlan(
    {
      documentCreationId: "document-51",
      resourceId: "copy-51",
      resourceName: "Observed copy",
      propertyCount: properties.length,
      properties,
    },
    "document-51"
  );
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [
      {
        operation: "fixture.style-property-observed-many",
        roots: plan.roots,
        conditions: {},
        definitions: cadStylePropertyValueDefinitions,
        sources: cadStylePropertyValueSources,
        typingSources: cadStylePropertyValueTypingSources,
        buildWrapper: () => {
          const body = plan
            .code("document", "resource")
            .trimEnd()
            .split("\n")
            .map((line) => `    ${line}`)
            .join("\n");
          return [
            'def selected(document: "adsk.core.Document", resource: "_CadStylePropertyResource") -> object:',
            body,
            "    return _mcp_result",
            "",
          ].join("\n");
        },
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.style-property-observed-many",
    data: {},
    document: { name: "Observed style", creationId: "document-51" },
  });
  const code = prepared.request.code;
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  assert.ok(Buffer.byteLength(code) < 80_000);
  assert.match(
    code,
    /_cad_style_property_type_names = \("FloatProperty", "IntegerProperty", "BooleanProperty", "StringProperty", "ColorProperty", "ChoiceProperty"\)/
  );
  assert.doesNotMatch(
    code,
    /AppearanceTextureProperty|def _cad_style_property_(?:value_shape|resource_shape|collection_shape|sdk_color|sdk_point|sdk_vector|color|xyz|named)\(|_CadStyleProperty(?:Color|Named|Typed|XYZ)/
  );
});

test("observed property plan rejects stale identities and changed value shape", () => {
  const observation = {
    documentCreationId: "document-1",
    resourceId: "copy-id",
    resourceName: "Copy",
    propertyCount: 1,
    properties: [
      {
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
      },
    ],
  };
  const plan = cadStylePropertyObservedPlan(observation, "document-1");
  const code = plan.code("document", "resource");
  const harness = `
import json
import math
import sys
import types

mode = sys.argv[1]
class FloatProperty:
    units = "cm"
    def __init__(self):
        self.id = "density"
        self.name = "Density"
        self.objectType = "adsk::core::FloatProperty"
        self._value = 1.5
        self._resource = None
    @staticmethod
    def cast(value):
        return value if isinstance(value, FloatProperty) else None
    @property
    def value(self):
        return self._value
    @property
    def isReadOnly(self):
        if mode == "change-value-during-projection":
            self._value = "changed"
        if mode == "change-resource-during-projection":
            self._resource.id = "changed"
        return False

class Collection:
    def __init__(self, items):
        self.items = items
    @property
    def count(self):
        return len(self.items) + (1 if mode == "change-count" else 0)
    def item(self, index):
        return self.items[index]

class Resource:
    def __init__(self, prop):
        self.id = "copy-id"
        self.name = "Copy"
        self.materialProperties = Collection([prop])
        prop._resource = self

class Document:
    creationId = "document-1"

prop = FloatProperty()
resource = Resource(prop)
document = Document()
if mode == "change-document":
    document.creationId = "changed"
if mode == "change-resource":
    resource.id = "changed"
if mode == "change-property":
    prop.id = "changed"
adsk = types.SimpleNamespace(core=types.SimpleNamespace(FloatProperty=FloatProperty))
def style_property_type(prop, type_names):
    for name in type_names:
        caster = getattr(adsk.core, name, None)
        if caster is not None and caster.cast(prop) is not None:
            return name
    return "Property"
namespace = {
    "adsk": adsk,
    "_cad_cast": lambda _kind, value: value,
    "_cad_style_property_type": style_property_type,
    "_style_math": math,
    "_cad_style_property_float_units": lambda value: value.units,
    "document": document,
    "resource": resource,
}
try:
    exec(${JSON.stringify(code)}, namespace)
except RuntimeError as error:
    print("REJECT:" + str(error))
else:
    print("OK:" + json.dumps(namespace["_mcp_result"], sort_keys=True))
`;
  const run = (mode: string) =>
    spawnSync("python3", ["-c", harness, mode], { encoding: "utf8" });
  const success = run("stable");
  assert.equal(success.status, 0, success.stderr);
  assert.match(success.stdout, /^OK:/);
  assert.match(success.stdout, /"value": 1\.5/);
  for (const mode of [
    "change-document",
    "change-resource",
    "change-property",
    "change-count",
    "change-value-during-projection",
    "change-resource-during-projection",
  ]) {
    const result = run(mode);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^REJECT:/, `${mode}: ${result.stdout}`);
  }
});

test("actual prepared projection excludes observation and unrelated value helpers", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(__dirname, "../../runtime/python/typing"),
  });
  for (const shape of [
    "null",
    "boolean",
    "number",
    "string",
    "color",
    "Point3D",
    "Vector3D",
    "named",
    "repr",
  ] as const) {
    const plan = cadStylePropertyValuePlan(shape);
    const value = {
      null: "None",
      boolean: "True",
      number: "1.5",
      string: '"text"',
      color: 'cast("_CadStylePropertyColor", object())',
      Point3D: 'cast("_CadStylePropertyXYZ", object())',
      Vector3D: 'cast("_CadStylePropertyXYZ", object())',
      named: 'cast("_CadStylePropertyNamed", object())',
      repr: "object()",
    }[shape];
    assert.ok(value);
    const runtime = createCadRuntime({
      sourceRoot: path.resolve(__dirname, "../.."),
      methods: [
        {
          operation: "fixture.style-property-value",
          roots: () => plan.roots,
          conditions: {},
          definitions: cadStylePropertyValueDefinitions,
          sources: cadStylePropertyValueSources,
          typingSources: cadStylePropertyValueTypingSources,
          buildWrapper: () =>
            [
              ...(plan.roots.length > 0 ? ["from typing import cast"] : []),
              `value = ${value}`,
              `_mcp_result = ${plan.project("value")}`,
              "",
            ].join("\n"),
        },
      ],
    });
    const prepared = runtime.prepare({
      operation: "fixture.style-property-value",
      data: {},
      document: { name: "Value slices", creationId: "value-slices" },
    });
    const code = prepared.request.code;
    await admission.check(admission.prepare(code));
    assert.doesNotMatch(
      code,
      /def _cad_style_property_value_shape|import math|adsk/
    );
    for (const symbol of [
      "_cad_style_property_color",
      "_cad_style_property_xyz",
      "_cad_style_property_named",
    ]) {
      if (plan.roots.includes(symbol))
        assert.match(code, new RegExp(`def ${symbol}\\(`));
      else assert.doesNotMatch(code, new RegExp(`def ${symbol}\\(`));
    }
  }
});

test("observed value plans select only the required projection", () => {
  for (const shape of ["null", "boolean", "number", "string"]) {
    const plan = cadStylePropertyValuePlan(shape);
    assert.deepEqual(plan.roots, []);
    assert.equal(plan.project("value"), "value");
  }
  for (const [shape, symbol] of [
    ["color", "_cad_style_property_color"],
    ["named", "_cad_style_property_named"],
    ["Point3D", "_cad_style_property_xyz"],
    ["Vector3D", "_cad_style_property_xyz"],
  ]) {
    const plan = cadStylePropertyValuePlan(shape);
    assert.deepEqual(plan.roots, [symbol]);
    assert.match(plan.project("value"), new RegExp(`^${symbol}\\(value`));
  }
  assert.deepEqual(cadStylePropertyValuePlan("repr").roots, []);
  assert.equal(
    cadStylePropertyValuePlan("repr").project("value"),
    "str(value)"
  );
  for (const invalid of [
    undefined,
    null,
    {},
    [],
    "",
    "unknown",
    "whole-engine",
  ])
    assert.throws(
      () => cadStylePropertyValuePlan(invalid),
      /Unsupported observed/
    );
});

test("observed SDK classes omit structural protocols and unused fallback branches", async () => {
  const sourceRoot = path.resolve(__dirname, "../..");
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const [shape, valueClass, symbol] of [
    ["color", "adsk.core.Color", "_cad_style_property_sdk_color"],
    ["Point3D", "adsk.core.Point3D", "_cad_style_property_sdk_point"],
    ["Vector3D", "adsk.core.Vector3D", "_cad_style_property_sdk_vector"],
  ]) {
    const plan = cadStylePropertyValuePlan(shape, valueClass);
    assert.deepEqual(plan.roots, [symbol]);
    const runtime = createCadRuntime({
      sourceRoot,
      methods: [
        {
          operation: "fixture.sdk-style-value",
          roots: plan.roots,
          conditions: {},
          definitions: cadStylePropertyValueDefinitions,
          sources: cadStylePropertyValueSources,
          typingSources: cadStylePropertyValueTypingSources,
          buildWrapper: () =>
            `from typing import cast\nvalue = cast("${valueClass}", object())\n_mcp_result = ${plan.project("value")}\n`,
        },
      ],
    });
    const prepared = runtime.prepare({
      operation: "fixture.sdk-style-value",
      data: {},
      document: { name: "SDK value", creationId: "sdk-value" },
    });
    assert.doesNotMatch(
      prepared.request.code,
      /Protocol|_CadStyleProperty|getattr|value_shape/
    );
    await admission.check(admission.prepare(prepared.request.code));
  }
  assert.throws(
    () => cadStylePropertyValuePlan("named", "adsk.core.Color"),
    /class and shape disagree/
  );
});

test("observation classifier has its own admitted source closure", async () => {
  const sourceRoot = path.resolve(__dirname, "../..");
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [
      {
        operation: "fixture.style-value-observation",
        roots: ["_cad_style_property_value_shape"],
        conditions: {},
        definitions: cadStylePropertyValueDefinitions,
        sources: cadStylePropertyValueSources,
        typingSources: cadStylePropertyValueTypingSources,
        buildWrapper: () =>
          "value: object = object()\n_mcp_result = _cad_style_property_value_shape(value)\n",
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.style-value-observation",
    data: {},
    document: { name: "Value observation", creationId: "value-observation" },
  });
  assert.doesNotMatch(
    prepared.request.code,
    /def _cad_style_property_(?:color|xyz|named|units|type)\(|adsk/
  );
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});

test("actual property observation is independently typed without serializer helpers", async () => {
  const sourceRoot = path.resolve(__dirname, "../..");
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [
      {
        operation: "fixture.style-property-observation",
        roots: ["_cad_style_property_shape"],
        conditions: {},
        definitions: cadStylePropertyValueDefinitions,
        sources: cadStylePropertyValueSources,
        typingSources: cadStylePropertyValueTypingSources,
        buildWrapper: () =>
          '_mcp_result = _cad_style_property_shape(_cad_cast("adsk.core.Property", object()))\n',
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.style-property-observation",
    data: {},
    document: {
      name: "Property observation",
      creationId: "property-observation",
    },
  });
  assert.doesNotMatch(
    prepared.request.code,
    /def _cad_style_property_(?:color|xyz|named|units)\(/
  );
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});

test("actual resource observation admits guards without result serializers", async () => {
  const sourceRoot = path.resolve(__dirname, "../..");
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [
      {
        operation: "fixture.style-property-resource-observation",
        roots: ["_cad_style_property_resource_shape"],
        conditions: {},
        definitions: cadStylePropertyValueDefinitions,
        sources: cadStylePropertyValueSources,
        typingSources: cadStylePropertyValueTypingSources,
        buildWrapper: () =>
          [
            'def observe(document: "adsk.core.Document", resource: "_CadStylePropertyResource") -> object:',
            '    return _cad_style_property_resource_shape(document, resource, "pinned-cid")',
            "",
          ].join("\n"),
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.style-property-resource-observation",
    data: {},
    document: { name: "Resource observation", creationId: "pinned-cid" },
  });
  const code = prepared.request.code;
  assert.match(code, /def _cad_style_property_resource_shape/);
  assert.match(code, /def _cad_style_property_collection_shape/);
  assert.match(code, /expected_document_creation_id/);
  assert.doesNotMatch(
    code,
    /def _cad_style_property_(?:color|sdk_color|sdk_point|sdk_vector|xyz|named|units|float_units)\(/
  );
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
});

test("style value slices preserve historical precedence and projections", () => {
  const root = path.resolve(__dirname, "../..");
  const result = spawnSync(
    "python3",
    [
      "-c",
      `
import math
import pathlib
import sys
import typing
import types
from types import SimpleNamespace as Box

root = pathlib.Path(sys.argv[1])
adsk = types.ModuleType("adsk")
adsk.core = types.ModuleType("adsk.core")
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = adsk.core
namespace = {
    "adsk": adsk,
    "_CAD_PROTOCOL": typing.Protocol,
    "_cad_cast": lambda kind, value: value,
    "_cad_xyz": lambda value: [float(value.x), float(value.y), float(value.z)],
    "_style_math": math,
}
exec((root / "tests/fixtures/style-property-value-history.py").read_text(), namespace)
exec((root / "src/cad/methods/shared/style-properties.py").read_text(), namespace)

class Representation:
    def __str__(self):
        return "opaque historical value"

class ColorMetadataTrap:
    red, green, blue = 1, 2, 3

    @property
    def objectType(self):
        raise RuntimeError("Color projection must not inspect objectType")

# Hybrid objects deliberately exercise precedence, not just disjoint SDK types.
cases = [
    (None, "null"),
    (True, "boolean"),
    (False, "boolean"),
    (3, "number"),
    (2.5, "number"),
    ("text", "string"),
    (float("inf"), "repr"),
    (float("nan"), "repr"),
    (Representation(), "repr"),
    (Box(red=1.9, green=2, blue=3, name="not named", value=9), "color"),
    (Box(red=1, green=2, blue=3, opacity=4), "color"),
    (Box(objectType="adsk::core::Point3D", x=1, y=2, z=3, name="ignored", value=8), "Point3D"),
    (Box(objectType="adsk::core::Vector3D", x=1.5, y=2, z=3), "Vector3D"),
    (Box(objectType="adsk::core::Other", name="choice", value=7), "named"),
    (Box(name="choice", value=7), "named"),
    (Box(objectType="adsk::core::Other"), "repr"),
    (ColorMetadataTrap(), "color"),
]
for value, expected in cases:
    actual = namespace["_cad_style_property_value_shape"](value)
    assert actual == expected, (actual, expected)
    if actual == "color":
        projected = namespace["_cad_style_property_color"](value)
    elif actual in ("Point3D", "Vector3D"):
        projected = namespace["_cad_style_property_xyz"](value, actual)
    elif actual == "named":
        projected = namespace["_cad_style_property_named"](value)
    elif actual == "repr":
        projected = str(value)
    else:
        projected = value
    historical = namespace["_style_prop_value"](value)
    assert projected == historical, (projected, historical)

names = [
    "FloatProperty", "IntegerProperty", "BooleanProperty", "StringProperty",
    "ColorProperty", "ChoiceProperty", "AppearanceTextureProperty",
]
for name in names:
    setattr(adsk.core, name, Box(cast=lambda prop, name=name: prop if name in prop.matches else None))
for matches in [[], *[[name] for name in names], names, list(reversed(names))]:
    prop = Box(matches=matches)
    assert namespace["_cad_style_property_type"](prop, names) == namespace["_style_prop_type"](prop)

class BrokenUnits:
    @property
    def units(self):
        raise RuntimeError("InternalValidationError")

assert namespace["_cad_style_property_units"](Box(units="cm")) == "cm"
assert namespace["_cad_style_property_units"](BrokenUnits()) == "unknown"
assert namespace["_cad_style_property_float_units"](BrokenUnits()) == "unknown"
for value, symbol in [
    (Box(red=1, green=2, blue=3, opacity=4), "_cad_style_property_sdk_color"),
    (Box(objectType="adsk::core::Point3D", x=1, y=2, z=3), "_cad_style_property_sdk_point"),
    (Box(objectType="adsk::core::Vector3D", x=1, y=2, z=3), "_cad_style_property_sdk_vector"),
]:
    assert namespace[symbol](value) == namespace["_style_prop_value"](value)

class NumericProperty(BrokenUnits):
    id = "numeric-property"
    name = "Numeric"
    objectType = "adsk::core::FloatProperty"
    matches = ["FloatProperty"]
    value = 1.5
    hasLimits = False

shape = namespace["_cad_style_property_shape"](NumericProperty())
assert shape == {
    "id": "numeric-property",
    "name": "Numeric",
    "type": "FloatProperty",
    "pythonClass": "NumericProperty",
    "objectType": "adsk::core::FloatProperty",
    "units": True,
    "texture": False,
    "limits": True,
    "valueShape": "number",
    "valueClass": "builtins.float",
    "valueObjectType": None,
    "valueObjectTypePresent": False,
}
without_value = Box(id="absent", name="Absent", matches=[], objectType="adsk::core::Property")
null_value = Box(id="null", name="Null", matches=[], objectType="adsk::core::Property", value=None)
assert namespace["_cad_style_property_shape"](without_value)["valueShape"] is None
assert namespace["_cad_style_property_shape"](null_value)["valueShape"] == "null"
color_value = Box(id="color", name="Color", matches=[], objectType="adsk::core::Property", value=ColorMetadataTrap())
assert namespace["_cad_style_property_shape"](color_value)["valueObjectType"] is None

class Property:
    id = "density"
    name = "Density"
    objectType = "adsk::core::Property"
    matches = []

class Collection:
    def __init__(self, values):
        self.values = values
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]

class Resource:
    id = "copy-id"
    name = "Copy"
    def __init__(self, properties):
        self.materialProperties = properties

class Document:
    creationId = "pinned-cid"

resource_shape = namespace["_cad_style_property_resource_shape"]
resource = Resource(Collection([Property()]))
observed = resource_shape(Document(), resource, "pinned-cid")
assert observed == {
    "documentCreationId": "pinned-cid",
    "resourceId": "copy-id",
    "resourceName": "Copy",
    "propertyCount": 1,
    "properties": [{
        "id": "density",
        "name": "Density",
        "type": "Property",
        "pythonClass": "Property",
        "objectType": "adsk::core::Property",
        "units": False,
        "texture": False,
        "limits": False,
        "valueShape": None,
        "valueClass": None,
        "valueObjectType": None,
        "valueObjectTypePresent": False,
    }],
}
try:
    resource_shape(Document(), resource, "different-cid")
except RuntimeError:
    pass
else:
    raise AssertionError("wrong document identity was accepted")

class ChangingCollection(Collection):
    def __init__(self):
        self.calls = 0
        self.values = [Property()]
    def item(self, index):
        self.calls += 1
        if self.calls == 1:
            return Property()
        return Box(
            id="changed",
            name="Changed",
            objectType="adsk::core::Property",
            matches=[],
        )

try:
    resource_shape(Document(), Resource(ChangingCollection()), "pinned-cid")
except RuntimeError:
    pass
else:
    raise AssertionError("changed collection member was accepted")

class ChangingDocument:
    @property
    def creationId(self):
        self.calls = getattr(self, "calls", 0) + 1
        return "pinned-cid" if self.calls == 1 else "changed"

try:
    resource_shape(ChangingDocument(), Resource(Collection([Property()])), "pinned-cid")
except RuntimeError:
    pass
else:
    raise AssertionError("changed document identity was accepted")
print(len(cases))
`,
      root,
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "17");
});
