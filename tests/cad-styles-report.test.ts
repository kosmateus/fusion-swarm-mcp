import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/styles-report";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import { createPythonAdmission } from "../src/python";

const sourceRoot = path.resolve(__dirname, "../..");
const document = {
  name: "Styles report fixture",
  creationId: "styles-report-fixture",
};

const prepare = (data: unknown) =>
  createCadRuntime({ sourceRoot, methods: [cadMethod] }).prepare({
    operation: "styles.report",
    data: data as never,
    document,
  });

const runReport = (code: string) => {
  const fixture = [
    "import sys, types",
    "adsk = types.ModuleType('adsk'); adsk.__path__ = []",
    "adsk.core = types.ModuleType('adsk.core')",
    "adsk.fusion = types.ModuleType('adsk.fusion')",
    "sys.modules['adsk'] = adsk",
    "sys.modules['adsk.core'] = adsk.core",
    "sys.modules['adsk.fusion'] = adsk.fusion",
    "class Collection:",
    "    def __init__(self, items=()): self.items = list(items)",
    "    @property",
    "    def count(self): return len(self.items)",
    "    def item(self, index): return self.items[index]",
    "class Style:",
    "    def __init__(self, style_id, name, properties=()):",
    "        self.id, self.name = style_id, name",
    "        self.materialProperties = Collection(properties)",
    "class Property:",
    "    def __init__(self, name, value): self.name, self.value = name, value",
    "class Entity:",
    "    def __init__(self, token, name, object_type):",
    "        self.entityToken, self.name, self.objectType = token, name, object_type",
    "        self.appearance = self.material = None",
    "        self.isValid = True",
    "        self.assemblyContext = None",
    "class Body(Entity):",
    "    def __init__(self, token, name, parent):",
    "        super().__init__(token, name, 'adsk::fusion::BRepBody')",
    "        self.parentComponent, self.faces = parent, Collection()",
    "class Face(Entity):",
    "    def __init__(self, token, name, body):",
    "        super().__init__(token, name, 'adsk::fusion::BRepFace')",
    "        self.body = body",
    "class Component(Entity):",
    "    def __init__(self, token, name):",
    "        super().__init__(token, name, 'adsk::fusion::Component')",
    "        self.bRepBodies, self.allOccurrences = Collection(), Collection()",
    "class Occurrence(Entity):",
    "    def __init__(self, token, name, component):",
    "        super().__init__(token, name, 'adsk::fusion::Occurrence')",
    "        self.component, self.fullPathName = component, name",
    "class Design:",
    "    def __init__(self, doc):",
    "        self.parentDocument, self.appearances, self.materials = doc, Collection(), Collection()",
    "        self.rootComponent = Component('root-token', 'root')",
    "        self.allComponents = Collection([self.rootComponent])",
    "    @staticmethod",
    "    def cast(value): return value if isinstance(value, Design) else None",
    "    def findEntityByToken(self, token):",
    "        return [entity for entity in self.entities if entity.entityToken == token]",
    "class Products:",
    "    def __init__(self, design): self.design = design",
    "    def itemByProductType(self, product_type):",
    "        return self.design if product_type == 'DesignProductType' else None",
    "class Document:",
    "    def __init__(self):",
    "        self.name, self.creationId, self.isValid = 'Styles report fixture', 'styles-report-fixture', True",
    "        self.allDocumentReferences, self.products = Collection(), None",
    "class Application:",
    "    value = None",
    "    @classmethod",
    "    def get(cls): return cls.value",
    "doc = Document(); design = Design(doc); doc.products = Products(design)",
    "root = design.rootComponent",
    "child = Component('component-token', 'Bracket')",
    "root_body = Body('root-body-token', 'RootBody', root)",
    "child_body = Body('body-token', 'BracketBody', child)",
    "face = Face('face-token', 'Top', child_body)",
    "child_body.faces = Collection([face])",
    "occurrence = Occurrence('occurrence-token', 'Bracket:1', child)",
    "root.allOccurrences = Collection([occurrence])",
    "design.entities = [root, child, root_body, child_body, face, occurrence]",
    "design.allComponents = Collection([root, child])",
    "root.bRepBodies, child.bRepBodies = Collection([root_body]), Collection([child_body])",
    "app = types.SimpleNamespace(documents=Collection([doc])); Application.value = app",
    "adsk.core.Application = Application; adsk.fusion.Design = Design",
    "a1, a2 = Style('appearance-id', 'Duplicate'), Style('appearance-id', 'Duplicate')",
    "m1 = Style('material-id', 'MissingDensity', [Property('Density', 0)])",
    "m2 = Style('material-id', 'MissingDensity')",
    "design.appearances, design.materials = Collection([a1, a2]), Collection([m1, m2])",
    "root.appearance, child.appearance = a1, a2",
    "root.material, child.material = m1, m2",
    "root_body.appearance, root_body.material = a1, m1",
    "child_body.appearance, child_body.material = a2, m2",
    "face.appearance, face.body.material = a2, m2",
    "occurrence.appearance = a2",
    code,
  ].join("\n");
  return spawnSync("python3", ["-I", "-S", "-B", "-c", fixture], {
    encoding: "utf8",
  });
};

test("the public method is loaded once and an empty refs list means all entities", () => {
  const methods = loadCadMethodModules(
    path.resolve(sourceRoot, "dist/cad/methods")
  );
  const matches = methods.filter(
    (method) => method.operation === "styles.report"
  );
  assert.equal(matches.length, 1);
  assert.equal(matches[0]?.resultMode, "none");
  const allEntities = prepare({ refs: [] }).request.code;
  assert.equal(prepare({}).request.code, allEntities);
  assert.match(allEntities, /_styles_report_inventory/);
  assert.match(allEntities, /class _StylesReportInventoryBody/);
});

test("the unscoped report aggregates all entity classes and duplicate/missing-style cases", () => {
  const execution = runReport(prepare({}).request.code);
  assert.equal(execution.status, 0, execution.stderr);
  const report = JSON.parse(execution.stdout) as {
    status: string;
    result: {
      styles: { ref: { kind: string } }[];
      count: number;
      definitions: { kind: string }[];
      appearanceCount: number;
      materialCount: number;
      duplicateNames: Record<string, Record<string, string[]>>;
      duplicateIds: Record<string, Record<string, string[]>>;
      density: { densityMissing: boolean }[];
    };
  };
  assert.equal(report.status, "fail");
  assert.equal(report.result.count, 6);
  assert.deepEqual(report.result.styles.map(({ ref }) => ref.kind).sort(), [
    "body",
    "body",
    "component",
    "component",
    "face",
    "occurrence",
  ]);
  assert.equal(report.result.definitions.length, 2);
  assert.equal(report.result.appearanceCount, 2);
  assert.equal(report.result.materialCount, 2);
  assert.deepEqual(report.result.duplicateNames["appearance"], {
    Duplicate: ["appearance-id", "appearance-id"],
  });
  assert.deepEqual(report.result.duplicateIds["material"], {
    "material-id": ["MissingDensity", "MissingDensity"],
  });
  assert.deepEqual(
    report.result.density.map(({ densityMissing }) => densityMissing),
    [true, true]
  );
});

const observeAliases = (
  refs: unknown[],
  aliases: Record<string, string | null>
) => {
  const buildId = "styles-report-observed-build";
  const planner = cadMethod.createObservedPlanner?.({
    sourceRoot,
    build: createCadObservedBuildFence(buildId),
  });
  assert.ok(planner);
  const root = {
    clientId: "styles-report-client",
    requestId: "styles-report-root",
    buildId,
    input: {
      operation: "styles.report",
      data: { refs } as never,
      document,
    },
  };
  const first = planner.next(root, []);
  assert.equal(first.kind, "observe");
  const observed = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases,
    }),
    stderr: "",
    returnValue: null,
  };
  const second = planner.next(root, [observed]);
  assert.equal(second.kind, "execute");
  return second.prepared.request.code;
};

test("a body query ref selects its concrete query closure", async () => {
  const prepared = prepare({
    refs: [
      {
        kind: "body",
        query: { kind: "body", filters: { name: "Bracket" } },
      },
    ],
  });
  const code = prepared.request.code;

  assert.match(code, /def _reference_query_query_for_plan/);
  assert.match(code, /_entity_name_reasons/);
  assert.doesNotMatch(code, /def _styles_report_inventory\(/);
  assert.doesNotMatch(code, /_reference_query_filter_radius_reasons/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
});

test("a component name query uses the component-selection closure", async () => {
  const prepared = prepare({
    refs: [
      {
        kind: "component",
        query: { kind: "component", filters: { name: "Bracket" } },
      },
    ],
  });
  const code = prepared.request.code;

  assert.match(code, /def _component_global_candidates\(/);
  assert.match(code, /def _component_filter_values\(/);
  assert.match(code, /def _reference_query_query_for_plan_0\(/);
  assert.match(
    code,
    /_component_query_fields\(data, _entity_count_interval_exact, 1\)/
  );
  assert.match(code, /success = len\(matches\) == expected\[0\]/);
  assert.doesNotMatch(code, /def _entity_in\(/);
  assert.doesNotMatch(code, /def _styles_report_unique\(/);
  assert.doesNotMatch(code, /def _styles_report_kind\(/);
  assert.doesNotMatch(code, /class _StylesReportBody/);
  assert.doesNotMatch(code, /class _StylesReportKind/);
  assert.doesNotMatch(code, /class _StylesReportInventory/);
  assert.doesNotMatch(code, /def _styles_report_inventory\(/);
  assert.doesNotMatch(code, /def _component_adjacency_filter\(/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
});

test("a component token ref selects only the component result closure", async () => {
  const code = prepare({
    refs: [{ kind: "component", token: "component-token" }],
  }).request.code;

  assert.match(code, /_styles_report_unique\(token_candidates_0/);
  assert.match(code, /_styles_report_component_row/);
  assert.doesNotMatch(code, /class _StylesReportInventory/);
  assert.doesNotMatch(code, /class _StylesReportBody/);
  assert.doesNotMatch(code, /class _StylesReportFace/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));

  const execution = runReport(code);
  assert.equal(execution.status, 0, execution.stderr);
  const report = JSON.parse(execution.stdout) as {
    result: {
      count: number;
      styles: { ref: { kind: string; token?: string } }[];
    };
  };
  assert.equal(report.result.count, 1);
  assert.deepEqual(report.result.styles[0]?.ref, {
    token: "component-token",
    kind: "component",
    name: "Bracket",
  });
});

test("a component name-and-attribute query selects only its predicate helpers", async () => {
  const code = prepare({
    refs: [
      {
        kind: "component",
        query: {
          kind: "component",
          filters: {
            name: "Bracket",
            attributes: [{ group: "fixture", name: "role", value: "arm" }],
          },
        },
      },
    ],
  }).request.code;

  assert.match(code, /_component_matches\(candidates/);
  assert.match(code, /_component_attribute_reasons/);
  assert.match(code, /_entity_name_reasons/);
  assert.doesNotMatch(code, /_component_adjacency_filter/);
  assert.doesNotMatch(code, /_reference_query_filter_radius_reasons/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
});

test("a scoped face query selects the nested resolver dispatcher", async () => {
  const prepared = prepare({
    refs: [
      {
        kind: "face",
        query: {
          kind: "face",
          scope: {
            body: { token: "BodyToken", kind: "body" },
          },
          filters: { name: "Top" },
        },
      },
    ],
  });
  const code = prepared.request.code;

  assert.match(code, /def _styles_report_resolve_query\(/);
  assert.match(code, /query\['expect'\] = 1/);
  assert.match(code, /ctx = _cad_entity_query_context/);
  assert.match(code, /component = _cad_owner\(target\)/);
  assert.match(code, /if component is None:/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
});

test("a named ref guards an observed absent alias and keeps name resolution", async () => {
  const code = observeAliases([{ kind: "body", name: "Bracket" }], {
    Bracket: null,
  });

  assert.match(code, /_cad_alias_assert_absent\(ctx\.root, "Bracket"\)/);
  assert.match(code, /_cad_basic_reference_name_candidates/);
  assert.doesNotMatch(code, /_reference_query_filter_radius_reasons/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
});

test("an observed query alias selects only its query plan", async () => {
  const alias = JSON.stringify({
    kind: "body",
    query: { filters: { name: "Bracket" }, unique: true },
  });
  const code = observeAliases([{ kind: "body", name: "Bracket" }], {
    Bracket: alias,
  });

  assert.match(code, /def _reference_query_query_for_plan_0/);
  assert.match(
    code,
    /query == \{"filters": \{"name": "Bracket"\}, "unique": True, "kind": "body"\}/
  );
  assert.match(code, /query\['kind'\] = required_kind/);
  assert.match(code, /_cad_alias_assert_current\(ctx\.root, "Bracket"/);
  assert.doesNotMatch(code, /_reference_query_filter_radius_reasons/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
});
