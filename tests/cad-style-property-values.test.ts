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
  cadStylePropertyValueGuardPlan,
  decodeCadStylePropertyShapes,
} from "../src/cad/methods/shared/style-properties";

test("value change guards specialize primitives and reject shape changes", () => {
  const observation = {
    id: "density",
    type: "FloatProperty",
    pythonClass: "FloatProperty",
    objectType: "adsk::core::FloatProperty",
    units: true,
    texture: true,
    limits: true,
    valueShape: "number",
    valueClass: "builtins.float",
    valueObjectType: null,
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
      type: "Property",
      pythonClass: "Property",
      objectType: "adsk::core::Property",
      units: false,
      texture: false,
      limits: false,
      valueClass: valueClass!,
      valueShape: valueShape!,
      valueObjectType: null,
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
    type: "FloatProperty",
    pythonClass: "FloatProperty",
    objectType: "adsk::core::FloatProperty",
    units: true,
    texture: true,
    limits: true,
    valueShape: "number",
    valueClass: "builtins.float",
    valueObjectType: null,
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
      type,
      pythonClass: type,
      objectType: `adsk::core::${type}`,
      units: numeric,
      texture: numeric,
      limits: numeric,
      valueShape: numeric ? "number" : "string",
      valueClass: numeric ? "builtins.float" : "builtins.str",
      valueObjectType: null,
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
    type: "FloatProperty",
    pythonClass: "FloatProperty",
    objectType: "adsk::core::FloatProperty",
    units: true,
    texture: false,
    limits: true,
    valueShape: "number",
    valueClass: "builtins.float",
    valueObjectType: null,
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
      },
    ])[0]?.valueShape,
    null
  );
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
    assert namespace["_cad_style_property_type"](prop) == namespace["_style_prop_type"](prop)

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
    objectType = "adsk::core::FloatProperty"
    matches = ["FloatProperty"]
    value = 1.5
    hasLimits = False

shape = namespace["_cad_style_property_shape"](NumericProperty())
assert shape == {
    "id": "numeric-property",
    "type": "FloatProperty",
    "pythonClass": "NumericProperty",
    "objectType": "adsk::core::FloatProperty",
    "units": True,
    "texture": False,
    "limits": True,
    "valueShape": "number",
    "valueClass": "builtins.float",
    "valueObjectType": None,
}
without_value = Box(id="absent", matches=[], objectType="adsk::core::Property")
null_value = Box(id="null", matches=[], objectType="adsk::core::Property", value=None)
assert namespace["_cad_style_property_shape"](without_value)["valueShape"] is None
assert namespace["_cad_style_property_shape"](null_value)["valueShape"] == "null"
color_value = Box(id="color", matches=[], objectType="adsk::core::Property", value=ColorMetadataTrap())
assert namespace["_cad_style_property_shape"](color_value)["valueObjectType"] is None
print(len(cases))
`,
      root,
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "17");
});
