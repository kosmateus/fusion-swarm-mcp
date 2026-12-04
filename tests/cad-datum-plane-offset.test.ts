import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadDatumPlaneOffsetKnownKindSourcePlan,
  cadDatumPlaneOffsetSourcePlan,
} from "../src/cad/methods/shared/datum-plane-offset";
import type { CadMethodModule } from "../src/cad/types";
import type { JsonValue } from "../src/contracts";
import type { CadAliasSnapshot } from "../src/cad/routing/alias-observations";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document = {
  name: "Datum offset helper",
  creationId: "datum-offset-test",
};
const referencePython =
  process.env["REFERENCE_TEST_PYTHON"] ?? process.env["PYTHON"] ?? "python3";

const isRecord = (
  data: JsonValue
): data is { readonly [key: string]: JsonValue } =>
  data !== null && typeof data === "object" && !Array.isArray(data);

const offsetPlan = (
  data: JsonValue,
  aliases: CadAliasSnapshot = {},
  knownKindHandler = true
) => {
  if (!isRecord(data)) throw new TypeError("Expected datum-plane offset data");
  const plan = knownKindHandler
    ? cadDatumPlaneOffsetKnownKindSourcePlan(data["plane"] ?? "XY", aliases)
    : cadDatumPlaneOffsetSourcePlan(data["plane"] ?? "XY", aliases);
  return plan;
};

const offsetMethod = (
  aliases: CadAliasSnapshot = {},
  knownKindHandler = true
): CadMethodModule => ({
  operation: "test.datum-plane-offset",
  resultMode: "none",
  roots: (input) => offsetPlan(input.data, aliases, knownKindHandler).roots,
  conditions: (input) =>
    offsetPlan(input.data, aliases, knownKindHandler).conditions,
  definitions: [],
  sources: [],
  selectSourcePlan: (input) => {
    const plan = offsetPlan(input.data, aliases, knownKindHandler);
    return { definitions: plan.definitions, sources: plan.sources };
  },
  typeCheckSources: (input) =>
    offsetPlan(input.data, aliases, knownKindHandler).typeCheckSources,
  buildWrapper: (input) => {
    const data = JSON.stringify(input.data);
    if (data === undefined) throw new TypeError("Invalid offset input");
    const plan = offsetPlan(input.data, aliases, knownKindHandler);
    const handlerCall = plan.roots.includes("_datum_plane_with_kind")
      ? `_datum_plane_with_kind(ctx, data, ${JSON.stringify(plan.referenceKind)})`
      : "_datum_plane(ctx, data)";
    return [
      ...(plan.aliasSnapshotExpression !== undefined &&
      Object.values(aliases).some((alias) => alias !== null)
        ? []
        : ["import json"]),
      `data = _datum_plane_cast("JsonObject", json.loads(${JSON.stringify(data)}))`,
      'runtime_ctx = _datum_plane_cast("_CadQueryContext", None)',
      'ctx = _datum_plane_cast("_DatumPlaneOffsetContext", runtime_ctx)',
      `result = ${handlerCall}`,
      "",
    ].join("\n");
  },
});

const prepareOffset = (
  data: JsonValue,
  aliases: CadAliasSnapshot = {},
  knownKindHandler = true
) =>
  createCadRuntime({
    sourceRoot,
    methods: [offsetMethod(aliases, knownKindHandler)],
    detachTypeCheckSources: true,
  }).prepare({
    operation: "test.datum-plane-offset",
    data,
    document,
  });

const fakeOffsetRuntime = String.raw`import json, sys, types

request = json.load(sys.stdin)
trace = []
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")

class Base:
    pass

class Value:
    def __init__(self, expression):
        self.expression = expression

class ValueInput:
    @staticmethod
    def createByString(expression):
        return Value(expression)

core.Base = Base
core.ValueInput = ValueInput
fusion.DesignTypes = types.SimpleNamespace(ParametricDesignType=1)
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
sys.modules["adsk.fusion"] = fusion
adsk.core = core
adsk.fusion = fusion

class Collection:
    def __init__(self):
        self.values = []
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]

class Geometry:
    origin = types.SimpleNamespace(x=0.0, y=0.0, z=0.0)
    normal = types.SimpleNamespace(x=0.0, y=0.0, z=1.0)

class Target:
    def __init__(self, kind, name, token):
        self.kind = kind
        self.name = name
        self.entityToken = token
        self.objectType = {
            "plane": "adsk::fusion::ConstructionPlane",
            "face": "adsk::fusion::BRepFace",
        }[kind]
        self.geometry = Geometry()

class OutputPlane:
    name = ""
    entityToken = "created-plane-token"
    objectType = "adsk::fusion::ConstructionPlane"
    geometry = Geometry()

class PlaneInput:
    def setByOffset(self, target, value):
        trace.append(["setByOffset", target.kind, value.expression])
        return request["setByOffset"]

class Planes(Collection):
    def __init__(self):
        super().__init__()
        if request.get("existingName"):
            existing = OutputPlane()
            existing.name = request["existingName"]
            self.values.append(existing)
    def createInput(self):
        trace.append(["createInput"])
        return PlaneInput()
    def add(self, plane_input):
        trace.append(["add"])
        output = OutputPlane()
        self.values.append(output)
        return output

class Context:
    def __init__(self):
        self.component = types.SimpleNamespace(constructionPlanes=Planes())
        self.design = types.SimpleNamespace(designType=1)
        self.occurrence = None
        self.basic_reference_aliases = request["aliases"]
        self.targets = {
            request["targetName"]: Target(
                request["targetKind"], request["targetName"], request["targetToken"]
            ),
            request["targetToken"]: Target(
                request["targetKind"], request["targetName"], request["targetToken"]
            ),
        }
    def assert_identity(self):
        trace.append(["assert_identity"])
        if request.get("identityError"):
            raise RuntimeError(request["identityError"])
    def resolve(self, reference, kind=None):
        key = reference if isinstance(reference, str) else (
            reference.get("token") or reference.get("name")
        )
        target = self.targets[key]
        trace.append(["resolve", kind, target.kind])
        if request.get("resolveError"):
            raise ValueError(request["resolveError"])
        if kind is not None and kind != target.kind:
            raise ValueError("Reference kind conflicts with required kind")
        return target
    def length(self, expression):
        trace.append(["length", expression])
        return 2.0
    def proxy(self, entity, occurrence):
        return entity
    def ref(self, entity):
        return {"token": entity.entityToken, "kind": "plane", "name": entity.name}

fake_ctx = Context()
code = request["code"]
context_line = 'ctx = _datum_plane_cast("_CadQueryContext", None)'
if context_line not in code:
    raise AssertionError("prepared helper wrapper did not contain its context binding")
code = code.replace(context_line, "ctx = fake_ctx")
namespace = {"fake_ctx": fake_ctx}
error = None
try:
    exec(code, namespace)
except Exception as exception:
    error = {"type": type(exception).__name__, "message": str(exception)}
print(json.dumps({"error": error, "result": namespace.get("result"), "trace": trace}))
`;

const moduleSymbols = (code: string): readonly string[] => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "symbols = []",
    "for node in tree.body:",
    "    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):",
    "        symbols.append(node.name)",
    "    elif isinstance(node, ast.Import):",
    "        symbols.extend(alias.asname or alias.name.split('.')[0] for alias in node.names)",
    "    elif isinstance(node, ast.ImportFrom):",
    "        symbols.extend(alias.asname or alias.name for alias in node.names)",
    "    elif isinstance(node, ast.Assign):",
    "        symbols.extend(child.id for target in node.targets for child in ast.walk(target) if isinstance(child, ast.Name) and isinstance(child.ctx, ast.Store))",
    "    elif isinstance(node, ast.AnnAssign):",
    "        symbols.extend(child.id for child in ast.walk(node.target) if isinstance(child, ast.Name) and isinstance(child.ctx, ast.Store))",
    "print(json.dumps(symbols))",
  ].join("\n");
  const result = spawnSync(referencePython, ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: code,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const inspectCompiledCaller = (nativeCode: string): string => {
  const result = spawnSync(
    referencePython,
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "calls = [",
        "    node for node in ast.walk(tree)",
        "    if isinstance(node, ast.Call)",
        "    and isinstance(node.func, ast.Name)",
        "    and node.func.id == 'exec'",
        "    and node.args",
        "    and isinstance(node.args[0], ast.Call)",
        "    and isinstance(node.args[0].func, ast.Name)",
        "    and node.args[0].func.id == 'compile'",
        "]",
        "if len(calls) != 1:",
        "    raise ValueError('Expected one literal-compiled Native caller')",
        "caller = ast.literal_eval(calls[0].args[0].args[0])",
        "if not isinstance(caller, str):",
        "    raise ValueError('Native caller compile input must be a string')",
        "print(json.dumps(caller))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: nativeCode }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string;
};

const basicReferenceDefinitions = (code: string): readonly string[] =>
  [...code.matchAll(/^def (_cad_basic_reference_[^(]+)\(/gm)]
    .map((match) => match[1]!)
    .sort();

const classMethods = (code: string, className: string): readonly string[] => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "cls = next(node for node in ast.walk(tree) if isinstance(node, ast.ClassDef) and node.name == sys.argv[1])",
    "print(json.dumps([node.name for node in cls.body if isinstance(node, ast.FunctionDef)]))",
  ].join("\n");
  const result = spawnSync(
    referencePython,
    ["-I", "-S", "-B", "-c", script, className],
    { encoding: "utf8", input: code }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const functionSource = (code: string, functionName: string): string => {
  const script = [
    "import ast, sys",
    "tree = ast.parse(sys.stdin.read())",
    "fn = next(node for node in ast.walk(tree) if isinstance(node, ast.FunctionDef) and node.name == sys.argv[1])",
    "print(ast.unparse(fn))",
  ].join("\n");
  const result = spawnSync(
    referencePython,
    ["-I", "-S", "-B", "-c", script, functionName],
    { encoding: "utf8", input: code }
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

test("offset source plan is exact and refuses an unobserved plane alias", () => {
  const plan = cadDatumPlaneOffsetKnownKindSourcePlan("XY", {});
  const sourceIds = new Set(plan.sources.map(({ id }) => id));

  assert.ok(plan.roots.includes("_datum_plane_with_kind"));
  assert.equal(plan.roots.includes("_datum_plane"), false);
  for (const id of [
    "shared.datum-plane-offset.import.core",
    "shared.datum-plane-offset.import.fusion",
    "shared.datum-plane-offset.import.cast",
    "shared.datum-plane-offset.associativity",
    "shared.datum-plane-offset.name",
    "shared.datum-plane-offset.apply",
    "shared.datum-plane-offset.handler-with-kind",
  ])
    assert.ok(sourceIds.has(id), id);
  assert.equal(
    plan.definitions.some(({ symbol }) =>
      ["_datum_plane_mid", "_datum_plane_angle"].includes(symbol)
    ),
    false
  );
  assert.equal(
    plan.sources.some(({ filename }) => filename.includes("entity-query.py")),
    false
  );
  assert.throws(
    () => cadDatumPlaneOffsetSourcePlan("mountPlane", {}),
    /observed aliases/
  );
});

test("offset source plan uses a concrete planar-face kind", () => {
  const plan = cadDatumPlaneOffsetKnownKindSourcePlan(
    { kind: "face", token: "face-token" },
    {}
  );

  assert.deepEqual(plan.branches, ["token"]);
  assert.equal(plan.referenceKind, "face");
  assert.equal(plan.referenceSerializerSymbol, "_cad_basic_reference_ref_full");
});

test("compatible planner keeps the existing two-argument helper entry point", () => {
  const plan = cadDatumPlaneOffsetSourcePlan(
    { name: "Planar Face" },
    {
      "Planar Face": JSON.stringify({ kind: "face", token: "face-token" }),
    }
  );

  assert.ok(plan.roots.includes("_datum_plane"));
  assert.equal(plan.roots.includes("_datum_plane_with_kind"), false);
  assert.equal(plan.referenceKind, "face");
});

test("offset source plan rejects a token without a guarded kind", () => {
  assert.throws(
    () =>
      cadDatumPlaneOffsetKnownKindSourcePlan({ token: "untyped-token" }, {}),
    /method-owned observed kind/
  );
  assert.throws(
    () =>
      cadDatumPlaneOffsetKnownKindSourcePlan(
        { name: "Planar Face" },
        { "Planar Face": JSON.stringify({ token: "untyped-alias-token" }) }
      ),
    /method-owned observed kind/
  );
  assert.throws(
    () => cadDatumPlaneOffsetKnownKindSourcePlan({ kind: "face" }, {}),
    /identify a plane or planar face/
  );
  assert.throws(
    () =>
      prepareOffset(
        {
          name: "OffsetPlane",
          plane: { token: "untyped-token" },
          offset: "5 mm",
        },
        {}
      ),
    /method-owned observed kind/
  );
});

test("observed face alias selects the face resolver without losing absence fallback", () => {
  const observedFace = cadDatumPlaneOffsetKnownKindSourcePlan(
    { name: "Planar Face" },
    {
      "Planar Face": JSON.stringify({ kind: "face", token: "face-token" }),
    }
  );
  const absentNameFallback = cadDatumPlaneOffsetKnownKindSourcePlan(
    { name: "Datum Plane" },
    {
      "Datum Plane": null,
    }
  );

  assert.deepEqual(observedFace.branches, ["name:Planar Face", "token"]);
  assert.equal(
    observedFace.aliasSnapshotExpression,
    '{"Planar Face": "{\\"kind\\":\\"face\\",\\"token\\":\\"face-token\\"}"}'
  );
  assert.equal(
    observedFace.referenceSerializerSymbol,
    "_cad_basic_reference_ref_full",
    "face input must not select a serializer for the helper's plane result"
  );
  assert.equal(observedFace.referenceKind, "face");
  assert.match(observedFace.resolverSource, /kind == "face"/);
  assert.ok(absentNameFallback.branches.includes("name:Datum Plane"));
  assert.equal(absentNameFallback.branches.includes("kind-conflict"), false);
  assert.equal(
    absentNameFallback.aliasSnapshotExpression,
    '{"Datum Plane": None}'
  );
  assert.equal(absentNameFallback.referenceKind, "plane");
  assert.match(absentNameFallback.resolverSource, /kind == "plane"/);
  assert.match(absentNameFallback.resolverSource, /constructionPlanes/);
  assert.match(
    absentNameFallback.resolverSource,
    /_cad_basic_reference_name_physical/
  );
});

test("offset source plan refuses query aliases instead of including the query engine", () => {
  assert.throws(
    () =>
      cadDatumPlaneOffsetKnownKindSourcePlan(
        { name: "Planar Face" },
        {
          "Planar Face": JSON.stringify({
            query: { kind: "face", filters: { name: "Planar Face" } },
          }),
        }
      ),
    /query.*not supported/i
  );
});

test("offset helper resolves planes, planar faces, and guarded name fallbacks", () => {
  const run = (
    plane: JsonValue,
    aliases: CadAliasSnapshot,
    targetKind: "plane" | "face",
    targetName: string,
    targetToken: string,
    knownKindHandler = true,
    offset = "-2 mm",
    options: {
      offsetName?: string;
      identityError?: string;
      resolveError?: string;
    } = {}
  ) => {
    const prepared = prepareOffset(
      { name: options.offsetName ?? "OffsetPlane", plane, offset },
      aliases,
      knownKindHandler
    );
    const result = spawnSync(
      referencePython,
      ["-I", "-S", "-B", "-c", fakeOffsetRuntime],
      {
        encoding: "utf8",
        input: JSON.stringify({
          code: prepared.request.code,
          aliases,
          targetKind,
          targetName,
          targetToken,
          existingName:
            options.offsetName === "OffsetPlane" ? "OffsetPlane" : null,
          identityError: options.identityError ?? null,
          resolveError: options.resolveError ?? null,
          setByOffset: true,
        }),
      }
    );
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout) as {
      error: { type: string; message: string } | null;
      trace: unknown[][];
    };
  };

  const plane = run(
    { kind: "plane", token: "plane-token" },
    {},
    "plane",
    "Base Plane",
    "plane-token"
  );
  const face = run(
    { kind: "face", token: "face-token" },
    {},
    "face",
    "Planar Face",
    "face-token"
  );
  const faceAlias = run(
    { name: "Planar Face" },
    {
      "Planar Face": JSON.stringify({
        kind: "face",
        token: "face-token",
      }),
    },
    "face",
    "Planar Face",
    "face-token"
  );
  const compatibleFaceAlias = run(
    { name: "Planar Face" },
    {
      "Planar Face": JSON.stringify({
        kind: "face",
        token: "face-token",
      }),
    },
    "face",
    "Planar Face",
    "face-token",
    false
  );
  const absentNameFallback = run(
    { name: "Datum Plane" },
    { "Datum Plane": null },
    "plane",
    "Datum Plane",
    "plane-token"
  );
  const invalidOffset = run(
    { kind: "plane", token: "plane-token" },
    {},
    "plane",
    "Base Plane",
    "plane-token",
    true,
    ""
  );
  const identityFailure = run(
    { kind: "plane", token: "plane-token" },
    {},
    "plane",
    "Base Plane",
    "plane-token",
    true,
    "-2 mm",
    { identityError: "document identity changed" }
  );
  const resolveFailureBeforeOffsetValidation = run(
    { kind: "plane", token: "plane-token" },
    {},
    "plane",
    "Base Plane",
    "plane-token",
    true,
    "",
    { resolveError: "target unavailable" }
  );
  const duplicateOutputName = run(
    { kind: "plane", token: "plane-token" },
    {},
    "plane",
    "Base Plane",
    "plane-token",
    true,
    "-2 mm",
    { offsetName: "OffsetPlane" }
  );

  for (const [label, report, expectedKind] of [
    ["plane", plane, "plane"],
    ["face", face, "face"],
    ["alias face", faceAlias, "face"],
    ["compatible alias face", compatibleFaceAlias, "face"],
    ["absent alias fallback", absentNameFallback, "plane"],
  ] as const) {
    assert.equal(report.error, null, `${label}: ${report.error?.message}`);
    assert.ok(
      report.trace.some(
        ([operation, kind, resolved]) =>
          operation === "resolve" &&
          kind === expectedKind &&
          resolved === expectedKind
      ),
      `${label} must resolve under its guarded kind`
    );
    assert.ok(
      report.trace.some(
        ([operation, resolved]) =>
          operation === "setByOffset" && resolved === expectedKind
      ),
      `${label} must reach setByOffset with the resolved entity`
    );
  }
  assert.match(
    invalidOffset.error?.message ?? "",
    /expressions must be nonempty/
  );
  assert.ok(invalidOffset.trace.some(([operation]) => operation === "resolve"));
  assert.equal(
    invalidOffset.trace.some(([operation]) => operation === "length"),
    false
  );
  assert.equal(identityFailure.error?.message, "document identity changed");
  assert.equal(
    identityFailure.trace.some(([operation]) => operation === "createInput"),
    false
  );
  assert.equal(
    identityFailure.trace.some(([operation]) => operation === "resolve"),
    false
  );
  assert.equal(
    resolveFailureBeforeOffsetValidation.error?.message,
    "target unavailable"
  );
  assert.equal(
    resolveFailureBeforeOffsetValidation.trace.some(
      ([operation]) => operation === "length"
    ),
    false
  );
  assert.match(
    duplicateOutputName.error?.message ?? "",
    /Datum already exists/
  );
  assert.equal(
    duplicateOutputName.trace.some(
      ([operation]) => operation === "assert_identity"
    ),
    false
  );
  assert.equal(
    duplicateOutputName.trace.some(
      ([operation]) => operation === "createInput"
    ),
    false
  );
});

test(
  "prepared plane and face helpers are minimal and pass strict Native admission",
  { timeout: 30_000 },
  async () => {
    const admission = createPythonAdmission({
      typingRoot: resolve(sourceRoot, "runtime/python/typing"),
      pythonExecutable: referencePython,
    });
    const cases = [
      {
        label: "origin plane",
        data: { name: "OffsetPlane", plane: "XY", offset: "5 mm" },
        aliases: {},
        expectedKind: "plane",
      },
      {
        label: "plane token",
        data: {
          name: "OffsetPlane",
          plane: { kind: "plane", token: "plane-token" },
          offset: "5 mm",
        },
        aliases: {},
        expectedKind: "plane",
      },
      {
        label: "face token",
        data: {
          name: "OffsetPlane",
          plane: { kind: "face", token: "face-token" },
          offset: "5 mm",
        },
        aliases: {},
        expectedKind: "face",
      },
      {
        label: "observed alias to face",
        data: {
          name: "OffsetPlane",
          plane: { name: "Planar Face" },
          offset: "5 mm",
        },
        aliases: {
          "Planar Face": JSON.stringify({
            kind: "face",
            token: "face-token",
          }),
        },
        expectedKind: "face",
      },
      {
        label: "absent alias fallback",
        data: {
          name: "OffsetPlane",
          plane: { name: "Datum Plane" },
          offset: "5 mm",
        },
        aliases: { "Datum Plane": null },
        expectedKind: "plane",
      },
    ] as const;

    for (const { label, data, aliases, expectedKind } of cases) {
      const prepared = prepareOffset(data, aliases);
      const code = prepared.request.code;
      const symbols = moduleSymbols(code);

      assert.match(
        code,
        new RegExp(
          `result = _datum_plane_with_kind\\(ctx, data, "${expectedKind}"\\)`
        ),
        label
      );
      assert.ok(symbols.includes("_datum_plane_with_kind"), label);
      assert.ok(symbols.includes("_datum_plane_start"), label);
      assert.ok(symbols.includes("_datum_plane_apply"), label);
      assert.ok(symbols.includes("_datum_plane_finish"), label);
      assert.ok(symbols.includes("_datum_plane_name"), label);
      assert.equal(symbols.includes("_datum_plane"), false, label);
      assert.equal(
        symbols.includes("_datum_plane_reference_kind"),
        false,
        label
      );
      assert.equal(
        symbols.some((symbol) =>
          [
            "_datum_plane_mid",
            "_datum_plane_angle",
            "_datum_plane_frame_create",
            "_entity_query",
            "_cad_basic_reference_profile",
          ].includes(symbol)
        ),
        false,
        label
      );
      assert.equal(
        code.includes("shared.datum-plane-offset.reference-kind"),
        false,
        label
      );
      const knownKindHandler = functionSource(code, "_datum_plane_with_kind");
      assert.doesNotMatch(
        knownKindHandler,
        /_datum_plane_reference_kind|reference_kind is None/,
        label
      );
      assert.doesNotMatch(
        functionSource(code, "_datum_plane_apply"),
        /_datum_plane_reference_kind|reference_kind is None/,
        label
      );
      assert.ok(prepared.typeCheckPrelude, label);
      if (label === "face token") {
        assert.deepEqual(basicReferenceDefinitions(code), [
          "_cad_basic_reference_data",
          "_cad_basic_reference_ref_full",
          "_cad_basic_reference_token_candidates",
        ]);
        assert.match(code, /self\.component = self\.root/);
        assert.match(
          code,
          /self\.occurrence: adsk\.fusion\.Occurrence \| None = None/
        );
        assert.deepEqual(classMethods(code, "CadContext"), [
          "__init__",
          "assert_identity",
          "proxy",
          "resolve",
          "_cad_resolve_basic_reference",
          "ref",
        ]);
        assert.doesNotMatch(
          code,
          /_cad_basic_reference_profile(?!_ref)|_cad_profile_selections/
        );
      }
      if (label === "observed alias to face") {
        assert.deepEqual(basicReferenceDefinitions(code), [
          "_cad_basic_reference_data",
          "_cad_basic_reference_name_alias",
          "_cad_basic_reference_name_alias_target",
          "_cad_basic_reference_name_candidates_body_subentities",
          "_cad_basic_reference_name_present_snapshot",
          "_cad_basic_reference_ref_full",
          "_cad_basic_reference_scope",
          "_cad_basic_reference_token_candidates",
        ]);
        assert.doesNotMatch(
          code,
          /_cad_basic_reference_profile(?!_ref)|_cad_profile_selections/
        );
        assert.doesNotMatch(
          code,
          /name_candidates_(?:planes|construction_planes)/
        );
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
      assert.equal(inspectCompiledCaller(native.code), code, label);
      await admission.check(admission.prepare(native.admissionCode));
    }
  }
);
