import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import type { CadObservedRoot } from "../src/cad/observed-advance";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";

const sourceRoot = resolve(__dirname, "../..");
const methods = loadCadMethodModules(resolve(__dirname, "../src/cad/methods"));
const method = methods.find(({ operation }) => operation === "datum.frame");
assert.ok(method);

const runtime = createCadRuntime({ sourceRoot, methods: [method] });
const document: DocumentPin = {
  name: "Datum frame offline fixture",
  creationId: "datum-frame-offline",
};

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "datum.frame",
    data,
    document,
    requestId: "datum-frame-offline",
  });

const admission = createPythonAdmission({
  pythonExecutable: process.env["FMCAD_PYTHON"] ?? "python3",
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});
const admit = async (code: string) => admission.check(admission.prepare(code));

const observedPlannerFor = (data: JsonValue) => {
  const build = createCadObservedBuildFence("datum-frame-offline-build");
  assert.ok(method.createObservedPlanner);
  const planner = method.createObservedPlanner({ sourceRoot, build });
  const root: CadObservedRoot = {
    clientId: "datum-frame-offline",
    requestId: "datum-frame-observed",
    buildId: build.currentBuildId(),
    input: {
      operation: "datum.frame",
      data,
      document,
      requestId: "datum-frame-observed",
    },
  };
  return { planner, root };
};

const aliasObservation = (
  aliases: Readonly<Record<string, string | null>>
): JsonValue => ({
  stdout: JSON.stringify({
    version: 1,
    document: {
      name: document.name,
      creationId: document.creationId,
    },
    aliases,
  }),
  stderr: "",
  returnValue: null,
});

const pythonHarness = String.raw`
import contextlib, io, json, re, sys, types

request = json.load(sys.stdin)

class Items:
    def __init__(self, values=()):
        self.values = list(values)
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]

class Attributes:
    def __init__(self, entries):
        self.values = {}
        self.addCalls = 0
        for entry in entries:
            self.values[(entry["group"], entry["name"])] = types.SimpleNamespace(
                value=entry["value"]
            )
    def itemByName(self, group, name):
        return self.values.get((group, name))
    def add(self, group, name, value):
        self.addCalls += 1
        attribute = types.SimpleNamespace(value=value)
        self.values[(group, name)] = attribute
        return attribute

class Component:
    def __init__(self, name, entries=()):
        self.attributes = Attributes(entries)
        self.name = name
        self.objectType = "adsk::fusion::Component"
        self.sketches = Items()
        self.allOccurrences = Items()

class Matrix:
    def __init__(self, values):
        self.values = list(values)
    def asArray(self):
        return self.values

class Occurrence:
    def __init__(self, name, component, path, values):
        self.name = name
        self.component = component
        self.fullPathName = path
        self.transform2 = Matrix(values)
        self.objectType = "adsk::fusion::Occurrence"
        self.isValid = True
        self.nativeObject = None

class Sketch:
    def __init__(self, name, component, values, token):
        self.name = name
        self.parentComponent = component
        self.objectType = "adsk::fusion::Sketch"
        self.assemblyContext = None
        self.entityToken = token
        self.values = values
    def sketchToModelSpace(self, point):
        m = self.values
        return types.SimpleNamespace(
            x=m[0] * point.x + m[1] * point.y + m[2] * point.z + m[3],
            y=m[4] * point.x + m[5] * point.y + m[6] * point.z + m[7],
            z=m[8] * point.x + m[9] * point.y + m[10] * point.z + m[11],
        )

class UnitsManager:
    def isValidExpression(self, expression, units):
        return bool(re.fullmatch(r"\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:mm|cm|m|in)\s*", expression)) and units == "cm"
    def evaluateExpression(self, expression, units):
        match = re.fullmatch(r"\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(mm|cm|m|in)\s*", expression)
        if match is None or units != "cm":
            raise ValueError("invalid test expression")
        amount = float(match.group(1))
        scale = {"mm": 0.1, "cm": 1.0, "m": 100.0, "in": 2.54}[match.group(2)]
        return amount * scale

class Design:
    def __init__(self, document, entries):
        self.parentDocument = document
        self.rootComponent = Component("Root", entries)
        self.unitsManager = UnitsManager()
        self.allComponents = Items([self.rootComponent])
        self.allParameters = Items()
        self.tokens = {}
    def findEntityByToken(self, token):
        entity = self.tokens.get(token)
        return [] if entity is None else [entity]
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

class Document:
    def __init__(self, name, creation_id, entries):
        self.name = name
        self.creationId = creation_id
        self.isValid = True
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.dataFile = None
        self.design = Design(self, entries)
        self.products = types.SimpleNamespace(
            itemByProductType=lambda _kind: self.design
        )

target = Document(
    request["document"]["name"],
    request["document"]["creationId"],
    request.get("attributes", []),
)
fixture = request.get("fixture", {})
if "occurrence" in fixture:
    component = Component("Part")
    target.design.allComponents.values.append(component)
    occurrence = Occurrence(
        "Part:1",
        component,
        "Part:1",
        fixture["occurrence"],
    )
    target.design.rootComponent.allOccurrences.values.append(occurrence)
    target.design.tokens["occurrence-1"] = occurrence
if "sketch" in fixture:
    sketch = Sketch(
        "PlaneSketch",
        target.design.rootComponent,
        fixture["sketch"],
        "sketch-1",
    )
    target.design.rootComponent.sketches.values.append(sketch)
    target.design.tokens["sketch-1"] = sketch
app = types.SimpleNamespace(
    documents=types.SimpleNamespace(
        count=1,
        item=lambda index: target if index == 0 else None,
    )
)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
adsk.core.Point3D = types.SimpleNamespace(
    create=lambda x, y, z: types.SimpleNamespace(x=x, y=y, z=z)
)
adsk.fusion.Design = Design
adsk.fusion.Component = Component
adsk.fusion.Occurrence = Occurrence
adsk.fusion.Sketch = Sketch
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

output = io.StringIO()
scope = {"__name__": "__main__"}
try:
    with contextlib.redirect_stdout(output):
        exec(compile(request["code"], "<datum-frame-payload>", "exec"), scope)
    attributes = target.design.rootComponent.attributes
    stored = attributes.itemByName("fmcad.frames", "mount")
    print(json.dumps({
        "result": json.loads(output.getvalue()),
        "stored": json.loads(stored.value) if stored is not None else None,
        "addCalls": attributes.addCalls,
    }))
except Exception as error:
    print(json.dumps({
        "errorType": type(error).__name__,
        "error": str(error),
        "addCalls": target.design.rootComponent.attributes.addCalls,
    }))
`;

const execute = (
  code: string,
  attributes: readonly {
    readonly group: string;
    readonly name: string;
    readonly value: string;
  }[] = [],
  fixture: Readonly<Record<string, readonly number[]>> = {}
) => {
  const result = spawnSync(
    process.env["FMCAD_PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({ code, document, attributes, fixture }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const datumInput = (frame: "component" | "context" | "root" = "component") => ({
  name: "mount",
  origin: ["0 mm", "0 mm", "25 mm"],
  xAxis: [1, 0, 0],
  yAxis: [0, 1, 0],
  frame,
});

test("each qualified frame string emits only its exact offline payload closure", async () => {
  for (const frame of ["component", "context", "root"] as const) {
    const prepared = prepare(datumInput(frame));
    const code = prepared.request.code;
    assert.equal(prepared.operation, "datum.frame");
    assert.ok(prepared.sourceHash.length > 0);
    assert.match(code, /def datum_frame_error\(/);
    assert.match(code, /def _datum_frame_basis\(/);
    assert.match(code, /def _entity_matrix\(/);
    assert.doesNotMatch(
      code,
      /def _entity_query\(|def _entity_frame_target\(|def _datum_frame_(?:sketch|scope|named)_matrix\(|def _CadQueryContext\(|_cad_resolve_basic_reference_full|_cad_alias_snapshot|_reference_query_/
    );
    await admit(code);

    const execution = execute(code);
    assert.equal(execution["error"], undefined, JSON.stringify(execution));
    const result = execution["result"] as Record<string, unknown>;
    assert.equal(result["operation"], "datum.frame");
    assert.equal(result["status"], "pass");
    assert.equal(result["changed"], true);
    assert.equal(result["frame"], frame);
    assert.equal(result["associativity"], "snapshot");
    assert.equal(result["space"], "component local");
    assert.equal(result["parametric"], false);
    assert.deepEqual(result["component"], {
      kind: "component",
      name: "root",
    });
    assert.deepEqual(
      result["matrix"],
      [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 2.5, 0, 0, 0, 1]
    );
    assert.equal(execution["addCalls"], 1);
  }
});

test("existing metadata policies preserve idempotence and explicit replacement", () => {
  const code = prepare(datumInput()).request.code;
  const created = execute(code);
  assert.equal(created["error"], undefined);
  const stored = created["stored"] as Record<string, unknown>;
  const entry = {
    group: "fmcad.frames",
    name: "mount",
    value: JSON.stringify(stored),
  };

  const reuse = execute(
    prepare({ ...datumInput(), onExisting: "reuse" }).request.code,
    [entry]
  );
  assert.equal(reuse["error"], undefined, JSON.stringify(reuse));
  assert.equal((reuse["result"] as Record<string, unknown>)["changed"], false);
  assert.equal(reuse["addCalls"], 0);

  const mismatch = execute(
    prepare({
      ...datumInput(),
      origin: ["0 mm", "0 mm", "30 mm"],
      onExisting: "reuse",
    }).request.code,
    [entry]
  );
  assert.equal(mismatch["errorType"], "ValueError");
  assert.match(String(mismatch["error"]), /reuse mismatch/);
  assert.equal(mismatch["addCalls"], 0);

  const unconfirmed = execute(
    prepare({
      ...datumInput(),
      origin: ["0 mm", "0 mm", "30 mm"],
      onExisting: "update",
    }).request.code,
    [entry]
  );
  assert.equal(unconfirmed["errorType"], "ValueError");
  assert.match(String(unconfirmed["error"]), /confirm:true/);
  assert.equal(unconfirmed["addCalls"], 0);

  const updated = execute(
    prepare({
      ...datumInput(),
      origin: ["0 mm", "0 mm", "30 mm"],
      onExisting: "update",
      confirm: true,
    }).request.code,
    [entry]
  );
  assert.equal(updated["error"], undefined, JSON.stringify(updated));
  assert.equal((updated["result"] as Record<string, unknown>)["changed"], true);
  assert.equal(updated["addCalls"], 1);
});

test("invalid inputs fail before storage and component frame descriptors are accepted", async () => {
  const badVector = execute(
    prepare({ ...datumInput(), xAxis: [1, 0, 0], yAxis: [1, 0, 0] }).request
      .code
  );
  assert.equal(badVector["errorType"], "ValueError");
  assert.match(String(badVector["error"]), /perpendicular/);
  assert.equal(badVector["addCalls"], 0);

  const badUnits = execute(
    prepare({ ...datumInput(), origin: [0, "0 mm", "0 mm"] }).request.code
  );
  assert.equal(badUnits["errorType"], "ValueError");
  assert.equal(badUnits["addCalls"], 0);

  for (const frame of [
    {},
    { component: "root", unsupported: true },
    { sketch: "PlaneSketch", datum: "mount" },
    { datum: 1 },
    { occurrence: { name: "Part", kind: "component" } },
  ]) {
    assert.throws(
      () => prepare({ ...datumInput(), frame }),
      /Invalid datum\.frame descriptor|frame\.datum must be a frame name|frame\.occurrence reference kind must be occurrence/
    );
  }

  const componentFrame = prepare({
    ...datumInput(),
    frame: { component: "root" },
  });
  assert.match(componentFrame.request.code, /def _datum_frame_scope_matrix\(/);
  assert.doesNotMatch(
    componentFrame.request.code,
    /def _datum_frame_sketch_matrix\(|def _datum_frame_named_matrix\(/
  );
  assert.doesNotMatch(
    componentFrame.request.code,
    /def _entity_owner_matrix\(|def _entity_multiply\(/
  );
  await admit(componentFrame.request.code);
  const result = execute(componentFrame.request.code);
  assert.equal(result["error"], undefined, JSON.stringify(result));
  assert.deepEqual(
    (result["result"] as Record<string, unknown>)["matrix"],
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 2.5, 0, 0, 0, 1]
  );
});

test("occurrence frame preserves selected component-local coordinates", async () => {
  const prepared = prepare({
    ...datumInput(),
    origin: ["0 mm", "0 mm", "10 mm"],
    frame: {
      occurrence: { token: "occurrence-1", kind: "occurrence" },
    },
  });
  const code = prepared.request.code;
  assert.match(code, /def _datum_frame_scope_matrix\(/);
  assert.match(code, /def _cad_context_scope\(/);
  assert.doesNotMatch(
    code,
    /def _datum_frame_sketch_matrix\(|def _datum_frame_named_matrix\(/
  );
  assert.doesNotMatch(
    code,
    /def _entity_owner_matrix\(|def _entity_multiply\(/
  );
  await admit(code);
  const execution = execute(code, [], {
    occurrence: [0, -1, 0, 5, 1, 0, 0, 2, 0, 0, 1, 0, 0, 0, 0, 1],
  });
  assert.equal(execution["error"], undefined, JSON.stringify(execution));
  assert.deepEqual(
    (execution["result"] as Record<string, unknown>)["matrix"],
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 1]
  );
  assert.deepEqual((execution["result"] as Record<string, unknown>)["frame"], {
    occurrence: { token: "occurrence-1", kind: "occurrence" },
  });
});

test("named datum frame composes its stored local transform", async () => {
  const code = prepare({
    ...datumInput(),
    origin: ["0 mm", "0 mm", "10 mm"],
    frame: { datum: "base" },
  }).request.code;
  assert.match(code, /def _datum_frame_named_matrix\(/);
  assert.doesNotMatch(
    code,
    /def _datum_frame_scope_matrix\(|def _datum_frame_sketch_matrix\(/
  );
  assert.doesNotMatch(
    code,
    /def _entity_owner_matrix\(|def _entity_multiply\(/
  );
  await admit(code);
  const stored = {
    matrix: [0, -1, 0, 3, 1, 0, 0, 4, 0, 0, 1, 2, 0, 0, 0, 1],
  };
  const execution = execute(code, [
    {
      group: "fmcad.frames",
      name: "base",
      value: JSON.stringify(stored),
    },
  ]);
  assert.equal(execution["error"], undefined, JSON.stringify(execution));
  assert.deepEqual(
    (execution["result"] as Record<string, unknown>)["matrix"],
    [0, -1, 0, 3, 1, 0, -0, 4, 0, 0, 1, 3, 0, 0, 0, 1]
  );
});

test("sketch frame uses its model transform without component or datum helpers", async () => {
  const code = prepare({
    ...datumInput(),
    origin: ["0 mm", "0 mm", "10 mm"],
    frame: { sketch: { token: "sketch-1" } },
  }).request.code;
  assert.match(code, /def _datum_frame_sketch_matrix\(/);
  assert.doesNotMatch(
    code,
    /def _datum_frame_scope_matrix\(|def _datum_frame_named_matrix\(/
  );
  assert.doesNotMatch(
    code,
    /def _entity_owner_matrix\(|def _entity_multiply\(/
  );
  await admit(code);
  const execution = execute(code, [], {
    sketch: [0, -1, 0, 1, 1, 0, 0, 2, 0, 0, 1, 3],
  });
  assert.equal(execution["error"], undefined, JSON.stringify(execution));
  assert.deepEqual(
    (execution["result"] as Record<string, unknown>)["matrix"],
    [0, -1, 0, 1, 1, 0, -0, 2, 0, 0, 1, 4, 0, 0, 0, 1]
  );
});

test("observed alias payload binds a hidden query and guards the alias bytes", async () => {
  const data = {
    ...datumInput(),
    frame: { component: "frame-alias" },
  };
  const { planner, root } = observedPlannerFor(data);
  const observation = planner.next(root, []);
  assert.equal(observation.kind, "observe");
  assert.match(observation.prepared.request.code, /_cad_alias_snapshot/);
  const queryAlias = '{"query":{"kind":"component","filters":{"name":"Part"}}}';
  const execution = planner.next(root, [
    aliasObservation({ "frame-alias": queryAlias }),
  ]);
  assert.equal(execution.kind, "execute");
  const code = execution.prepared.request.code;
  assert.match(code, /_cad_alias_assert_current\(ctx\.root, "frame-alias"/);
  assert.match(code, /def _reference_query_query_composed\(/);
  assert.match(code, /def _datum_frame_reference_resolver\(/);
  assert.doesNotMatch(
    code,
    /def _entity_adjacency|def _entity_stats|_CAD_GEOMETRY_TORUS/
  );
  await admit(code);
});
