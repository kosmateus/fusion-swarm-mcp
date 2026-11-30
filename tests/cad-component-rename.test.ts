import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadMethod,
  createCadComponentRenameAliasPreparation,
} from "../src/cad/methods/component-rename";
import { createCadObservedAliasPlanner } from "../src/cad/observed-alias-planner";
import { cadObservedChildRequestId } from "../src/cad/observed-advance";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import { createPythonAdmission } from "../src/python";

const document = {
  creationId: "component-rename-document",
  name: "Component rename",
};

const runtime = createCadRuntime({
  sourceRoot: process.cwd(),
  methods: [cadMethod],
});

const directRename = runtime.prepare({
  operation: "component.rename",
  data: {
    component: { token: "source-token", kind: "component" },
    name: " Renamed ",
  },
  document,
  requestId: "component-rename-offline",
});

const pythonHarness = `
import json, sys, types
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = adsk.core
sys.modules["adsk.fusion"] = adsk.fusion

class Component:
    def __init__(self, name, token):
        self.name, self.entityToken = name, token
        self.objectType = "adsk::fusion::Component"
        self.attributes = Attributes()
    def __eq__(self, other):
        return self is other

class Attribute:
    def __init__(self, value):
        self.value = value

class Attributes:
    def __init__(self):
        self.values = {}
    def itemByName(self, group, name):
        return self.values.get((group, name))

class Collection:
    def __init__(self, values):
        self.values = list(values)
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]

root = Component("root", "root-token")
source = Component("Source", "source-token")
duplicate = Component(" Renamed ", "duplicate-token")

class Design:
    def __init__(self):
        self.rootComponent = root
        self.allComponents = Collection([root, source, duplicate])
        self.parentDocument = None
    def findEntityByToken(self, token):
        return [item for item in self.allComponents.values if item.entityToken == token]
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

design = Design()

class Products:
    def itemByProductType(self, product_type):
        assert product_type == "DesignProductType"
        return design

class Document:
    name = "Component rename"
    creationId = "component-rename-document"
    isValid = True
    def __init__(self):
        self.products = Products()
        design.parentDocument = self

adsk.fusion.Design = Design
globals()["__swarm_document__"] = Document()
`;

const runPython = (code: string, prelude = "") =>
  spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", `${pythonHarness}\n${prelude}\n${code}`],
    {
      encoding: "utf8",
    }
  );

const inspectPythonPayload = (code: string) => {
  const script = `
import ast, json, sys
tree = ast.parse(sys.stdin.read())
names = []
imports = []
classes = {}
def collect(node):
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
        names.append(node.name)
        if isinstance(node, ast.ClassDef):
            classes[node.name] = sorted(
                child.name for child in node.body
                if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef))
            )
    elif isinstance(node, ast.Import):
        imports.append(["import", [[item.name, item.asname] for item in node.names]])
    elif isinstance(node, ast.ImportFrom):
        imports.append(["from", node.module, [[item.name, item.asname] for item in node.names]])
for node in tree.body:
    if isinstance(node, ast.If) and isinstance(node.test, ast.Name) and node.test.id == "TYPE_CHECKING":
        for child in node.body:
            collect(child)
    else:
        collect(node)
print(json.dumps({
    "names": sorted(names),
    "imports": sorted(imports, key=lambda item: json.dumps(item)),
    "classes": classes,
}))
`;
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: code,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    readonly names: readonly string[];
    readonly imports: readonly unknown[];
    readonly classes: Readonly<Record<string, readonly string[]>>;
  };
};

const assertPayloadInventory = (
  code: string,
  expected: {
    readonly names: readonly string[];
    readonly imports: readonly unknown[];
    readonly classes: Readonly<Record<string, readonly string[]>>;
  }
) => {
  const inventory = inspectPythonPayload(code);
  assert.deepEqual(inventory.names, expected.names);
  assert.deepEqual(inventory.classes, expected.classes);
  const sortedImports = [...expected.imports].sort((left, right) =>
    JSON.stringify(left) < JSON.stringify(right)
      ? -1
      : JSON.stringify(left) > JSON.stringify(right)
        ? 1
        : 0
  );
  assert.deepEqual(inventory.imports, sortedImports);
};

const rootPayloadOracle = {
  names: [
    "_CadProducts",
    "_cad_document_design",
    "_component_rename_finish",
    "_component_rename_reference",
    "component_rename_root",
  ],
  classes: { _CadProducts: ["itemByProductType"] },
  imports: [
    ["from", "collections.abc", [["Callable", null]]],
    ["from", "typing", [["TYPE_CHECKING", null]]],
    ["from", "typing", [["Protocol", "_CAD_PROTOCOL"]]],
    ["from", "typing", [["cast", "_cad_document_cast"]]],
    ["from", "typing", [["cast", "_component_rename_cast"]]],
    ["import", [["adsk.core", null]]],
    ["import", [["adsk.fusion", null]]],
    ["import", [["adsk.fusion", "_cad_document_fusion"]]],
    ["import", [["json", null]]],
  ],
} as const;

const tokenPayloadOracle = {
  names: [
    "_CadProducts",
    "_cad_document_design",
    "_component_rename_by_token",
    "_component_rename_finish",
    "_component_rename_kind",
    "_component_rename_reference",
    "_component_rename_unique",
    "component_rename_token",
  ],
  classes: { _CadProducts: ["itemByProductType"] },
  imports: [
    ["from", "collections.abc", [["Callable", null]]],
    ["from", "typing", [["TYPE_CHECKING", null]]],
    ["from", "typing", [["Protocol", "_CAD_PROTOCOL"]]],
    ["from", "typing", [["cast", "_cad_document_cast"]]],
    ["from", "typing", [["cast", "_component_rename_cast"]]],
    ["import", [["adsk.core", null]]],
    ["import", [["adsk.fusion", null]]],
    ["import", [["adsk.fusion", "_cad_document_fusion"]]],
    ["import", [["json", null]]],
  ],
} as const;

const observedNamePayloadOracle = {
  names: [
    "_CadProducts",
    "_cad_alias_assert_absent",
    "_cad_document_design",
    "_component_rename_finish",
    "_component_rename_name_0",
    "_component_rename_reference",
    "_component_rename_unique",
  ],
  classes: { _CadProducts: ["itemByProductType"] },
  imports: tokenPayloadOracle.imports,
} as const;

const tokenAliasPayloadOracle = {
  names: [
    "_CadProducts",
    "_cad_alias_assert_current",
    "_cad_alias_snapshot",
    "_cad_document_design",
    "_component_rename_by_token",
    "_component_rename_finish",
    "_component_rename_kind",
    "_component_rename_name_0",
    "_component_rename_reference",
    "_component_rename_unique",
  ],
  classes: { _CadProducts: ["itemByProductType"] },
  imports: tokenPayloadOracle.imports,
} as const;

test("component.rename compiles only the pinned rename path and returns the renamed definition", async () => {
  const code = directRename.request.code;
  assertPayloadInventory(code, tokenPayloadOracle);
  assert.match(code, /def component_rename_token\(/);
  assert.match(code, /globals\(\)\["__swarm_document__"\]/);
  assert.match(code, /component\.name = name/);
  assert.match(code, /affectsAllInstances/);
  for (const unnecessary of [
    "def _entity_query(",
    "class CadContext",
    "class _CadQueryContext",
    "def _assembly_component(",
    "moveToComponent",
    "fmcad.aliases",
    "allComponents",
  ]) {
    assert.equal(code.includes(unnecessary), false, unnecessary);
  }

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));

  const execution = runPython(code);
  assert.equal(execution.status, 0, execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), {
    component: {
      token: "source-token",
      kind: "component",
      name: " Renamed ",
    },
    affectsAllInstances: true,
  });
});

test("component.rename filters token candidates through an explicit root scope", async () => {
  const root = {
    clientId: "component-rename-test",
    requestId: "component-rename-root-scoped-token",
    buildId: "component-rename-build",
    input: {
      operation: "component.rename",
      data: {
        component: {
          kind: "component",
          token: "source-token",
          component: "root",
        },
        name: "Renamed",
      },
      document,
    },
  } as const;
  const preparation = createCadComponentRenameAliasPreparation({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const planner = createCadObservedAliasPlanner(preparation);
  const execution = planner.next(root, []);
  assert.equal(execution.kind, "execute");
  const code = execution.prepared.request.code;
  assertPayloadInventory(code, {
    names: [
      "_CadProducts",
      "_cad_document_design",
      "_component_rename_by_scoped_token_root",
      "_component_rename_finish",
      "_component_rename_kind",
      "_component_rename_reference",
      "_component_rename_unique",
      "component_rename_scoped_token_root",
    ],
    classes: { _CadProducts: ["itemByProductType"] },
    imports: tokenPayloadOracle.imports,
  });
  assert.doesNotMatch(code, /_component_rename_by_token/);

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  const outOfScope = runPython(code);
  assert.notEqual(outOfScope.status, 0);
  assert.equal(outOfScope.stdout, "");
  assert.match(outOfScope.stderr, /Entity token: expected one match, found 0/);

  const rootToken = runPython(code.replace('"source-token"', '"root-token"'));
  assert.equal(rootToken.status, 0, rootToken.stderr);
  assert.deepEqual(JSON.parse(rootToken.stdout), {
    component: { kind: "component", name: "root" },
    affectsAllInstances: true,
  });
});

test("component.rename root-reference payload omits token and collection resolution", async () => {
  const prepared = runtime.prepare({
    operation: "component.rename",
    data: { component: "root", name: " Renamed Root " },
    document,
    requestId: "component-rename-root",
  });
  const code = prepared.request.code;
  assertPayloadInventory(code, rootPayloadOracle);
  assert.match(code, /def component_rename_root\(/);
  for (const unnecessary of [
    "def _component_rename_unique(",
    "def _component_rename_kind(",
    "findEntityByToken",
    "allComponents",
  ]) {
    assert.equal(code.includes(unnecessary), false, unnecessary);
  }

  const execution = runPython(code);
  assert.equal(execution.status, 0, execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), {
    component: { kind: "component", name: "root" },
    affectsAllInstances: true,
  });
});

test("component.rename observed root compilation emits the same root-only oracle", async () => {
  const root = {
    clientId: "component-rename-test",
    requestId: "component-rename-observed-root",
    buildId: "component-rename-build",
    input: {
      operation: "component.rename",
      data: { component: "root", name: "Renamed Root" },
      document,
    },
  } as const;
  const preparation = createCadComponentRenameAliasPreparation({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const planner = createCadObservedAliasPlanner(preparation);
  const execution = planner.next(root, []);
  assert.equal(execution.kind, "execute");
  const code = execution.prepared.request.code;
  assertPayloadInventory(code, rootPayloadOracle);
  assert.doesNotMatch(code, /_cad_alias_|allComponents|findEntityByToken/);

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  const result = runPython(code);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    component: { kind: "component", name: "root" },
    affectsAllInstances: true,
  });
});

test("component.rename refuses unresolved aliases, queries, and scopes before payload creation", () => {
  for (const component of [
    {
      kind: "component",
      query: { kind: "component", filters: { name: "Source" } },
    },
    {
      kind: "component",
      token: "source-token",
      occurrence: { name: "Source:1" },
    },
  ]) {
    assert.throws(
      () =>
        runtime.prepare({
          operation: "component.rename",
          data: { component, name: "Renamed" },
          document,
        }),
      /observed compilation/
    );
  }
});

test("component.rename rejects unplanned reference shapes before alias observation", () => {
  for (const component of [
    { kind: "component", token: "source-token", path: "Source:1" },
    { kind: "component", name: "Source", path: "Source:1" },
    {
      kind: "component",
      query: {
        kind: "component",
        filters: { radius: { min: "1 mm" } },
      },
    },
    {
      kind: "component",
      query: { kind: "component", filters: { name: "Source" } },
      occurrence: { name: "Source:1" },
    },
  ]) {
    const root = {
      clientId: "component-rename-test",
      requestId: "component-rename-unplanned-reference",
      buildId: "component-rename-build",
      input: {
        operation: "component.rename",
        data: { component, name: "Renamed" },
        document,
      },
    } as const;
    const preparation = createCadComponentRenameAliasPreparation({
      sourceRoot: process.cwd(),
      build: createCadObservedBuildFence(root.buildId),
    });
    const planner = createCadObservedAliasPlanner(preparation);
    assert.throws(() => planner.next(root, []), /exact source plan|unscoped/);
  }
});

test("component.rename resolves a direct display name only after guarding its alias snapshot", async () => {
  const root = {
    clientId: "component-rename-test",
    requestId: "component-rename-observed-name",
    buildId: "component-rename-build",
    input: {
      operation: "component.rename",
      data: { component: "Source", name: " Renamed " },
      document,
    },
  } as const;
  const preparation = createCadComponentRenameAliasPreparation({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const planner = createCadObservedAliasPlanner(preparation);
  const observation = planner.next(root, []);
  assert.equal(observation.kind, "observe");
  assert.match(observation.prepared.request.code, /_cad_alias_snapshot/);
  assert.doesNotMatch(
    observation.prepared.request.code,
    /findEntityByToken|allComponents/
  );

  const execution = planner.next(root, [
    {
      stdout: JSON.stringify({
        version: 1,
        document,
        aliases: { Source: null },
      }),
      stderr: "",
      returnValue: null,
    },
  ]);
  assert.equal(execution.kind, "execute");
  assert.equal(
    execution.prepared.request.requestId,
    cadObservedChildRequestId(root, 1)
  );
  const code = execution.prepared.request.code;
  assertPayloadInventory(code, observedNamePayloadOracle);
  assert.match(
    code,
    /_cad_alias_assert_absent\(design\.rootComponent, "Source"\)/
  );
  assert.match(code, /def _component_rename_name_0\(/);
  assert.match(code, /allComponents/);
  assert.doesNotMatch(code, /findEntityByToken|_entity_query|allOccurrences/);

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  const result = runPython(code);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    component: {
      token: "source-token",
      kind: "component",
      name: " Renamed ",
    },
    affectsAllInstances: true,
  });
});

test("component.rename expands an observed component alias to its exact token resolver", async () => {
  const root = {
    clientId: "component-rename-test",
    requestId: "component-rename-observed-alias",
    buildId: "component-rename-build",
    input: {
      operation: "component.rename",
      data: {
        component: { name: "Alias", kind: "component" },
        name: "Renamed",
      },
      document,
    },
  } as const;
  const preparation = createCadComponentRenameAliasPreparation({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const planner = createCadObservedAliasPlanner(preparation);
  assert.equal(planner.next(root, []).kind, "observe");
  const rawAlias = JSON.stringify({
    token: "source-token",
    kind: "component",
  });
  const execution = planner.next(root, [
    {
      stdout: JSON.stringify({
        version: 1,
        document,
        aliases: { Alias: rawAlias },
      }),
      stderr: "",
      returnValue: null,
    },
  ]);
  assert.equal(execution.kind, "execute");
  const code = execution.prepared.request.code;
  assertPayloadInventory(code, tokenAliasPayloadOracle);
  assert.match(
    code,
    /_cad_alias_assert_current\(design\.rootComponent, "Alias"/
  );
  assert.match(code, /def _component_rename_by_token\(/);
  assert.match(code, /findEntityByToken/);
  assert.doesNotMatch(code, /_entity_query|allOccurrences/);

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  const result = runPython(
    code,
    `root.attributes.values[("fmcad.aliases", "Alias")] = Attribute(${JSON.stringify(rawAlias)})`
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    component: {
      token: "source-token",
      kind: "component",
      name: "Renamed",
    },
    affectsAllInstances: true,
  });
  const stale = runPython(
    code,
    `root.attributes.values[("fmcad.aliases", "Alias")] = Attribute(${JSON.stringify(
      JSON.stringify({
        kind: "component",
        query: {
          kind: "component",
          filters: { name: " Renamed " },
          unique: true,
        },
      })
    )})`
  );
  assert.notEqual(stale.status, 0);
  assert.match(
    stale.stderr,
    /Entity alias changed after its reference snapshot/
  );

  const malformedPlanner = createCadObservedAliasPlanner(preparation);
  assert.equal(malformedPlanner.next(root, []).kind, "observe");
  const malformedAlias = JSON.stringify({
    kind: "component",
    query: {
      kind: "component",
      filters: { name: "Source" },
    },
    token: "ignored-token",
  });
  assert.throws(
    () =>
      malformedPlanner.next(root, [
        {
          stdout: JSON.stringify({
            version: 1,
            document,
            aliases: { Alias: malformedAlias },
          }),
          stderr: "",
          returnValue: null,
        },
      ]),
    /query aliases must contain only kind and query/
  );
});

test("component.rename honors a root-scoped token alias", async () => {
  const root = {
    clientId: "component-rename-test",
    requestId: "component-rename-scoped-token-alias",
    buildId: "component-rename-build",
    input: {
      operation: "component.rename",
      data: {
        component: { kind: "component", name: "Alias" },
        name: "Renamed Root",
      },
      document,
    },
  } as const;
  const preparation = createCadComponentRenameAliasPreparation({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const planner = createCadObservedAliasPlanner(preparation);
  const first = planner.next(root, []);
  assert.equal(first.kind, "observe");
  const rawAlias = JSON.stringify({
    kind: "component",
    token: "root-token",
    component: "root",
  });
  const execution = planner.next(root, [
    {
      stdout: JSON.stringify({
        version: 1,
        document,
        aliases: { Alias: rawAlias },
      }),
      stderr: "",
      returnValue: null,
    },
  ]);
  assert.equal(execution.kind, "execute");
  const code = execution.prepared.request.code;
  assertPayloadInventory(code, {
    names: [
      "_CadProducts",
      "_cad_alias_assert_current",
      "_cad_alias_snapshot",
      "_cad_document_design",
      "_component_rename_by_scoped_token_root",
      "_component_rename_finish",
      "_component_rename_kind",
      "_component_rename_name_0",
      "_component_rename_reference",
      "_component_rename_unique",
    ],
    classes: { _CadProducts: ["itemByProductType"] },
    imports: [
      ["from", "collections.abc", [["Callable", null]]],
      ["from", "typing", [["TYPE_CHECKING", null]]],
      ["from", "typing", [["Protocol", "_CAD_PROTOCOL"]]],
      ["from", "typing", [["cast", "_cad_document_cast"]]],
      ["from", "typing", [["cast", "_component_rename_cast"]]],
      ["import", [["adsk.core", null]]],
      ["import", [["adsk.fusion", null]]],
      ["import", [["adsk.fusion", "_cad_document_fusion"]]],
      ["import", [["json", null]]],
    ],
  });
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  const result = runPython(
    code,
    `root.attributes.values[("fmcad.aliases", "Alias")] = Attribute(${JSON.stringify(rawAlias)})`
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    component: { kind: "component", name: "root" },
    affectsAllInstances: true,
  });
});

test("component.rename resolves an observed component alias query with its exact selector", async () => {
  const root = {
    clientId: "component-rename-test",
    requestId: "component-rename-observed-query-alias",
    buildId: "component-rename-build",
    input: {
      operation: "component.rename",
      data: {
        component: { name: "Alias", kind: "component" },
        name: " Renamed ",
      },
      document,
    },
  } as const;
  const preparation = createCadComponentRenameAliasPreparation({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const planner = createCadObservedAliasPlanner(preparation);
  assert.equal(planner.next(root, []).kind, "observe");
  const rawAlias = JSON.stringify({
    kind: "component",
    query: {
      kind: "component",
      filters: { name: "Source" },
      expect: { min: 1, max: 2 },
    },
  });
  const execution = planner.next(root, [
    {
      stdout: JSON.stringify({
        version: 1,
        document,
        aliases: { Alias: rawAlias },
      }),
      stderr: "",
      returnValue: null,
    },
  ]);
  assert.equal(execution.kind, "execute");
  const code = execution.prepared.request.code;
  const inventory = inspectPythonPayload(code);
  assert.deepEqual(inventory.names, [
    "CadContext",
    "_CadProducts",
    "_ComponentRenameQueryContext",
    "_cad_alias_assert_current",
    "_cad_alias_snapshot",
    "_cad_document_design",
    "_component_global_candidates",
    "_component_rename_finish",
    "_component_rename_name_0",
    "_component_rename_query_0",
    "_component_rename_reference",
    "_component_rename_unique",
  ]);
  assert.deepEqual(inventory.classes, {
    CadContext: ["assert_identity", "design", "root"],
    _CadProducts: ["itemByProductType"],
    _ComponentRenameQueryContext: ["__init__", "assert_identity"],
  });
  const expectedImports: unknown[] = [
    ["from", "collections.abc", [["Callable", null]]],
    ["from", "typing", [["TYPE_CHECKING", null]]],
    ["from", "typing", [["Protocol", "_CAD_PROTOCOL"]]],
    ["from", "typing", [["cast", "_cad_document_cast"]]],
    ["from", "typing", [["cast", "_component_rename_cast"]]],
    ["import", [["adsk.core", null]]],
    ["import", [["adsk.fusion", null]]],
    ["import", [["adsk.fusion", "_cad_document_fusion"]]],
    ["import", [["json", null]]],
  ];
  expectedImports.sort((left, right) =>
    JSON.stringify(left) < JSON.stringify(right)
      ? -1
      : JSON.stringify(left) > JSON.stringify(right)
        ? 1
        : 0
  );
  assert.deepEqual(inventory.imports, expectedImports);
  assert.match(
    code,
    /_cad_alias_assert_current\(design\.rootComponent, "Alias"/
  );
  assert.match(code, /def _component_rename_query_0\(ctx:/);
  assert.match(code, /_component_rename_query_0\(ctx\)/);
  assert.doesNotMatch(
    code,
    /_entity_query|allOccurrences|_component_instance_candidates/
  );

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  const result = runPython(
    code,
    `root.attributes.values[("fmcad.aliases", "Alias")] = Attribute(${JSON.stringify(rawAlias)})`
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    component: {
      token: "source-token",
      kind: "component",
      name: " Renamed ",
    },
    affectsAllInstances: true,
  });
  const stale = runPython(
    code,
    `root.attributes.values[("fmcad.aliases", "Alias")] = Attribute(${JSON.stringify(
      JSON.stringify({ kind: "component", token: "duplicate-token" })
    )})`
  );
  assert.notEqual(stale.status, 0);
  assert.match(
    stale.stderr,
    /Entity alias changed after its reference snapshot/
  );
});

test("component.rename compiles a component-name query through the query selector plan", async () => {
  const root = {
    clientId: "component-rename-test",
    requestId: "component-rename-query",
    buildId: "component-rename-build",
    input: {
      operation: "component.rename",
      data: {
        component: {
          kind: "component",
          query: {
            kind: "component",
            filters: { name: "Source" },
            expect: { min: 1, max: 2 },
          },
        },
        name: " Renamed ",
      },
      document,
    },
  } as const;
  const preparation = createCadComponentRenameAliasPreparation({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const planner = createCadObservedAliasPlanner(preparation);
  const execution = planner.next(root, []);
  assert.equal(execution.kind, "execute");
  const code = execution.prepared.request.code;
  const inventory = inspectPythonPayload(code);
  assert.deepEqual(inventory.names, [
    "CadContext",
    "_CadProducts",
    "_ComponentRenameQueryContext",
    "_cad_document_design",
    "_component_global_candidates",
    "_component_rename_finish",
    "_component_rename_query_0",
    "_component_rename_reference",
    "_component_rename_unique",
  ]);
  assert.deepEqual(inventory.classes, {
    CadContext: ["assert_identity", "design", "root"],
    _CadProducts: ["itemByProductType"],
    _ComponentRenameQueryContext: ["__init__", "assert_identity"],
  });
  const expectedImports: unknown[] = [
    ["from", "collections.abc", [["Callable", null]]],
    ["from", "typing", [["TYPE_CHECKING", null]]],
    ["from", "typing", [["Protocol", "_CAD_PROTOCOL"]]],
    ["from", "typing", [["cast", "_cad_document_cast"]]],
    ["from", "typing", [["cast", "_component_rename_cast"]]],
    ["import", [["adsk.core", null]]],
    ["import", [["adsk.fusion", null]]],
    ["import", [["adsk.fusion", "_cad_document_fusion"]]],
    ["import", [["json", null]]],
  ];
  expectedImports.sort((left, right) =>
    JSON.stringify(left) < JSON.stringify(right)
      ? -1
      : JSON.stringify(left) > JSON.stringify(right)
        ? 1
        : 0
  );
  assert.deepEqual(inventory.imports, expectedImports);
  assert.match(code, /def _component_global_candidates\(/);
  assert.match(code, /def _component_rename_query_0\(ctx:/);
  assert.match(code, /component\.name == "Source"/);
  assert.match(
    code,
    /passed = .*\n\s{4}ctx\.assert_identity\(\)\n\s{4}if not passed:/
  );
  assert.match(code, /Reference query expectation failed: /);
  for (const unnecessary of [
    "def _entity_query(",
    "def _entity_describe(",
    "def _entity_stats(",
    "def _component_instance_candidates(",
    "def _component_adjacency_filter(",
    "def _component_bounds(",
  ]) {
    assert.equal(code.includes(unnecessary), false, unnecessary);
  }

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  const result = runPython(code);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    component: {
      token: "source-token",
      kind: "component",
      name: " Renamed ",
    },
    affectsAllInstances: true,
  });
  const ambiguous = runPython(
    code,
    'design.allComponents.values.append(Component("Source", "other-source-token"))'
  );
  assert.notEqual(ambiguous.status, 0);
  assert.equal(ambiguous.stdout, "");
  assert.match(
    ambiguous.stderr,
    /Reference query: expected one match, found 2/
  );
  const unexpectedCount = runPython(code, "design.allComponents.values = []");
  assert.notEqual(unexpectedCount.status, 0);
  assert.match(
    unexpectedCount.stderr,
    /Reference query expectation failed: .*"count": 0/
  );
});

test("component.rename keeps an observed alias safe in the root component scope", async () => {
  const root = {
    clientId: "component-rename-test",
    requestId: "component-rename-scoped-alias",
    buildId: "component-rename-build",
    input: {
      operation: "component.rename",
      data: {
        component: {
          kind: "component",
          name: "Alias",
          component: "root",
        },
        name: "Renamed",
      },
      document,
    },
  } as const;
  const preparation = createCadComponentRenameAliasPreparation({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const planner = createCadObservedAliasPlanner(preparation);
  const first = planner.next(root, []);
  assert.equal(first.kind, "observe");
  assert.match(first.prepared.request.code, /"Alias": _cad_alias_snapshot/);

  const rawAlias = JSON.stringify({
    token: "source-token",
    kind: "component",
  });
  const execution = planner.next(root, [
    {
      stdout: JSON.stringify({
        version: 1,
        document,
        aliases: { Alias: rawAlias },
      }),
      stderr: "",
      returnValue: null,
    },
  ]);
  assert.equal(execution.kind, "execute");
  const code = execution.prepared.request.code;
  assert.match(
    code,
    /_cad_alias_assert_current\(design\.rootComponent, "Alias"/
  );
  assert.doesNotMatch(code, /_entity_query|allOccurrences/);

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  const result = runPython(
    code,
    `root.attributes.values[("fmcad.aliases", "Alias")] = Attribute(${JSON.stringify(rawAlias)})`
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    component: {
      token: "source-token",
      kind: "component",
      name: "Renamed",
    },
    affectsAllInstances: true,
  });
  const stale = runPython(
    code,
    `root.attributes.values[("fmcad.aliases", "Alias")] = Attribute(${JSON.stringify(
      JSON.stringify({
        kind: "component",
        token: "duplicate-token",
      })
    )})`
  );
  assert.notEqual(stale.status, 0);
  assert.match(
    stale.stderr,
    /Entity alias changed after its reference snapshot/
  );
});

test("component.rename selects only the root candidate for an explicit root-scoped query", async () => {
  const root = {
    clientId: "component-rename-test",
    requestId: "component-rename-root-scoped-query",
    buildId: "component-rename-build",
    input: {
      operation: "component.rename",
      data: {
        component: {
          kind: "component",
          query: {
            kind: "component",
            scope: { component: "root" },
            filters: { name: "root" },
            unique: true,
          },
        },
        name: "Renamed Root",
      },
      document,
    },
  } as const;
  const preparation = createCadComponentRenameAliasPreparation({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const planner = createCadObservedAliasPlanner(preparation);
  const execution = planner.next(root, []);
  assert.equal(execution.kind, "execute");
  const code = execution.prepared.request.code;
  assertPayloadInventory(code, {
    names: [
      "CadContext",
      "_CadProducts",
      "_ComponentRenameQueryContext",
      "_cad_document_design",
      "_component_rename_finish",
      "_component_rename_query_0",
      "_component_rename_reference",
      "_component_rename_unique",
      "_component_scoped_candidate",
    ],
    classes: {
      CadContext: ["assert_identity", "design", "root"],
      _CadProducts: ["itemByProductType"],
      _ComponentRenameQueryContext: ["__init__", "assert_identity"],
    },
    imports: [
      ["from", "collections.abc", [["Callable", null]]],
      ["from", "typing", [["TYPE_CHECKING", null]]],
      ["from", "typing", [["Protocol", "_CAD_PROTOCOL"]]],
      ["from", "typing", [["cast", "_cad_document_cast"]]],
      ["from", "typing", [["cast", "_component_rename_cast"]]],
      ["import", [["adsk.core", null]]],
      ["import", [["adsk.fusion", null]]],
      ["import", [["adsk.fusion", "_cad_document_fusion"]]],
      ["import", [["json", null]]],
    ],
  });
  assert.match(code, /def _component_scoped_candidate\(/);
  assert.doesNotMatch(code, /def _component_global_candidates\(/);

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  const result = runPython(code);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    component: { kind: "component", name: "root" },
    affectsAllInstances: true,
  });
});

test("component.rename preserves empty and root query scope selectors", async (t) => {
  for (const [label, query, candidate] of [
    [
      "empty scope",
      {
        kind: "component",
        scope: {},
        filters: { name: "root" },
        unique: true,
      },
      "_component_global_candidates",
    ],
    [
      "top-level root component",
      {
        kind: "component",
        component: "root",
        filters: { name: "root" },
        unique: true,
      },
      "_component_scoped_candidate",
    ],
  ] as const) {
    await t.test(label, async () => {
      const root = {
        clientId: "component-rename-test",
        requestId: `component-rename-${label.replaceAll(" ", "-")}`,
        buildId: "component-rename-build",
        input: {
          operation: "component.rename",
          data: {
            component: { kind: "component", query },
            name: "Renamed Root",
          },
          document,
        },
      } as const;
      const preparation = createCadComponentRenameAliasPreparation({
        sourceRoot: process.cwd(),
        build: createCadObservedBuildFence(root.buildId),
      });
      const planner = createCadObservedAliasPlanner(preparation);
      const execution = planner.next(root, []);
      assert.equal(execution.kind, "execute");
      const code = execution.prepared.request.code;
      const unnecessaryCandidate =
        candidate === "_component_global_candidates"
          ? "_component_scoped_candidate"
          : "_component_global_candidates";
      assert.equal(code.includes(`def ${candidate}(`), true);
      assert.equal(code.includes(`def ${unnecessaryCandidate}(`), false);
      const admission = createPythonAdmission({
        typingRoot: path.resolve("runtime/python/typing"),
      });
      await admission.check(admission.prepare(code));
      const result = runPython(code);
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), {
        component: { kind: "component", name: "root" },
        affectsAllInstances: true,
      });
    });
  }
});

test("component.rename compiles an observed root-scoped query alias with its exact candidate", async () => {
  const root = {
    clientId: "component-rename-test",
    requestId: "component-rename-root-scoped-query-alias",
    buildId: "component-rename-build",
    input: {
      operation: "component.rename",
      data: {
        component: { kind: "component", name: "Alias" },
        name: "Renamed Root",
      },
      document,
    },
  } as const;
  const preparation = createCadComponentRenameAliasPreparation({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const planner = createCadObservedAliasPlanner(preparation);
  const first = planner.next(root, []);
  assert.equal(first.kind, "observe");

  const rawAlias = JSON.stringify({
    kind: "component",
    query: {
      kind: "component",
      scope: { component: "root" },
      filters: { name: "root" },
      unique: true,
    },
  });
  const execution = planner.next(root, [
    {
      stdout: JSON.stringify({
        version: 1,
        document,
        aliases: { Alias: rawAlias },
      }),
      stderr: "",
      returnValue: null,
    },
  ]);
  assert.equal(execution.kind, "execute");
  const code = execution.prepared.request.code;
  const inventory = inspectPythonPayload(code);
  assert.deepEqual(inventory.names, [
    "CadContext",
    "_CadProducts",
    "_ComponentRenameQueryContext",
    "_cad_alias_assert_current",
    "_cad_alias_snapshot",
    "_cad_document_design",
    "_component_rename_finish",
    "_component_rename_name_0",
    "_component_rename_query_0",
    "_component_rename_reference",
    "_component_rename_unique",
    "_component_scoped_candidate",
  ]);
  assert.deepEqual(inventory.classes, {
    CadContext: ["assert_identity", "design", "root"],
    _CadProducts: ["itemByProductType"],
    _ComponentRenameQueryContext: ["__init__", "assert_identity"],
  });
  assert.match(
    code,
    /_cad_alias_assert_current\(design\.rootComponent, "Alias"/
  );
  assert.doesNotMatch(code, /_component_global_candidates|allOccurrences/);

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  const result = runPython(
    code,
    `root.attributes.values[("fmcad.aliases", "Alias")] = Attribute(${JSON.stringify(rawAlias)})`
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    component: { kind: "component", name: "root" },
    affectsAllInstances: true,
  });
  const stale = runPython(
    code,
    `root.attributes.values[("fmcad.aliases", "Alias")] = Attribute(${JSON.stringify(
      JSON.stringify({
        kind: "component",
        token: "source-token",
      })
    )})`
  );
  assert.notEqual(stale.status, 0);
  assert.match(
    stale.stderr,
    /Entity alias changed after its reference snapshot/
  );
});
