import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import path from "node:path";
import test from "node:test";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import { loadPackagedCadMethodModules } from "../src/cad/compiler";
import {
  cadObservedMaterialPropertiesOperation,
  createCadObservedMaterialPropertiesPlanner,
} from "../src/cad/observed-material-properties";
import {
  cadObservedChildRequestId,
  type CadObservedRoot,
} from "../src/cad/observed-advance";
import { preparePinnedPython } from "../src/runtime/python";
import { createPythonAdmission } from "../src/python";

const sourceRoot = path.resolve(__dirname, "../..");
const document = { name: "Observed material", creationId: "document-cid" };
const target = {
  resourceId: "material-copy-id",
  resourceName: "Material copy",
};
const root: CadObservedRoot = {
  clientId: "observed-material-test",
  requestId: "material-root",
  buildId: "test-build",
  input: {
    operation: cadObservedMaterialPropertiesOperation,
    data: target,
    document,
  },
};
const property = {
  id: "density",
  name: "Density",
  type: "FloatProperty",
  pythonClass: "FloatProperty",
  objectType: "adsk::core::FloatProperty",
  units: true,
  texture: false,
  limits: false,
  valueShape: "number",
  valueClass: "builtins.float",
  valueObjectType: null,
  valueObjectTypePresent: false,
};
const observation = {
  documentCreationId: document.creationId,
  ...target,
  propertyCount: 1,
  properties: [property],
};

const strictAdmission = createPythonAdmission({
  typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
});

const checkPrepared = async (prepared: {
  readonly request: {
    readonly code: string;
    readonly document: CadObservedRoot["input"]["document"];
    readonly resultMode?: "capture" | "none";
    readonly activateDocument?: boolean;
    readonly documentBinding?: "__swarm_document__";
  };
  readonly typeCheckPrelude?: string;
}) => {
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  return strictAdmission.check(strictAdmission.prepare(native.admissionCode));
};

const planner = () =>
  createCadObservedMaterialPropertiesPlanner({
    sourceRoot,
    build: createCadObservedBuildFence(root.buildId),
  });

test("observed material-properties stays outside the public CAD method registry", () => {
  assert.equal(
    loadPackagedCadMethodModules().some(
      ({ operation }) => operation === cadObservedMaterialPropertiesOperation
    ),
    false
  );
});

test("private material-properties observed planner binds the first read to exact owner", async () => {
  const plan = planner().next(root, []);
  assert.equal(plan.kind, "observe");
  assert.equal(
    plan.prepared.request.requestId,
    cadObservedChildRequestId(root, 0)
  );
  assert.deepEqual(plan.prepared.request.document, document);
  assert.equal(plan.prepared.request.resultMode, "none");
  assert.equal(plan.prepared.request.activateDocument, false);
  assert.equal(plan.prepared.request.documentBinding, "__swarm_document__");
  assert.equal(
    createHash("sha256").update(plan.prepared.request.code).digest("hex"),
    plan.prepared.sourceHash
  );
  assert.match(
    plan.prepared.typeCheckPrelude ?? "",
    /if TYPE_CHECKING:[\s\S]*class _CadStylePropertyResource/
  );
  assert.match(
    plan.prepared.request.code,
    /_cad_style_property_resource_shape/
  );
  assert.match(plan.prepared.request.code, /"document-cid"/);
  assert.match(plan.prepared.request.code, /"material-copy-id"/);
  assert.match(plan.prepared.request.code, /"Material copy"/);
  assert.match(
    plan.prepared.request.code,
    /_cad_style_property_final_resource != _cad_style_property_resource/
  );
  assert.doesNotMatch(
    plan.prepared.request.code,
    /_cad_style_property_read_\d|_cad_style_property_rows =|appearanceProperties|_style_report/
  );
  await checkPrepared(plan.prepared);
});

test("projection consumes only the broker-observed shape and stays strict", async () => {
  const next = planner().next(root, [
    {
      stdout: JSON.stringify(observation),
      stderr: "",
      returnValue: null,
    },
  ]);
  assert.equal(next.kind, "execute");
  assert.equal(
    next.prepared.request.requestId,
    cadObservedChildRequestId(root, 1)
  );
  assert.deepEqual(next.prepared.request.document, document);
  assert.equal(next.prepared.request.resultMode, "none");
  assert.equal(next.prepared.request.activateDocument, false);
  assert.equal(next.prepared.request.documentBinding, "__swarm_document__");
  assert.match(next.prepared.request.code, /def _cad_style_property_read_0/);
  assert.match(next.prepared.request.code, /_cad_style_property_rows = \(/);
  assert.match(
    next.prepared.request.code,
    /"material-copy-id", "Material copy"/
  );
  assert.match(
    next.prepared.request.code,
    /_cad_style_final_resource != _cad_style_resource/
  );
  assert.doesNotMatch(
    next.prepared.request.code,
    /def _cad_style_property_(?:shape|collection_shape|resource_shape|value_shape)\(|AppearanceTextureProperty|IntegerProperty\.cast/
  );
  await checkPrepared(next.prepared);
});

test("observed properties reject target changes, unpinned documents, and extra input", () => {
  const current = planner();
  assert.throws(
    () =>
      current.next(
        {
          ...root,
          input: { ...root.input, data: { ...target, extra: true } },
        },
        []
      ),
    /Invalid observed material-properties input/
  );
  assert.throws(
    () =>
      current.next(
        {
          ...root,
          input: {
            ...root.input,
            document: { name: document.name, fileId: "file-id" },
          },
        },
        []
      ),
    /Invalid observed material-properties input/
  );
  for (const foreign of [
    { ...observation, documentCreationId: "foreign-document" },
    { ...observation, resourceId: "other-id" },
    { ...observation, resourceName: "Other name" },
  ]) {
    assert.throws(
      () =>
        current.next(root, [
          {
            stdout: JSON.stringify(foreign),
            stderr: "",
            returnValue: null,
          },
        ]),
      /Invalid observed/
    );
  }
  assert.throws(
    () =>
      current.next(root, [
        { stdout: JSON.stringify(observation), stderr: "", returnValue: null },
        { stdout: "{}", stderr: "", returnValue: null },
      ]),
    /Invalid observed material-properties input/
  );
});
