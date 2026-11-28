import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
} from "../src/cad/methods/shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
} from "../src/cad/methods/shared/entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
  cadEntityParameterSnapshotTypingSources,
} from "../src/cad/methods/shared/entity-query";
import { createPythonAdmission } from "../src/python";

test("canonical parameter snapshot needs no unused context argument or context types", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.parameter-snapshot",
        roots: ["_cad_parameter_snapshot"],
        conditions: {},
        definitions: [
          ...cadDocumentDefinitions,
          ...cadEntityContextDefinitions,
          ...cadEntityQueryDefinitions,
        ],
        sources: [
          ...cadDocumentSources,
          ...cadEntityContextSources,
          ...cadEntityQuerySources,
        ],
        typingSources: [
          ...cadEntityContextTypingSources,
          ...cadEntityParameterSnapshotTypingSources,
        ],
        buildWrapper: () => 'print("PARAMETER_SNAPSHOT_COMPILED")\n',
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.parameter-snapshot",
    data: {},
    document: { name: "Owned", creationId: "offline-owned" },
  });
  assert.match(
    prepared.request.code,
    /def _cad_parameter_snapshot\(parameter:/
  );
  for (const unused of [
    "CadContext",
    "_cad_parameter_info",
    "_cad_entity_context",
    "_entity_query",
    "_entity_candidates",
    "allOccurrences",
  ]) {
    assert.equal(prepared.request.code.includes(unused), false, unused);
  }
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});
