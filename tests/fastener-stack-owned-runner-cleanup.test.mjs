import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { preparePinnedPython } from "../dist/runtime/python.js";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const templatePath = path.join(
  projectRoot,
  "scripts/fastener-stack-owned-runner/templates/guarded-close-pinned-anchor.py.template"
);
const typingRoot =
  process.env.FASTENER_STACK_TYPING_ROOT ??
  path.join(projectRoot, "runtime/python/typing");
const pythonExecutable =
  process.env.FASTENER_STACK_PYTHON ?? "/usr/bin/python3.12";
const require = createRequire(import.meta.url);
const { createPythonAdmission } = require("../dist/python/index.js");

const replaceQuotedPlaceholder = (source, name, value) => {
  const token = `"__${name}__"`;
  assert.equal(source.split(token).length - 1, 1, `Expected one ${token}`);
  return source.replace(token, JSON.stringify(value));
};

const renderTemplate = (template, values, jsonValues) => {
  let code = template;
  for (const [name, value] of Object.entries(values))
    code = replaceQuotedPlaceholder(code, name, value);
  for (const [name, value] of Object.entries(jsonValues))
    code = replaceQuotedPlaceholder(code, name, JSON.stringify(value));
  assert.doesNotMatch(code, /__[A-Z][A-Z0-9_]*__/);
  return code;
};

test("anchor-pinned guarded cleanup passes strict admission with fixture owner guards", async () => {
  const template = fs.readFileSync(templatePath, "utf8");
  const anchor = { name: "Offline anchor", creationId: "anchor-test-001" };
  const fixture = {
    name: "FMCAD-FASTENER-STACK-PR160-OWNED-OFFLINE-TEST",
    creationId: "fixture-test-001",
  };
  const ownerValue = "fastener-stack-offline-test:owner-marker";
  const rootToken = "offline-root-token";
  const baseline = [{ ...anchor }];
  const baselineState = {
    ...anchor,
    isValid: true,
    isSaved: false,
    isModified: false,
  };
  const setup = {
    phase: "owned-design-setup",
    fixture: {
      ...fixture,
      ownerGroup: "fusion-swarm-qualification",
      ownerName: "owner",
      ownerValue,
      isSaved: false,
      isModified: true,
      rootToken,
      geometryCounts: { bodies: 0, sketches: 0, features: 0 },
    },
    baselineDocuments: [baselineState],
  };
  const expectedTargetState = {
    document: {
      ...fixture,
      isValid: true,
      isSaved: false,
      isModified: true,
      ownerValue,
      designParentMatches: true,
    },
    root: {
      name: "Root",
      isValid: true,
      entityToken: rootToken,
      geometryCounts: { bodies: 0, sketches: 0, features: 0 },
    },
    inventory: [...baseline, fixture].sort(
      (left, right) =>
        left.name.localeCompare(right.name) ||
        left.creationId.localeCompare(right.creationId)
    ),
    baselineStates: [baselineState],
  };
  const code = renderTemplate(
    template,
    {
      OWNED_FIXTURE_NAME: fixture.name,
      OWNED_FIXTURE_CREATION_ID: fixture.creationId,
      OWNER_MARKER: ownerValue,
      ROOT_COMPONENT_TOKEN: rootToken,
      ANCHOR_NAME: anchor.name,
      ANCHOR_CREATION_ID: anchor.creationId,
    },
    {
      INITIAL_PUBLIC_INVENTORY_JSON: baseline,
      SETUP_STATE_JSON: setup,
      PREFLIGHT_TARGET_STATE_JSON: expectedTargetState,
    }
  );
  const request = {
    requestId: "offline-cleanup-test",
    code,
    document: anchor,
    resultMode: "capture",
    activateDocument: false,
    documentBinding: "__swarm_document__",
  };
  const wrapper = preparePinnedPython(
    request.code,
    request.document,
    request.resultMode,
    request.activateDocument,
    request.documentBinding
  );

  assert.match(
    code,
    /_documents\.item\(_index\)\.creationId == _fixture_creation_id/
  );
  assert.match(code, /_bound_document != _anchor/);
  assert.match(code, /OWNED_DOCUMENT_MARKER_MISMATCH/);
  assert.ok(
    code.indexOf("OWNED_DOCUMENT_MARKER_MISMATCH") <
      code.indexOf("_document.close(False)")
  );
  assert.equal(code.split("_document.close(False)").length - 1, 1);
  assert.doesNotMatch(code, /_bound_document != _document/);
  assert.match(wrapper.code, /_swarm_matches/);
  assert.match(
    wrapper.code,
    /"name": "Offline anchor", "creationId": "anchor-test-001"/
  );
  assert.match(
    wrapper.code,
    /_swarm_assert_target\(\)\n_mcp_result = _swarm_result/
  );

  const admission = createPythonAdmission({
    typingRoot,
    definitionsRoot: typingRoot,
    pythonExecutable,
  });
  const prepared = admission.prepare(wrapper.admissionCode);
  const certificate = await admission.check(prepared);

  assert.equal(
    certificate.report.status,
    "passed",
    JSON.stringify(certificate.report)
  );
});
