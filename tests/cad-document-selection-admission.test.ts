import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "../src/cad/methods/shared/document";
import { createPythonAdmission } from "../src/python";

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
