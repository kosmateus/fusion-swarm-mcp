import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadDocumentHostBindingTypeCheckSources,
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "../src/cad/methods/shared/document";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

test("the shared document selector and Design guard pass strict SDK admission", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.document-admission",
        roots: ["_cad_document_target", "_cad_document_design"],
        conditions: {},
        definitions: cadDocumentDefinitions,
        sources: cadDocumentSources,
        typingSources: cadDocumentTypingSources,
        buildWrapper: () =>
          [
            "import adsk.core",
            'pin: dict[str, object] = {"name": "Fixture", "creationId": "owned"}',
            "app = adsk.core.Application.get()",
            "doc = _cad_document_target(app, pin)",
            "_cad_document_design(doc)",
            "print(doc.creationId)",
            "",
          ].join("\n"),
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.document-admission",
    data: {},
    document: { name: "Fixture", creationId: "owned" },
  });
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});

test("the shared host-document typing facet admits the exact binding without a method dependency", async () => {
  const operation = "fixture.host-document-typing";
  const wrapper = [
    "def _host_document_name() -> str:",
    "    return __swarm_document__.name",
    "print(_host_document_name())",
    "",
  ].join("\n");
  const document = {
    name: "Host document typing fixture",
    creationId: "host-document-typing-fixture",
  };
  const prepare = (
    typeCheckSources: typeof cadDocumentHostBindingTypeCheckSources
  ) =>
    createCadRuntime({
      sourceRoot: process.cwd(),
      methods: [
        {
          operation,
          resultMode: "none",
          activateDocument: false,
          documentBinding: "__swarm_document__",
          roots: [],
          conditions: {},
          definitions: [],
          sources: [],
          typeCheckSources,
          buildWrapper: () => wrapper,
        },
      ],
    }).prepare({ operation, data: {}, document });
  const prepared = prepare(cadDocumentHostBindingTypeCheckSources);

  assert.match(
    prepared.request.code,
    /if TYPE_CHECKING:\n\s+import adsk\.core/
  );
  assert.match(
    prepared.request.code,
    /__swarm_document__: adsk\.core\.Document/
  );
  assert.doesNotMatch(prepared.request.code, /document\.status\.readback/);

  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);

  const withoutHostTyping = preparePinnedPython(
    prepare([]).request.code,
    document,
    "none",
    false,
    "__swarm_document__"
  );
  await assert.rejects(
    admission.check(admission.prepare(withoutHostTyping.admissionCode))
  );
});
