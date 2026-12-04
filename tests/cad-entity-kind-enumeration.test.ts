import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadEntityAxisEnumerationPlan,
  cadEntityEdgeEnumerationPlan,
  cadEntityFaceEnumerationPlan,
  cadEntityFeatureEnumerationPlan,
  cadEntityPlaneEnumerationPlan,
  cadEntityPointEnumerationPlan,
  cadEntityProfileEnumerationPlan,
  cadEntitySketchEnumerationPlan,
  cadEntityVertexEnumerationPlan,
} from "../src/cad/methods/shared/entity-kind-enumeration";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const plans = [
  {
    kind: "sketch",
    plan: cadEntitySketchEnumerationPlan,
    members: ["sketches"],
    returnType: "list[adsk.fusion.Sketch]",
  },
  {
    kind: "feature",
    plan: cadEntityFeatureEnumerationPlan,
    members: ["features"],
    returnType: "list[adsk.fusion.Feature]",
  },
  {
    kind: "plane",
    plan: cadEntityPlaneEnumerationPlan,
    members: ["constructionPlanes"],
    returnType: "list[adsk.fusion.ConstructionPlane]",
  },
  {
    kind: "axis",
    plan: cadEntityAxisEnumerationPlan,
    members: ["constructionAxes"],
    returnType: "list[adsk.fusion.ConstructionAxis]",
  },
  {
    kind: "point",
    plan: cadEntityPointEnumerationPlan,
    members: ["constructionPoints", "sketches", "sketchPoints"],
    returnType: "list[adsk.fusion.ConstructionPoint | adsk.fusion.SketchPoint]",
  },
  {
    kind: "face",
    plan: cadEntityFaceEnumerationPlan,
    members: ["bRepBodies", "faces"],
    returnType: "list[adsk.fusion.BRepFace]",
  },
  {
    kind: "edge",
    plan: cadEntityEdgeEnumerationPlan,
    members: ["bRepBodies", "edges"],
    returnType: "list[adsk.fusion.BRepEdge]",
  },
  {
    kind: "vertex",
    plan: cadEntityVertexEnumerationPlan,
    members: ["bRepBodies", "vertices"],
    returnType: "list[adsk.fusion.BRepVertex]",
  },
  {
    kind: "profile",
    plan: cadEntityProfileEnumerationPlan,
    members: ["sketches", "profiles"],
    returnType: "list[adsk.fusion.Profile]",
  },
] as const;

test("native enumerators match pinned canonical collection order and errors", () => {
  const source = fs.readFileSync(
    "src/cad/methods/shared/entity-kind-enumeration.py",
    "utf8"
  );
  const oracle = fs.readFileSync(
    "tests/fixtures/cad-kind-enumeration-oracle.py",
    "utf8"
  );
  const script = `
import ast
import types

source = ast.parse(${JSON.stringify(source)})
functions = [node for node in source.body if isinstance(node, ast.FunctionDef)]
expected_names = [
    "_cad_entities_sketch",
    "_cad_entities_feature",
    "_cad_entities_plane",
    "_cad_entities_axis",
    "_cad_entities_point",
    "_cad_entities_face",
    "_cad_entities_edge",
    "_cad_entities_vertex",
    "_cad_entities_profile",
]
assert [node.name for node in functions] == expected_names
assert all(
    not isinstance(node, (ast.Import, ast.ImportFrom, ast.ClassDef))
    for function in functions
    for node in ast.walk(function)
)
namespace = {}
exec(compile(ast.Module(body=functions, type_ignores=[]), "<enumerators>", "exec"), namespace)
oracle_namespace = {}
exec(${JSON.stringify(oracle)}, oracle_namespace)

class Entity:
    def __init__(self, label):
        self.label = label

class Collection:
    def __init__(self, label, rows, calls, fail):
        self.label, self.rows, self.calls, self.fail = label, rows, calls, fail
    @property
    def count(self):
        self.calls.append((self.label, "count"))
        if self.fail == ("count", self.label):
            raise RuntimeError(self.label + ".count failed")
        return len(self.rows)
    def item(self, index):
        self.calls.append((self.label, "item", index))
        if self.fail == ("item", self.label, index):
            raise RuntimeError(self.label + ".item failed")
        return self.rows[index]

class Owner:
    def __init__(self, label, values, calls, fail):
        self.label, self.values, self.calls, self.fail = label, values, calls, fail
    def __getattr__(self, name):
        self.calls.append((self.label, "get", name))
        if self.fail == ("property", self.label, name):
            raise RuntimeError(self.label + "." + name + " failed")
        if name not in self.values:
            raise AttributeError(name)
        return self.values[name]

def make_scene(kind, fail=None, empty=False):
    calls = []
    collections = []
    owners = []
    def collection(label, names):
        if empty:
            names = []
        rows = [Entity(name) if isinstance(name, str) else name for name in names]
        result = Collection(label, rows, calls, fail)
        collections.append(result)
        return result
    def owner(label, values):
        result = Owner(label, values, calls, fail)
        owners.append(result)
        return result

    basic = {
        "sketch": ("sketches", "component.sketches"),
        "feature": ("features", "component.features"),
        "plane": ("constructionPlanes", "component.constructionPlanes"),
        "axis": ("constructionAxes", "component.constructionAxes"),
    }
    if kind in basic:
        prop, label = basic[kind]
        component = owner("component", {prop: collection(label, [label + ".0", label + ".1"])})
    elif kind == "point":
        values = {
            "constructionPoints": collection(
                "component.constructionPoints",
                ["construction.0", "construction.1"]),
            "sketches": collection(
                "component.sketches",
                [
                    owner("sketch.0", {"sketchPoints": collection("sketch.0.sketchPoints", ["sketch.0.point.0", "sketch.0.point.1"])}),
                    owner("sketch.1", {"sketchPoints": collection("sketch.1.sketchPoints", ["sketch.1.point.0", "sketch.1.point.1"])}),
                ]),
        }
        component = owner("component", values)
    elif kind in ("face", "edge", "vertex"):
        prop = {"face": "faces", "edge": "edges", "vertex": "vertices"}[kind]
        body_rows = [
            owner("body.0", {prop: collection("body.0." + prop, ["body.0." + kind + ".0", "body.0." + kind + ".1"])}),
            owner("body.1", {prop: collection("body.1." + prop, ["body.1." + kind + ".0", "body.1." + kind + ".1"])}),
        ]
        component = owner("component", {
            "bRepBodies": collection("component.bRepBodies", body_rows),
        })
    else:
        sketch_rows = [
            owner("sketch.0", {"profiles": collection("sketch.0.profiles", ["sketch.0.profile.0", "sketch.0.profile.1"])}),
            owner("sketch.1", {"profiles": collection("sketch.1.profiles", ["sketch.1.profile.0", "sketch.1.profile.1"])}),
        ]
        component = owner("component", {
            "sketches": collection("component.sketches", sketch_rows),
        })
    return types.SimpleNamespace(component=component), calls, collections, owners

def capture(function, *args):
    try:
        return ("return", function(*args))
    except Exception as error:
        return ("raise", type(error).__name__, str(error))

for kind in ("sketch", "feature", "plane", "axis", "point", "face", "edge", "vertex", "profile"):
    function_name = "_cad_entities_" + kind
    context, calls, collections, owners = make_scene(kind)
    expected = oracle_namespace["canonical_entity_kind"](context, kind)
    expected_calls = calls[:]
    calls.clear()
    actual = namespace[function_name](context.component)
    assert len(actual) == len(expected), (kind, actual, expected)
    assert all(left is right for left, right in zip(actual, expected)), kind
    assert calls == expected_calls, (kind, calls, expected_calls)

    context, calls, _, _ = make_scene(kind, empty=True)
    expected = oracle_namespace["canonical_entity_kind"](context, kind)
    expected_calls = calls[:]
    calls.clear()
    actual = namespace[function_name](context.component)
    assert actual == expected == [], (kind, actual, expected)
    assert calls == expected_calls, (kind, calls, expected_calls)

    for collection in collections:
        failures = [
            ("count", collection.label),
            ("item", collection.label, 1),
        ]
        for failure in failures:
            context, calls, _, _ = make_scene(kind, failure)
            expected_result = capture(
                oracle_namespace["canonical_entity_kind"], context, kind)
            expected_calls = calls[:]
            calls.clear()
            actual_result = capture(namespace[function_name], context.component)
            assert actual_result == expected_result, (kind, failure, actual_result, expected_result)
            assert calls == expected_calls, (kind, failure, calls, expected_calls)

    for owner in owners:
        for prop in owner.values:
            failure = ("property", owner.label, prop)
            context, calls, _, _ = make_scene(kind, failure)
            expected_result = capture(
                oracle_namespace["canonical_entity_kind"], context, kind)
            expected_calls = calls[:]
            calls.clear()
            actual_result = capture(namespace[function_name], context.component)
            assert actual_result == expected_result, (kind, failure, actual_result, expected_result)
            assert calls == expected_calls, (kind, failure, calls, expected_calls)
print("9 canonical entity kinds: collection order and SDK error propagation passed")
`;
  const python = process.env["REFERENCE_TEST_PYTHON"] ?? "python3";
  const result = spawnSync(python, ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test("each prepared native enumerator is minimal for its qualified kind and admitted", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    detachTypeCheckSources: true,
    methods: plans.map(({ kind, plan }) => ({
      operation: `fixture.entity-kind-enumeration.${kind}`,
      resultMode: "none",
      roots: plan.roots,
      conditions: {},
      definitions: plan.definitions,
      sources: plan.sources,
      typeCheckSources: plan.typeCheckSources,
      buildWrapper: () =>
        [
          "import adsk.core",
          "import adsk.fusion",
          "doc = adsk.core.Application.get().activeDocument",
          "design = doc.products.itemByProductType('DesignProductType')",
          "if not isinstance(design, adsk.fusion.Design):",
          "    raise RuntimeError('No Fusion Design product in pinned document')",
          `${plan.roots[0]}(design.rootComponent)`,
        ].join("\n"),
    })),
  });
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });

  const document = {
    name: "Offline native entity enumeration fixture",
    creationId: "native-entity-enumeration-fixture",
  };
  for (const { kind, plan, members, returnType } of plans) {
    const prepared = runtime.prepare({
      operation: `fixture.entity-kind-enumeration.${kind}`,
      data: {},
      document,
    });
    const code = prepared.request.code;
    const native = preparePinnedPython(
      code,
      document,
      "none",
      true,
      undefined,
      [],
      prepared.typeCheckPrelude
    );
    const functionName = plan.roots[0];
    assert.match(code, new RegExp(`def ${functionName}\\(`));
    assert.ok(code.includes(returnType), `${kind} payload return type`);
    for (const { plan: otherPlan, returnType: otherReturnType } of plans) {
      if (otherPlan !== plan) {
        assert.equal(
          code.includes(`def ${otherPlan.roots[0]}(`),
          false,
          `${kind} payload includes ${otherPlan.roots[0]}`
        );
        assert.equal(
          code.includes(otherReturnType),
          false,
          `${kind} payload includes ${otherReturnType}`
        );
      }
    }
    for (const member of [
      "sketches",
      "features",
      "constructionPlanes",
      "constructionAxes",
      "constructionPoints",
      "sketchPoints",
      "bRepBodies",
      "faces",
      "edges",
      "vertices",
      "profiles",
    ]) {
      assert.equal(
        code.includes(`.${member}`),
        members.some((expectedMember) => expectedMember === member),
        `${kind} payload member .${member}`
      );
    }
    assert.doesNotMatch(
      code,
      /CadContext|def _entities\(|_CAD_KINDS|_proxy|_cad_items|adjacency|boundingBox|areaProperties|allParameters|allOccurrences|allComponents/
    );
    assert.equal(
      (code.match(/^import adsk\.fusion$/gm) ?? []).length,
      1,
      `${kind} payload keeps only the wrapper's runtime Fusion import`
    );
    assert.doesNotMatch(code, /TYPE_CHECKING/);
    assert.match(
      prepared.typeCheckPrelude ?? "",
      /^from typing import TYPE_CHECKING\nif TYPE_CHECKING:\n\s{4}import adsk\.fusion$/m
    );
    assert.doesNotMatch(native.code, /TYPE_CHECKING/);
    assert.equal(native.sourceHash, prepared.sourceHash);
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code, "utf8").digest("hex")
    );
    assert.equal(
      native.code.includes("from adsk import fusion"),
      false,
      `${kind} Native payload does not ship a type-only Fusion import`
    );
    const checked = await admission
      .check(admission.prepare(native.admissionCode))
      .catch((error: unknown) => {
        throw new Error(JSON.stringify(error, null, 2), { cause: error });
      });
    assert.equal(checked.report.status, "passed", kind);
    assert.deepEqual(checked.report.diagnostics, [], kind);
  }
});

test("enumeration plans select exactly one source and only Fusion's kind annotations", () => {
  for (const { kind, plan } of plans) {
    const symbol = plan.roots[0];
    assert.deepEqual(plan.roots, [symbol], kind);
    assert.deepEqual(plan.definitions, [
      {
        symbol,
        sourceId: `shared.entity-kind-enumeration.${symbol}`,
        dependencies: [],
      },
    ]);
    assert.deepEqual(plan.sources, [
      {
        id: `shared.entity-kind-enumeration.${symbol}`,
        filename: "src/cad/methods/shared/entity-kind-enumeration.py",
        symbol,
      },
    ]);
    assert.deepEqual(plan.typeCheckSources, [
      {
        id: "shared.entity-kind-enumeration.typing.adsk.fusion",
        filename: "src/cad/methods/shared/entity-kind-enumeration.py",
        symbol: "adsk",
        importName: "adsk.fusion",
      },
    ]);
  }
});
