import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { decodeOperationRequest } from "../src/contracts";
import { loadPackagedCadMethodModules } from "../src/cad/compiler";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

interface WitnessCase {
  readonly id: string;
  readonly requestId: string;
  readonly data: Readonly<Record<string, unknown>>;
  readonly callerSha256: string;
  readonly nativeSha256: string;
  readonly admissionSha256: string;
  readonly typeCheckPreludeSha256: string;
  readonly callerBytes: number;
  readonly nativeBytes: number;
  readonly typeCheckPreludeBytes: number;
}

interface WitnessManifest {
  readonly document: {
    readonly name: string;
    readonly creationId: string;
  };
  readonly cases: readonly WitnessCase[];
}

interface QueryScopeOracle {
  readonly format: string;
  readonly operation: string;
  readonly input: Readonly<Record<string, unknown>>;
  readonly fixture: Readonly<Record<string, unknown>>;
  readonly result: { readonly entities: readonly Record<string, unknown>[] };
}

interface ComponentProfileOutcome {
  readonly stdout?: string | null;
  readonly errorType?: string;
  readonly error?: string;
  readonly events: readonly string[];
}

const repo = process.cwd();
const witnesses = JSON.parse(
  fs.readFileSync(
    path.resolve(repo, "tests/fixtures/entity-list-clean-port-witnesses.json"),
    "utf8"
  )
) as WitnessManifest;
const queryScopeOracle = JSON.parse(
  fs.readFileSync(
    path.resolve(repo, "tests/fixtures/entity-list-query-scope-oracle.json"),
    "utf8"
  )
) as QueryScopeOracle;
const componentProfileRunner = path.resolve(
  repo,
  "tests/fixtures/entity-list-component-profile-test.py"
);
const cadMethod = loadPackagedCadMethodModules().find(
  (candidate) => candidate.operation === "entity.list"
);
assert.ok(cadMethod, "the public CAD registry must load entity.list");
const sha256 = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");
const runComponentProfile = (
  source: string,
  fixture: Readonly<Record<string, unknown>>
): ComponentProfileOutcome => {
  const python =
    process.env["REFERENCE_TEST_PYTHON"] ??
    process.env["FMCAD_REFERENCE_PYTHON"] ??
    process.env["FMCAD_PYTHON"] ??
    process.env["PYTHON"] ??
    "python3";
  const result = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-B",
      componentProfileRunner,
      Buffer.from(source, "utf8").toString("base64"),
    ],
    { encoding: "utf8", input: JSON.stringify(fixture) }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout.trim()) as ComponentProfileOutcome;
};

interface PythonSurface {
  readonly functions: readonly string[];
  readonly classes: Readonly<Record<string, readonly string[]>>;
  readonly nestedFunctions: Readonly<Record<string, readonly string[]>>;
}

const inspectPythonSurface = (source: string): PythonSurface => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.argv[1])",
    "functions = [node for node in tree.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))]",
    "classes = {node.name: [member.name for member in node.body if isinstance(member, (ast.FunctionDef, ast.AsyncFunctionDef))] for node in ast.walk(tree) if isinstance(node, ast.ClassDef)}",
    "nested = {node.name: [member.name for member in node.body if isinstance(member, (ast.FunctionDef, ast.AsyncFunctionDef))] for node in functions if any(isinstance(member, (ast.FunctionDef, ast.AsyncFunctionDef)) for member in node.body)}",
    "surface = {'functions': [node.name for node in functions], 'classes': classes}",
    "if nested: surface['nestedFunctions'] = nested",
    "print(json.dumps(surface))",
  ].join("\n");
  const python =
    process.env["FMCAD_PYTHON"] ?? process.env["PYTHON"] ?? "python3";
  const result = spawnSync(python, ["-I", "-S", "-B", "-c", script, source], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout) as PythonSurface;
};

const expectedCallerSurfaces: Readonly<
  Record<
    string,
    {
      readonly functions: readonly string[];
      readonly classes: Readonly<Record<string, readonly string[]>>;
      readonly nestedFunctions?: Readonly<Record<string, readonly string[]>>;
    }
  >
> = {
  "readonly-kind-component-root": {
    functions: [
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_cad_document_design",
      "_cad_entities_component",
      "_cad_entity_component_box_snapshot",
      "_cad_entity_list_component_reference",
      "_cad_entity_list_component_description",
      "entity_list_component_root",
    ],
    classes: { _CadDocumentContext: ["__init__", "assert_identity"] },
  },
  "readonly-default-root-enumeration": {
    functions: [
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_cad_document_design",
      "_cad_entity_candidate_bodies",
      "_cad_entities_sketch",
      "_cad_entities_feature",
      "_cad_entities_plane",
      "_cad_entities_axis",
      "_cad_entity_list_default_points",
      "_cad_entity_list_root_body_description",
      "_cad_entity_list_entity_base",
      "_cad_entity_list_bounding_box",
      "_cad_entity_list_health_state",
      "_cad_type",
      "_cad_entity_list_xyz",
      "_cad_entity_list_geometry",
      "_cad_entity_list_sketch_description",
      "_cad_entity_list_feature_description",
      "_cad_entity_list_plane_description",
      "_cad_entity_list_axis_description",
      "_cad_entity_list_point_description",
      "_cad_entity_list_reference",
    ],
    classes: { CadContext: ["__init__", "assert_identity", "ref"] },
  },
  "readonly-kind-occurrence-root": {
    functions: [
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_cad_document_design",
      "_cad_entities_occurrence",
      "_cad_entity_native_occurrence_snapshot",
      "_cad_entity_list_reference",
    ],
    classes: { CadContext: ["__init__", "assert_identity", "ref"] },
  },
  "readonly-kind-parameter-root": {
    functions: [
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_cad_document_design",
      "_cad_entities_parameter",
      "_cad_parameter_snapshot_record",
      "_cad_parameter_snapshot",
      "_cad_entity_parameter_description",
      "_cad_entity_list_reference",
    ],
    classes: { CadContext: ["__init__", "assert_identity", "ref"] },
  },
  "readonly-body-in-component-query-scope": {
    functions: [
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_cad_document_design",
      "_cad_entity_candidate_bodies",
      "_component_query_identity",
      "_entity_count",
      "_entity_count_interval_exact",
      "_entity_name_filter",
      "_cad_unique",
      "_entity_input_keys",
      "_entity_object",
      "_entity_json_object",
      "_entity_resolve_reference_impl",
      "_cad_entity_list_root_body_description",
      "_cad_entity_list_reference",
      "_reference_query_candidates_for_plan_0",
      "_reference_query_query_for_plan_0",
      "_cad_entity_list_query_for_scope",
      "_cad_entity_list_resolve_reference",
      "_cad_entity_list_scope",
    ],
    classes: {
      CadContext: [
        "__init__",
        "assert_identity",
        "resolve",
        "_cad_resolve_basic_reference",
        "ref",
      ],
    },
  },
};

const basePreludeClasses = {
  _CadPinDocumentReferences: ["count"],
  _CadPinDocument: ["name", "creationId", "allDocumentReferences"],
  _CadProducts: ["itemByProductType"],
} as const;

test("entity.list prepares five pinned Caller/Native witnesses with strict minimal payloads", async () => {
  assert.equal(witnesses.cases.length, 5);
  assert.ok(cadMethod.createObservedPlanner);

  const planner = cadMethod.createObservedPlanner({
    sourceRoot: repo,
    build: createCadObservedBuildFence(
      "OFFLINE-entity-list-clean-port-witnesses"
    ),
  });
  const admission = createPythonAdmission({
    typingRoot: path.resolve(repo, "runtime/python/typing"),
  });

  for (const witness of witnesses.cases) {
    const request = decodeOperationRequest({
      requestId: witness.requestId,
      operation: "entity.list",
      data: witness.data,
      document: witnesses.document,
    });
    const root = {
      clientId: "entity-list-clean-port-witnesses",
      requestId: request.requestId,
      buildId: planner.currentBuildId(),
      input: request,
    };
    const step = planner.next(root, []);
    assert.equal(step.kind, "execute", witness.id);
    if (step.kind !== "execute") continue;

    const prepared = step.prepared;
    assert.deepEqual(prepared.request.document, witnesses.document, witness.id);
    assert.equal(prepared.request.activateDocument, false, witness.id);
    assert.equal(
      prepared.sourceHash,
      sha256(prepared.request.code),
      witness.id
    );
    assert.equal(prepared.sourceHash, witness.callerSha256, witness.id);
    assert.equal(Buffer.byteLength(prepared.request.code), witness.callerBytes);
    assert.deepEqual(
      inspectPythonSurface(prepared.request.code),
      expectedCallerSurfaces[witness.id],
      `${witness.id}: Caller definitions, class methods and nested runner surface`
    );

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    assert.equal(native.sourceHash, prepared.sourceHash, witness.id);
    assert.equal(native.wireHash, sha256(native.code), witness.id);
    assert.equal(native.wireHash, witness.nativeSha256, witness.id);
    assert.equal(
      sha256(native.admissionCode),
      witness.admissionSha256,
      witness.id
    );
    assert.equal(Buffer.byteLength(native.code), witness.nativeBytes);
    assert.equal(
      (native.code.match(/exec\(compile\(/g) ?? []).length,
      1,
      witness.id
    );

    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed", witness.id);
    assert.deepEqual(checked.report.diagnostics, [], witness.id);

    assert.ok(prepared.typeCheckPrelude);
    assert.equal(
      sha256(prepared.typeCheckPrelude),
      witness.typeCheckPreludeSha256,
      witness.id
    );
    assert.equal(
      Buffer.byteLength(prepared.typeCheckPrelude),
      witness.typeCheckPreludeBytes,
      witness.id
    );
    const preludeSurface = inspectPythonSurface(prepared.typeCheckPrelude);
    assert.deepEqual(
      preludeSurface.classes,
      {
        ...basePreludeClasses,
        ...(witness.id === "readonly-kind-occurrence-root"
          ? {
              _CadOccurrenceDescriptionInput: [
                "objectType",
                "isValid",
                "isVisible",
                "boundingBox",
                "transform2",
              ],
            }
          : {}),
        ...(witness.id === "readonly-body-in-component-query-scope"
          ? {
              _CadComponentSelectionContext: [
                "root",
                "design",
                "assert_identity",
              ],
            }
          : {}),
      },
      `${witness.id}: host-only typing class set`
    );
    assert.deepEqual(
      preludeSurface.functions,
      [],
      `${witness.id}: no host-only functions`
    );
    for (const name of Object.keys(preludeSurface.classes))
      for (const payload of [prepared.request.code, native.code])
        assert.doesNotMatch(
          payload,
          new RegExp(`class ${name}\\b`),
          `${witness.id}: ${name} remains detached`
        );

    for (const payload of [prepared.request.code, native.code]) {
      assert.doesNotMatch(
        payload,
        /from typing import TYPE_CHECKING/,
        `${witness.id}: type-check prelude must remain host-only`
      );
    }

    if (witness.id === "readonly-kind-component-root") {
      for (const symbol of [
        "_cad_entities_component",
        "_cad_entity_component_box_snapshot",
        "entity_list_component_root",
      ])
        assert.match(prepared.request.code, new RegExp(`def ${symbol}\\(`));
      for (const symbol of [
        "_cad_entity_candidate_bodies",
        "_cad_entities_occurrence",
        "_cad_entities_parameter",
        "_cad_entities_face",
        "_cad_entities_edge",
        "_cad_entities_vertex",
        "_cad_entities_profile",
      ])
        assert.doesNotMatch(
          prepared.request.code,
          new RegExp(`def ${symbol}\\(`),
          witness.id
        );
    } else if (witness.id === "readonly-default-root-enumeration") {
      for (const symbol of [
        "_cad_entity_candidate_bodies",
        "_cad_entities_sketch",
        "_cad_entities_feature",
        "_cad_entities_plane",
        "_cad_entities_axis",
        "_cad_entity_list_default_points",
      ])
        assert.match(prepared.request.code, new RegExp(`def ${symbol}\\(`));
      for (const symbol of [
        "_cad_entities_component",
        "_cad_entities_occurrence",
        "_cad_entities_face",
        "_cad_entities_edge",
        "_cad_entities_vertex",
        "_cad_entities_profile",
        "_cad_entities_point",
        "_cad_entities_parameter",
      ])
        assert.doesNotMatch(
          prepared.request.code,
          new RegExp(`def ${symbol}\\(`),
          witness.id
        );
    } else if (witness.id === "readonly-kind-occurrence-root") {
      for (const symbol of [
        "_cad_entities_occurrence",
        "_cad_entity_native_occurrence_snapshot",
      ])
        assert.match(prepared.request.code, new RegExp(`def ${symbol}\\(`));
      for (const symbol of [
        "_cad_entities_component",
        "_cad_entities_parameter",
        "_cad_entities_sketch",
        "_cad_entities_feature",
        "_cad_entities_face",
        "_cad_entities_edge",
        "_cad_entities_vertex",
        "_cad_entities_profile",
        "_cad_entities_plane",
        "_cad_entities_axis",
        "_cad_entities_point",
      ])
        assert.doesNotMatch(
          prepared.request.code,
          new RegExp(`def ${symbol}\\(`),
          witness.id
        );
    } else if (witness.id === "readonly-kind-parameter-root") {
      for (const symbol of [
        "_cad_entities_parameter",
        "_cad_entity_parameter_description",
        "_cad_parameter_snapshot",
        "_cad_parameter_snapshot_record",
      ])
        assert.match(prepared.request.code, new RegExp(`def ${symbol}\\(`));
      for (const symbol of [
        "_cad_entities_component",
        "_cad_entities_occurrence",
        "_cad_entities_sketch",
        "_cad_entities_feature",
        "_cad_entities_face",
        "_cad_entities_edge",
        "_cad_entities_vertex",
        "_cad_entities_profile",
        "_cad_entities_plane",
        "_cad_entities_axis",
        "_cad_entities_point",
        "_cad_entity_native_occurrence_snapshot",
      ])
        assert.doesNotMatch(
          prepared.request.code,
          new RegExp(`def ${symbol}\\(`),
          witness.id
        );
    } else {
      for (const fragment of [
        "def _reference_query_query_for_plan_0(",
        "def _reference_query_candidates_for_plan_0(",
        "def _cad_entity_list_query_for_scope(",
        "def _cad_entity_candidate_bodies(",
        "def _cad_entity_list_root_body_description(",
        "def _cad_entity_list_scope(",
        "_reference_query_query_for_plan_0(",
      ])
        assert.ok(
          prepared.request.code.includes(fragment),
          `${witness.id}: ${fragment}`
        );
      for (const fragment of [
        "_reference_query_resolve_for_plan",
        "_reference_query_filter_adjacency_for_plan",
        "_reference_query_validate_kind",
        "_component_query_fields",
        "_component_filter_fields",
        "_component_filter_values",
        "_COMPONENT_FILTER_FIELDS",
        "_ENTITY_QUERY_FIELDS",
        "def _entity_fields(",
        "_entity_query(",
        "_entity_filters(",
        "_entity_reasons(",
        "basic_reference_aliases",
        "_profile_selections",
        "occurrence_reference = data.get('occurrence')",
      ])
        assert.equal(
          prepared.request.code.includes(fragment),
          false,
          `${witness.id}: unnecessary payload fragment ${fragment}`
        );
      assert.doesNotMatch(native.code, /_reference_query_resolve_for_plan/);
      assert.equal(
        queryScopeOracle.format,
        "fusion-swarm.entity-list.query-scope-oracle.v1"
      );
      assert.equal(queryScopeOracle.operation, "entity.list");
      assert.deepEqual(queryScopeOracle.input, witness.data);
      const outcome = runComponentProfile(prepared.request.code, {
        ...queryScopeOracle.fixture,
        actualDocumentName: witnesses.document.name,
        actualDocumentCreationId: witnesses.document.creationId,
      });
      assert.equal(outcome.errorType, undefined, outcome.error);
      assert.ok(outcome.stdout);
      assert.deepEqual(JSON.parse(outcome.stdout), queryScopeOracle.result);
      assert.equal(
        outcome.events.some((event) => /\.activate|\.open|\.save/.test(event)),
        false,
        "the offline query path must not activate, open or save a document"
      );
    }

    assert.ok(
      typeof prepared.typeCheckPrelude === "string",
      `${witness.id}: detached typing prelude`
    );
  }
});

test("entity.list composes a non-component query without component-selection code", async () => {
  const data = {
    kind: "body",
    occurrence: {
      query: {
        kind: "occurrence",
        filters: { name: "Qualification Occurrence" },
      },
    },
  };
  const request = decodeOperationRequest({
    requestId: "entity-list-non-component-query",
    operation: "entity.list",
    data,
    document: witnesses.document,
  });
  const planner = cadMethod.createObservedPlanner!({
    sourceRoot: repo,
    build: createCadObservedBuildFence(
      "OFFLINE-entity-list-non-component-query"
    ),
  });
  const root = {
    clientId: "entity-list-clean-port-witnesses",
    requestId: request.requestId,
    buildId: planner.currentBuildId(),
    input: request,
  };
  const step = planner.next(root, []);
  assert.equal(step.kind, "execute");
  if (step.kind !== "execute") return;

  const prepared = step.prepared;
  assert.equal(prepared.sourceHash, sha256(prepared.request.code));
  assert.equal(
    prepared.sourceHash,
    "8cd50997ffa2e1b878cd266df4148758599ef583b921b6a9e0a7bf12f5cc747a"
  );
  assert.equal(Buffer.byteLength(prepared.request.code), 18361);
  assert.ok(prepared.typeCheckPrelude);
  assert.equal(
    sha256(prepared.typeCheckPrelude),
    "866dfebf69868871bf2dac046c97315bba399ce1be5e37e3a7eb40a2baa84e01"
  );
  assert.equal(Buffer.byteLength(prepared.typeCheckPrelude), 1340);
  assert.deepEqual(inspectPythonSurface(prepared.request.code), {
    functions: [
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_cad_document_design",
      "_cad_entity_candidate_bodies",
      "_cad_require_result",
      "_cad_entity_proxy",
      "_cad_items",
      "_reference_query_context_root",
      "_reference_query_candidates_occurrence_scoped",
      "_reference_query_scope_root",
      "_cad_unique",
      "_entity_input_keys",
      "_entity_object",
      "_entity_json_object",
      "_entity_resolve_reference_impl",
      "_entity_in",
      "_reference_query_assert_identity",
      "_reference_query_validate_kind",
      "_entity_name_filter",
      "_entity_name_matches",
      "_entity_name_reasons",
      "_reference_query_entity_valid",
      "_entity_count",
      "_entity_count_interval_exact",
      "_cad_entity_list_root_body_description",
      "_cad_entity_list_reference",
      "_reference_query_variant_0",
      "_reference_query_query_composed",
      "_reference_query_resolve_composed",
      "_cad_entity_list_resolve_reference",
      "_cad_entity_list_scope",
    ],
    classes: {
      CadContext: [
        "__init__",
        "assert_identity",
        "resolve",
        "_cad_resolve_basic_reference",
        "ref",
      ],
    },
    nestedFunctions: {
      _reference_query_variant_0: [
        "_reference_query_candidates_for_plan",
        "_reference_query_filter_values_for_plan",
        "_reference_query_reasons_for_plan",
        "_reference_query_query_for_plan",
      ],
    },
  });
  for (const fragment of [
    "def _component_scope_root(",
    "def _component_global_candidates(",
    "def _reference_query_resolve_for_plan(",
    "def _reference_query_filter_adjacency_for_plan(",
    "def _entity_query(",
    "def _entity_neighbors(",
    "def _entity_stats(",
    "def _cad_entity_list_geometry(",
  ])
    assert.equal(
      prepared.request.code.includes(fragment),
      false,
      `non-component query must omit ${fragment}`
    );

  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(native.wireHash, sha256(native.code));
  assert.equal(
    native.wireHash,
    "6513990cb704c2809e2aa6cf05806fa1a6dd83fcdb4eb86a1eaf1fff27d0728e"
  );
  assert.equal(Buffer.byteLength(native.code), 20308);
  const admission = createPythonAdmission({
    typingRoot: path.resolve(repo, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(
    sha256(native.admissionCode),
    "458e2f43a67b9f6b7382b23b88bb5823c43a2586cfd6b610d2cc2e2b8b3ba602"
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
});

test("entity.list token component scope emits only its token resolver branch", async () => {
  const request = decodeOperationRequest({
    requestId: "entity-list-token-component-scope",
    operation: "entity.list",
    data: {
      kind: "body",
      component: {
        kind: "component",
        token: "component-token",
        name: "Display-only component name",
      },
    },
    document: witnesses.document,
  });
  const planner = cadMethod.createObservedPlanner!({
    sourceRoot: repo,
    build: createCadObservedBuildFence("OFFLINE-entity-list-token-component"),
  });
  const root = {
    clientId: "entity-list-token-component",
    requestId: request.requestId,
    buildId: planner.currentBuildId(),
    input: request,
  };
  const step = planner.next(root, []);
  assert.equal(step.kind, "execute");
  if (step.kind !== "execute") return;

  const prepared = step.prepared;
  const code = prepared.request.code;
  assert.equal(prepared.sourceHash, sha256(code));
  assert.deepEqual(inspectPythonSurface(code), {
    functions: [
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_cad_document_design",
      "_cad_entity_candidate_bodies",
      "_cad_basic_reference_token_candidates",
      "_cad_unique",
      "_cad_type",
      "_cad_basic_reference_data",
      "_cad_entity_list_root_body_description",
      "_cad_entity_list_reference",
      "_cad_basic_reference_resolver",
      "_cad_entity_list_scope",
    ],
    classes: {
      CadContext: [
        "__init__",
        "assert_identity",
        "resolve",
        "_cad_resolve_basic_reference",
        "ref",
      ],
    },
  });
  const resolverStart = code.indexOf("def _cad_basic_reference_resolver(");
  const resolverEnd = code.indexOf(
    "\ndef _cad_entity_list_scope(",
    resolverStart
  );
  assert.ok(resolverStart >= 0 && resolverEnd > resolverStart);
  assert.equal(
    code.slice(resolverStart, resolverEnd),
    [
      "def _cad_basic_reference_resolver(ctx: 'CadContext', ref: object, required_kind: str | None) -> 'CadEntity':",
      "    data, kind = _cad_basic_reference_data(ref, required_kind)",
      "    candidates = _cad_basic_reference_token_candidates(ctx, data)",
      '    candidates = [entity for entity in candidates if _cad_type(entity) == "Component"]',
      "    entity = _cad_unique(candidates, 'Entity token')",
      "    return entity",
    ].join("\n")
  );
  assert.match(code, /def _cad_basic_reference_token_candidates\(/);
  assert.match(code, /_cad_type\(entity\) == "Component"/);
  assert.match(code, /_cad_unique\(candidates, 'Entity token'\)/);
  assert.doesNotMatch(
    code,
    /def _cad_basic_reference_token(?:_path|_scope|_body_scope|_proxy)?\(/
  );
  assert.doesNotMatch(code, /allOccurrences|createForAssemblyContext/);

  const native = preparePinnedPython(
    code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(native.wireHash, sha256(native.code));
  assert.ok(
    native.code.includes(
      `compile(${JSON.stringify(code)}, "<swarm-caller>", "exec")`
    )
  );
  assert.doesNotMatch(
    native.code,
    /def _cad_basic_reference_token(?:_path|_scope|_body_scope|_proxy)?\(/
  );
  const admission = createPythonAdmission({
    typingRoot: path.resolve(repo, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
});
