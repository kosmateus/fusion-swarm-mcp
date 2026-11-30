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
} from "../src/cad/methods/shared/style-properties";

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
print(len(cases))
`,
      root,
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "16");
});
