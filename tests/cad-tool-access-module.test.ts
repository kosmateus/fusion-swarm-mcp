import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../src/cad/types";

const sourceRoot = path.resolve(__dirname, "../..");
const methods = loadCadMethodModules(
  path.resolve(__dirname, "../src/cad/methods")
);
const toolAccessMethods = methods.filter(
  ({ operation }) => operation === "tool.access"
);
const toolAccessMethod = toolAccessMethods[0];
assert.equal(toolAccessMethods.length, 1);
assert.ok(toolAccessMethod);

const document: DocumentPin = {
  name: "Tool access fixture",
  creationId: "tool-access-owned",
};
const baseInput = {
  schemaVersion: 1,
  tool: { diameter: "6 mm", length: "40 mm" },
  target: {
    origin: ["0 mm", "0 mm", "0 mm"],
    axis: [0, 0, 1],
    engagementDepth: "4 mm",
  },
  entry: { origin: ["0 mm", "0 mm", "30 mm"], direction: [0, 0, -1] },
};
const pointObstacle = {
  name: "rib",
  point: ["6 mm", "0 mm", "15 mm"],
  radius: "2 mm",
};
const boxObstacle = {
  name: "wall",
  box: {
    min: ["5 mm", "-2 mm", "10 mm"],
    max: ["7 mm", "2 mm", "20 mm"],
  },
};
const runtime = createCadRuntime({
  sourceRoot,
  methods: [toolAccessMethod],
});
const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "tool.access",
    data,
    document,
    requestId: "tool-access-offline",
  });

const inspectPayload = (code: string) => {
  const parsed = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast, json, sys

tree = ast.parse(sys.stdin.read())
functions = []
classes = {}
imports = []
typing_aliases = []
type_alias_tuple_lengths = {}
branches = {}
top_level_if_count = sum(
    1
    for node in tree.body
    if isinstance(node, ast.If)
    and not (isinstance(node.test, ast.Name) and node.test.id == "TYPE_CHECKING")
)

def visit(nodes):
    for node in nodes:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            functions.append(node.name)
            branches[node.name] = {
                "if": sum(isinstance(child, ast.If) for child in ast.walk(node)),
                "for": sum(isinstance(child, (ast.For, ast.AsyncFor)) for child in ast.walk(node)),
                "while": sum(isinstance(child, ast.While) for child in ast.walk(node)),
                "try": sum(isinstance(child, ast.Try) for child in ast.walk(node)),
            }
        elif isinstance(node, ast.ClassDef):
            classes[node.name] = {
                child.name: {
                    "stub": (
                        len(child.body) == 1
                        and isinstance(child.body[0], ast.Expr)
                        and isinstance(child.body[0].value, ast.Constant)
                        and child.body[0].value.value is Ellipsis
                    ),
                    "decorators": [
                        decorator.id if isinstance(decorator, ast.Name) else ast.dump(decorator)
                        for decorator in child.decorator_list
                    ],
                    "if": sum(isinstance(item, ast.If) for item in ast.walk(child)),
                    "for": sum(isinstance(item, (ast.For, ast.AsyncFor)) for item in ast.walk(child)),
                    "while": sum(isinstance(item, ast.While) for item in ast.walk(child)),
                    "try": sum(isinstance(item, ast.Try) for item in ast.walk(child)),
                }
                for child in node.body
                if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef))
            }
        elif isinstance(node, ast.If):
            if isinstance(node.test, ast.Name) and node.test.id == "TYPE_CHECKING":
                for child in node.body:
                    if isinstance(child, ast.Assign):
                        for target in child.targets:
                            if isinstance(target, ast.Name) and target.id.startswith("_ToolAccess"):
                                typing_aliases.append(target.id)
                                if (
                                    isinstance(child.value, ast.Subscript)
                                    and isinstance(child.value.slice, ast.Tuple)
                                    and isinstance(child.value.value, ast.Name)
                                    and child.value.value.id == "tuple"
                                ):
                                    type_alias_tuple_lengths[target.id] = len(
                                        child.value.slice.elts
                                    )
            visit(node.body)
            visit(node.orelse)
        elif isinstance(node, ast.Import):
            for name in node.names:
                imports.append(
                    "import " + name.name +
                    (" as " + name.asname if name.asname else "")
                )
        elif isinstance(node, ast.ImportFrom):
            for name in node.names:
                imports.append(
                    "from " + (node.module or "") + " import " + name.name +
                    (" as " + name.asname if name.asname else "")
                )

visit(tree.body)
print(json.dumps({
    "functions": sorted(functions),
    "classes": dict(sorted(classes.items())),
    "imports": sorted(imports),
    "typingAliases": sorted(typing_aliases),
    "typeAliasTupleLengths": dict(sorted(type_alias_tuple_lengths.items())),
    "branches": dict(sorted(branches.items())),
    "topLevelIfCount": top_level_if_count,
}))
`,
    ],
    { encoding: "utf8", input: code }
  );
  assert.equal(parsed.status, 0, parsed.stdout + parsed.stderr);
  return JSON.parse(parsed.stdout) as {
    readonly functions: string[];
    readonly classes: Record<
      string,
      Record<
        string,
        {
          readonly stub: boolean;
          readonly decorators: string[];
          readonly if: number;
          readonly for: number;
          readonly while: number;
          readonly try: number;
        }
      >
    >;
    readonly imports: string[];
    readonly typingAliases: string[];
    readonly typeAliasTupleLengths: Record<string, number>;
    readonly branches: Record<
      string,
      {
        readonly if: number;
        readonly for: number;
        readonly while: number;
        readonly try: number;
      }
    >;
    readonly topLevelIfCount: number;
  };
};

test("tool.access emits the exact helper, class, import, and branch closure per input", () => {
  const sharedFunctions = [
    "_cad_document_design",
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
    "_tool_access_contract",
    "_tool_access_geometry",
    "_tool_access_length",
    "_tool_access_point",
  ];
  const sharedClasses = {
    _CadPinDocument: {
      allDocumentReferences: {
        stub: true,
        decorators: ["property"],
        if: 0,
        for: 0,
        while: 0,
        try: 0,
      },
      creationId: {
        stub: true,
        decorators: ["property"],
        if: 0,
        for: 0,
        while: 0,
        try: 0,
      },
      name: {
        stub: true,
        decorators: ["property"],
        if: 0,
        for: 0,
        while: 0,
        try: 0,
      },
    },
    _CadPinDocumentReferences: {
      count: {
        stub: true,
        decorators: ["property"],
        if: 0,
        for: 0,
        while: 0,
        try: 0,
      },
    },
    _CadProducts: {
      itemByProductType: {
        stub: true,
        decorators: [],
        if: 0,
        for: 0,
        while: 0,
        try: 0,
      },
    },
    _ToolAccessUnitsManager: {
      evaluateExpression: {
        stub: true,
        decorators: [],
        if: 0,
        for: 0,
        while: 0,
        try: 0,
      },
      isValidExpression: {
        stub: true,
        decorators: [],
        if: 0,
        for: 0,
        while: 0,
        try: 0,
      },
    },
  };
  const sharedImports = [
    "from collections.abc import Callable",
    "from typing import TYPE_CHECKING",
    "from typing import Protocol as _CAD_PROTOCOL",
    "from typing import Protocol as _ToolAccessProtocol",
    "from typing import cast as _cad_document_cast",
    "from typing import cast as _tool_access_cast",
    "import adsk.core",
    "import adsk.fusion as _cad_document_fusion",
    "import json",
    "import math as _tool_access_math",
    "import re as _tool_access_re",
  ].sort();
  const expectedBranches = {
    _tool_access_contract: { if: 0, for: 0, while: 0, try: 0 },
    _tool_access_geometry: { if: 2, for: 0, while: 0, try: 0 },
    _tool_access_length: { if: 4, for: 0, while: 0, try: 0 },
    _tool_access_point: { if: 0, for: 0, while: 0, try: 0 },
  };
  const cases = [
    {
      name: "without obstacles",
      data: baseInput,
      expectedFunctions: [
        ...sharedFunctions,
        "_tool_access_result_no_obstacles",
      ],
      expectedImports: sharedImports,
      expectedTypingAliases: ["_ToolAccessGeometry"],
      expectedFunctionBranches: {
        ...expectedBranches,
        _tool_access_result_no_obstacles: {
          if: 0,
          for: 0,
          while: 0,
          try: 0,
        },
      },
    },
    {
      name: "point obstacles",
      data: { ...baseInput, obstacles: [pointObstacle] },
      expectedFunctions: [
        ...sharedFunctions,
        "_tool_access_point_obstacle_distance",
        "_tool_access_result_obstacles",
      ],
      expectedImports: [
        ...sharedImports,
        "from collections.abc import Callable as _ToolAccessCallable",
      ].sort(),
      expectedTypingAliases: ["_ToolAccessDistance", "_ToolAccessGeometry"],
      expectedFunctionBranches: {
        ...expectedBranches,
        _tool_access_point_obstacle_distance: {
          if: 0,
          for: 0,
          while: 0,
          try: 0,
        },
        _tool_access_result_obstacles: {
          if: 2,
          for: 2,
          while: 0,
          try: 0,
        },
      },
    },
    {
      name: "box obstacles",
      data: { ...baseInput, obstacles: [boxObstacle] },
      expectedFunctions: [
        ...sharedFunctions,
        "_tool_access_box_obstacle_distance",
        "_tool_access_result_obstacles",
      ],
      expectedImports: [
        ...sharedImports,
        "from collections.abc import Callable as _ToolAccessCallable",
      ].sort(),
      expectedTypingAliases: ["_ToolAccessDistance", "_ToolAccessGeometry"],
      expectedFunctionBranches: {
        ...expectedBranches,
        _tool_access_box_obstacle_distance: {
          if: 0,
          for: 0,
          while: 0,
          try: 0,
        },
        _tool_access_result_obstacles: {
          if: 2,
          for: 2,
          while: 0,
          try: 0,
        },
      },
    },
    {
      name: "mixed obstacle shapes",
      data: { ...baseInput, obstacles: [pointObstacle, boxObstacle] },
      expectedFunctions: [
        ...sharedFunctions,
        "_tool_access_box_obstacle_distance",
        "_tool_access_point_obstacle_distance",
        "_tool_access_result_obstacles",
      ],
      expectedImports: [
        ...sharedImports,
        "from collections.abc import Callable as _ToolAccessCallable",
      ].sort(),
      expectedTypingAliases: ["_ToolAccessDistance", "_ToolAccessGeometry"],
      expectedFunctionBranches: {
        ...expectedBranches,
        _tool_access_box_obstacle_distance: {
          if: 0,
          for: 0,
          while: 0,
          try: 0,
        },
        _tool_access_point_obstacle_distance: {
          if: 0,
          for: 0,
          while: 0,
          try: 0,
        },
        _tool_access_result_obstacles: {
          if: 2,
          for: 2,
          while: 0,
          try: 0,
        },
      },
    },
  ];
  const expectedWithoutObstacles = [
    ...sharedFunctions,
    "_tool_access_result_no_obstacles",
  ].sort();
  const expectedTypeAliasTupleLengths = { _ToolAccessGeometry: 6 };

  for (const {
    name,
    data,
    expectedFunctions,
    expectedImports,
    expectedTypingAliases,
    expectedFunctionBranches,
  } of cases) {
    const prepared = prepare(data);
    const code = prepared.request.code;
    assert.deepEqual(prepared.request.document, document, name);
    assert.equal(prepared.request.resultMode, "none", name);
    assert.equal(prepared.request.activateDocument, false, name);
    assert.equal(prepared.request.documentBinding, "__swarm_document__", name);
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(code, "utf8").digest("hex"),
      name
    );
    const structure = inspectPayload(code);
    assert.deepEqual(
      structure.functions,
      expectedFunctions.slice().sort(),
      `${name}: functions`
    );
    assert.deepEqual(
      structure.classes,
      sharedClasses,
      `${name}: class methods`
    );
    assert.deepEqual(structure.imports, expectedImports, `${name}: imports`);
    assert.deepEqual(
      structure.typingAliases,
      expectedTypingAliases,
      `${name}: type aliases`
    );
    assert.deepEqual(
      structure.typeAliasTupleLengths,
      expectedTypeAliasTupleLengths,
      `${name}: type alias shape`
    );
    assert.deepEqual(
      Object.fromEntries(
        Object.keys(expectedFunctionBranches)
          .sort()
          .map((symbol) => [symbol, structure.branches[symbol]])
      ),
      expectedFunctionBranches,
      `${name}: function control flow`
    );
    assert.equal(structure.topLevelIfCount, 1, `${name}: wrapper guards`);
    if (name === "without obstacles")
      assert.doesNotMatch(
        code,
        /samples|point_obstacle_distance|box_obstacle_distance/
      );
    else if (name === "point obstacles")
      assert.doesNotMatch(code, /box_obstacle_distance/);
    else if (name === "box obstacles")
      assert.doesNotMatch(code, /point_obstacle_distance/);
    assert.doesNotMatch(
      code,
      /assembly_sequence|service_path_check|fixture_access|_SequenceFeature|_outline2|_feature\(/
    );
  }

  const missingDependency: CadMethodModule = {
    ...toolAccessMethod,
    definitions: toolAccessMethod.definitions.filter(
      ({ symbol }) => symbol !== "_tool_access_point"
    ),
  };
  assert.throws(
    () =>
      createCadRuntime({ sourceRoot, methods: [missingDependency] }).prepare({
        operation: "tool.access",
        data: baseInput,
        document,
      }),
    /Missing payload definition: _tool_access_point/
  );

  const originalRoots = toolAccessMethod.roots;
  const originalConditions = toolAccessMethod.conditions;
  const unnecessaryDependency: CadMethodModule = {
    ...toolAccessMethod,
    roots: (input: CadMethodBuildInput) => [
      ...(typeof originalRoots === "function"
        ? originalRoots(input)
        : originalRoots),
      "_tool_access_result_obstacles",
      "_tool_access_point_obstacle_distance",
      "_tool_access_box_obstacle_distance",
    ],
    conditions: (input: CadMethodBuildInput) => ({
      ...(typeof originalConditions === "function"
        ? originalConditions(input)
        : originalConditions),
      toolAccessPointObstacles: true,
      toolAccessBoxObstacles: true,
    }),
  };
  const overpacked = createCadRuntime({
    sourceRoot,
    methods: [unnecessaryDependency],
  }).prepare({
    operation: "tool.access",
    data: baseInput,
    document,
  });
  const overpackedFunctions = inspectPayload(overpacked.request.code).functions;
  assert.deepEqual(
    overpackedFunctions,
    [
      ...expectedWithoutObstacles,
      "_tool_access_box_obstacle_distance",
      "_tool_access_point_obstacle_distance",
      "_tool_access_result_obstacles",
    ].sort()
  );
  assert.throws(
    () => assert.deepEqual(overpackedFunctions, expectedWithoutObstacles),
    assert.AssertionError
  );
  assert.ok(
    Buffer.byteLength(prepare(baseInput).request.code, "utf8") <
      Buffer.byteLength(overpacked.request.code, "utf8"),
    "per-input selection must reduce the full helper-family payload"
  );
});
