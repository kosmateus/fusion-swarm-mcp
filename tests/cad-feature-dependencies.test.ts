import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod as featureDependenciesMethod } from "../src/cad/methods/feature-dependencies";
import { cadMethod as parameterDependenciesMethod } from "../src/cad/methods/param-dependencies";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const pin: DocumentPin = {
  name: "Feature dependency fixture",
  creationId: "feature-dependency-creation",
};
const runtime = createCadRuntime({
  sourceRoot,
  methods: [featureDependenciesMethod, parameterDependenciesMethod],
});

const prepare = (operation: string, data: JsonValue = {}) =>
  runtime.prepare({
    operation,
    data,
    document: pin,
    requestId: `feature-dependencies-${operation}`,
  });

test("feature.dependencies is registered as the canonical parameter-dependency alias", () => {
  const registered = loadCadMethodModules(
    resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    registered.filter((method) => method.operation === "feature.dependencies")
      .length,
    1
  );
  const { resultMode, ...featureDependenciesSource } =
    featureDependenciesMethod;
  assert.equal(resultMode, "none");
  assert.deepEqual(
    { ...featureDependenciesSource, operation: "param.dependencies" },
    parameterDependenciesMethod
  );
});

test("feature.dependencies sends a no-caller-result request with the pinned Native envelope", () => {
  for (const [data, expectedCall] of [
    [{}, "_param_dependencies(design)"],
    [{ name: "double" }, '_param_dependencies_named(design, "double")'],
  ] as const) {
    const prepared = prepare("feature.dependencies", data);
    assert.equal(prepared.request.resultMode, "none");
    assert.equal(prepare("param.dependencies").request.resultMode, undefined);
    assert.ok(
      prepared.request.code.includes(`print(json.dumps(${expectedCall}`)
    );
    assert.ok(
      prepared.request.code.includes(
        `if doc.name != ${JSON.stringify(pin.name)} or doc.creationId != ${JSON.stringify(pin.creationId)}:`
      )
    );

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode
    );
    assert.equal(native.sourceHash, prepared.sourceHash);
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code).digest("hex")
    );
    assert.ok(
      native.code.includes(`"swarmSourceHash": "${prepared.sourceHash}"`)
    );
    assert.ok(native.code.includes(`"pid": _swarm_os.getpid()`));
    assert.ok(
      native.code.includes(
        `"document": {"name": ${JSON.stringify(pin.name)}, "creationId": ${JSON.stringify(pin.creationId)}}`
      )
    );
    assert.ok(native.code.includes('"returnValue": None'));
    assert.ok(native.code.includes("_swarm_document.activate()"));
    assert.ok(
      native.code.includes(
        `_swarm_document.creationId != ${JSON.stringify(pin.creationId)}`
      )
    );
    assert.doesNotMatch(native.code, /_swarm_scope\["_mcp_result"\]/);
    assert.doesNotMatch(native.code, /_swarm_scope\.get\("_mcp_result"\)/);
    assert.doesNotMatch(native.code, /str\(_swarm_scope/);
  }
});

test("feature.dependencies reuses the minimal canonical payload for each input", () => {
  for (const data of [{}, { name: "double" }, { name: "missing" }]) {
    const feature = prepare("feature.dependencies", data);
    const canonical = prepare("param.dependencies", data);
    assert.equal(feature.request.code, canonical.request.code);
    assert.equal(
      feature.artifact.sha256,
      createHash("sha256").update(feature.request.code).digest("hex")
    );
    assert.deepEqual(feature.request.document, pin);
  }

  const feature = prepare("feature.dependencies");
  const code = feature.request.code;
  for (const required of [
    "def _param_dependencies(",
    "def _param_dependencies_items(",
    "def _param_dependencies_parameter(",
    "def _param_dependencies_response(",
    "app.activeDocument",
    "Active Fusion document does not match the exact pin",
  ])
    assert.ok(code.includes(required), required);
  for (const unnecessary of [
    "def _param_dependencies_named(",
    "def _param_dependencies_unique(",
    "class CadContext",
    "_cad_entity_query",
    "_cad_entity_context",
    "from fmcad",
    ".dataFile",
  ])
    assert.ok(!code.includes(unnecessary), unnecessary);

  const named = prepare("feature.dependencies", { name: "double" });
  const namedCode = named.request.code;
  for (const required of [
    "def _param_dependencies_named(",
    "def _param_dependencies_unique(",
    '_param_dependencies_named(design, "double")',
    "Active Fusion document does not match the exact pin",
  ])
    assert.ok(namedCode.includes(required), required);
  for (const unnecessary of [
    "def _param_dependencies(design:",
    "parameters = _param_dependencies_items(",
    "class CadContext",
    "_cad_entity_query",
    "def _cad_document_target(",
  ])
    assert.ok(!namedCode.includes(unnecessary), unnecessary);
});

test("feature.dependencies rejects unsupported input and its payload passes strict SDK admission", async () => {
  assert.throws(
    () =>
      prepare("feature.dependencies", { name: "base", feature: "Extrude1" }),
    /param\.dependencies accepts only optional name/
  );
  assert.throws(
    () => prepare("feature.dependencies", ["base"]),
    /param\.dependencies accepts only optional name/
  );
  assert.throws(
    () => prepare("feature.dependencies", { name: 42 }),
    /param\.dependencies name must be a string/
  );

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const input of [{}, { name: "double" }]) {
    const prepared = prepare("feature.dependencies", input);
    await admission.check(admission.prepare(prepared.request.code));
  }
});
