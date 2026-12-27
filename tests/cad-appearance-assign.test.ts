import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import {
  createCadObservedBuildFence,
  createCadRuntime,
  loadCadMethodModules,
} from "../src/cad";
import { cadMethod } from "../src/cad/methods/appearance-assign";
import type { DocumentPin, JsonValue } from "../src/contracts";
import type { CadObservedRoot } from "../src/cad/observed-advance";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = path.resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Appearance assign fixture",
  creationId: "appearance-assign-owned",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const qualificationManifest = JSON.parse(
  readFileSync(
    path.resolve(sourceRoot, "qualifications/appearance.assign-20261226.json"),
    "utf8"
  )
) as {
  readonly status: string;
  readonly qualification: {
    readonly liveStatus: string;
    readonly approved: boolean;
    readonly rootGrantBinding: { readonly grantId: string | null };
  };
  readonly source: {
    readonly candidateSourceTreeSha256: string;
    readonly files: readonly string[];
  };
  readonly payloadCandidates: readonly {
    readonly id: string;
    readonly input: JsonValue;
    readonly observedAliases?: Readonly<Record<string, string | null>>;
    readonly rootRequestId?: string;
    readonly request: {
      readonly requestId: string;
      readonly activateDocument: boolean;
      readonly documentBinding: "__swarm_document__";
      readonly resultMode: "none";
    };
    readonly caller: { readonly utf8Bytes: number; readonly sha256: string };
    readonly native: {
      readonly utf8Bytes: number;
      readonly sourceSha256: string;
      readonly wireSha256: string;
    };
    readonly rpcCandidate: {
      readonly utf8Bytes: number;
      readonly sha256: string;
      readonly transmitted: boolean;
    };
  }[];
};

const prepare = (data: JsonValue, requestId = "appearance-assign-offline") =>
  runtime.prepare({
    operation: "appearance.assign",
    data,
    document,
    requestId,
  });

const prepareObservedAlias = (
  data: JsonValue,
  aliases: Readonly<Record<string, string | null>>,
  rootRequestId: string
) => {
  const root: CadObservedRoot = {
    clientId: "appearance-assign-offline",
    requestId: rootRequestId,
    buildId: "appearance-assign-build",
    input: { operation: "appearance.assign", data, document },
  };
  const plannerFactory = cadMethod.createObservedPlanner;
  assert.ok(plannerFactory);
  const planner = plannerFactory({
    sourceRoot,
    build: createCadObservedBuildFence(root.buildId),
  });
  assert.equal(planner.next(root, []).kind, "observe");
  const observation: JsonValue = {
    stdout: JSON.stringify({ version: 1, document, aliases }),
    stderr: "",
    returnValue: null,
  };
  const final = planner.next(root, [observation]);
  assert.equal(final.kind, "execute");
  if (final.kind !== "execute") throw new Error("Expected final execution");
  return final.prepared;
};

const pythonHarness = (code: string, fixture: object = {}) => String.raw`
import contextlib, io, json, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})
fixture = json.loads(${JSON.stringify(JSON.stringify(fixture))})

class Items:
    def __init__(self, values=()):
        self.values = list(values)
        self.count = len(self.values)
    def item(self, index):
        return self.values[index]
    def append(self, value):
        self.values.append(value)
        self.count = len(self.values)

class Appearance:
    objectType = "adsk::core::Appearance"
    def __init__(self, identifier, name):
        self.id, self.name = identifier, name

class Attribute:
    def __init__(self, value):
        self.value = value

class ComponentAttributes:
    def itemByName(self, group, name):
        aliases = fixture.get("aliases", {})
        if group == "fmcad.aliases" and name in aliases:
            return Attribute(aliases[name])
        return None

class Attributes:
    def __init__(self, values=()):
        self.values = {
            (item["group"], item["name"]): Attribute(item["value"])
            for item in values
        }
    def itemByName(self, group, name):
        return self.values.get((group, name))

class Component:
    objectType = "adsk::fusion::Component"
    def __init__(self, identifier, name):
        self.entityToken, self.name = identifier, name
        self.isValid = True
        self.bRepBodies = Items()
        self.occurrences = Items()
        self.sketches = Items()
        self.features = Items()
        self.constructionPlanes = Items()
        self.constructionAxes = Items()
        self.constructionPoints = Items()
        self.attributes = ComponentAttributes()

class Body:
    objectType = "adsk::fusion::BRepBody"
    def __init__(self, identifier, name, component):
        self.entityToken, self.name, self.parentComponent = identifier, name, component
        self.isValid, self.isTransient = True, False
        self.assemblyContext = None
        self.faces = Items()
        self.appearance, self.material = None, "physical"
        self.attributes = Attributes(fixture.get("attributes", []))

class Occurrence:
    objectType = "adsk::fusion::Occurrence"
    def __init__(self, identifier, name, component, path):
        self.entityToken, self.name = identifier, name
        self.component, self.fullPathName = component, path
        self.isValid, self.appearance = True, None

root = Component("component-root", "Root")
child = Component("component-child", "Child")
body = Body("body-token", "Body", root)
child_body = Body("child-body-token", "Child body", child)
root.bRepBodies.append(body)
child.bRepBodies.append(child_body)
occurrence = Occurrence("occurrence-token", "Child:1", child, "Root+Child:1")
root.occurrences.append(occurrence)
root.allOccurrences = Items([occurrence])

local_styles = Items([
    Appearance(value["id"], value["name"])
    for value in fixture.get("localStyles", [{"id": "Local:Visual", "name": "Visible finish"}])
])
class Appearances(Items):
    def __init__(self, values=()):
        super().__init__(values)
        self.copyCount = 0
    def addByCopy(self, source, name):
        self.copyCount += 1
        copied = Appearance("Local:Copy:" + source.id, name)
        self.append(copied)
        return copied

local_styles = Appearances(local_styles.values)
libraries = []
for spec in fixture.get("libraries", []):
    styles = Items([Appearance(item["id"], item["name"]) for item in spec["styles"]])
    libraries.append(types.SimpleNamespace(
        id=spec["id"], name=spec["name"], appearances=styles
    ))
loaded_libraries = Items(libraries)

class Design:
    def __init__(self):
        self.rootComponent = root
        self.appearances = local_styles
        self.allComponents = Items([root, child])
        self.allOccurrences = Items([occurrence])
        self.parentDocument = None
    def findEntityByToken(self, token):
        return [entity for entity in [root, child, body, child_body, occurrence]
                if entity.entityToken == token]

design = Design()
class Products:
    def itemByProductType(self, kind):
        return design if kind == "DesignProductType" else None
class Document:
    def __init__(self, name, creation_id):
        self.name, self.creationId = name, creation_id
        self.isValid = True
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.products = Products()

target = Document("Appearance assign fixture", "appearance-assign-owned")
peer = Document("Peer", "peer-document")
design.parentDocument = target
app = types.SimpleNamespace(
    documents=Items([peer, target]),
    activeDocument=peer,
    materialLibraries=loaded_libraries,
)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
adsk.fusion.Design = types.SimpleNamespace(cast=lambda value: value if value is design else None)

captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(${JSON.stringify(code)}, "<appearance-assign>", "exec"), {})
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome.update({
    "activeIsPeer": app.activeDocument is peer,
    "bodyAppearance": body.appearance.id if body.appearance is not None else None,
    "childBodyAppearance": child_body.appearance.id if child_body.appearance is not None else None,
    "occurrenceAppearance": occurrence.appearance.id if occurrence.appearance is not None else None,
    "bodyMaterial": body.material,
    "copyCount": local_styles.copyCount,
})
print(json.dumps(outcome))
`;

const runPython = (code: string, fixture?: object) =>
  spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(code, fixture)],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );

const withoutDefinition = (code: string, symbol: string) =>
  code.replace(
    new RegExp(
      `^def ${symbol}\\([\\s\\S]*?(?=^def |^class |^import |^app =|^pin:|^cad_document_|^result =|^print\\()`,
      "m"
    ),
    ""
  );

const pythonClassMethods = (code: string, className: string): string[] => {
  const start = code.indexOf(`class ${className}:\n`);
  assert.notEqual(start, -1, `missing ${className} class`);
  const bodyStart = start + `class ${className}:\n`.length;
  const nextTopLevel = code.slice(bodyStart).search(/\n(?=\S)/);
  const body =
    nextTopLevel === -1
      ? code.slice(bodyStart)
      : code.slice(bodyStart, bodyStart + nextTopLevel);
  return [...body.matchAll(/^ {4}def ([A-Za-z_]\w*)\(/gm)].map(
    ([, method]) => method!
  );
};

const localReference = { kind: "body", token: "body-token" };
const localData = { refs: [localReference], id: "Local:Visual" };

test("appearance.assign is discovered as exactly one public CAD method", () => {
  const methods = loadCadMethodModules(
    path.resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "appearance.assign").length,
    1
  );
});

test("NOT_QUALIFIED manifest binds the exact offline caller, Native, and request hashes", () => {
  assert.equal(qualificationManifest.status, "NOT_QUALIFIED");
  assert.equal(qualificationManifest.qualification.liveStatus, "PENDING");
  assert.equal(qualificationManifest.qualification.approved, false);
  assert.equal(
    qualificationManifest.qualification.rootGrantBinding.grantId,
    null
  );
  const sourceTreeSha256 = createHash("sha256")
    .update(
      qualificationManifest.source.files
        .map(
          (file) =>
            `${file}\0${readFileSync(path.resolve(sourceRoot, file), "utf8")}`
        )
        .join("\0"),
      "utf8"
    )
    .digest("hex");
  assert.equal(
    sourceTreeSha256,
    qualificationManifest.source.candidateSourceTreeSha256
  );

  for (const candidate of qualificationManifest.payloadCandidates) {
    const prepared = candidate.observedAliases
      ? prepareObservedAlias(
          candidate.input,
          candidate.observedAliases,
          candidate.rootRequestId!
        )
      : prepare(candidate.input, candidate.request.requestId);
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding
    );
    const rpcCandidate = JSON.stringify({
      ...prepared.request,
      code: native.code,
    });
    assert.equal(prepared.request.activateDocument, false, candidate.id);
    assert.equal(
      prepared.request.documentBinding,
      "__swarm_document__",
      candidate.id
    );
    assert.equal(prepared.request.resultMode, "none", candidate.id);
    assert.equal(
      Buffer.byteLength(prepared.request.code),
      candidate.caller.utf8Bytes
    );
    assert.equal(
      createHash("sha256").update(prepared.request.code, "utf8").digest("hex"),
      candidate.caller.sha256
    );
    assert.equal(Buffer.byteLength(native.code), candidate.native.utf8Bytes);
    assert.equal(native.sourceHash, candidate.native.sourceSha256);
    assert.equal(native.wireHash, candidate.native.wireSha256);
    assert.equal(
      Buffer.byteLength(rpcCandidate),
      candidate.rpcCandidate.utf8Bytes
    );
    assert.equal(
      createHash("sha256").update(rpcCandidate, "utf8").digest("hex"),
      candidate.rpcCandidate.sha256
    );
    assert.equal(candidate.rpcCandidate.transmitted, false);
  }
});

test("appearance.assign selects exact local, library, and cascade payloads", () => {
  const local = prepare(localData);
  const named = prepare({ refs: ["Body"], id: "Local:Visual" });
  const explicitFalse = prepare({
    refs: [{ kind: "component", token: "component-root" }],
    id: "Local:Visual",
    includeChildren: false,
  });
  const children = prepare({
    refs: [{ kind: "component", token: "component-root" }],
    id: "Local:Visual",
    includeChildren: true,
  });
  const library = prepare({
    refs: [localReference],
    id: "Vendor:Visual",
    library: "Vendor:Exact",
  });
  const query = prepare({
    refs: [{ query: { kind: "body", filters: { name: "Body" } } }],
    id: "Local:Visual",
  });

  for (const prepared of [
    local,
    named,
    explicitFalse,
    children,
    library,
    query,
  ]) {
    assert.deepEqual(prepared.request.document, document);
    assert.equal(prepared.request.resultMode, "none");
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(prepared.request.code).digest("hex")
    );
  }

  const localUnits = new Set(local.artifact.units.map(({ id }) => id));
  assert.ok(localUnits.has("appearance.assign.local-style"));
  assert.ok(localUnits.has("appearance.assign.local-copy"));
  assert.ok(localUnits.has("appearance.assign.targets-direct"));
  assert.ok(!localUnits.has("appearance.assign.library-style"));
  assert.ok(!localUnits.has("appearance.assign.library-copy"));
  assert.ok(!localUnits.has("appearance.assign.targets-children-component"));
  assert.ok(!localUnits.has("appearance.assign.require-component"));
  assert.match(local.request.code, /def _cad_basic_reference_token\(/);
  assert.doesNotMatch(local.request.code, /def _cad_basic_reference_name\(/);
  assert.doesNotMatch(
    local.request.code,
    /if library is not None|if include_children/
  );
  assert.doesNotMatch(
    local.request.code,
    /_cad_resolve_basic_reference_full|_cad_basic_reference_profile|_entity_query\(/
  );
  const handler = local.request.code.match(
    /def appearance_assign\([\s\S]*?(?=\ndef |\napp =)/
  )?.[0];
  assert.ok(handler);
  assert.doesNotMatch(handler, /if _cad_kind\(entity\) == "component"/);
  assert.deepEqual(pythonClassMethods(local.request.code, "CadContext"), [
    "__init__",
    "assert_identity",
    "resolve",
    "_cad_resolve_basic_reference",
    "ref",
  ]);
  assert.deepEqual(pythonClassMethods(named.request.code, "CadContext"), [
    "__init__",
    "assert_identity",
    "proxy",
    "entities",
    "resolve",
    "_cad_resolve_basic_reference",
    "ref",
  ]);

  assert.match(named.request.code, /def _cad_basic_reference_name\(/);
  assert.doesNotMatch(named.request.code, /def _cad_basic_reference_token\(/);

  const falseUnits = new Set(explicitFalse.artifact.units.map(({ id }) => id));
  assert.ok(falseUnits.has("appearance.assign.require-component"));
  assert.ok(falseUnits.has("appearance.assign.targets-direct-component"));
  assert.ok(!falseUnits.has("appearance.assign.targets-children-component"));

  const childUnits = new Set(children.artifact.units.map(({ id }) => id));
  assert.ok(childUnits.has("appearance.assign.targets-children-component"));
  assert.ok(!childUnits.has("appearance.assign.targets-direct-component"));
  assert.match(
    children.request.code,
    /for occurrence in _cad_items\(component\.occurrences\)/
  );
  assert.doesNotMatch(children.request.code, /if include_children/);

  const libraryUnits = new Set(library.artifact.units.map(({ id }) => id));
  assert.ok(libraryUnits.has("appearance.assign.library-style"));
  assert.ok(libraryUnits.has("appearance.assign.library-copy"));
  assert.ok(!libraryUnits.has("appearance.assign.local-style"));
  assert.ok(!libraryUnits.has("appearance.assign.local-copy"));
  assert.doesNotMatch(library.request.code, /_appearance_assign_local_style/);

  assert.match(query.request.code, /_reference_query_resolve_composed/);
  assert.match(
    query.request.code,
    /Reference query changed after observed planning/
  );
  assert.match(query.request.code, /setattr\(ctx, "_proxy", ctx\.proxy\)/);
  assert.doesNotMatch(query.request.code, /def _entity_query\(/);
  assert.deepEqual(pythonClassMethods(query.request.code, "CadContext"), [
    "__init__",
    "assert_identity",
    "proxy",
    "resolve",
    "_cad_resolve_basic_reference",
    "ref",
  ]);
  assert.doesNotMatch(
    query.request.code,
    /_reference_query_candidates_occurrence/
  );
});

test("appearance.assign resolves an exact component-selection query before mutation", async () => {
  const prepared = prepare({
    refs: [
      {
        query: {
          kind: "component",
          filters: { name: "Child" },
        },
      },
    ],
    id: "Local:Visual",
  });
  const code = prepared.request.code;

  assert.match(code, /_reference_query_resolve_composed/);
  assert.match(code, /_component_global_candidates/);
  assert.match(code, /getattr\(entity, 'name', None\) == normalized\['name'\]/);
  assert.doesNotMatch(code, /def _entity_query\(/);
  assert.doesNotMatch(code, /def _component_instance_candidates\(/);
  assert.doesNotMatch(
    code,
    /def _component_(?:position|bbox|level|adjacency)_/
  );
  assert.deepEqual(pythonClassMethods(code, "CadContext"), [
    "__init__",
    "assert_identity",
    "proxy",
    "resolve",
    "_cad_resolve_basic_reference",
    "ref",
  ]);
  assert.doesNotMatch(
    code,
    /_reference_query_candidates_(?:body|occurrence_scoped)|_component_(?:position|bbox|level|adjacency)_/
  );

  const run = runPython(code);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const outcome = JSON.parse(run.stdout);
  assert.equal(outcome.error, undefined, JSON.stringify(outcome));
  assert.equal(outcome.bodyAppearance, null);
  assert.equal(outcome.childBodyAppearance, "Local:Visual");
  assert.equal(outcome.activeIsPeer, true);
});

test("appearance.assign observes query aliases and checks their raw bytes before mutation", async () => {
  const data = { refs: ["ChildQuery"], id: "Local:Visual" };
  const aliasValue = JSON.stringify({
    query: { kind: "component", filters: { name: "Child" } },
  });
  const prepared = prepareObservedAlias(
    data,
    { ChildQuery: aliasValue },
    "appearance-assign-observed-root"
  );

  const run = runPython(prepared.request.code, {
    aliases: { ChildQuery: aliasValue },
  });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const outcome = JSON.parse(run.stdout);
  assert.equal(outcome.error, undefined, JSON.stringify(outcome));
  assert.equal(outcome.childBodyAppearance, "Local:Visual");

  const changedAlias = runPython(prepared.request.code, {
    aliases: {
      ChildQuery: JSON.stringify({
        query: { kind: "component", filters: { name: "Body" } },
      }),
    },
  });
  assert.equal(
    changedAlias.status,
    0,
    changedAlias.stdout + changedAlias.stderr
  );
  const changedOutcome = JSON.parse(changedAlias.stdout);
  assert.equal(changedOutcome.errorType, "RuntimeError");
  assert.equal(changedOutcome.bodyAppearance, null);
  assert.equal(changedOutcome.childBodyAppearance, null);

  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  await admission.check(admission.prepare(native.code));
});

test("appearance.assign resolves occurrence queries as instance targets", async () => {
  const prepared = prepare({
    refs: [
      {
        query: {
          kind: "occurrence",
          filters: { name: "Child:1" },
        },
      },
    ],
    id: "Local:Visual",
  });
  const code = prepared.request.code;
  assert.match(code, /_reference_query_resolve_composed/);
  assert.match(code, /_reference_query_candidates_occurrence_scoped/);
  assert.doesNotMatch(code, /_component_global_candidates/);
  assert.deepEqual(pythonClassMethods(code, "CadContext"), [
    "__init__",
    "assert_identity",
    "proxy",
    "resolve",
    "_cad_resolve_basic_reference",
    "ref",
  ]);
  assert.doesNotMatch(
    code,
    /_reference_query_candidates_(?:body|component)|_component_(?:position|bbox|level|adjacency)_/
  );

  const run = runPython(code);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const outcome = JSON.parse(run.stdout);
  assert.equal(outcome.error, undefined, JSON.stringify(outcome));
  assert.equal(outcome.occurrenceAppearance, "Local:Visual");
  assert.equal(outcome.childBodyAppearance, null);
});

test("appearance.assign rejects a query changed after planning before mutation", () => {
  const prepared = prepare({
    refs: [{ query: { kind: "body", filters: { name: "Body" } } }],
    id: "Local:Visual",
  });
  const marker =
    '_appearance_assign_data = _cad_cast("JsonObject", json.loads(';
  const markerIndex = prepared.request.code.indexOf(marker);
  assert.notEqual(markerIndex, -1);
  const valueStart = markerIndex + marker.length;
  const valueEnd = prepared.request.code.indexOf("))", valueStart);
  assert.notEqual(valueEnd, -1);
  const data = JSON.parse(
    JSON.parse(prepared.request.code.slice(valueStart, valueEnd))
  ) as { refs: [{ query: { filters: { name: string } } }]; id: string };
  data.refs[0].query.filters.name = "Peer";
  const code =
    prepared.request.code.slice(0, valueStart) +
    JSON.stringify(JSON.stringify(data)) +
    prepared.request.code.slice(valueEnd);

  const run = runPython(code);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const outcome = JSON.parse(run.stdout);
  assert.equal(outcome.errorType, "ValueError");
  assert.match(
    outcome.error,
    /Reference query changed after observed planning/
  );
  assert.equal(outcome.bodyAppearance, null);
});

test("appearance.assign changes only requested visual state and returns actual before/after", () => {
  const run = runPython(prepare(localData).request.code);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const outcome = JSON.parse(run.stdout);
  assert.equal(outcome.error, undefined, JSON.stringify(outcome));
  assert.equal(outcome.activeIsPeer, true);
  assert.equal(outcome.bodyMaterial, "physical");
  assert.equal(outcome.copyCount, 0);
  assert.equal(outcome.bodyAppearance, "Local:Visual");
  assert.equal(outcome.result.kind, "appearance");
  assert.equal(outcome.result.action, "assign");
  assert.equal(outcome.result.count, 1);
  assert.deepEqual(outcome.result.previous, [
    {
      ref: {
        token: "body-token",
        kind: "body",
        name: "Body",
        component: { kind: "component", name: "root" },
      },
      id: null,
    },
  ]);
  assert.equal(outcome.result.items[0].appearance.id, "Local:Visual");
});

test("appearance.assign fails closed when a required emitted helper is removed", () => {
  const code = prepare(localData).request.code;
  for (const helper of [
    "_appearance_assign_targets_direct",
    "_appearance_assign_local_style",
  ]) {
    const mutated = withoutDefinition(code, helper);
    assert.notEqual(
      mutated,
      code,
      `${helper} must be present in the candidate`
    );
    const run = runPython(mutated);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const outcome = JSON.parse(run.stdout);
    assert.equal(outcome.errorType, "NameError");
    assert.equal(outcome.bodyAppearance, null);
    assert.equal(outcome.copyCount, 0);
  }
});

test("appearance.assign resolves name and query references before any write", () => {
  for (const refs of [
    ["Body"],
    [{ query: { kind: "body", filters: { name: "Body" } } }],
  ]) {
    const run = runPython(prepare({ refs, id: "Local:Visual" }).request.code);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const outcome = JSON.parse(run.stdout);
    assert.equal(outcome.error, undefined, JSON.stringify(outcome));
    assert.equal(outcome.bodyAppearance, "Local:Visual");
    assert.equal(outcome.activeIsPeer, true);
  }
});

test("appearance.assign matches the pinned attribute-constrained body-reference oracle", () => {
  const data = {
    refs: [
      {
        query: {
          kind: "body",
          filters: {
            name: "Body",
            attributes: [
              {
                group: "fixture.roles",
                name: "appearance",
                value: "apply",
                owner: "native",
              },
            ],
          },
        },
      },
    ],
    id: "Local:Visual",
  };
  const matching = runPython(prepare(data).request.code, {
    attributes: [
      { group: "fixture.roles", name: "appearance", value: "apply" },
    ],
  });
  assert.equal(matching.status, 0, matching.stdout + matching.stderr);
  const matchingOutcome = JSON.parse(matching.stdout);
  assert.equal(
    matchingOutcome.error,
    undefined,
    JSON.stringify(matchingOutcome)
  );
  assert.equal(matchingOutcome.bodyAppearance, "Local:Visual");

  const mismatched = runPython(prepare(data).request.code);
  assert.equal(mismatched.status, 0, mismatched.stdout + mismatched.stderr);
  const mismatchedOutcome = JSON.parse(mismatched.stdout);
  assert.equal(mismatchedOutcome.errorType, "ValueError");
  assert.equal(mismatchedOutcome.bodyAppearance, null);
});

test("appearance.assign copies only an exact loaded library style", () => {
  const run = runPython(
    prepare({
      refs: [localReference],
      id: "Vendor:Visual",
      library: "Vendor:Exact",
    }).request.code,
    {
      libraries: [
        {
          id: "Vendor:Exact",
          name: "Vendor",
          styles: [{ id: "Vendor:Visual", name: "Vendor finish" }],
        },
      ],
    }
  );
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const outcome = JSON.parse(run.stdout);
  assert.equal(outcome.error, undefined, JSON.stringify(outcome));
  assert.equal(outcome.bodyAppearance, "Local:Copy:Vendor:Visual");
  assert.equal(outcome.result.copiedStyle.id, "Local:Copy:Vendor:Visual");
  assert.equal(outcome.result.requested.library, "Vendor:Exact");
  assert.equal(outcome.bodyMaterial, "physical");
  assert.equal(outcome.copyCount, 1);
});

test("appearance.assign rejects invalid inputs, explicit non-component cascade, and local collisions before mutation", () => {
  for (const [data, error] of [
    [null, /appearance\.assign requires an object/],
    [{ refs: [], id: "Local:Visual" }, /refs must be a nonempty array/],
    [{ refs: ["Body"], id: "" }, /id must be an exact ID/],
    [
      { refs: ["Body"], id: "Local:Visual", includeChildren: null },
      /includeChildren must be boolean/,
    ],
    [{ refs: ["Body"], id: "Local:Visual", extra: true }, /unsupported inputs/],
  ] as const)
    assert.throws(() => prepare(data), error);

  const notComponent = runPython(
    prepare({
      refs: [localReference],
      id: "Local:Visual",
      includeChildren: false,
    }).request.code
  );
  assert.equal(
    notComponent.status,
    0,
    notComponent.stdout + notComponent.stderr
  );
  const notComponentOutcome = JSON.parse(notComponent.stdout);
  assert.equal(notComponentOutcome.errorType, "ValueError");
  assert.match(
    notComponentOutcome.error,
    /includeChildren applies only to component/
  );
  assert.equal(notComponentOutcome.bodyAppearance, null);

  const collision = runPython(
    prepare({
      refs: [localReference],
      id: "Vendor:Visual",
      library: "Vendor:Exact",
    }).request.code,
    {
      libraries: [
        {
          id: "Vendor:Exact",
          name: "Vendor",
          styles: [{ id: "Vendor:Visual", name: "Visible finish" }],
        },
      ],
    }
  );
  assert.equal(collision.status, 0, collision.stdout + collision.stderr);
  assert.match(
    JSON.parse(collision.stdout).error,
    /Design-local ID\/name collision/
  );
  assert.equal(JSON.parse(collision.stdout).bodyAppearance, null);
});

test("appearance.assign expands a component only when explicitly requested", () => {
  const direct = runPython(
    prepare({
      refs: [{ kind: "component", token: "component-root" }],
      id: "Local:Visual",
      includeChildren: false,
    }).request.code
  );
  assert.equal(direct.status, 0, direct.stdout + direct.stderr);
  const directOutcome = JSON.parse(direct.stdout);
  assert.equal(directOutcome.error, undefined, JSON.stringify(directOutcome));
  assert.equal(directOutcome.bodyAppearance, "Local:Visual");
  assert.equal(directOutcome.childBodyAppearance, null);

  const recursive = runPython(
    prepare({
      refs: [{ kind: "component", token: "component-root" }],
      id: "Local:Visual",
      includeChildren: true,
    }).request.code
  );
  assert.equal(recursive.status, 0, recursive.stdout + recursive.stderr);
  const recursiveOutcome = JSON.parse(recursive.stdout);
  assert.equal(
    recursiveOutcome.error,
    undefined,
    JSON.stringify(recursiveOutcome)
  );
  assert.equal(recursiveOutcome.bodyAppearance, "Local:Visual");
  assert.equal(recursiveOutcome.childBodyAppearance, "Local:Visual");
});

test("appearance.assign variants pass strict caller and Native Python admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  const variants = [
    localData,
    { refs: ["Body"], id: "Local:Visual" },
    { refs: [localReference], id: "Local:Visual", includeChildren: false },
    {
      refs: [{ kind: "component", token: "component-root" }],
      id: "Local:Visual",
      includeChildren: true,
    },
    {
      refs: [localReference],
      id: "Vendor:Visual",
      library: "Vendor:Exact",
    },
    {
      refs: [{ query: { kind: "body", filters: { name: "Body" } } }],
      id: "Local:Visual",
    },
    {
      refs: [{ query: { kind: "component", filters: { name: "Child" } } }],
      id: "Local:Visual",
    },
    {
      refs: [{ query: { kind: "occurrence", filters: { name: "Child:1" } } }],
      id: "Local:Visual",
    },
    {
      refs: [
        {
          query: {
            kind: "body",
            filters: {
              name: "Body",
              attributes: [
                {
                  group: "fixture.roles",
                  name: "appearance",
                  value: "apply",
                  owner: "native",
                },
              ],
            },
          },
        },
      ],
      id: "Local:Visual",
    },
  ];
  for (const data of variants) {
    const prepared = prepare(data);
    await admission.check(admission.prepare(prepared.request.code));
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding
    );
    assert.equal(native.sourceHash, prepared.sourceHash);
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code, "utf8").digest("hex")
    );
    assert.equal(prepared.request.activateDocument, false);
    assert.match(native.code, /_swarm_assert_target\(\)/);
    assert.doesNotMatch(
      native.code,
      /_swarm_document\.activate\(\)|_swarm_document\.save\(/
    );
    await admission.check(admission.prepare(native.code));
  }
});
