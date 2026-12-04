import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import type { ExecuteRequest, JsonValue } from "../src/contracts";
import {
  cadObservedChildRequestId,
  type CadObservedStep,
  type CadObservedRoot,
} from "../src/cad/observed-advance";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import { createCadObservedEntityStatsPlanner } from "../src/cad/observed-entity-stats";
import { cadMethod } from "../src/cad/methods/entity-stats";
import { capabilityInventory } from "../src/catalog/inventory";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const python =
  process.env["REFERENCE_TEST_PYTHON"] ??
  process.env["FMCAD_REFERENCE_PYTHON"] ??
  process.env["FMCAD_PYTHON"] ??
  "python3";
const fixture = path.resolve(
  "tests/fixtures/cad-entity-stats-observed-fake-sdk.py"
);
const input: JsonValue = {
  kind: "edge",
  filters: { length: { max: "1 mm" } },
  expect: { min: 0 },
  groupBy: ["body", "geometry"],
};
const bodyInput: JsonValue = { kind: "body" };
const descriptionProfileInputs = [
  {
    name: "component",
    data: {
      kind: "component",
      filters: { name: "Qualification Component" },
      expect: { min: 1 },
    },
  },
  {
    name: "occurrence",
    data: {
      kind: "occurrence",
      filters: { name: "Qualification Component:1" },
      expect: { min: 1 },
    },
  },
  {
    name: "parameter-numeric",
    data: {
      kind: "parameter",
      filters: { name: "swarm_qualification_numeric" },
      expect: { min: 1 },
    },
  },
  {
    name: "parameter-text",
    data: {
      kind: "parameter",
      filters: { name: "swarm_qualification_text" },
      expect: { min: 1 },
    },
  },
] as const;
const expectedBodyPayload = {
  classes: {
    _CadDocumentContext: ["__init__", "assert_identity"],
    _CadRootBodyContext: ["ref"],
  },
  typeAliases: [],
  typeVariables: [],
};
const expectedNamedProfilePayload = {
  classes: {
    CadContext: ["__init__", "assert_identity"],
  },
  typeAliases: [],
  typeVariables: [],
};
const expectedParameterProfilePayload = {
  classes: {
    _EntityStatsParameterContext: ["__init__", "assert_identity"],
  },
  typeAliases: [],
  typeVariables: [],
};
const rootFor = (data: JsonValue = input): CadObservedRoot => ({
  clientId: "offline-entity-stats",
  requestId: "edge-fixture",
  buildId: "offline-build-entity-stats",
  input: {
    operation: "entity.stats",
    document: {
      name: "Observed entity stats",
      creationId: "fake-edge-document",
    },
    data,
  },
});

const createPlanner = (root: CadObservedRoot) =>
  createCadObservedEntityStatsPlanner({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });

const runFake = (
  code: string,
  options: Readonly<Record<string, unknown>> = {}
): string => {
  const result = spawnSync(python, ["-I", "-S", "-B", fixture], {
    encoding: "utf8",
    input: `${JSON.stringify(options)}\n${code}`,
  });
  assert.ifError(result.error);
  if (result.status !== 0)
    throw new Error(`${result.stdout}\n${result.stderr}`);
  return result.stdout.trim();
};

const inspectPreparedPayload = (
  code: string
): {
  classes: Record<string, string[]>;
  typeAliases: string[];
  typeVariables: string[];
} => {
  const result = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "classes = {node.name: [item.name for item in node.body if isinstance(item, ast.FunctionDef)] for node in ast.walk(tree) if isinstance(node, ast.ClassDef)}",
        "aliases = sorted(node.target.id for node in ast.walk(tree) if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and ast.unparse(node.annotation) == 'TypeAlias')",
        "typevars = sorted(target.id for node in ast.walk(tree) if isinstance(node, ast.Assign) and isinstance(node.value, ast.Call) and ast.unparse(node.value.func) in ('TypeVar', '_CAD_TYPEVAR') for target in node.targets if isinstance(target, ast.Name))",
        "print(json.dumps({'classes': classes, 'typeAliases': aliases, 'typeVariables': typevars}))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout) as {
    classes: Record<string, string[]>;
    typeAliases: string[];
    typeVariables: string[];
  };
};

const inspectPreparedTopLevelFunctions = (code: string): string[] => {
  const result = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "print(json.dumps(sorted(node.name for node in tree.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)))))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout) as string[];
};

const inspectPreparedTopLevelFunctionBody = (
  code: string,
  functionName: string
): string => {
  const result = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        `function = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == ${JSON.stringify(functionName)})`,
        "print(ast.unparse(function))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout.trim();
};

const inspectPreparedImports = (
  code: string
): Array<{ name: string; asname: string | null }> => {
  const result = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "imports = [",
        "    {'name': alias.name, 'asname': alias.asname}",
        "    for node in tree.body if isinstance(node, ast.Import)",
        "    for alias in node.names",
        "]",
        "print(json.dumps(imports))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout) as Array<{
    name: string;
    asname: string | null;
  }>;
};

const assertNamedProfileMetadata = (
  code: string,
  method: string,
  limitation: string
): void => {
  const methods = [
    "current native component identity and bounding box",
    "current native occurrence identity, transform and bounding box",
    "current native parameter expression, value and metadata",
  ];
  const limitations = [
    "Re-run after component or topology changes; no native selection rule is stored.",
    "Re-run after occurrence, pose, or topology changes; no native selection rule is stored.",
    "Re-run after parameter changes; no native selection rule is stored.",
  ];
  assert.deepEqual(
    methods.filter((value) => code.includes(value)),
    [method]
  );
  assert.deepEqual(
    limitations.filter((value) => code.includes(value)),
    [limitation]
  );
  assert.doesNotMatch(code, /\bkind = data\.get\(['"]kind['"]\)/);
  assert.doesNotMatch(code, /\bif kind ==|\belif kind ==/);
};

const assertEdgeImportsMinimal = (code: string): void => {
  const imports = inspectPreparedImports(code);
  assert.ok(
    imports.some(
      ({ name, asname }) =>
        name === "adsk.fusion" && asname === "_cad_document_fusion"
    )
  );
  assert.ok(imports.some(({ name }) => name === "adsk.core"));
  assert.equal(
    imports.some(
      ({ name, asname }) => name === "adsk.fusion" && asname === null
    ),
    false
  );
};

const assertEdgeVerifierGuards = (code: string): void => {
  const verifier = inspectPreparedTopLevelFunctionBody(
    code,
    "_entity_stats_assert_observed_edges"
  );
  assert.match(
    verifier,
    /if candidate_count != observed_candidate_count or len\(matches\) != len\(observed\):/
  );
  assert.equal(verifier.match(/len\(matches\) != len\(observed\)/g)?.length, 1);
  assert.match(verifier, /resolved != edge/);
  assert.match(verifier, /assemblyContext/);
};

const expectedNamedProfileFunctions = (
  kind: "component" | "occurrence" | "parameter",
  final: boolean,
  parameterType?: "numeric" | "text"
): string[] => {
  const functions = [
    "_cad_document_design",
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
    "_entity_count",
    "_entity_count_interval_entries",
    "_entity_count_interval_min",
    "_entity_in",
    "_entity_input_keys",
    "_entity_json_object",
    "_entity_name_filter",
    "_entity_name_matches",
    "_entity_name_reasons",
    "_entity_object",
    `_entity_stats_${kind === "component" ? "query_component" : kind === "occurrence" ? "query_occurrence" : "query_parameter"}`,
    `_entity_stats_${kind === "component" ? "observe_components" : kind === "occurrence" ? "observe_occurrences" : "observe_parameters"}`,
    `_entity_stats_${kind === "component" ? "component_reference" : kind === "occurrence" ? "occurrence_reference" : "parameter_reference"}`,
  ];
  if (kind === "component")
    functions.push("_component_global_candidates", "_component_query_identity");
  if (kind === "occurrence")
    functions.push(
      "_cad_entities_occurrence",
      "_entity_stats_component_reference"
    );
  if (kind === "parameter") functions.push("_cad_entities_parameter");
  if (final)
    functions.push(
      "_entity_statistics_missing",
      "_entity_stats_build_named_profile_result",
      kind === "component"
        ? "_cad_entity_component_box_snapshot"
        : kind === "occurrence"
          ? "_entity_stats_occurrence_description"
          : parameterType === "text"
            ? "_entity_stats_text_parameter_description"
            : "_entity_stats_numeric_parameter_description"
    );
  return functions.sort();
};

type ContextConstructorSummary = {
  args: string[];
  targets: string[];
  branches: string[];
  lambdas: string[];
  calls: string[];
  functions: string[];
};

const inspectPreparedContextPayload = (
  request: ExecuteRequest,
  contextClassName = "CadContext"
): {
  caller: ContextConstructorSummary;
  nativeCaller: ContextConstructorSummary;
} => {
  const native = preparePinnedPython(
    request.code,
    request.document,
    request.resultMode,
    request.activateDocument,
    request.documentBinding
  );
  assert.equal(
    native.sourceHash,
    createHash("sha256").update(request.code, "utf8").digest("hex")
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  const result = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-c",
      [
        "import ast, json, sys",
        "wire = json.loads(sys.stdin.read())",
        "native_tree = ast.parse(wire['native'])",
        "compile_call = next(node for node in ast.walk(native_tree) if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'compile' and len(node.args) >= 2 and isinstance(node.args[1], ast.Constant) and node.args[1].value == '<swarm-caller>')",
        "native_caller = ast.literal_eval(compile_call.args[0])",
        "def inspect(source):",
        "    tree = ast.parse(source)",
        `    context = next(node for node in tree.body if isinstance(node, ast.ClassDef) and node.name == ${JSON.stringify(contextClassName)})`,
        "    init = next(node for node in context.body if isinstance(node, ast.FunctionDef) and node.name == '__init__')",
        "    args = [argument.arg for argument in init.args.posonlyargs + init.args.args if argument.arg != 'self']",
        "    targets = sorted(ast.unparse(target) for node in ast.walk(init) if isinstance(node, ast.Assign) for target in node.targets)",
        "    targets += sorted(ast.unparse(node.target) for node in ast.walk(init) if isinstance(node, ast.AnnAssign))",
        "    branches = sorted(ast.unparse(node.test) for node in ast.walk(init) if isinstance(node, ast.If))",
        "    lambdas = sorted(ast.unparse(node) for node in ast.walk(tree) if isinstance(node, ast.Lambda))",
        "    calls = sorted(ast.unparse(node) for node in ast.walk(tree) if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in ('CadContext', '_CadQueryContext', '_EntityStatsParameterContext'))",
        "    functions = sorted(node.name for node in tree.body if isinstance(node, ast.FunctionDef))",
        "    return {'args': args, 'targets': sorted(targets), 'branches': branches, 'lambdas': lambdas, 'calls': calls, 'functions': functions}",
        "print(json.dumps({'callerMatchesNative': native_caller == wire['caller'], 'caller': inspect(wire['caller']), 'nativeCaller': inspect(native_caller)}))",
      ].join("\n"),
    ],
    {
      encoding: "utf8",
      input: JSON.stringify({ caller: request.code, native: native.code }),
    }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const inspected = JSON.parse(result.stdout) as {
    callerMatchesNative: boolean;
    caller: ContextConstructorSummary;
    nativeCaller: ContextConstructorSummary;
  };
  assert.equal(inspected.callerMatchesNative, true);
  assert.deepEqual(inspected.nativeCaller, inspected.caller);
  return {
    caller: inspected.caller,
    nativeCaller: inspected.nativeCaller,
  };
};

const assertContextCallbacksOmitted = (request: ExecuteRequest): void => {
  const inspected = inspectPreparedContextPayload(request);
  const scopeReadsContextFields =
    /getattr\(ctx, ['"](?:component|occurrence)['"]\)|ctx\.(?:component|occurrence)\b/.test(
      request.code
    );
  const scopeTracked = request.code.includes("track_reference_scope");
  assert.equal(scopeTracked, scopeReadsContextFields);
  const contextCall = request.code.match(
    /(?:_CadQueryContext|CadContext)\(doc, design\)/
  )?.[0];
  assert.ok(contextCall);
  for (const { args, targets, branches, lambdas, calls, functions } of [
    inspected.caller,
    inspected.nativeCaller,
  ]) {
    assert.deepEqual(
      {
        args,
        targets,
        branches,
        lambdas,
        calls,
        hasUnavailableResolver: functions.includes(
          "_entity_stats_unavailable_reference"
        ),
      },
      {
        args: scopeTracked
          ? ["doc", "design", "track_reference_scope"]
          : ["doc", "design"],
        targets: scopeTracked
          ? [
              "self._document_creation_id",
              "self.component",
              "self.design",
              "self.doc",
              "self.occurrence",
              "self.root",
            ]
          : [
              "self._document_creation_id",
              "self.design",
              "self.doc",
              "self.root",
            ],
        branches: scopeTracked
          ? ["track_reference_scope is not None and track_reference_scope"]
          : [],
        lambdas: [],
        calls: [contextCall],
        hasUnavailableResolver: false,
      }
    );
  }
  assert.doesNotMatch(
    request.code,
    /basic_reference_(?:resolver|serializer|aliases)/
  );
  assert.doesNotMatch(
    request.code,
    /track_profile_selections|_profile_selections/
  );
  if (scopeTracked) {
    assert.match(request.code, /track_reference_scope/);
    assert.match(request.code, /self\.(?:component|occurrence)\s*=/);
  } else {
    assert.doesNotMatch(request.code, /track_reference_scope/);
    assert.doesNotMatch(request.code, /self\.(?:component|occurrence)\s*=/);
  }
};

const assertParameterContextMinimal = (request: ExecuteRequest): void => {
  const inspected = inspectPreparedContextPayload(
    request,
    "_EntityStatsParameterContext"
  );
  const contextCall = request.code.match(
    /_EntityStatsParameterContext\(doc, design\)/
  )?.[0];
  assert.ok(contextCall);
  for (const { args, targets, branches, lambdas, calls, functions } of [
    inspected.caller,
    inspected.nativeCaller,
  ]) {
    assert.deepEqual(
      {
        args,
        targets,
        branches,
        lambdas,
        calls,
        hasUnavailableResolver: functions.includes(
          "_entity_stats_unavailable_reference"
        ),
      },
      {
        args: ["doc", "design"],
        targets: ["self._document_creation_id", "self.design", "self.doc"],
        branches: [],
        lambdas: [],
        calls: [contextCall],
        hasUnavailableResolver: false,
      }
    );
  }
  assert.deepEqual(
    inspectPreparedPayload(request.code),
    expectedParameterProfilePayload
  );
  assert.doesNotMatch(request.code, /self\.root|design\.rootComponent/);
  assert.doesNotMatch(request.code, /^import adsk\.fusion\s*$/m);
  assert.doesNotMatch(
    request.code,
    /basic_reference_(?:resolver|serializer|aliases)/
  );
};

const assertDetachedPrelude = (prepared: CadObservedStep["prepared"]): void => {
  const prelude = prepared.typeCheckPrelude;
  if (typeof prelude !== "string" || !prelude.trim())
    throw new Error(
      "Observed source plan must have a detached type-check prelude."
    );
  assert.equal(prepared.request.code.includes(prelude), false);
};

const hostOnlyTyping =
  /\b(?:TYPE_CHECKING|Protocol|TypeAlias|TypeVar|Generic|TypedDict)\b|^[ \t]*class (?:_CadPinDocument(?:References)?|_CadPinFileDataFile|_CadPinVersionDataFile|_CadPinDocumentT|_CadPinApplicationT|_CadPinDocuments|_CadPinApplication|_CadPinFileIdDocument|_CadPinVersionDocument|_CadDataFile|_CadProducts|_CadDocument|_CadDocuments|_CadApplication|_CadItem(?:Co|Collection)?|_EntityQuantity|CadContext(?:Scope|Root|Design|Proxy|Entities|ProfileSelection|PhysicalName|ProxyName|Name|Token|Profile|Runtime)Interface)\b/m;

const assertNoShippedHostTyping = (
  prepared: CadObservedStep["prepared"]
): void => {
  const { request } = prepared;
  const native = preparePinnedPython(
    request.code,
    request.document,
    request.resultMode,
    request.activateDocument,
    request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  assert.doesNotMatch(request.code, hostOnlyTyping, "Caller code");
  assert.doesNotMatch(native.code, hostOnlyTyping, "Native code");
};

const strictAdmit = async (
  admission: ReturnType<typeof createPythonAdmission>,
  prepared: CadObservedStep["prepared"]
): Promise<void> => {
  const { request } = prepared;
  const native = preparePinnedPython(
    request.code,
    request.document,
    request.resultMode,
    request.activateDocument,
    request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const certificate = await admission.check(
    admission.prepare(native.admissionCode)
  );
  certificate.fence(native.admissionCode);
};

const jsonResult = (stdout: string): JsonValue => ({
  stdout,
  stderr: "",
  returnValue: null,
});

const isRecord = (value: JsonValue): value is Record<string, JsonValue> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const bodyStatisticsOracle = (): JsonValue => {
  const oracle = path.resolve("tests/fixtures/entity-stats-test.py");
  const code = [
    "import importlib.util, json",
    `spec = importlib.util.spec_from_file_location('entity_stats_oracle', ${JSON.stringify(oracle)})`,
    "module = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(module)",
    "context = module.QUERY.Context()",
    "context.doc.name = 'Observed entity stats'",
    "context.doc.creationId = 'fake-edge-document'",
    "context.doc.dataFile = None",
    "context.body.area = 12.5",
    "context.body.volume = 7.25",
    "result = module.namespace['entity_stats'](context, {'kind': 'body'})",
    "print(json.dumps(result, sort_keys=True))",
  ].join("\n");
  const result = spawnSync(python, ["-I", "-S", "-c", code], {
    encoding: "utf8",
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout) as JsonValue;
};

const observationFor = (root: CadObservedRoot): JsonValue => {
  const planner = createPlanner(root);
  const step = planner.next(root, []);
  assert.equal(step.kind, "observe");
  assert.equal(
    step.prepared.request.requestId,
    cadObservedChildRequestId(root, 0)
  );
  assert.equal(
    step.prepared.sourceHash,
    createHash("sha256").update(step.prepared.request.code).digest("hex")
  );
  return jsonResult(runFake(step.prepared.request.code));
};

test("the public entity.stats cadMethod registers its source-free planner", () => {
  assert.equal(cadMethod.operation, "entity.stats");
  assert.ok(
    capabilityInventory.some(({ item }) => item.id === cadMethod.operation)
  );
  assert.equal(typeof cadMethod.createObservedPlanner, "function");
  const root = rootFor();
  const planner = cadMethod.createObservedPlanner!({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const first = planner.next(root, []);
  assert.equal(first.kind, "observe");
  assert.match(first.prepared.request.code, /_reference_query_query_for_plan/);
  assert.doesNotMatch(first.prepared.request.code, /def _entity_query\(/);
  assert.equal(
    first.prepared.sourceHash,
    createHash("sha256").update(first.prepared.request.code).digest("hex")
  );
});

test("the public entity.stats planner selects a native body query closure", () => {
  const root = rootFor(bodyInput);
  const planner = cadMethod.createObservedPlanner!({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const query = planner.next(root, []);
  assert.equal(query.kind, "observe");
  assert.match(
    query.prepared.request.code,
    /def _reference_query_candidates_body\(/
  );
  assert.match(
    query.prepared.request.code,
    /def _cad_entity_candidate_bodies\(/
  );
  assert.doesNotMatch(query.prepared.request.code, /def _entity_query\(/);
  assert.doesNotMatch(query.prepared.request.code, /def _entity_describe\(/);
  assert.doesNotMatch(
    query.prepared.request.code,
    /def _cad_entity_native_body_snapshot\(/
  );
  assert.doesNotMatch(query.prepared.request.code, /_entity_neighbors/);
  assert.deepEqual(
    inspectPreparedPayload(query.prepared.request.code),
    expectedBodyPayload
  );
});

test("the public entity.stats planner selects the v3 component name-query profile", () => {
  const profile = descriptionProfileInputs[0]!;
  const root = rootFor(profile.data);
  const planner = cadMethod.createObservedPlanner!({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const query = planner.next(root, []);
  assert.equal(query.kind, "observe");
  assert.equal(
    query.prepared.request.requestId,
    cadObservedChildRequestId(root, 0)
  );
  assert.match(query.prepared.request.code, /filters/);
  assert.match(query.prepared.request.code, /'name'/);
  assert.doesNotMatch(JSON.stringify(profile.data), /"ref"\s*:/);
  assert.doesNotMatch(query.prepared.request.code, /def _entity_query\(/);
  assert.doesNotMatch(query.prepared.request.code, /def _entity_describe\(/);
});

test("component stats preserve the named query result with only its prepared profile payload", async () => {
  const root = rootFor(descriptionProfileInputs[0]!.data);
  const planner = createPlanner(root);
  const query = planner.next(root, []);
  assert.equal(query.kind, "observe");
  const queryCode = query.prepared.request.code;
  assertDetachedPrelude(query.prepared);
  assertNoShippedHostTyping(query.prepared);
  assertContextCallbacksOmitted(query.prepared.request);
  assert.deepEqual(
    inspectPreparedPayload(queryCode),
    expectedNamedProfilePayload
  );
  assert.deepEqual(
    inspectPreparedTopLevelFunctions(queryCode),
    expectedNamedProfileFunctions("component", false)
  );
  assert.doesNotMatch(queryCode, /_cad_entity_component_box_snapshot/);
  assert.doesNotMatch(queryCode, /_entity_statistics_missing/);
  assert.doesNotMatch(queryCode, /_entity_stat_(?:radius|length|area|volume)/);
  assertContextCallbacksOmitted(query.prepared.request);

  const queryObservation = jsonResult(runFake(queryCode));
  const final = planner.next(root, [queryObservation]);
  assert.equal(final.kind, "execute");
  assertDetachedPrelude(final.prepared);
  assertNoShippedHostTyping(final.prepared);
  const finalCode = final.prepared.request.code;
  assert.deepEqual(
    inspectPreparedPayload(finalCode),
    expectedNamedProfilePayload
  );
  assert.deepEqual(
    inspectPreparedTopLevelFunctions(finalCode),
    expectedNamedProfileFunctions("component", true)
  );
  assertNamedProfileMetadata(
    finalCode,
    "current native component identity and bounding box",
    "Re-run after component or topology changes; no native selection rule is stored."
  );
  assert.match(finalCode, /def _cad_entity_component_box_snapshot\(/);
  assert.match(finalCode, /def _entity_statistics_missing\(/);
  assert.doesNotMatch(finalCode, /def _reference_query_query_for_plan\(/);
  assert.doesNotMatch(finalCode, /def _entity_query\(/);
  assert.doesNotMatch(
    finalCode,
    /def _entity_stat_(?:radius|length|area|volume)\(/
  );
  assert.doesNotMatch(finalCode, /_cad_entity_native_occurrence_snapshot/);
  assertContextCallbacksOmitted(final.prepared.request);

  const admission = createPythonAdmission({
    pythonExecutable: python,
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await strictAdmit(admission, query.prepared);
  await strictAdmit(admission, final.prepared);

  const result = JSON.parse(runFake(finalCode)) as {
    candidateCount: number;
    count: number;
    entities: Array<Record<string, unknown>>;
    expect: Record<string, unknown>;
    refs: Array<Record<string, unknown>>;
    rejected: Array<{ reasons: string[]; ref: Record<string, unknown> }>;
    statistics: Record<string, Record<string, unknown>>;
    success: boolean;
    status: string;
    provenance: { query: Record<string, unknown> };
    method: string;
    limitations: string[];
  };
  assert.equal(result.success, true);
  assert.equal(result.status, "pass");
  assert.equal(result.count, 1);
  assert.equal(result.candidateCount, 2);
  assert.deepEqual(result.expect, { min: 1, max: null, passed: true });
  assert.deepEqual(result.refs, [
    {
      token: "component-1",
      kind: "component",
      name: "Qualification Component",
    },
  ]);
  assert.deepEqual(result.entities, [
    {
      token: "component-1",
      kind: "component",
      name: "Qualification Component",
      objectType: "adsk::fusion::Component",
      isValid: true,
      boundingBox: {
        min: [0, 0, 0],
        max: [1, 0, 0],
        units: "cm",
      },
    },
  ]);
  assert.deepEqual(result.rejected, [
    {
      ref: { kind: "component", name: "root" },
      reasons: ["name"],
    },
  ]);
  assert.equal(result.statistics["radius"]?.["missing"], 1);
  assert.equal(result.statistics["length"]?.["missing"], 1);
  assert.equal(result.statistics["area"]?.["missing"], 1);
  assert.equal(result.statistics["volume"]?.["missing"], 1);
  assert.equal(
    result.method,
    "current native component identity and bounding box"
  );
  assert.deepEqual(result.limitations, [
    "Re-run after component or topology changes; no native selection rule is stored.",
  ]);
  assert.deepEqual(result.provenance.query, descriptionProfileInputs[0]!.data);
});

test("occurrence and numeric/text parameter stats emit only their guarded description profile", async () => {
  const admission = createPythonAdmission({
    pythonExecutable: python,
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const cases = [
    {
      input: descriptionProfileInputs[1]!.data,
      descriptor: "_entity_stats_occurrence_description",
      forbidden: [
        "_cad_entity_component_box_snapshot",
        "_cad_entity_native_occurrence_snapshot",
        "_cad_entity_parameter_description",
        "_entity_stats_numeric_parameter_description",
        "_entity_stats_text_parameter_description",
        "_cad_entity_native_edge_snapshot",
        "_cad_entity_native_body_snapshot",
        "_cad_parameter_snapshot",
      ],
      entity: {
        token: "occurrence-1",
        kind: "occurrence",
        name: "Qualification Component:1",
        component: {
          token: "component-1",
          kind: "component",
          name: "Qualification Component",
        },
        path: "Qualification Component:1",
        objectType: "adsk::fusion::Occurrence",
        isValid: true,
        isVisible: true,
        boundingBox: {
          min: [0, 0, 0],
          max: [1, 0, 0],
          units: "cm",
        },
        transform: {
          type: "Matrix3D",
          matrix: [1, 0, 0, 0.5, 0, 1, 0, -0.25, 0, 0, 1, 1, 0, 0, 0, 1],
        },
      },
      method: "current native occurrence identity, transform and bounding box",
      limitations: [
        "Re-run after occurrence, pose, or topology changes; no native selection rule is stored.",
      ],
    },
    {
      input: descriptionProfileInputs[2]!.data,
      descriptor: "_entity_stats_numeric_parameter_description",
      forbidden: [
        "_cad_entity_component_box_snapshot",
        "_cad_entity_native_occurrence_snapshot",
        "_cad_entity_parameter_description",
        "_entity_stats_text_parameter_description",
        "_cad_entity_native_edge_snapshot",
        "_cad_entity_native_body_snapshot",
        "_cad_parameter_snapshot",
        "_cad_parameter_snapshot_record",
      ],
      entity: {
        token: "parameter-numeric",
        kind: "parameter",
        name: "swarm_qualification_numeric",
        objectType: "adsk::fusion::UserParameter",
        isValid: true,
        expression: "1.25 cm",
        unit: "cm",
        value: 1.25,
        valueType: "numeric",
        valueUnits: "Fusion internal units (cm, rad, kg, s)",
        comment: "Owned numeric profile fixture",
        metadata: { fixture: "description-profiles-v3", number: 7 },
      },
      method: "current native parameter expression, value and metadata",
      limitations: [
        "Re-run after parameter changes; no native selection rule is stored.",
      ],
    },
    {
      input: descriptionProfileInputs[3]!.data,
      descriptor: "_entity_stats_text_parameter_description",
      forbidden: [
        "_cad_entity_component_box_snapshot",
        "_cad_entity_native_occurrence_snapshot",
        "_cad_entity_parameter_description",
        "_entity_stats_numeric_parameter_description",
        "_cad_entity_native_edge_snapshot",
        "_cad_entity_native_body_snapshot",
        "_cad_parameter_snapshot",
        "_cad_parameter_snapshot_record",
      ],
      entity: {
        token: "parameter-text",
        kind: "parameter",
        name: "swarm_qualification_text",
        objectType: "adsk::fusion::UserParameter",
        isValid: true,
        expression: "'Swarm profile fixture'",
        unit: "Text",
        value: "Swarm profile fixture",
        valueType: "text",
        valueUnits: null,
        comment: "Owned text profile fixture",
        metadata: {},
      },
      method: "current native parameter expression, value and metadata",
      limitations: [
        "Re-run after parameter changes; no native selection rule is stored.",
      ],
    },
  ] as const;
  for (const profile of [...cases.slice(1), cases[0]]) {
    const root = rootFor(profile.input);
    const planner = createPlanner(root);
    const query = planner.next(root, []);
    assert.equal(query.kind, "observe");
    const queryCode = query.prepared.request.code;
    assertDetachedPrelude(query.prepared);
    assertNoShippedHostTyping(query.prepared);
    if (profile.entity.kind === "parameter")
      assertParameterContextMinimal(query.prepared.request);
    else assertContextCallbacksOmitted(query.prepared.request);
    assert.deepEqual(
      inspectPreparedPayload(queryCode),
      profile.entity.kind === "parameter"
        ? expectedParameterProfilePayload
        : expectedNamedProfilePayload
    );
    assert.deepEqual(
      inspectPreparedTopLevelFunctions(queryCode),
      expectedNamedProfileFunctions(profile.entity.kind, false)
    );
    assert.doesNotMatch(
      queryCode,
      /_cad_entity_(?:component_box|native_occurrence|parameter)_/
    );
    assert.doesNotMatch(
      queryCode,
      /_entity_statistics_missing|_entity_stat_(?:radius|length|area|volume)/
    );
    assert.doesNotMatch(
      queryCode,
      /def _entity_query\(|def _entity_describe\(|def _reference_query_query_for_plan\(/
    );
    for (const absent of profile.forbidden)
      assert.doesNotMatch(queryCode, new RegExp(absent));
    await strictAdmit(admission, query.prepared);

    const observation = jsonResult(runFake(queryCode));
    const final = planner.next(root, [observation]);
    assert.equal(final.kind, "execute");
    assertDetachedPrelude(final.prepared);
    assertNoShippedHostTyping(final.prepared);
    const finalCode = final.prepared.request.code;
    assert.deepEqual(
      inspectPreparedPayload(finalCode),
      profile.entity.kind === "parameter"
        ? expectedParameterProfilePayload
        : expectedNamedProfilePayload
    );
    assert.deepEqual(
      inspectPreparedTopLevelFunctions(finalCode),
      expectedNamedProfileFunctions(
        profile.entity.kind,
        true,
        "valueType" in profile.entity ? profile.entity.valueType : undefined
      )
    );
    assertNamedProfileMetadata(
      finalCode,
      profile.method,
      profile.limitations[0]
    );
    assert.match(finalCode, new RegExp(`def ${profile.descriptor}\\(`));
    assert.match(finalCode, /def _entity_statistics_missing\(/);
    assert.doesNotMatch(
      finalCode,
      /def _entity_query\(|def _entity_describe\(|def _reference_query_query_for_plan\(/
    );
    if (profile.entity.kind === "occurrence") {
      assert.match(queryCode, /boundingBoxType/);
      assert.match(queryCode, /transformType/);
      assert.doesNotMatch(
        finalCode,
        /result\['(?:boundingBox|transform)'\]\s*=\s*None/
      );
    } else if (
      "valueType" in profile.entity &&
      profile.entity.valueType === "numeric"
    ) {
      assert.doesNotMatch(finalCode, /parameter\.textValue/);
      assert.match(finalCode, /parameter\.value\b/);
      assert.doesNotMatch(finalCode, /_cad_parameter_snapshot/);
    } else if (
      "valueType" in profile.entity &&
      profile.entity.valueType === "text"
    ) {
      assert.doesNotMatch(finalCode, /parameter\.value\b/);
      assert.match(finalCode, /parameter\.textValue/);
      assert.doesNotMatch(finalCode, /Fusion internal units/);
      assert.doesNotMatch(finalCode, /_cad_parameter_snapshot/);
    }
    if (profile.entity.kind === "parameter")
      assertParameterContextMinimal(final.prepared.request);
    else assertContextCallbacksOmitted(final.prepared.request);
    for (const absent of profile.forbidden)
      assert.doesNotMatch(finalCode, new RegExp(absent));
    await strictAdmit(admission, final.prepared);

    const result = JSON.parse(runFake(finalCode)) as {
      candidateCount: number;
      count: number;
      entities: Array<Record<string, unknown>>;
      expect: Record<string, unknown>;
      refs: Array<Record<string, unknown>>;
      success: boolean;
      status: string;
      provenance: { query: Record<string, unknown> };
      method: string;
      limitations: string[];
    };
    assert.equal(result.success, true);
    assert.equal(result.status, "pass");
    assert.equal(result.count, 1);
    assert.deepEqual(result.expect, { min: 1, max: null, passed: true });
    assert.deepEqual(result.entities, [profile.entity]);
    assert.equal(result.refs[0]?.["token"], profile.entity.token);
    assert.equal(result.refs[0]?.["kind"], profile.entity.kind);
    assert.equal(result.method, profile.method);
    assert.deepEqual(result.limitations, profile.limitations);
    assert.equal(
      result.candidateCount,
      profile.entity.kind === "occurrence" ? 1 : 2
    );
    assert.deepEqual(result.provenance.query, profile.input);
  }
});

test("body continuation uses the native snapshot and matches the canonical query oracle", async () => {
  const root = rootFor(bodyInput);
  const planner = cadMethod.createObservedPlanner!({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const query = planner.next(root, []);
  assert.equal(query.kind, "observe");
  assert.doesNotMatch(
    query.prepared.request.code,
    /_entity_stats_unavailable_reference/
  );
  assert.equal(
    query.prepared.request.requestId,
    cadObservedChildRequestId(root, 0)
  );
  const queryCode = query.prepared.request.code;
  assertNoShippedHostTyping(query.prepared);
  assert.match(queryCode, /def _reference_query_candidates_body\(/);
  assert.match(queryCode, /def _cad_entity_candidate_bodies\(/);
  assert.doesNotMatch(queryCode, /def _cad_entity_native_body_snapshot\(/);
  assert.doesNotMatch(queryCode, /def _entity_query\(/);
  assert.doesNotMatch(queryCode, /def _entity_describe\(/);
  assert.doesNotMatch(queryCode, /_entity_neighbors/);

  const queryObservation = jsonResult(runFake(queryCode));
  const shape = planner.next(root, [queryObservation]);
  assert.equal(shape.kind, "observe");
  assert.equal(
    shape.prepared.request.requestId,
    cadObservedChildRequestId(root, 1)
  );
  const shapeCode = shape.prepared.request.code;
  assertNoShippedHostTyping(shape.prepared);
  assert.deepEqual(inspectPreparedPayload(shapeCode), expectedBodyPayload);
  assert.match(shapeCode, /def _cad_entity_native_body_snapshot\(/);
  assert.match(shapeCode, /def _entity_stats_assert_observed_bodies\(/);
  assert.doesNotMatch(shapeCode, /def _entity_query\(/);
  assert.doesNotMatch(shapeCode, /def _entity_describe\(/);
  assert.doesNotMatch(shapeCode, /def _entity_neighbors/);
  assert.doesNotMatch(shapeCode, /def _cad_entity_arc_geometry_snapshot\(/);

  const shapeObservation = jsonResult(runFake(shapeCode));
  const final = planner.next(root, [queryObservation, shapeObservation]);
  assert.equal(final.kind, "execute");
  assert.equal(
    final.prepared.request.requestId,
    cadObservedChildRequestId(root, 2)
  );
  const finalCode = final.prepared.request.code;
  assertNoShippedHostTyping(final.prepared);
  assert.deepEqual(inspectPreparedPayload(finalCode), expectedBodyPayload);
  assert.match(finalCode, /def _cad_entity_native_body_snapshot\(/);
  assert.match(finalCode, /def _entity_stat_area\(/);
  assert.match(finalCode, /def _entity_stat_volume\(/);
  assert.doesNotMatch(finalCode, /def _entity_stat_radius\(/);
  assert.doesNotMatch(finalCode, /def _entity_stat_length\(/);
  assert.doesNotMatch(finalCode, /def _entity_query\(/);
  assert.doesNotMatch(finalCode, /def _entity_describe\(/);
  assert.doesNotMatch(finalCode, /_entity_neighbors/);

  const admission = createPythonAdmission({
    pythonExecutable: python,
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await strictAdmit(admission, query.prepared);
  await strictAdmit(admission, shape.prepared);
  await strictAdmit(admission, final.prepared);

  const observedResult = JSON.parse(runFake(finalCode)) as JsonValue;
  const canonical = bodyStatisticsOracle();
  assert.ok(isRecord(observedResult));
  assert.ok(isRecord(canonical));
  for (const key of [
    "success",
    "status",
    "documentIdentity",
    "count",
    "candidateCount",
    "rejected",
    "ambiguous",
    "expect",
    "statistics",
    "groups",
    "units",
    "frame",
    "associativity",
    "affected",
    "warnings",
    "method",
    "limitations",
    "provenance",
  ] as const)
    assert.deepEqual(observedResult[key], canonical[key], key);
  assert.deepEqual(observedResult["refs"], [
    {
      token: "body-1",
      kind: "body",
      name: "Body",
      component: { kind: "component", name: "root" },
    },
  ]);
  assert.deepEqual(observedResult["entities"], [
    {
      token: "body-1",
      kind: "body",
      name: "Body",
      component: { kind: "component", name: "root" },
      objectType: "adsk::fusion::BRepBody",
      isValid: true,
      isVisible: true,
      isSolid: true,
      boundingBox: {
        min: [0, 0, 0],
        max: [1, 0, 0],
        units: "cm",
      },
      area: { value: 12.5, units: "cm^2" },
      volume: { value: 7.25, units: "cm^3" },
    },
  ]);
});

test("body continuation omits shape work for empty matches and rejects observation drift", async () => {
  const root = rootFor({
    kind: "body",
    filters: { name: "missing" },
    expect: { min: 0 },
  });
  const planner = createPlanner(root);
  const query = planner.next(root, []);
  assertNoShippedHostTyping(query.prepared);
  const queryObservation = jsonResult(runFake(query.prepared.request.code));
  const final = planner.next(root, [queryObservation]);
  assert.equal(final.kind, "execute");
  assertNoShippedHostTyping(final.prepared);
  const admission = createPythonAdmission({
    pythonExecutable: python,
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await strictAdmit(admission, query.prepared);
  await strictAdmit(admission, final.prepared);
  assert.doesNotMatch(
    final.prepared.request.code,
    /def _cad_entity_native_body_snapshot\(/
  );
  assert.doesNotMatch(
    final.prepared.request.code,
    /def _entity_stats_assert_observed_bodies\(/
  );
  const result = JSON.parse(runFake(final.prepared.request.code)) as {
    count: number;
    candidateCount: number;
    entities: unknown[];
    rejected: Array<{ reasons: string[] }>;
    statistics: Record<string, { count: number; missing: number }>;
    success: boolean;
  };
  assert.equal(result.success, true);
  assert.equal(result.count, 0);
  assert.equal(result.candidateCount, 1);
  assert.deepEqual(result.entities, []);
  assert.deepEqual(result.rejected[0]?.reasons, ["name"]);
  assert.equal(result.statistics["area"]?.count, 0);
  assert.equal(result.statistics["area"]?.missing, 0);
  assert.equal(result.statistics["volume"]?.count, 0);
  assert.equal(result.statistics["volume"]?.missing, 0);

  const populatedRoot = rootFor(bodyInput);
  const populatedPlanner = createPlanner(populatedRoot);
  const populatedQuery = populatedPlanner.next(populatedRoot, []);
  const populatedObservation = jsonResult(
    runFake(populatedQuery.prepared.request.code)
  );
  const shape = populatedPlanner.next(populatedRoot, [populatedObservation]);
  assert.throws(
    () => runFake(shape.prepared.request.code, { bodyCandidateDrift: true }),
    /Observed body query facts or rejection order changed/
  );
  const shapeObservation = jsonResult(runFake(shape.prepared.request.code));
  const execute = populatedPlanner.next(populatedRoot, [
    populatedObservation,
    shapeObservation,
  ]);
  assert.throws(
    () => runFake(execute.prepared.request.code, { bodyTokenDrift: true }),
    /Observed body token no longer resolves/
  );
  assert.throws(
    () => runFake(execute.prepared.request.code, { bodyOwnerDrift: true }),
    /Observed body owner or shape changed/
  );
  assert.throws(
    () => runFake(execute.prepared.request.code, { bodyShapeDrift: true }),
    /Observed body shape or order changed/
  );
});

test("body planner rejects unsupported scope, grouping, frame, and instance inputs", () => {
  for (const data of [
    { kind: "body", scope: { component: { name: "root" } } },
    { kind: "body", groupBy: ["kind"] },
    { kind: "body", frame: "root" },
    { kind: "body", instances: true },
    { kind: "body", filters: { length: { max: "1 mm" } } },
    { kind: "body", filters: { adjacency: { kind: "edge" } } },
  ]) {
    const root = rootFor(data);
    assert.throws(() => createPlanner(root).next(root, []), /body planner/);
  }
});

test("body source planning excludes unused geometry and statistics helpers", () => {
  const root = rootFor(bodyInput);
  const query = createPlanner(root).next(root, []);
  const queryCode = query.prepared.request.code;
  assert.doesNotMatch(queryCode, /def _entity_stat_/);
  assert.doesNotMatch(queryCode, /def _entity_statistics\(/);
  assert.doesNotMatch(queryCode, /def _cad_entity_native_body_snapshot\(/);
  assert.doesNotMatch(
    queryCode,
    /def _reference_query_filter_radius_reasons\(/
  );
  assert.doesNotMatch(
    queryCode,
    /def _reference_query_filter_length_reasons\(/
  );
  assert.doesNotMatch(queryCode, /def _entity_frame/);
  assert.doesNotMatch(queryCode, /def _entity_owner_matrix/);
  assert.doesNotMatch(queryCode, /def _entity_matrix/);
  assert.doesNotMatch(queryCode, /def _entity_resolve_reference_impl\(/);
  assert.doesNotMatch(queryCode, /def _entity_neighbors/);
});

test("observed edge stages select count/filter/geometry sources for concrete inputs", () => {
  const root = rootFor();
  const planner = createPlanner(root);
  const observation = planner.next(root, []);
  assert.equal(observation.kind, "observe");
  const observeCode = observation.prepared.request.code;
  assertNoShippedHostTyping(observation.prepared);
  assertContextCallbacksOmitted(observation.prepared.request);
  assert.match(observeCode, /def _reference_query_topology_candidates\(/);
  assert.match(observeCode, /def _reference_query_filter_length_reasons\(/);
  assert.match(observeCode, /def _entity_count_interval_min\(/);
  assert.match(observeCode, /_cad_document_pin_fields\(/);
  assert.doesNotMatch(observeCode, /def _entity_resolve_reference_impl\(/);
  assert.doesNotMatch(observeCode, /_entity_stats_unavailable_reference/);
  assert.doesNotMatch(observeCode, /self\._basic_reference_resolver\s*=/);
  assert.match(observeCode, /ctx = _CadQueryContext\(doc, design\)/);
  assert.doesNotMatch(
    observeCode,
    /def _reference_query_filter_radius_reasons\(/
  );
  assert.doesNotMatch(observeCode, /def _reference_query_entity_vector\(/);
  assert.doesNotMatch(observeCode, /def _cad_entity_arc_geometry_snapshot\(/);
  assert.doesNotMatch(observeCode, /def _cad_entity_line_geometry_snapshot\(/);
  assert.doesNotMatch(observeCode, /def _entity_statistics\(/);
  assert.match(observeCode, /def _entity_stats_edge_reference\(/);
  const edgeReference = inspectPreparedTopLevelFunctionBody(
    observeCode,
    "_entity_stats_edge_reference"
  );
  assert.doesNotMatch(edgeReference, /entity == ctx\.root/);
  assert.match(edgeReference, /owner != ctx\.root/);
  const edgeItems = inspectPreparedTopLevelFunctionBody(
    observeCode,
    "_cad_items"
  );
  assert.match(edgeItems, /collection\.item\(index\)/);
  assert.match(edgeItems, /collection\.count/);
  assert.doesNotMatch(
    edgeItems,
    /isinstance|tuple\[_CadItem|return list\(collection\)/
  );
  const edgeObserver = inspectPreparedTopLevelFunctionBody(
    observeCode,
    "_entity_stats_observe_edge_matches"
  );
  assert.doesNotMatch(edgeObserver, /occurrencePath/);
  assert.doesNotMatch(observeCode, /def _reference_query_validate_group_by\(/);
  assert.doesNotMatch(observeCode, /def _entity_stat_area\(/);
  assert.doesNotMatch(observeCode, /def _entity_query\(/);
  const expectedClasses = {
    CadContext: ["__init__", "assert_identity"],
    _CadQueryContext: [
      "_expression_text",
      "_expression_require_explicit_units",
      "_expression_dimensional",
      "length",
    ],
  };
  const expectedTypeAliases: string[] = [];
  assert.deepEqual(inspectPreparedPayload(observeCode), {
    classes: expectedClasses,
    typeAliases: expectedTypeAliases,
    typeVariables: [],
  });

  const accepted = observationFor(root);
  const geometry = planner.next(root, [accepted]);
  assert.equal(geometry.kind, "observe");
  assert.equal(
    geometry.prepared.request.requestId,
    cadObservedChildRequestId(root, 1)
  );
  const geometryCode = geometry.prepared.request.code;
  assertNoShippedHostTyping(geometry.prepared);
  assertContextCallbacksOmitted(geometry.prepared.request);
  assert.match(geometryCode, /def _cad_entity_arc_geometry_snapshot\(/);
  assert.doesNotMatch(geometryCode, /def _entity_statistics\(/);
  assert.doesNotMatch(geometryCode, /def _entity_stat_area\(/);
  const geometryObservation = jsonResult(runFake(geometryCode));
  const final = planner.next(root, [accepted, geometryObservation]);
  assert.equal(final.kind, "execute");
  assert.equal(
    final.prepared.request.requestId,
    cadObservedChildRequestId(root, 2)
  );
  const finalCode = final.prepared.request.code;
  assertNoShippedHostTyping(final.prepared);
  assertContextCallbacksOmitted(final.prepared.request);
  assert.match(finalCode, /def _entity_stats_assert_observed_edges\(/);
  const edgeAssertion = inspectPreparedTopLevelFunctionBody(
    finalCode,
    "_entity_stats_assert_observed_edges"
  );
  assert.doesNotMatch(edgeAssertion, /occurrencePath/);
  assert.match(edgeAssertion, /assemblyContext/);
  assert.match(finalCode, /row\['occurrencePath'\]\s*=\s*None/);
  assert.doesNotMatch(finalCode, /'occurrencePath': None/);
  assert.doesNotMatch(finalCode, /if entity == ctx\.root/);
  assert.match(finalCode, /def _cad_items\(/);
  assert.match(finalCode, /def _cad_entity_arc_geometry_snapshot\(/);
  assert.doesNotMatch(finalCode, /def _cad_entity_line_geometry_snapshot\(/);
  assert.doesNotMatch(finalCode, /def _entity_stat_area\(/);
  assert.doesNotMatch(finalCode, /def _entity_resolve_reference_impl\(/);
  assert.deepEqual(inspectPreparedPayload(finalCode), {
    classes: expectedClasses,
    typeAliases: expectedTypeAliases,
    typeVariables: [],
  });
});

test("fake-SDK edge oracle preserves matching, rejection, statistics, grouping and snapshots", async () => {
  const root = rootFor();
  const planner = createPlanner(root);
  const observed = planner.next(root, []);
  assertNoShippedHostTyping(observed.prepared);
  const queryOutput = runFake(observed.prepared.request.code);
  const queryResult = JSON.parse(queryOutput) as {
    matches: Array<Record<string, unknown>>;
  };
  assert.deepEqual(Object.keys(queryResult.matches[0] ?? {}).sort(), [
    "entityType",
    "geometryType",
    "token",
  ]);
  const observation = jsonResult(queryOutput);
  const geometry = planner.next(root, [observation]);
  assert.equal(geometry.kind, "observe");
  assertNoShippedHostTyping(geometry.prepared);
  const geometryObservation = jsonResult(
    runFake(geometry.prepared.request.code)
  );
  const final = planner.next(root, [observation, geometryObservation]);
  assert.equal(final.kind, "execute");
  assertNoShippedHostTyping(final.prepared);

  const admission = createPythonAdmission({
    pythonExecutable: python,
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await strictAdmit(admission, observed.prepared);
  await strictAdmit(admission, geometry.prepared);
  await strictAdmit(admission, final.prepared);

  const result = JSON.parse(runFake(final.prepared.request.code)) as {
    operation: string;
    count: number;
    candidateCount: number;
    entities: Array<{
      geometry: { type: string; radius?: number };
      length: { value: number; units: string };
      occurrencePath: null;
    }>;
    rejected: Array<{ reasons: string[] }>;
    statistics: Record<string, { count: number; missing: number }>;
    groups: Array<{ count: number; key: Record<string, unknown> }>;
    success: boolean;
    frame: string;
  };
  assert.equal(result.operation, "entity.stats");
  assert.equal(result.success, true);
  assert.equal(result.frame, "context");
  assert.equal(result.count, 1);
  assert.equal(result.candidateCount, 2);
  assert.equal(result.entities[0]?.geometry.type, "Arc3D");
  assert.equal(result.entities[0]?.geometry.radius, 0.5);
  assert.deepEqual(result.entities[0]?.length, { value: 0.05, units: "cm" });
  assert.equal(result.entities[0]?.occurrencePath, null);
  assert.equal(result.rejected.length, 1);
  assert.ok(result.rejected[0]?.reasons.includes("length"));
  assert.equal(result.statistics["length"]?.count, 1);
  assert.equal(result.statistics["length"]?.missing, 0);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0]?.count, 1);
  assert.equal(result.groups[0]?.key["geometry"], "Arc3D");
});

test("no matched edges omit description serializers and return empty statistics", () => {
  const root = rootFor({
    kind: "edge",
    filters: { length: { max: "0.1 mm" } },
    expect: { min: 0 },
    groupBy: ["body", "geometry"],
  });
  const planner = createPlanner(root);
  const observation = planner.next(root, []);
  const accepted = jsonResult(runFake(observation.prepared.request.code));
  const final = planner.next(root, [accepted]);
  assert.equal(final.kind, "execute");
  assert.doesNotMatch(
    final.prepared.request.code,
    /def _cad_entity_native_edge_snapshot\(/
  );
  assert.doesNotMatch(
    final.prepared.request.code,
    /def _cad_entity_arc_geometry_snapshot\(/
  );
  assert.doesNotMatch(
    final.prepared.request.code,
    /def _cad_entity_line_geometry_snapshot\(/
  );
  assert.doesNotMatch(
    final.prepared.request.code,
    /def _entity_stats_assert_observed_edges\(/
  );
  assert.doesNotMatch(
    final.prepared.request.code,
    /def _entity_stat_radius_known\(/
  );
  assert.doesNotMatch(
    final.prepared.request.code,
    /def _entity_stats_build_observed_edge_result\(/
  );
  assert.doesNotMatch(
    final.prepared.request.code,
    /def _entity_stats_describe_native_edge\(/
  );
  assert.doesNotMatch(final.prepared.request.code, /def _cad_type\(/);

  const result = JSON.parse(runFake(final.prepared.request.code)) as {
    count: number;
    candidateCount: number;
    entities: unknown[];
    groups: unknown[];
    statistics: Record<string, { count: number; missing: number }>;
    success: boolean;
  };
  assert.equal(result.success, true);
  assert.equal(result.count, 0);
  assert.equal(result.candidateCount, 2);
  assert.deepEqual(result.entities, []);
  assert.deepEqual(result.groups, []);
  assert.equal(result.statistics["length"]?.count, 0);
  assert.equal(result.statistics["length"]?.missing, 0);
});

test("each observed curve selects only its qualified description profile", async () => {
  const cases = [
    ["Arc3D", "_cad_entity_arc_geometry_snapshot"],
    ["Line3D", "_cad_entity_line_geometry_snapshot"],
    ["Circle3D", "_cad_entity_circle_geometry_snapshot"],
    ["Ellipse3D", "_cad_entity_ellipse_geometry_snapshot"],
    ["EllipticalArc3D", "_cad_entity_elliptical_arc_geometry_snapshot"],
    ["NurbsCurve3D", "_cad_entity_nurbs_curve_geometry_snapshot"],
  ] as const;
  const admission = createPythonAdmission({
    pythonExecutable: python,
    typingRoot: path.resolve("runtime/python/typing"),
  });
  for (const [geometryType, profileSymbol] of cases) {
    const root = rootFor();
    const planner = createPlanner(root);
    const queryStep = planner.next(root, []);
    assertDetachedPrelude(queryStep.prepared);
    assertNoShippedHostTyping(queryStep.prepared);
    assertContextCallbacksOmitted(queryStep.prepared.request);
    assertEdgeImportsMinimal(queryStep.prepared.request.code);
    assert.match(
      queryStep.prepared.request.code,
      /def _reference_query_scope_root\(ctx: object\)[\s\S]*getattr\(ctx, "root"\)\), None/
    );
    assert.doesNotMatch(
      queryStep.prepared.request.code,
      /getattr\(ctx, ['"](?:component|occurrence)['"]\)/
    );
    await strictAdmit(admission, queryStep.prepared);
    const queryObservation = jsonResult(
      runFake(queryStep.prepared.request.code, { geometryType })
    );
    const geometryStep = planner.next(root, [queryObservation]);
    assert.equal(geometryStep.kind, "observe");
    assertDetachedPrelude(geometryStep.prepared);
    assertNoShippedHostTyping(geometryStep.prepared);
    assertContextCallbacksOmitted(geometryStep.prepared.request);
    const geometryCode = geometryStep.prepared.request.code;
    assertEdgeImportsMinimal(geometryCode);
    assertEdgeVerifierGuards(geometryCode);
    assert.match(geometryCode, new RegExp(`def ${profileSymbol}\\(`));
    for (const [, otherSymbol] of cases) {
      if (otherSymbol !== profileSymbol)
        assert.doesNotMatch(geometryCode, new RegExp(`def ${otherSymbol}\\(`));
    }
    const geometryObservation = jsonResult(
      runFake(geometryCode, { geometryType })
    );
    const final = planner.next(root, [queryObservation, geometryObservation]);
    assert.equal(final.kind, "execute");
    assertDetachedPrelude(final.prepared);
    assertNoShippedHostTyping(final.prepared);
    assertContextCallbacksOmitted(final.prepared.request);
    const finalCode = final.prepared.request.code;
    assertEdgeImportsMinimal(finalCode);
    assertEdgeVerifierGuards(finalCode);
    assert.match(finalCode, new RegExp(`def ${profileSymbol}\\(`));
    for (const [, otherSymbol] of cases) {
      if (otherSymbol !== profileSymbol)
        assert.doesNotMatch(finalCode, new RegExp(`def ${otherSymbol}\\(`));
    }
    const preparedContext = inspectPreparedContextPayload(
      final.prepared.request
    );
    for (const functions of [
      preparedContext.caller.functions,
      preparedContext.nativeCaller.functions,
    ]) {
      if (geometryType === "Arc3D" || geometryType === "Circle3D")
        assert.ok(functions.includes("_entity_stat_radius_known"));
      else assert.ok(!functions.includes("_entity_stat_radius_known"));
      if (geometryType === "NurbsCurve3D")
        assert.ok(!functions.includes("_cad_xyz"));
    }
    if (geometryType === "NurbsCurve3D") {
      assert.doesNotMatch(finalCode, /def _cad_xyz\(/);
      assert.doesNotMatch(finalCode, /_cad_xyz\(/);
    }
    await strictAdmit(admission, geometryStep.prepared);
    await strictAdmit(admission, final.prepared);
    const result = JSON.parse(runFake(finalCode, { geometryType })) as {
      entities: Array<{
        geometry: { type: string; direction?: number[] };
      }>;
      statistics: Record<string, { count: number; missing: number }>;
    };
    assert.equal(result.entities[0]?.geometry.type, geometryType);
    if (
      geometryType === "Line3D" ||
      geometryType === "Ellipse3D" ||
      geometryType === "EllipticalArc3D" ||
      geometryType === "NurbsCurve3D"
    ) {
      assert.equal(result.statistics["radius"]?.count, 0);
      assert.equal(result.statistics["radius"]?.missing, 1);
    }
    if (geometryType === "Line3D")
      assert.deepEqual(result.entities[0]?.geometry.direction, [1, 0, 0]);
  }
});

test("unsupported kinds, scopes, groupings, geometry and filter fields fail closed", () => {
  const root = rootFor();
  const planner = createPlanner(root);
  assert.throws(() => planner.next(rootFor({ kind: "face" }), []), /kind=edge/);
  assert.throws(
    () => planner.next(rootFor({ kind: "edge", groupBy: ["radius"] }), []),
    /groups by distinct body\/geometry/
  );
  assert.throws(
    () =>
      planner.next(
        rootFor({ kind: "edge", scope: { body: { token: "body-1" } } }),
        []
      ),
    /does not accept component, occurrence, or scope/
  );

  const unknownFilter = rootFor({
    kind: "edge",
    filters: { mystery: true },
    expect: { min: 0 },
  });
  const unknownPlanner = createPlanner(unknownFilter);
  const unknownStep = unknownPlanner.next(unknownFilter, []);
  assert.throws(
    () => runFake(unknownStep.prepared.request.code),
    /filter|unsupported/i
  );

  const unsupportedGeometry = createPlanner(root);
  const geometryStep = unsupportedGeometry.next(root, []);
  const observation = jsonResult(
    runFake(geometryStep.prepared.request.code, {
      geometryType: "Spline3D",
    })
  );
  assert.throws(
    () => unsupportedGeometry.next(root, [observation]),
    /No minimal edge description serializer/
  );
});

test("final stage rejects entity-token, geometry-fact, order, and candidate-count drift", () => {
  const root = rootFor({
    kind: "edge",
    expect: { min: 0 },
    groupBy: ["body", "geometry"],
  });
  const planner = createPlanner(root);
  const observe = planner.next(root, []);
  const observation = jsonResult(runFake(observe.prepared.request.code));
  const geometry = planner.next(root, [observation]);
  const geometryObservation = jsonResult(
    runFake(geometry.prepared.request.code)
  );
  const final = planner.next(root, [observation, geometryObservation]);

  for (const drift of [
    { tokenDrift: true },
    { duplicateToken: true },
    { geometryType: "Line3D" },
    { arcRadiusDrift: true },
    { reverseEdges: true },
    { candidateDrift: true },
  ]) {
    const result = spawnSync(python, ["-I", "-S", "-B", fixture], {
      encoding: "utf8",
      input: `${JSON.stringify(drift)}\n${final.prepared.request.code}`,
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stdout, /Observed edge|Edge selection/);
  }
});

test("geometry continuation rejects duplicate resolved edge identities", () => {
  const root = rootFor();
  const planner = createPlanner(root);
  const query = planner.next(root, []);
  const observation = jsonResult(
    runFake(query.prepared.request.code, { duplicateEdge: true })
  );
  const geometry = planner.next(root, [observation]);
  const result = spawnSync(python, ["-I", "-S", "-B", fixture], {
    encoding: "utf8",
    input: `${JSON.stringify({ duplicateEdge: true })}\n${geometry.prepared.request.code}`,
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /identity, uniqueness, or order/);
});

test("observations cannot be reused after input or document-pin drift", () => {
  const root = rootFor();
  const accepted = observationFor(root);
  const planner = createPlanner(root);
  const changedInput = rootFor({
    kind: "edge",
    filters: { length: { max: "0.1 mm" } },
    expect: { min: 0 },
    groupBy: ["body", "geometry"],
  });
  assert.throws(
    () => planner.next(changedInput, [accepted]),
    /foreign binding or schema/
  );

  const changedDocument: CadObservedRoot = {
    ...root,
    input: {
      ...root.input,
      document: {
        name: "Different document",
        creationId: "different-edge-document",
      },
    },
  };
  assert.throws(
    () => planner.next(changedDocument, [accepted]),
    /foreign binding or schema/
  );
});
