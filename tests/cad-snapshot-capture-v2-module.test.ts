import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import { loadCadMethodModules } from "../src/cad";
import type { CadObservedRoot } from "../src/cad/observed-advance";
import type { CadMethodModule } from "../src/cad/types";
import type { JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = process.cwd();
const python =
  process.env["REFERENCE_TEST_PYTHON"] ??
  process.env["FMCAD_REFERENCE_PYTHON"] ??
  process.env["FMCAD_PYTHON"] ??
  process.env["PYTHON"] ??
  "python3";
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  pythonExecutable: python,
});
const methods = loadCadMethodModules(resolve(__dirname, "../src/cad/methods"));
const snapshotMethods = methods.filter(
  (method) => method.operation === "snapshot.capture_v2"
);
assert.equal(snapshotMethods.length, 1);
const snapshotMethod = snapshotMethods[0]!;

const target = {
  name: "Snapshot offline fixture",
  creationId: "snapshot-offline-creation",
  fileId: "snapshot-offline-file",
  version: 7,
};

const root = (data: JsonValue): CadObservedRoot => ({
  clientId: "snapshot-offline-client",
  requestId: "snapshot-offline-request",
  buildId: "snapshot-offline-build",
  input: {
    operation: "snapshot.capture_v2",
    data,
    document: target,
    requestId: "snapshot-offline-request",
  },
});

const observeAliases = (
  method: CadMethodModule,
  input: CadObservedRoot["input"],
  values: Readonly<Record<string, string | null>>
) => {
  assert.ok(method.createObservedPlanner);
  const planner = method.createObservedPlanner({
    sourceRoot,
    build: createCadObservedBuildFence("snapshot-offline-build"),
  });
  const request = root(input.data);
  let step = planner.next(request, []);
  const observations: JsonValue[] = [];
  while (step.kind === "observe") {
    const names = [
      ...step.prepared.request.code.matchAll(
        /"([^"\\]*(?:\\.[^"\\]*)*)": _cad_alias_snapshot/g
      ),
    ].map((match) => JSON.parse(`"${match[1]}"`) as string);
    assert.ok(names.length, "alias observation has explicit names");
    observations.push({
      stdout: JSON.stringify({
        version: 1,
        document: { name: target.name, creationId: target.creationId },
        aliases: Object.fromEntries(
          names.map((name) => [name, values[name] ?? null])
        ),
      }),
      stderr: "",
      returnValue: null,
    });
    step = planner.next(request, observations);
  }
  return step.prepared;
};

const strictAdmit = async (prepared: ReturnType<typeof observeAliases>) => {
  assert.ok(prepared.typeCheckPrelude);
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  let checked: Awaited<ReturnType<typeof admission.check>>;
  try {
    checked = await admission.check(admission.prepare(native.admissionCode));
  } catch (error) {
    const details =
      typeof error === "object" && error !== null && "pythonCheck" in error
        ? error.pythonCheck
        : error;
    assert.fail(JSON.stringify(details));
  }
  assert.equal(checked.report.status, "passed", JSON.stringify(checked.report));
};

const tokenData = {
  scope: {
    kind: "explicit-bindings",
    document: {
      creationId: target.creationId,
      fileId: target.fileId,
      version: target.version,
    },
  },
  bindings: [
    {
      role: "housing",
      sourceId: "housing-definition-v3",
      ref: { kind: "body", token: "housing-body-token" },
      instance: [],
    },
  ],
};

test("snapshot.capture_v2 has one document-target method and a narrow root-body payload", async () => {
  const prepared = observeAliases(snapshotMethod, root(tokenData).input, {});
  const code = prepared.request.code;

  assert.equal(snapshotMethod.operation, "snapshot.capture_v2");
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.match(code, /def _snapshot_capture_v2\(/);
  assert.match(code, /def _snapshot_capture_pair_root\(/);
  assert.doesNotMatch(code, /def _snapshot_capture_pair_instance\(/);
  assert.doesNotMatch(code, /def _snapshot_capture_occurrence\(/);
  assert.doesNotMatch(code, /def _reference_query_variant_/);
  assert.doesNotMatch(
    code,
    /_semantic_diff|_semantic_frame_audit|snapshot\.diff_v2/
  );
  assert.doesNotMatch(
    code,
    /occurrence\.entityToken|occurrence\.transform2|if occurrence/
  );
  assert.match(code, /_cad_basic_reference_token/);
  assert.doesNotMatch(
    code,
    /_cad_basic_reference_profile|_cad_basic_reference_name_alias/
  );
  await strictAdmit(prepared);
});

test("empty bindings omit every entity resolver and observation helper", async () => {
  const data = {
    scope: tokenData.scope,
    bindings: [],
  };
  const prepared = observeAliases(snapshotMethod, root(data).input, {});
  const code = prepared.request.code;

  assert.match(code, /def _snapshot_capture_v2_empty\(/);
  assert.doesNotMatch(
    code,
    /class CadContext|_cad_basic_reference|_reference_query/
  );
  assert.doesNotMatch(
    code,
    /_snapshot_capture_pair_|_snapshot_capture_occurrence/
  );
  assert.match(code, /scope\.get\("document"\)/);
  await strictAdmit(prepared);
});

test("absent aliases retain their identity guard without a current-value resolver", async () => {
  const data = {
    scope: tokenData.scope,
    bindings: [
      {
        role: "housing",
        sourceId: "housing-definition-v3",
        ref: "MissingAlias",
        instance: [],
      },
    ],
  };
  const prepared = observeAliases(snapshotMethod, root(data).input, {});
  const code = prepared.request.code;

  assert.match(code, /_cad_alias_assert_absent/);
  assert.doesNotMatch(code, /_cad_alias_assert_current/);
  await strictAdmit(prepared);
});

test("multiple observed nested alias queries compose only their concrete query variants", async () => {
  const data = {
    scope: tokenData.scope,
    bindings: [
      {
        role: "left",
        sourceId: "left-definition",
        ref: "LeftAlias",
        instance: [],
      },
      {
        role: "right",
        sourceId: "right-definition",
        ref: "RightAlias",
        instance: [],
      },
    ],
  };
  const aliases = {
    LeftAlias: JSON.stringify({
      kind: "body",
      query: {
        kind: "body",
        filters: {
          name: "Left",
          adjacency: {
            kind: "body",
            refs: [
              {
                query: {
                  kind: "body",
                  filters: { name: "LeftNeighbor" },
                },
              },
              {
                kind: "body",
                name: "LocatedNeighbor",
                path: ["Root:1", "Housing:2"],
              },
            ],
          },
        },
      },
    }),
    RightAlias: JSON.stringify({
      kind: "body",
      query: { kind: "body", filters: { name: "Right" } },
    }),
  };
  const prepared = observeAliases(snapshotMethod, root(data).input, aliases);
  const code = prepared.request.code;

  assert.match(code, /def _reference_query_variant_0\(/);
  assert.match(code, /def _reference_query_variant_1\(/);
  assert.match(code, /_reference_query_resolve_composed/);
  assert.match(code, /_cad_alias_assert_current/);
  assert.match(code, /def _snapshot_capture_normalize_reference\(/);
  assert.doesNotMatch(code, /_reference_query_filter_radius_reasons/);
  assert.doesNotMatch(code, /def _entity_query\(/);
  assert.doesNotMatch(code, /def _snapshot_capture_pair_instance\(/);
  await strictAdmit(prepared);
});

test("reference path normalization is emitted only for observed nested path references", async () => {
  const data = {
    scope: tokenData.scope,
    bindings: [
      {
        role: "housing",
        sourceId: "housing-definition-v3",
        ref: {
          kind: "body",
          token: "housing-body-token",
          path: ["Root:1", "Housing:2"],
        },
        instance: ["Root:1", "Housing:2"],
      },
    ],
  };
  const prepared = observeAliases(snapshotMethod, root(data).input, {});
  const code = prepared.request.code;

  assert.match(
    code,
    /normalized\["path"\] = "\+".join\(_cad_cast\("list\[str\]", path_values\)\)/
  );
  assert.match(code, /_snapshot_capture_normalize_reference/);
  assert.match(code, /_cad_basic_reference_token_path\(/);
  assert.match(code, /def _snapshot_capture_pair_instance\(/);
  assert.doesNotMatch(code, /def _snapshot_capture_pair_root\(/);
  assert.doesNotMatch(code, /def _reference_query_variant_/);
  await strictAdmit(prepared);
});

test("alias target segment paths select the reference path normalizer", async () => {
  const data = {
    scope: tokenData.scope,
    bindings: [
      {
        role: "housing",
        sourceId: "housing-definition-v3",
        ref: "HousingAlias",
        instance: [],
      },
    ],
  };
  const prepared = observeAliases(snapshotMethod, root(data).input, {
    HousingAlias: JSON.stringify({
      kind: "body",
      token: "housing-body-token",
      path: ["Root:1", "Housing:2"],
    }),
  });
  const code = prepared.request.code;

  assert.match(code, /def _snapshot_capture_normalize_reference\(/);
  assert.match(code, /reference\.get\('path'\), list/);
  await strictAdmit(prepared);
});

test("instance-only payloads omit root pose and visibility branches", async () => {
  const data = {
    scope: tokenData.scope,
    bindings: [
      {
        role: "housing",
        sourceId: "housing-definition-v3",
        ref: { kind: "body", token: "housing-body-token" },
        instance: ["Root:1", "Housing:2"],
      },
    ],
  };
  const prepared = observeAliases(snapshotMethod, root(data).input, {});
  const code = prepared.request.code;

  assert.match(code, /def _snapshot_capture_pair_instance\(/);
  assert.doesNotMatch(code, /def _snapshot_capture_pair_root\(/);
  assert.match(code, /occurrence\.entityToken/);
  assert.match(code, /occurrence\.transform2\.asArray\(\)/);
  assert.doesNotMatch(
    code,
    /occurrence\.entityToken if occurrence else None|occurrence\.transform2\.asArray\(\)\s+if occurrence else/
  );
  await strictAdmit(prepared);
});

test("mixed binding payloads select both shape-specific handlers", async () => {
  const data = {
    scope: tokenData.scope,
    bindings: [
      {
        role: "root-housing",
        sourceId: "root-housing-definition",
        ref: { kind: "body", token: "root-body-token" },
        instance: [],
      },
      {
        role: "nested-housing",
        sourceId: "nested-housing-definition",
        ref: { kind: "body", token: "nested-body-token" },
        instance: ["Root:1", "Housing:2"],
      },
    ],
  };
  const prepared = observeAliases(snapshotMethod, root(data).input, {});
  const code = prepared.request.code;

  assert.match(code, /def _snapshot_capture_pair_root\(/);
  assert.match(code, /def _snapshot_capture_pair_instance\(/);
  await strictAdmit(prepared);
});
