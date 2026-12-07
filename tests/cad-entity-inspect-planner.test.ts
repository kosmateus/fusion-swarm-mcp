import assert from "node:assert/strict";
import * as fs from "node:fs";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import test from "node:test";
import {
  decodeExecuteRequest,
  hostOperationRequestId,
  type DocumentPin,
  type ExecuteRequest,
  type JobView,
  type JsonValue,
  type OperationRequest,
} from "../src/contracts";
import {
  loadPackagedCadMethodModules,
  createCadObservedBuildFence,
} from "../src/cad";
import { createEntityInspectObservedPlanner } from "../src/cad/entity-inspect";
import type {
  CadObservedRoot,
  CadObservedStep,
} from "../src/cad/observed-advance";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import { createObservedCadAdmission } from "../src/runtime/observed-cad-admission";
import { createBrokerIpcClient } from "../src/ipc/client";
import { listenBrokerIpc } from "../src/ipc/server";

const python =
  process.env["REFERENCE_TEST_PYTHON"] ??
  process.env["FMCAD_REFERENCE_PYTHON"] ??
  process.env["FMCAD_PYTHON"] ??
  "python3";

const document = {
  name: "Offline entity.inspect fixture",
  creationId: "entity-inspect-planner-fixture",
};

const rootFor = (
  data: JsonValue,
  target: DocumentPin = document
): CadObservedRoot => ({
  clientId: "entity-inspect-test",
  requestId: "entity-inspect-root-request",
  buildId: "entity-inspect-build",
  input: {
    operation: "entity.inspect",
    document: target,
    data,
  },
});

const plannerFor = () =>
  createEntityInspectObservedPlanner({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence("entity-inspect-build"),
  });

const aliasResult = (aliases: Record<string, string | null>): JsonValue => ({
  stdout: JSON.stringify({
    version: 1,
    document,
    aliases,
  }),
  stderr: "",
  returnValue: null,
});

const componentShapeResult = (
  overrides: Record<string, unknown> = {},
  identity = document
): JsonValue => ({
  stdout: JSON.stringify({
    version: 1,
    document: identity,
    shape: {
      objectType: "adsk::fusion::Component",
      isValid: true,
      boundingBoxObjectType: "adsk::core::BoundingBox3D",
      absentOptionalMembers: [
        "isVisible",
        "isSolid",
        "isSuppressed",
        "errorOrWarningMessage",
        "healthState",
        "geometry",
        "area",
        "volume",
        "length",
      ],
      ...overrides,
    },
  }),
  stderr: "",
  returnValue: null,
});

const edgeShapeResult = (
  geometryObjectType: string,
  token = "edge-token",
  identity = document
): JsonValue => ({
  stdout: JSON.stringify({
    version: 1,
    document: identity,
    shape: {
      token,
      edgeObjectType: "adsk::fusion::BRepEdge",
      geometryObjectType,
    },
  }),
  stderr: "",
  returnValue: null,
});

const functionNames = (code: string): readonly string[] => {
  const result = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "print(json.dumps([node.name for node in tree.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))]))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code, timeout: 10_000 }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const classMethods = (code: string, name: string): readonly string[] => {
  const result = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "cls = next(node for node in ast.walk(tree) if isinstance(node, ast.ClassDef) and node.name == sys.argv[1])",
        "print(json.dumps([node.name for node in cls.body if isinstance(node, ast.FunctionDef)]))",
      ].join("\n"),
      name,
    ],
    { encoding: "utf8", input: code, timeout: 10_000 }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const importStatements = (code: string): readonly string[] => {
  const result = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "imports = []",
        "for node in tree.body:",
        "    if isinstance(node, ast.Import):",
        "        imports.append('import ' + ', '.join(alias.name + (' as ' + alias.asname if alias.asname else '') for alias in node.names))",
        "    elif isinstance(node, ast.ImportFrom):",
        "        imports.append('from ' + str(node.module) + ' import ' + ', '.join(alias.name + (' as ' + alias.asname if alias.asname else '') for alias in node.names))",
        "print(json.dumps(imports))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code, timeout: 10_000 }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const classNames = (code: string): readonly string[] => {
  const result = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "print(json.dumps([node.name for node in ast.walk(tree) if isinstance(node, ast.ClassDef)]))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code, timeout: 10_000 }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const inspectFunction = (code: string, name: string) => {
  const result = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "fn = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == sys.argv[1])",
        "print(json.dumps({'branches': [ast.unparse(node.test) for node in ast.walk(fn) if isinstance(node, ast.If)], 'calls': [ast.unparse(node.func) for node in ast.walk(fn) if isinstance(node, ast.Call)]}))",
      ].join("\n"),
      name,
    ],
    { encoding: "utf8", input: code, timeout: 10_000 }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    readonly branches: readonly string[];
    readonly calls: readonly string[];
  };
};

const inspectClassMethod = (code: string, className: string, name: string) => {
  const result = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "cls = next(node for node in ast.walk(tree) if isinstance(node, ast.ClassDef) and node.name == sys.argv[1])",
        "fn = next(node for node in cls.body if isinstance(node, ast.FunctionDef) and node.name == sys.argv[2])",
        "print(json.dumps({'arguments': [arg.arg for arg in fn.args.args], 'branches': [ast.unparse(node.test) for node in ast.walk(fn) if isinstance(node, ast.If)], 'calls': [ast.unparse(node.func) for node in ast.walk(fn) if isinstance(node, ast.Call)]}))",
      ].join("\n"),
      className,
      name,
    ],
    { encoding: "utf8", input: code, timeout: 10_000 }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    readonly arguments: readonly string[];
    readonly branches: readonly string[];
    readonly calls: readonly string[];
  };
};

const qualifyPayload = async (
  planner: ReturnType<typeof plannerFor>,
  step: CadObservedStep
) => {
  const code = step.prepared.request.code;
  const prelude = step.prepared.typeCheckPrelude;
  assert.ok(prelude);
  const native = preparePinnedPython(
    code,
    step.prepared.request.document,
    step.prepared.request.resultMode,
    step.prepared.request.activateDocument,
    step.prepared.request.documentBinding,
    [],
    prelude
  );
  assert.equal(step.prepared.request.resultMode, "none");
  assert.equal(step.prepared.request.activateDocument, false);
  assert.equal(step.prepared.request.documentBinding, "__swarm_document__");
  assert.deepEqual(step.prepared.request.document, document);
  assert.equal(native.sourceHash, step.prepared.sourceHash);
  assert.equal(
    native.sourceHash,
    createHash("sha256").update(code, "utf8").digest("hex")
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  assert.match(native.code, /exec\(compile\(/);
  assert.doesNotMatch(native.code, /TYPE_CHECKING|__swarm_document__:\s*adsk/);
  assert.match(native.admissionCode, /if TYPE_CHECKING:/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
  return { code, native };
};

const executePayload = (code: string, prelude: string) => {
  const result = spawnSync(
    python,
    ["-I", "-S", "-B", "-c", `${prelude}\n${code}`],
    { encoding: "utf8", timeout: 10_000 }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout) as unknown;
};

const assertPayloadFailure = (
  code: string,
  prelude: string,
  expectedError: RegExp
): void => {
  const result = spawnSync(
    python,
    ["-I", "-S", "-B", "-c", `${prelude}\n${code}`],
    { encoding: "utf8", timeout: 10_000 }
  );
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, expectedError);
};

const countOccurrences = (text: string, fragment: string): number =>
  text.split(fragment).length - 1;

const mismatchedEntityPrelude = (
  kind: "component" | "occurrence" | "parameter",
  referenceName: string
): string => {
  const identityName =
    kind === "occurrence"
      ? referenceName.slice(referenceName.lastIndexOf("/") + 1)
      : referenceName;
  const objectKind = `${kind[0]!.toUpperCase()}${kind.slice(1)}`;
  const occurrencePath =
    kind === "occurrence"
      ? `    fullPathName = ${JSON.stringify(referenceName)}\n`
      : "";
  const rootOccurrences =
    kind === "occurrence" ? ", allOccurrences=Collection([entity])" : "";
  const designEntities =
    kind === "component"
      ? ", allComponents=Collection([entity])"
      : kind === "parameter"
        ? ", allParameters=Collection([entity])"
        : "";
  return `
import sys, types
adsk = types.ModuleType("adsk")
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
class Design:
    @staticmethod
    def cast(value):
        return value
fusion.Design = Design
adsk.core = core
adsk.fusion = fusion
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
sys.modules["adsk.fusion"] = fusion
class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]
class Attributes:
    def itemByName(self, _group, _name):
        return None
class WrongEntity:
    objectType = "adsk::fusion::Wrong${objectKind}"
    entityToken = "entity-token"
    name = ${JSON.stringify(identityName)}
${occurrencePath}    def __getattr__(self, field):
        raise AssertionError("read shape field before objectType rejection: " + field)
entity = WrongEntity()
root = types.SimpleNamespace(attributes=Attributes()${rootOccurrences})
class ProductCollection:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, _product_type):
        return self.design
class Document:
    name = "Offline entity.inspect fixture"
    creationId = "entity-inspect-planner-fixture"
    isValid = True
design = types.SimpleNamespace(
    rootComponent=root,
    parentDocument=None${designEntities},
)
doc = Document()
doc.products = ProductCollection(design)
design.parentDocument = doc
__swarm_document__ = doc
class Application:
    @staticmethod
    def get():
        return types.SimpleNamespace(documents=Collection([doc]))
core.Application = Application
`;
};

const assertPayloadText = (
  code: string,
  required: readonly RegExp[],
  forbidden: readonly RegExp[]
): void => {
  for (const expression of required) assert.match(code, expression);
  for (const expression of forbidden) assert.doesNotMatch(code, expression);
};

test("historical entity.inspect handler remains behaviorally unchanged", () => {
  const result = spawnSync(
    python,
    ["-I", "-S", "-B", "tests/fixtures/entity-inspect-test.py"],
    { encoding: "utf8", timeout: 10_000 }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Ran 4 tests/);
});

test("method-owned profile handlers preserve root and canonical snapshot guards", () => {
  const result = spawnSync(
    python,
    ["-I", "-S", "-B", "tests/fixtures/entity-inspect-profiles-test.py"],
    { encoding: "utf8", timeout: 10_000 }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Ran 3 tests/);
});

test("root component stages accepted shape observation before guarded execution", async () => {
  const planner = plannerFor();
  const root = rootFor({ ref: { kind: "component", name: "root" } });
  const observed = planner.next(root, []);
  assert.equal(observed.kind, "observe");
  const observationPayload = await qualifyPayload(planner, observed);
  const observationCode = observationPayload.code;
  const shapeRequired = [
    /def _entity_inspect_component_shape\(/,
    /class _CadDocumentContext/,
  ];
  const shapeForbidden = [
    /def _entity_inspect_component\(/,
    /def _entity_inspect_body\(/,
    /_cad_basic_reference_resolver|CadContext|CadEntity|Occurrence|_CadItem|TypeVar/,
    /_cad_entity_component_box_snapshot/,
    /_cad_entity_native_body_snapshot/,
    /CadQueryContext/,
    /_cad_entity_query_context/,
  ];
  assertPayloadText(observationCode, shapeRequired, shapeForbidden);
  assertPayloadText(
    observationPayload.native.code,
    shapeRequired,
    shapeForbidden
  );
  assert.deepEqual([...importStatements(observationCode)].sort(), [
    "from typing import cast as _cad_document_cast",
    "import adsk.fusion as _cad_document_fusion",
    "import json",
  ]);
  assert.deepEqual(
    [...importStatements(observationPayload.native.code)].sort(),
    ["import adsk.core", "import json as _swarm_json", "import os as _swarm_os"]
  );
  assert.doesNotMatch(
    observationCode,
    /adsk\.fusion\.Occurrence|adsk\.fusion\.BRepBody|_CadItem|TypeVar|CadEntity|CadContext/
  );
  assert.deepEqual(
    functionNames(observationCode).filter((name) =>
      name.startsWith("_entity_inspect_")
    ),
    ["_entity_inspect_component_shape", "_entity_inspect_entrypoint"]
  );
  const shapeHandler = inspectFunction(
    observationCode,
    "_entity_inspect_component_shape"
  );
  assert.deepEqual(shapeHandler.branches, [
    "reference != {'kind': 'component', 'name': 'root'}",
    "object_type != 'adsk::fusion::Component'",
    "not hasattr(component, 'isValid')",
    "type(valid) is not bool",
    "any((hasattr(component, key) for key in optional_members))",
    "not hasattr(component, 'boundingBox')",
    "bounds_type != 'adsk::core::BoundingBox3D'",
    "any((hasattr(component, key) for key in geometry_members))",
  ]);
  assert.deepEqual(classNames(observationCode), ["_CadDocumentContext"]);
  assert.deepEqual(classMethods(observationCode, "_CadDocumentContext"), [
    "__init__",
    "assert_identity",
  ]);
  assert.deepEqual(
    inspectClassMethod(observationCode, "_CadDocumentContext", "__init__")
      .arguments,
    ["self", "doc", "design"]
  );

  const execution = planner.next(root, [componentShapeResult()]);
  assert.equal(execution.kind, "execute");
  const executionPayload = await qualifyPayload(planner, execution);
  const executionCode = executionPayload.code;
  const componentRequired = [
    /def _entity_inspect_component\(/,
    /def _cad_entity_component_box_snapshot\(/,
    /Root component validity changed after shape observation/,
  ];
  const componentForbidden = [
    /_entity_inspect_component_shape/,
    /_entity_inspect_body\(/,
    /_cad_entity_native_body_snapshot/,
    /_cad_basic_reference_resolver|CadContext|CadEntity|Occurrence|BRepBody|_CadItem|TypeVar/,
    /CadQueryContext/,
    /_cad_entity_query_context/,
  ];
  assertPayloadText(executionCode, componentRequired, componentForbidden);
  assertPayloadText(
    executionPayload.native.code,
    componentRequired,
    componentForbidden
  );
  assert.deepEqual([...importStatements(executionCode)].sort(), [
    "from typing import cast as _cad_document_cast",
    "import adsk.fusion as _cad_document_fusion",
    "import json",
  ]);
  assert.deepEqual([...importStatements(executionPayload.native.code)].sort(), [
    "import adsk.core",
    "import json as _swarm_json",
    "import os as _swarm_os",
  ]);
  assert.doesNotMatch(
    executionCode,
    /adsk\.fusion\.Occurrence|adsk\.fusion\.BRepBody|_CadItem|TypeVar|CadEntity|CadContext/
  );
  assert.deepEqual(classNames(executionCode), ["_CadDocumentContext"]);
  assert.deepEqual(classMethods(executionCode, "_CadDocumentContext"), [
    "__init__",
    "assert_identity",
  ]);
  assert.deepEqual(
    inspectFunction(executionCode, "_entity_inspect_component").branches,
    ["reference != {'kind': 'component', 'name': 'root'}"]
  );
  assert.deepEqual(
    inspectFunction(executionCode, "_cad_entity_component_box_snapshot")
      .branches,
    [
      "object_type != 'adsk::fusion::Component'",
      "not hasattr(component, 'isValid')",
      "type(valid) is not bool",
      "any((hasattr(component, key) for key in ('isVisible', 'isSolid', 'isSuppressed', 'errorOrWarningMessage', 'healthState')))",
      "not hasattr(component, 'boundingBox')",
      "bounds.objectType != 'adsk::core::BoundingBox3D'",
      "any((hasattr(component, key) for key in ('geometry', 'area', 'volume', 'length')))",
    ]
  );
  assert.deepEqual(
    inspectClassMethod(executionCode, "_CadDocumentContext", "__init__")
      .arguments,
    ["self", "doc", "design"]
  );
});

test("named components use only the physical component enumeration and snapshot", async () => {
  const planner = plannerFor();
  const name = "Bracket";
  const root = rootFor({ ref: { kind: "component", name } });
  const aliasStep = planner.next(root, []);
  assert.equal(aliasStep.kind, "observe");
  assert.match(aliasStep.prepared.request.code, /_cad_alias_snapshot/);
  assert.doesNotMatch(
    aliasStep.prepared.request.code,
    /_cad_entities_component|_cad_entity_component_box_snapshot/
  );
  await qualifyPayload(planner, aliasStep);

  const execution = planner.next(root, [aliasResult({ [name]: null })]);
  assert.equal(execution.kind, "execute");
  const { code, native } = await qualifyPayload(planner, execution);
  assert.match(code, /_cad_entities_component/);
  assert.match(code, /_cad_entity_component_box_snapshot/);
  assert.match(code, /candidate\.name == "Bracket"/);
  assert.match(code, /component\.name != "Bracket"/);
  for (const payload of [code, native.code]) {
    assert.equal(
      countOccurrences(payload, "if object_type != 'adsk::fusion::Component':"),
      1
    );
    assert.doesNotMatch(
      payload,
      /component\.objectType != 'adsk::fusion::Component'/
    );
    assert.match(
      payload,
      /if not hasattr\(component, 'isValid'\):[\s\S]*?if any\(hasattr\(component, key\) for key in \([\s\S]*?'isVisible', 'isSolid', 'isSuppressed', 'errorOrWarningMessage', 'healthState'/
    );
    assert.match(payload, /if not hasattr\(component, 'boundingBox'\):/);
    assert.match(
      payload,
      /if any\(hasattr\(component, key\) for key in \('geometry', 'area', 'volume', 'length'\)\):/
    );
  }
  assert.doesNotMatch(
    code,
    /_entity_inspect_component_shape|_cad_entity_native_body_snapshot|_cad_entity_native_edge_snapshot|_cad_entity_native_occurrence_snapshot|_cad_parameter_info|_cad_geometry|_CadQueryContext|_cad_entities_occurrence|_cad_entities_edge/
  );
  assert.match(native.code, /_cad_entity_component_box_snapshot/);
  for (const payload of [code, native.code])
    assertPayloadFailure(
      payload,
      mismatchedEntityPrelude("component", name),
      /ValueError: Component description shape changed/
    );
  assert.deepEqual(
    executePayload(
      code,
      `
import sys, types
adsk = types.ModuleType("adsk")
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
class Design:
    @staticmethod
    def cast(value):
        return value
fusion.Design = Design
adsk.core = core
adsk.fusion = fusion
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
sys.modules["adsk.fusion"] = fusion
class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]
class Attributes:
    def itemByName(self, _group, _name):
        return None
class Bounds:
    objectType = "adsk::core::BoundingBox3D"
    minPoint = types.SimpleNamespace(x=0.0, y=1.0, z=2.0)
    maxPoint = types.SimpleNamespace(x=3.0, y=4.0, z=5.0)
component = types.SimpleNamespace(
    objectType="adsk::fusion::Component",
    entityToken="component-token",
    name="Bracket",
    isValid=True,
    boundingBox=Bounds(),
)
root = types.SimpleNamespace(attributes=Attributes())
class ProductCollection:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, _product_type):
        return self.design
class Document:
    name = "Offline entity.inspect fixture"
    creationId = "entity-inspect-planner-fixture"
    isValid = True
design = types.SimpleNamespace(
    rootComponent=root,
    allComponents=Collection([component]),
    parentDocument=None,
)
doc = Document()
doc.products = ProductCollection(design)
design.parentDocument = doc
__swarm_document__ = doc
`
    ),
    {
      token: "component-token",
      kind: "component",
      name: "Bracket",
      objectType: "adsk::fusion::Component",
      isValid: true,
      boundingBox: {
        min: [0, 1, 2],
        max: [3, 4, 5],
        units: "cm",
      },
    }
  );
  assert.throws(
    () =>
      planner.next(root, [
        aliasResult({ [name]: JSON.stringify({ name: "Other" }) }),
      ]),
    /observed absent alias/
  );
  assert.throws(
    () =>
      planner.next(root, [
        aliasResult({
          [name]: JSON.stringify({ query: { kind: "component" } }),
        }),
      ]),
    /unqualified query reference/
  );
});

test("body profile observes nested raw aliases then selects only native snapshot sources", async () => {
  const planner = plannerFor();
  const root = rootFor({
    ref: { kind: "body", name: "Block" },
  });
  const firstObservation = planner.next(root, []);
  assert.equal(firstObservation.kind, "observe");
  const first = await qualifyPayload(planner, firstObservation);
  const aliasOneRequired = [/_cad_alias_snapshot\(root, "Block"\)/];
  const aliasOneForbidden = [
    /_cad_basic_reference_resolver/,
    /CadContext/,
    /Occurrence|CadEntity|_CadItem|TypeVar/,
    /_cad_entity_native_body_snapshot/,
  ];
  assertPayloadText(first.code, aliasOneRequired, aliasOneForbidden);
  assert.deepEqual([...importStatements(first.code)].sort(), [
    "from typing import cast as _cad_document_cast",
    "import adsk.fusion as _cad_document_fusion",
    "import json",
  ]);
  assert.deepEqual([...importStatements(first.native.code)].sort(), [
    "import adsk.core",
    "import json as _swarm_json",
    "import os as _swarm_os",
  ]);
  assertPayloadText(
    first.native.code,
    [/_cad_alias_snapshot/, /Block/],
    aliasOneForbidden
  );

  const rawTarget = JSON.stringify({ kind: "body", name: "Physical body" });
  const secondObservation = planner.next(root, [
    aliasResult({ Block: rawTarget }),
  ]);
  assert.equal(secondObservation.kind, "observe");
  const second = await qualifyPayload(planner, secondObservation);
  const aliasTwoRequired = [
    /_cad_alias_assert_current\(root, "Block"/,
    /_cad_alias_snapshot\(root, "Physical body"\)/,
  ];
  const aliasTwoForbidden = [
    /_cad_basic_reference_resolver/,
    /CadContext/,
    /Occurrence|CadEntity|_CadItem|TypeVar/,
    /_cad_entity_native_body_snapshot/,
  ];
  assertPayloadText(second.code, aliasTwoRequired, aliasTwoForbidden);
  assert.deepEqual([...importStatements(second.code)].sort(), [
    "from typing import cast as _cad_document_cast",
    "import adsk.fusion as _cad_document_fusion",
    "import json",
  ]);
  assert.deepEqual([...importStatements(second.native.code)].sort(), [
    "import adsk.core",
    "import json as _swarm_json",
    "import os as _swarm_os",
  ]);
  assertPayloadText(
    second.native.code,
    [
      /_cad_alias_assert_current/,
      /_cad_alias_snapshot/,
      /Block/,
      /Physical body/,
    ],
    aliasTwoForbidden
  );

  const execution = planner.next(root, [
    aliasResult({ Block: rawTarget }),
    aliasResult({ "Physical body": null }),
  ]);
  assert.equal(execution.kind, "execute");
  const finalPayload = await qualifyPayload(planner, execution);
  const bodyRequired = [
    /def _entity_inspect_body\(/,
    /def _cad_entity_candidate_bodies\(/,
    /def _cad_unique\(/,
    /def _cad_entity_native_body_snapshot\(/,
    /def _cad_entity_assert_body_valid\(/,
    /_cad_alias_assert_current\(ctx\.root, "Block"/,
    /_cad_alias_assert_absent\(ctx\.root, "Physical body"\)/,
    /candidate\.name == "Physical body"/,
    /candidate\.name == "Block"/,
  ];
  const bodyForbidden = [
    /_entity_inspect_component/,
    /_cad_entity_component_box_snapshot/,
    /_cad_basic_reference|CadContext|CadEntity|Occurrence|Profile|_CadItem|TypeVar/,
    /_cad_kind|_cad_owner|_cad_entity_proxy|_cad_items/,
    /_cad_entity_context|_cad_entity_query_context/,
    /_cad_geometry\(/,
    /CadQueryContext/,
    /_cad_entity_describe/,
    /_cad_entity_stats/,
    /adjacency/,
    /healthState/,
  ];
  assertPayloadText(finalPayload.code, bodyRequired, bodyForbidden);
  const bodyNativeRequired = [
    /def _entity_inspect_body\(/,
    /def _cad_entity_candidate_bodies\(/,
    /def _cad_unique\(/,
    /def _cad_entity_native_body_snapshot\(/,
    /def _cad_entity_assert_body_valid\(/,
    /_cad_alias_assert_current/,
    /_cad_alias_assert_absent/,
    /candidate\.name ==/,
    /Physical body/,
    /Block/,
  ];
  assertPayloadText(
    finalPayload.native.code,
    bodyNativeRequired,
    bodyForbidden
  );
  assert.deepEqual([...importStatements(finalPayload.code)].sort(), [
    "from typing import cast as _cad_document_cast",
    "import adsk.fusion as _cad_document_fusion",
    "import json",
  ]);
  assert.deepEqual([...importStatements(finalPayload.native.code)].sort(), [
    "import adsk.core",
    "import json as _swarm_json",
    "import os as _swarm_os",
  ]);
  assert.match(finalPayload.code, /adsk\.fusion\.BRepBody/);
  assert.doesNotMatch(
    finalPayload.code,
    /adsk\.core\.Base|adsk\.fusion\.Occurrence|adsk\.fusion\.Profile|_CadItem|TypeVar|CadEntity|CadContext/
  );
  assert.deepEqual(
    functionNames(finalPayload.code).filter((name) =>
      name.startsWith("_entity_inspect_")
    ),
    ["_entity_inspect_body", "_entity_inspect_entrypoint"]
  );
  assert.deepEqual(
    inspectFunction(finalPayload.code, "_entity_inspect_body").calls,
    [
      "ctx.assert_identity",
      "_cad_entity_native_body_snapshot",
      "ctx.assert_identity",
      "ctx.ref",
    ]
  );
  assert.deepEqual(classNames(finalPayload.code), [
    "_CadDocumentContext",
    "_CadRootBodyContext",
  ]);
  assert.deepEqual(classMethods(finalPayload.code, "_CadDocumentContext"), [
    "__init__",
    "assert_identity",
  ]);
  assert.deepEqual(classMethods(finalPayload.code, "_CadRootBodyContext"), [
    "ref",
  ]);
  assert.deepEqual(
    inspectFunction(finalPayload.code, "_cad_entity_assert_body_valid")
      .branches,
    ["not body.isValid"]
  );
  assert.deepEqual(inspectFunction(finalPayload.code, "_cad_unique").branches, [
    "len(unique) != 1",
    "not any((entity == other for other in unique))",
  ]);

  const directRoot = rootFor({ ref: { kind: "body", name: "Solid" } });
  assert.equal(planner.next(directRoot, []).kind, "observe");
  const directExecution = planner.next(directRoot, [
    aliasResult({ Solid: null }),
  ]);
  assert.equal(directExecution.kind, "execute");
  const directPayload = await qualifyPayload(planner, directExecution);
  const directBodyRequired = [
    /def _entity_inspect_body\(/,
    /def _cad_entity_candidate_bodies\(/,
    /def _cad_unique\(/,
    /def _cad_entity_native_body_snapshot\(/,
    /def _cad_entity_assert_body_valid\(/,
    /_cad_alias_assert_absent\(ctx\.root, "Solid"\)/,
    /candidate\.name == "Solid"/,
  ];
  assertPayloadText(directPayload.code, directBodyRequired, bodyForbidden);
  assert.deepEqual([...importStatements(directPayload.code)].sort(), [
    "from typing import cast as _cad_document_cast",
    "import adsk.fusion as _cad_document_fusion",
    "import json",
  ]);
  assert.deepEqual([...importStatements(directPayload.native.code)].sort(), [
    "import adsk.core",
    "import json as _swarm_json",
    "import os as _swarm_os",
  ]);
  assertPayloadText(
    directPayload.native.code,
    [
      /def _entity_inspect_body\(/,
      /def _cad_entity_candidate_bodies\(/,
      /def _cad_unique\(/,
      /def _cad_entity_native_body_snapshot\(/,
      /def _cad_entity_assert_body_valid\(/,
      /_cad_alias_assert_absent/,
      /candidate\.name ==/,
      /Solid/,
    ],
    bodyForbidden
  );
  assert.doesNotMatch(directPayload.code, /candidate\.name == "Block"/);
});

test("physically scoped body references use only component and body profiles", async () => {
  const planner = plannerFor();
  const root = rootFor({
    ref: {
      kind: "body",
      name: "Scoped body",
      component: { kind: "component", name: "Part" },
    },
  });
  const observation = planner.next(root, []);
  assert.equal(observation.kind, "observe");
  if (observation.kind !== "observe") throw new Error("Expected alias stage.");
  assert.match(observation.prepared.request.code, /"Scoped body"/);
  assert.match(observation.prepared.request.code, /"Part"/);
  assert.doesNotMatch(
    observation.prepared.request.code,
    /_cad_basic_reference_resolver|_cad_entity_native_body_snapshot/
  );

  const execution = planner.next(root, [
    aliasResult({ "Scoped body": null, Part: null }),
  ]);
  assert.equal(execution.kind, "execute");
  if (execution.kind !== "execute") throw new Error("Expected body execution.");
  const payload = await qualifyPayload(planner, execution);
  const required = [
    /def _cad_entities_component\(/,
    /def _cad_entity_candidate_bodies\(/,
    /def _cad_unique\(/,
    /def _cad_alias_assert_absent\(/,
    /def _entity_inspect_body_reference\(/,
    /def _cad_entity_native_body_snapshot\(/,
    /candidate\.name == "Part"/,
    /candidate\.name == "Scoped body"/,
    /_entity_inspect_body_reference\(ctx\.root, body, component\)/,
  ];
  const forbidden = [
    /_CadRootBodyContext|CadContext/,
    /_entity_inspect_body\(/,
    /_cad_basic_reference_resolver|_cad_basic_reference_name/,
    /_cad_entity_proxy|_cad_owner|_cad_kind|_CAD_KINDS|_cad_type/,
    /_CadQueryContext|_cad_entity_query_context|_entity_describe/,
    /_entity_frame_target|_entity_geometry|_cad_geometry/,
    /adsk\.fusion\.Occurrence|Profile|Feature|Sketch/,
  ];
  assertPayloadText(payload.code, required, forbidden);
  assertPayloadText(
    payload.native.code,
    [
      /def _cad_entities_component\(/,
      /def _cad_entity_candidate_bodies\(/,
      /def _entity_inspect_body_reference\(/,
      /def _cad_entity_native_body_snapshot\(/,
      /Scoped body/,
      /Part/,
    ],
    forbidden
  );
  assert.deepEqual(classNames(payload.code), ["_CadDocumentContext"]);
  assert.deepEqual(classMethods(payload.code, "_CadDocumentContext"), [
    "__init__",
    "assert_identity",
  ]);
  assert.deepEqual(
    inspectFunction(payload.code, "_entity_inspect_body_reference").branches,
    [
      "body.parentComponent != component or getattr(body, 'assemblyContext', None) is not None",
      "component == root",
    ]
  );

  const result = executePayload(
    payload.code,
    `
import sys, types
adsk = types.ModuleType("adsk")
fusion = types.ModuleType("adsk.fusion")
class Design:
    @staticmethod
    def cast(value):
        return value
fusion.Design = Design
adsk.fusion = fusion
sys.modules["adsk"] = adsk
sys.modules["adsk.fusion"] = fusion
class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]
class Attributes:
    def itemByName(self, _group, _name):
        return None
class Point:
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z
class Bounds:
    objectType = "adsk::core::BoundingBox3D"
    minPoint = Point(0, 1, 2)
    maxPoint = Point(3, 4, 5)
class Body:
    objectType = "adsk::fusion::BRepBody"
    entityToken = "body-token"
    name = "Scoped body"
    isValid = True
    isVisible = True
    isSolid = True
    area = 6.0
    volume = 7.0
    boundingBox = Bounds()
    assemblyContext = None
class Component:
    def __init__(self, name, token):
        self.objectType = "adsk::fusion::Component"
        self.name = name
        self.entityToken = token
        self.attributes = Attributes()
class ProductCollection:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, _product_type):
        return self.design
class Document:
    name = "Offline entity.inspect fixture"
    creationId = "entity-inspect-planner-fixture"
    isValid = True
root = Component("root", "root-token")
part = Component("Part", "part-token")
body = Body()
body.parentComponent = part
part.bRepBodies = Collection([body])
design = types.SimpleNamespace(
    rootComponent=root,
    allComponents=Collection([root, part]),
    parentDocument=None,
)
doc = Document()
doc.products = ProductCollection(design)
design.parentDocument = doc
__swarm_document__ = doc
`
  );
  assert.deepEqual(result, {
    token: "body-token",
    kind: "body",
    name: "Scoped body",
    component: { token: "part-token", kind: "component", name: "Part" },
    objectType: "adsk::fusion::BRepBody",
    isValid: true,
    isVisible: true,
    isSolid: true,
    boundingBox: {
      min: [0, 1, 2],
      max: [3, 4, 5],
      units: "cm",
    },
    area: { value: 6, units: "cm^2" },
    volume: { value: 7, units: "cm^3" },
  });
});

test("token-pinned native edges select one qualified curve serializer from guarded observations", async () => {
  const planner = plannerFor();
  const root = rootFor({ ref: { kind: "edge", token: "edge-token" } });
  assert.throws(
    () => planner.next(rootFor({ ref: { kind: "edge", name: "Rim" } }), []),
    /edge reference with a token/
  );

  const shapeStep = planner.next(root, []);
  assert.equal(shapeStep.kind, "observe");
  assert.match(shapeStep.prepared.request.code, /_cad_entities_edge/);
  assert.match(
    shapeStep.prepared.request.code,
    /edge\.body\.parentComponent != design\.rootComponent/
  );
  assert.doesNotMatch(
    shapeStep.prepared.request.code,
    /_cad_entity_native_edge_snapshot|_cad_geometry|_cad_entities_face|_cad_entities_vertex/
  );
  await qualifyPayload(planner, shapeStep);

  const variants = [
    ["Arc3D", "_cad_entity_arc_geometry_snapshot"],
    ["Line3D", "_cad_entity_line_geometry_snapshot"],
    ["Circle3D", "_cad_entity_circle_geometry_snapshot"],
    ["Ellipse3D", "_cad_entity_ellipse_geometry_snapshot"],
    ["EllipticalArc3D", "_cad_entity_elliptical_arc_geometry_snapshot"],
    ["NurbsCurve3D", "_cad_entity_nurbs_curve_geometry_snapshot"],
  ] as const;
  for (const [curveType, serializer] of variants) {
    const execution = planner.next(root, [
      edgeShapeResult(`adsk::core::${curveType}`),
    ]);
    assert.equal(execution.kind, "execute");
    const { code, native } = await qualifyPayload(planner, execution);
    assert.match(code, new RegExp(`def ${serializer}\\(`));
    assert.match(code, /_cad_entity_native_edge_snapshot/);
    for (const [, other] of variants)
      if (other !== serializer)
        assert.doesNotMatch(code, new RegExp(`def ${other}\\(`));
    assert.doesNotMatch(
      code,
      /_cad_geometry|_CadQueryContext|_cad_kind|_cad_entity_native_body_snapshot|_cad_entities_face|_cad_entities_vertex/
    );
    if (curveType !== "Line3D") assert.doesNotMatch(code, /import math|math\./);
    if (curveType === "NurbsCurve3D")
      assert.doesNotMatch(code, /_cad_xyz|Point3D|Vector3D/);
    assert.match(native.code, new RegExp(`def ${serializer}\\(`));
  }

  assert.throws(
    () => planner.next(root, [edgeShapeResult("adsk::core::Plane")]),
    /outside the qualified profiles/
  );
  assert.throws(
    () =>
      planner.next(root, [
        edgeShapeResult("adsk::core::Arc3D", "edge-token", {
          name: document.name,
          creationId: "foreign-document",
        }),
      ]),
    /edge shape observation/
  );
  assert.throws(
    () =>
      planner.next(root, [
        edgeShapeResult("adsk::core::Arc3D", "foreign-token"),
      ]),
    /token differs/
  );
  assert.throws(
    () =>
      planner.next(root, [
        edgeShapeResult("adsk::core::Arc3D"),
        aliasResult({ unused: null }),
      ]),
    /unexpected observed suffix/
  );
});

test("path-pinned occurrences select only the canonical occurrence snapshot", async () => {
  const planner = plannerFor();
  const name = "Assembly:1/Part:1";
  const root = rootFor({ ref: { kind: "occurrence", name } });
  assert.throws(
    () =>
      planner.next(
        rootFor({ ref: { kind: "occurrence", token: "occ-token" } }),
        []
      ),
    /named occurrence reference/
  );

  const aliasStep = planner.next(root, []);
  assert.equal(aliasStep.kind, "observe");
  assert.match(aliasStep.prepared.request.code, /_cad_alias_snapshot/);
  assert.doesNotMatch(
    aliasStep.prepared.request.code,
    /_cad_entities_occurrence|_cad_entity_native_occurrence_snapshot/
  );
  await qualifyPayload(planner, aliasStep);

  const execution = planner.next(root, [aliasResult({ [name]: null })]);
  assert.equal(execution.kind, "execute");
  const { code, native } = await qualifyPayload(planner, execution);
  const typeCheckPrelude = execution.prepared.typeCheckPrelude;
  assert.ok(typeCheckPrelude);
  assert.match(code, /_cad_entities_occurrence/);
  assert.match(code, /_cad_entity_native_occurrence_snapshot/);
  assert.match(code, /candidate\.fullPathName == "Assembly:1\/Part:1"/);
  assert.match(
    code,
    /occurrence\.name != "Assembly:1\/Part:1" and occurrence\.fullPathName != "Assembly:1\/Part:1"/
  );
  for (const payload of [code, native.code]) {
    assert.equal(
      countOccurrences(
        payload,
        "if object_type != 'adsk::fusion::Occurrence':"
      ),
      1
    );
    assert.doesNotMatch(
      payload,
      /occurrence\.objectType != 'adsk::fusion::Occurrence'/
    );
    assert.match(
      payload,
      /if not hasattr\(occurrence, 'isValid'\):[\s\S]*?if not hasattr\(occurrence, 'isVisible'\):/
    );
    assert.match(
      payload,
      /for key in \('isSolid', 'isSuppressed', 'errorOrWarningMessage'\):/
    );
    assert.match(payload, /if hasattr\(occurrence, key\):/);
    assert.match(payload, /if hasattr\(occurrence, 'healthState'\):/);
    assert.match(payload, /if not hasattr\(occurrence, 'boundingBox'\):/);
    assert.match(payload, /if hasattr\(occurrence, 'geometry'\):/);
    assert.match(payload, /for key in \('area', 'volume', 'length'\):/);
  }
  assert.doesNotMatch(
    code,
    /_CadQueryContext|_cad_entity_native_body_snapshot|_cad_entity_native_edge_snapshot|_cad_entity_arc_geometry_snapshot|_cad_parameter_info|_cad_geometry|_cad_entities_edge|_cad_entities_face|_cad_occurrence_value_is_none|class _CadOccurrenceDescriptionInput|import Protocol/
  );
  assert.match(native.code, /_cad_entity_native_occurrence_snapshot/);
  assert.doesNotMatch(
    native.code,
    /_cad_occurrence_value_is_none|class _CadOccurrenceDescriptionInput|import Protocol/
  );
  assert.match(typeCheckPrelude, /class _CadOccurrenceDescriptionInput/);
  const occurrenceFixture = `
import sys, types
adsk = types.ModuleType("adsk")
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
class Design:
    @staticmethod
    def cast(value):
        return value
fusion.Design = Design
adsk.core = core
adsk.fusion = fusion
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
sys.modules["adsk.fusion"] = fusion
class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]
class Attributes:
    def itemByName(self, _group, _name):
        return None
class Bounds:
    objectType = "adsk::core::BoundingBox3D"
    minPoint = types.SimpleNamespace(x=0.0, y=1.0, z=2.0)
    maxPoint = types.SimpleNamespace(x=3.0, y=4.0, z=5.0)
class Matrix:
    objectType = "adsk::core::Matrix3D"
    def asArray(self):
        return [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0]
occurrence = types.SimpleNamespace(
    objectType="adsk::fusion::Occurrence",
    entityToken="occurrence-token",
    name="Part:1",
    fullPathName="Assembly:1/Part:1",
    isValid=True,
    isVisible=True,
    boundingBox=Bounds(),
    transform2=Matrix(),
)
root = types.SimpleNamespace(
    attributes=Attributes(),
    allOccurrences=Collection([occurrence]),
)
class ProductCollection:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, _product_type):
        return self.design
class Document:
    name = "Offline entity.inspect fixture"
    creationId = "entity-inspect-planner-fixture"
    isValid = True
design = types.SimpleNamespace(rootComponent=root, parentDocument=None)
doc = Document()
doc.products = ProductCollection(design)
design.parentDocument = doc
__swarm_document__ = doc
`;
  for (const payload of [code, native.code])
    assertPayloadFailure(
      payload,
      mismatchedEntityPrelude("occurrence", name),
      /ValueError: Occurrence description shape changed/
    );
  const occurrenceExpected = {
    token: "occurrence-token",
    kind: "occurrence",
    name: "Part:1",
    path: "Assembly:1/Part:1",
    objectType: "adsk::fusion::Occurrence",
    isValid: true,
    isVisible: true,
    boundingBox: {
      min: [0, 1, 2],
      max: [3, 4, 5],
      units: "cm",
    },
    transform: {
      type: "Matrix3D",
      matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    },
  };
  assert.deepEqual(executePayload(code, occurrenceFixture), occurrenceExpected);

  const shortNamePlanner = plannerFor();
  const shortName = "Part:1";
  const shortNameRoot = rootFor({
    ref: { kind: "occurrence", name: shortName },
  });
  const shortAliasStep = shortNamePlanner.next(shortNameRoot, []);
  assert.equal(shortAliasStep.kind, "observe");
  await qualifyPayload(shortNamePlanner, shortAliasStep);
  const shortExecution = shortNamePlanner.next(shortNameRoot, [
    aliasResult({ [shortName]: null }),
  ]);
  assert.equal(shortExecution.kind, "execute");
  const { code: shortCode } = await qualifyPayload(
    shortNamePlanner,
    shortExecution
  );
  assert.match(shortCode, /candidate\.name == "Part:1"/);
  assert.match(
    shortCode,
    /occurrence\.name != "Part:1" and occurrence\.fullPathName != "Part:1"/
  );
  assert.deepEqual(
    executePayload(shortCode, occurrenceFixture),
    occurrenceExpected
  );
  assert.throws(
    () =>
      planner.next(root, [
        aliasResult({ [name]: JSON.stringify({ name: "Other" }) }),
      ]),
    /observed absent alias/
  );
  assert.throws(
    () =>
      planner.next(root, [
        aliasResult({
          [name]: JSON.stringify({ query: { kind: "occurrence" } }),
        }),
      ]),
    /unqualified query reference/
  );
  assert.throws(
    () =>
      planner.next(root, [
        aliasResult({ [name]: null }),
        aliasResult({ unused: null }),
      ]),
    /unexpected observed suffix/
  );
});

test("unsupported inputs, query aliases, stale shapes, and extra suffixes fail closed", () => {
  const planner = plannerFor();
  for (const data of [
    { ref: { kind: "component", token: "component-token" } },
    { ref: { kind: "body", token: "token", extra: true } },
    { ref: { kind: "body", name: "Block" }, frame: "root" },
    { ref: { kind: "body", name: "Block" }, schemaVersion: 1 },
    { ref: { query: { kind: "body", name: "Block" } } },
    { ref: { kind: "occurrence", name: "Assembly:1/Part:1" }, frame: "root" },
  ] satisfies readonly JsonValue[]) {
    assert.throws(() => planner.next(rootFor(data), []));
  }
  assert.throws(
    () =>
      planner.next(
        rootFor(
          { ref: { kind: "component", name: "root" } },
          { name: document.name, fileId: "file-only-pin" }
        ),
        []
      ),
    /creationId-pinned/
  );

  const bodyRoot = rootFor({ ref: { kind: "body", name: "Block" } });
  assert.throws(
    () =>
      planner.next(bodyRoot, [
        aliasResult({
          Block: JSON.stringify({
            query: { kind: "body", filters: { name: "Block" } },
          }),
        }),
      ]),
    /unqualified query reference/
  );
  const untypedAlias = planner.next(bodyRoot, [
    aliasResult({ Block: JSON.stringify({ name: "Physical body" }) }),
  ]);
  assert.equal(untypedAlias.kind, "observe");
  assert.throws(
    () =>
      planner.next(bodyRoot, [
        aliasResult({ Block: JSON.stringify({ name: "Physical body" }) }),
        aliasResult({ "Physical body": null }),
      ]),
    /physical-scope profile/
  );
  assert.throws(
    () =>
      planner.next(bodyRoot, [
        aliasResult({
          Block: JSON.stringify({
            kind: "body",
            name: "Physical body",
            token: "token",
          }),
        }),
      ]),
    /physical-scope profile/
  );
  assert.throws(
    () =>
      planner.next(rootFor({ ref: { kind: "component", name: "root" } }), [
        componentShapeResult({ isValid: false }),
      ]),
    /SDK shape differs/
  );
  assert.throws(
    () =>
      planner.next(rootFor({ ref: { kind: "component", name: "root" } }), [
        componentShapeResult({}, { ...document, creationId: "foreign" }),
      ]),
    /SDK shape differs/
  );
  assert.throws(
    () =>
      planner.next(rootFor({ ref: { kind: "component", name: "root" } }), [
        componentShapeResult(),
        componentShapeResult(),
      ]),
    /unexpected observed suffix/
  );
  assert.throws(
    () =>
      planner.next(rootFor({ ref: { kind: "body", name: "root" } }), [
        aliasResult({ root: null }),
      ]),
    /basic-reference profile/
  );
  const parameterRoot = rootFor({
    ref: { kind: "parameter", name: "Width" },
  });
  assert.throws(
    () =>
      planner.next(
        rootFor({ ref: { kind: "parameter", token: "parameter-token" } }),
        []
      ),
    /named parameter reference/
  );
  assert.throws(
    () =>
      planner.next(parameterRoot, [
        aliasResult({
          Width: JSON.stringify({
            kind: "parameter",
            name: "Width",
            token: "parameter-token",
          }),
        }),
      ]),
    /observed absent alias/
  );
});

test("the public operation registers only its host-owned observed planner", () => {
  const methods = loadPackagedCadMethodModules();
  const registered = methods.filter(
    ({ operation: candidate }) => candidate === "entity.inspect"
  );
  assert.equal(registered.length, 1);
  assert.equal(typeof registered[0]?.createObservedPlanner, "function");
  assert.deepEqual(registered[0]?.roots, []);
  assert.throws(
    () =>
      registered[0]?.buildWrapper({
        data: { ref: { kind: "component", name: "root" } },
        document,
      }),
    /host-owned observed source planner/
  );
});

test("public observed children pass strict admission without client typing context", async () => {
  const method = loadPackagedCadMethodModules().find(
    ({ operation: candidate }) => candidate === "entity.inspect"
  );
  assert.equal(typeof method?.createObservedPlanner, "function");
  const planner = method!.createObservedPlanner!({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence("entity-inspect-build"),
  });
  const root = rootFor({
    ref: {
      kind: "body",
      name: "Scoped body",
      component: { kind: "component", name: "Part" },
    },
  });
  const observed = planner.next(root, []);
  assert.equal(observed.kind, "observe");
  assert.ok(observed.prepared.typeCheckPrelude);
  assert.doesNotMatch(observed.prepared.request.code, /TYPE_CHECKING|Protocol/);
  const execution = planner.next(root, [
    aliasResult({ "Scoped body": null, Part: null }),
  ]);
  assert.equal(execution.kind, "execute");
  assert.ok(execution.prepared.typeCheckPrelude);
  assert.doesNotMatch(
    execution.prepared.request.code,
    /TYPE_CHECKING|Protocol/
  );

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  for (const step of [observed, execution]) {
    assert.ok(step.prepared.typeCheckPrelude);
    const native = preparePinnedPython(
      step.prepared.request.code,
      step.prepared.request.document,
      step.prepared.request.resultMode,
      step.prepared.request.activateDocument,
      step.prepared.request.documentBinding,
      [],
      step.prepared.typeCheckPrelude
    );
    assert.doesNotMatch(native.code, /TYPE_CHECKING|Protocol/);
    assert.match(native.admissionCode, /if TYPE_CHECKING:/);
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
});

for (const valueType of ["numeric", "text"] as const) {
  test(`prepared ${valueType} parameter Caller and Native use one cast import`, async () => {
    const name = `swarm_qualification_${valueType}`;
    const planner = plannerFor();
    const root = rootFor({ ref: { kind: "parameter", name } });
    const aliases = planner.next(root, []);
    assert.equal(aliases.kind, "observe");
    await qualifyPayload(planner, aliases);

    const execution = planner.next(root, [aliasResult({ [name]: null })]);
    assert.equal(execution.kind, "execute");
    const { code, native } = await qualifyPayload(planner, execution);
    assert.deepEqual(code.match(/^from typing import cast as .+$/gm), [
      "from typing import cast as _cad_document_cast",
    ]);
    assert.match(code, /^_cad_cast = _cad_document_cast$/m);
    assert.equal(
      native.code.includes("from typing import cast as _cad_cast"),
      false
    );
    assert.equal(
      native.code.split("from typing import cast as ").length - 1,
      1
    );
    assert.equal(native.code.includes("_cad_cast = _cad_document_cast"), true);
    for (const payload of [code, native.code]) {
      assert.equal(countOccurrences(payload, "if object_type not in ("), 1);
      assert.match(payload, /'adsk::fusion::UserParameter'/);
      assert.match(payload, /'adsk::fusion::ModelParameter'/);
      assert.match(
        payload,
        /if set\(reference\) != \{'token', 'kind', 'name'\}:/
      );
      assert.match(payload, /if not hasattr\(parameter, 'isValid'\):/);
      assert.match(
        payload,
        /'healthState', 'boundingBox', 'geometry', 'area', 'volume', 'length'/
      );
      assert.match(payload, /parameter.entityToken != token/);
      assert.match(payload, /parameter.name != name/);
      assert.match(payload, /parameter.objectType != object_type/);
      assert.match(
        payload,
        /expected_type = 'text' if str.lower\(unit\) == 'text' else 'numeric'/
      );
      assert.match(payload, /if expected_type == 'text':/);
      assert.match(payload, /elif type\(value\) not in \(int, float\)/);
      assert.match(payload, /ctx\.assert_identity/);
    }
    assert.match(native.code, /_swarm_assert_target/);
    for (const payload of [code, native.code])
      assertPayloadFailure(
        payload,
        mismatchedEntityPrelude("parameter", name),
        /ValueError: Parameter description shape changed/
      );
  });
}

test("public cad-submit advances body, parameter, edge, occurrence, and component profiles through exact admitted children", async (t) => {
  const methods = loadPackagedCadMethodModules();
  const journal = new Map<string, JsonValue>();
  const requests: ExecuteRequest[] = [];
  const jobs = new Map<string, JobView>();
  let tamperNextSource = false;
  let sdkDispatches = 0;
  const key = (clientId: string, requestId: string) =>
    JSON.stringify([clientId, requestId]);
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const broker = {
    submit: async (clientId: string, request: ExecuteRequest) => {
      const submitted = decodeExecuteRequest(
        tamperNextSource
          ? { ...request, code: `${request.code}\n# changed after planning` }
          : request
      );
      tamperNextSource = false;
      const context = await publicCad.resolveAdmissionContext({
        jobId: `entity-inspect-job-${requests.length + 1}`,
        request: submitted,
        hashes: {
          inputHash: createHash("sha256")
            .update(JSON.stringify(submitted))
            .digest("hex"),
          sourceHash: createHash("sha256")
            .update(submitted.code, "utf8")
            .digest("hex"),
        },
      });
      assert.ok(
        context,
        "Observed child must recover its bound typing context."
      );
      const native = preparePinnedPython(
        submitted.code,
        submitted.document,
        submitted.resultMode,
        submitted.activateDocument,
        submitted.documentBinding,
        [],
        context.typeCheckPrelude
      );
      assert.doesNotMatch(submitted.code, /TYPE_CHECKING|Protocol/);
      assert.doesNotMatch(native.code, /TYPE_CHECKING|Protocol/);
      assert.match(native.admissionCode, /if TYPE_CHECKING:/);
      const checked = await admission.check(
        admission.prepare(native.admissionCode)
      );
      assert.equal(checked.report.status, "passed");
      assert.deepEqual(checked.report.diagnostics, []);
      sdkDispatches += 1;
      requests.push(request);
      const job: JobView = {
        id: `entity-inspect-job-${requests.length}`,
        requestId: request.requestId,
        state: "queued",
        sourceHash: createHash("sha256")
          .update(request.code, "utf8")
          .digest("hex"),
      };
      jobs.set(key(clientId, request.requestId), job);
      return job;
    },
    get: async (clientId: string, requestId: string) => {
      const job = jobs.get(key(clientId, requestId));
      if (job === undefined) throw new Error("NOT_FOUND");
      return job;
    },
    cancel: async (clientId: string, requestId: string) => {
      const job = jobs.get(key(clientId, requestId));
      if (job === undefined) throw new Error("NOT_FOUND");
      const cancelled = { ...job, state: "cancelled" as const };
      jobs.set(key(clientId, requestId), cancelled);
      return cancelled;
    },
  };
  const publicCad = createObservedCadAdmission({
    sourceRoot: process.cwd(),
    buildId: createHash("sha256")
      .update("entity-inspect-public-test")
      .digest("hex"),
    methods,
    journal: {
      read: async (recordKey) => journal.get(recordKey),
      create: async (recordKey, value) => {
        if (journal.has(recordKey)) return false;
        journal.set(recordKey, structuredClone(value));
        return true;
      },
    },
    broker,
    fallback: async () => {
      throw new Error("entity.inspect unexpectedly used the fallback.");
    },
    assertOwner: () => {},
  });
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "entity-inspect-"));
  const endpoint = path.join(directory, "broker.sock");
  const server = await listenBrokerIpc(
    endpoint,
    async (message) => {
      switch (message.method) {
        case "cad-submit":
          return publicCad.submitOperation(message.clientId, message.input);
        case "get":
          return publicCad.get(message.clientId, message.input.requestId);
        case "cancel":
          return publicCad.cancel(message.clientId, message.input.requestId);
        case "submit":
          throw new Error("entity.inspect attempted a raw Python submit.");
        case "status":
        case "control":
          throw new Error("Unexpected broker control request.");
        default:
          throw new Error(`Unexpected broker method: ${message.method}`);
      }
    },
    { assertOwner: () => {} }
  );
  const publicClient = createBrokerIpcClient(endpoint);
  t.after(async () => {
    await server.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const clientId = "entity-inspect-public-client";
  const input: OperationRequest = {
    requestId: "entity-inspect-public-request",
    operation: "entity.inspect",
    data: {
      ref: {
        kind: "body",
        name: "Scoped body",
        component: { kind: "component", name: "Part" },
      },
    },
    document,
  };
  const publicRequestId = hostOperationRequestId(clientId, input.requestId);
  await assert.rejects(
    publicClient.submitOperation(clientId, {
      ...input,
      requestId: "entity-inspect-unsupported-frame",
      data: {
        ref: {
          kind: "body",
          name: "Scoped body",
          component: { kind: "component", name: "Part" },
        },
        frame: "root",
      },
    }),
    /Broker operation failed/
  );
  assert.equal(requests.length, 0);
  await assert.rejects(
    publicClient.submitOperation(clientId, {
      ...input,
      requestId: "entity-inspect-unsupported-edge-name",
      data: { ref: { kind: "edge", name: "Rim" } },
    }),
    /Broker operation failed/
  );
  assert.equal(requests.length, 0);
  await assert.rejects(
    publicClient.submitOperation(clientId, {
      ...input,
      requestId: "entity-inspect-unsupported-parameter-token",
      data: { ref: { kind: "parameter", token: "parameter-token" } },
    }),
    /Broker operation failed/
  );
  assert.equal(requests.length, 0);

  const first = await publicClient.submitOperation(clientId, input);
  assert.equal(first.requestId, publicRequestId);
  assert.equal(first.state, "queued");
  assert.equal(requests.length, 1);
  jobs.set(key(clientId, requests[0]!.requestId), {
    ...jobs.get(key(clientId, requests[0]!.requestId))!,
    state: "succeeded",
    result: {
      stdout: JSON.stringify({
        version: 1,
        document,
        aliases: { "Scoped body": null, Part: null },
      }),
      stderr: "",
      returnValue: null,
    },
  });

  const second = await publicClient.get(clientId, publicRequestId);
  assert.equal(second.requestId, publicRequestId);
  assert.equal(second.state, "queued");
  assert.equal(requests.length, 2);
  const execution = requests[1]!;
  const native = preparePinnedPython(
    execution.code,
    execution.document,
    execution.resultMode,
    execution.activateDocument,
    execution.documentBinding,
    []
  );
  assert.equal(
    native.sourceHash,
    createHash("sha256").update(execution.code, "utf8").digest("hex")
  );
  assert.match(execution.code, /_entity_inspect_body_reference/);
  assert.match(execution.code, /_cad_entity_native_body_snapshot/);
  assert.doesNotMatch(
    execution.code,
    /_cad_basic_reference_resolver|_cad_entity_proxy|_entity_describe|_cad_geometry/
  );
  assert.match(native.code, /_entity_inspect_body_reference/);

  jobs.set(key(clientId, execution.requestId), {
    ...jobs.get(key(clientId, execution.requestId))!,
    state: "succeeded",
    result: { stdout: "complete", stderr: "", returnValue: null },
  });
  const finished = await publicClient.get(clientId, publicRequestId);
  assert.equal(finished.requestId, publicRequestId);
  assert.equal(finished.state, "succeeded");
  assert.equal(requests.length, 2);

  const dispatchesBeforeTamperedSource = sdkDispatches;
  const requestsBeforeTamperedSource = requests.length;
  tamperNextSource = true;
  await assert.rejects(
    publicClient.submitOperation(clientId, {
      ...input,
      requestId: "entity-inspect-public-tampered-source",
    }),
    /Broker operation failed/
  );
  assert.equal(sdkDispatches, dispatchesBeforeTamperedSource);
  assert.equal(requests.length, requestsBeforeTamperedSource);

  const parameterInput: OperationRequest = {
    requestId: "entity-inspect-parameter-request",
    operation: "entity.inspect",
    data: { ref: { kind: "parameter", name: "Width" } },
    document,
  };
  const parameterPublicId = hostOperationRequestId(
    clientId,
    parameterInput.requestId
  );
  const parameterObservation = await publicClient.submitOperation(
    clientId,
    parameterInput
  );
  assert.equal(parameterObservation.requestId, parameterPublicId);
  assert.equal(parameterObservation.state, "queued");
  assert.equal(requests.length, 3);
  jobs.set(key(clientId, requests[2]!.requestId), {
    ...jobs.get(key(clientId, requests[2]!.requestId))!,
    state: "succeeded",
    result: {
      stdout: JSON.stringify({
        version: 1,
        document,
        aliases: { Width: null },
      }),
      stderr: "",
      returnValue: null,
    },
  });

  const parameterSubmitted = await publicClient.get(
    clientId,
    parameterPublicId
  );
  assert.equal(parameterSubmitted.requestId, parameterPublicId);
  assert.equal(parameterSubmitted.state, "queued");
  assert.equal(requests.length, 4);
  const parameterExecution = requests[3]!;
  const parameterNative = preparePinnedPython(
    parameterExecution.code,
    parameterExecution.document,
    parameterExecution.resultMode,
    parameterExecution.activateDocument,
    parameterExecution.documentBinding,
    []
  );
  assert.match(parameterExecution.code, /_cad_entities_parameter/);
  assert.match(parameterExecution.code, /_cad_entity_parameter_description/);
  assert.match(parameterExecution.code, /_cad_parameter_snapshot\(parameter\)/);
  assert.deepEqual(
    parameterExecution.code.match(/^from typing import cast as .+$/gm),
    ["from typing import cast as _cad_document_cast"]
  );
  assert.match(parameterExecution.code, /^_cad_cast = _cad_document_cast$/m);
  assert.equal(
    parameterNative.code.includes("from typing import cast as _cad_cast"),
    false
  );
  assert.equal(
    parameterNative.code.includes("_cad_cast = _cad_document_cast"),
    true
  );
  assert.doesNotMatch(
    parameterExecution.code,
    /_cad_entity_native_body_snapshot|_cad_entity_candidate_bodies|_cad_geometry|_entity_describe|CadContext|Occurrence|Profile|metadata = snapshot\['metadata'\]/
  );
  assert.match(parameterNative.code, /_cad_entity_parameter_description/);
  assert.doesNotMatch(
    parameterNative.code,
    /metadata = snapshot\['metadata'\]/
  );
  const parameterResult = executePayload(
    parameterExecution.code,
    `
import sys, types
adsk = types.ModuleType("adsk")
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
class Design:
    @staticmethod
    def cast(value):
        return value
fusion.Design = Design
adsk.core = core
adsk.fusion = fusion
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
sys.modules["adsk.fusion"] = fusion
class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]
class Attributes:
    def itemByName(self, _group, _name):
        return None
class Parameter:
    objectType = "adsk::fusion::UserParameter"
    isValid = True
    entityToken = "parameter-token"
    name = "Width"
    unit = "mm"
    expression = "12 mm"
    value = 1.2
    comment = ""
    attributes = Attributes()
class ProductCollection:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, _product_type):
        return self.design
class Document:
    name = "Offline entity.inspect fixture"
    creationId = "entity-inspect-planner-fixture"
    isValid = True
root = types.SimpleNamespace(attributes=Attributes())
parameter = Parameter()
design = types.SimpleNamespace(
    rootComponent=root,
    allParameters=Collection([parameter]),
    parentDocument=None,
)
doc = Document()
doc.products = ProductCollection(design)
design.parentDocument = doc
__swarm_document__ = doc
`
  );
  assert.deepEqual(parameterResult, {
    token: "parameter-token",
    kind: "parameter",
    name: "Width",
    objectType: "adsk::fusion::UserParameter",
    isValid: true,
    expression: "12 mm",
    unit: "mm",
    value: 1.2,
    valueType: "numeric",
    valueUnits: "Fusion internal units (cm, rad, kg, s)",
    comment: "",
    metadata: {},
  });
  jobs.set(key(clientId, parameterExecution.requestId), {
    ...jobs.get(key(clientId, parameterExecution.requestId))!,
    state: "succeeded",
    result: { stdout: "complete", stderr: "", returnValue: null },
  });
  const parameterFinished = await publicClient.get(clientId, parameterPublicId);
  assert.equal(parameterFinished.requestId, parameterPublicId);
  assert.equal(parameterFinished.state, "succeeded");
  assert.equal(requests.length, 4);

  const edgeInput: OperationRequest = {
    requestId: "entity-inspect-edge-request",
    operation: "entity.inspect",
    data: { ref: { kind: "edge", token: "edge-token" } },
    document,
  };
  const edgePublicId = hostOperationRequestId(clientId, edgeInput.requestId);
  const edgeObservation = await publicClient.submitOperation(
    clientId,
    edgeInput
  );
  assert.equal(edgeObservation.requestId, edgePublicId);
  assert.equal(edgeObservation.state, "queued");
  assert.equal(requests.length, 5);
  const edgeFixture = `
import sys, types
adsk = types.ModuleType("adsk")
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
class Design:
    @staticmethod
    def cast(value):
        return value
fusion.Design = Design
class Arc3D:
    objectType = "adsk::core::Arc3D"
    center = types.SimpleNamespace(x=0.0, y=0.0, z=0.0)
    normal = types.SimpleNamespace(x=0.0, y=0.0, z=1.0)
    startPoint = types.SimpleNamespace(x=1.0, y=0.0, z=0.0)
    endPoint = types.SimpleNamespace(x=0.0, y=1.0, z=0.0)
    radius = 1.0
    startAngle = 0.0
    endAngle = 1.5707963267948966
core.Arc3D = Arc3D
adsk.core = core
adsk.fusion = fusion
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
sys.modules["adsk.fusion"] = fusion
class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]
class Attributes:
    def itemByName(self, _group, _name):
        return None
class ProductCollection:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, _product_type):
        return self.design
class Document:
    name = "Offline entity.inspect fixture"
    creationId = "entity-inspect-planner-fixture"
    isValid = True
root = types.SimpleNamespace(attributes=Attributes())
body = types.SimpleNamespace(parentComponent=root)
edge = types.SimpleNamespace(
    objectType="adsk::fusion::BRepEdge",
    entityToken="edge-token",
    isValid=True,
    assemblyContext=None,
    length=1.5,
    geometry=Arc3D(),
    boundingBox=types.SimpleNamespace(
        objectType="adsk::core::BoundingBox3D",
        minPoint=types.SimpleNamespace(x=0.0, y=0.0, z=0.0),
        maxPoint=types.SimpleNamespace(x=1.0, y=1.0, z=0.0),
    ),
)
edge.body = body
body.edges = Collection([edge])
root.bRepBodies = Collection([body])
design = types.SimpleNamespace(rootComponent=root, parentDocument=None)
doc = Document()
doc.products = ProductCollection(design)
design.parentDocument = doc
__swarm_document__ = doc
`;
  const observedShape = executePayload(
    requests[4]!.code,
    edgeFixture
  ) as Record<string, unknown>;
  jobs.set(key(clientId, requests[4]!.requestId), {
    ...jobs.get(key(clientId, requests[4]!.requestId))!,
    state: "succeeded",
    result: {
      stdout: JSON.stringify(observedShape),
      stderr: "",
      returnValue: null,
    },
  });
  const edgeSubmitted = await publicClient.get(clientId, edgePublicId);
  assert.equal(edgeSubmitted.requestId, edgePublicId);
  assert.equal(edgeSubmitted.state, "queued");
  assert.equal(requests.length, 6);
  const edgeExecution = requests[5]!;
  const edgeNative = preparePinnedPython(
    edgeExecution.code,
    edgeExecution.document,
    edgeExecution.resultMode,
    edgeExecution.activateDocument,
    edgeExecution.documentBinding,
    []
  );
  assert.match(edgeExecution.code, /_cad_entity_arc_geometry_snapshot/);
  assert.doesNotMatch(
    edgeExecution.code,
    /_cad_entity_line_geometry_snapshot|_cad_entity_circle_geometry_snapshot|_cad_entity_ellipse_geometry_snapshot|_cad_entity_elliptical_arc_geometry_snapshot|_cad_entity_nurbs_curve_geometry_snapshot|_cad_geometry|_CadQueryContext/
  );
  assert.match(
    edgeExecution.code,
    /edge\.body\.parentComponent != design\.rootComponent/
  );
  assert.match(edgeNative.code, /_cad_entity_native_edge_snapshot/);
  assert.deepEqual(executePayload(edgeExecution.code, edgeFixture), {
    token: "edge-token",
    kind: "edge",
    name: null,
    component: { kind: "component", name: "root" },
    objectType: "adsk::fusion::BRepEdge",
    isValid: true,
    boundingBox: {
      min: [0, 0, 0],
      max: [1, 1, 0],
      units: "cm",
    },
    geometry: {
      type: "Arc3D",
      lengthUnits: "cm",
      angleUnits: "rad",
      center: [0, 0, 0],
      normal: [0, 0, 1],
      startPoint: [1, 0, 0],
      endPoint: [0, 1, 0],
      radius: 1,
      startAngle: 0,
      endAngle: 1.5707963267948966,
      space: "component local",
    },
    length: { value: 1.5, units: "cm" },
  });
  jobs.set(key(clientId, edgeExecution.requestId), {
    ...jobs.get(key(clientId, edgeExecution.requestId))!,
    state: "succeeded",
    result: { stdout: "complete", stderr: "", returnValue: null },
  });
  const edgeFinished = await publicClient.get(clientId, edgePublicId);
  assert.equal(edgeFinished.requestId, edgePublicId);
  assert.equal(edgeFinished.state, "succeeded");
  assert.equal(requests.length, 6);

  const occurrenceName = "Assembly:1/Part:1";
  const occurrenceInput: OperationRequest = {
    requestId: "entity-inspect-occurrence-request",
    operation: "entity.inspect",
    data: { ref: { kind: "occurrence", name: occurrenceName } },
    document,
  };
  const occurrencePublicId = hostOperationRequestId(
    clientId,
    occurrenceInput.requestId
  );
  const occurrenceObservation = await publicClient.submitOperation(
    clientId,
    occurrenceInput
  );
  assert.equal(occurrenceObservation.requestId, occurrencePublicId);
  assert.equal(occurrenceObservation.state, "queued");
  assert.equal(requests.length, 7);
  jobs.set(key(clientId, requests[6]!.requestId), {
    ...jobs.get(key(clientId, requests[6]!.requestId))!,
    state: "succeeded",
    result: {
      stdout: JSON.stringify({
        version: 1,
        document,
        aliases: { [occurrenceName]: null },
      }),
      stderr: "",
      returnValue: null,
    },
  });
  const occurrenceSubmitted = await publicClient.get(
    clientId,
    occurrencePublicId
  );
  assert.equal(occurrenceSubmitted.requestId, occurrencePublicId);
  assert.equal(occurrenceSubmitted.state, "queued");
  assert.equal(requests.length, 8);
  const occurrenceExecution = requests[7]!;
  const occurrenceNative = preparePinnedPython(
    occurrenceExecution.code,
    occurrenceExecution.document,
    occurrenceExecution.resultMode,
    occurrenceExecution.activateDocument,
    occurrenceExecution.documentBinding,
    []
  );
  assert.equal(
    occurrenceNative.sourceHash,
    createHash("sha256").update(occurrenceExecution.code, "utf8").digest("hex")
  );
  assert.equal(
    occurrenceNative.wireHash,
    createHash("sha256").update(occurrenceNative.code, "utf8").digest("hex")
  );
  assert.match(occurrenceExecution.code, /_cad_entities_occurrence/);
  assert.match(
    occurrenceExecution.code,
    /_cad_entity_native_occurrence_snapshot/
  );
  assert.doesNotMatch(
    occurrenceExecution.code,
    /_CadQueryContext|_cad_entity_native_body_snapshot|_cad_entity_native_edge_snapshot|_cad_entity_arc_geometry_snapshot|_cad_parameter_info|_cad_geometry|_cad_entities_edge|_cad_entities_face/
  );
  jobs.set(key(clientId, occurrenceExecution.requestId), {
    ...jobs.get(key(clientId, occurrenceExecution.requestId))!,
    state: "succeeded",
    result: { stdout: "complete", stderr: "", returnValue: null },
  });
  const occurrenceFinished = await publicClient.get(
    clientId,
    occurrencePublicId
  );
  assert.equal(occurrenceFinished.requestId, occurrencePublicId);
  assert.equal(occurrenceFinished.state, "succeeded");
  assert.equal(requests.length, 8);

  const componentInput: OperationRequest = {
    requestId: "entity-inspect-component-request",
    operation: "entity.inspect",
    data: { ref: { kind: "component", name: "Bracket" } },
    document,
  };
  const componentPublicId = hostOperationRequestId(
    clientId,
    componentInput.requestId
  );
  const componentObservation = await publicClient.submitOperation(
    clientId,
    componentInput
  );
  assert.equal(componentObservation.requestId, componentPublicId);
  assert.equal(componentObservation.state, "queued");
  assert.equal(requests.length, 9);
  jobs.set(key(clientId, requests[8]!.requestId), {
    ...jobs.get(key(clientId, requests[8]!.requestId))!,
    state: "succeeded",
    result: {
      stdout: JSON.stringify({
        version: 1,
        document,
        aliases: { Bracket: null },
      }),
      stderr: "",
      returnValue: null,
    },
  });
  const componentSubmitted = await publicClient.get(
    clientId,
    componentPublicId
  );
  assert.equal(componentSubmitted.requestId, componentPublicId);
  assert.equal(componentSubmitted.state, "queued");
  assert.equal(requests.length, 10);
  const componentExecution = requests[9]!;
  const componentNative = preparePinnedPython(
    componentExecution.code,
    componentExecution.document,
    componentExecution.resultMode,
    componentExecution.activateDocument,
    componentExecution.documentBinding,
    []
  );
  assert.equal(
    componentNative.sourceHash,
    createHash("sha256").update(componentExecution.code, "utf8").digest("hex")
  );
  assert.equal(
    componentNative.wireHash,
    createHash("sha256").update(componentNative.code, "utf8").digest("hex")
  );
  assert.match(componentExecution.code, /_cad_entities_component/);
  assert.match(componentExecution.code, /_cad_entity_component_box_snapshot/);
  assert.doesNotMatch(
    componentExecution.code,
    /_entity_inspect_component_shape|_cad_entity_native_body_snapshot|_cad_entity_native_edge_snapshot|_cad_entity_native_occurrence_snapshot|_cad_parameter_info|_cad_geometry|_CadQueryContext|_cad_entities_occurrence|_cad_entities_edge/
  );
  jobs.set(key(clientId, componentExecution.requestId), {
    ...jobs.get(key(clientId, componentExecution.requestId))!,
    state: "succeeded",
    result: { stdout: "complete", stderr: "", returnValue: null },
  });
  const componentFinished = await publicClient.get(clientId, componentPublicId);
  assert.equal(componentFinished.requestId, componentPublicId);
  assert.equal(componentFinished.state, "succeeded");
  assert.equal(requests.length, 10);
});
