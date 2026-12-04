import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
} from "../src/cad/methods/shared/entity-context";
import { createPythonAdmission } from "../src/python";

test(
  "basic reference source plan excludes geometric query code and passes Python admission",
  { timeout: 30_000 },
  async () => {
    const runtime = createCadRuntime({
      sourceRoot: process.cwd(),
      methods: [
        {
          operation: "fixture.entity-context",
          roots: ["_cad_entity_context"],
          conditions: {},
          definitions: cadEntityContextDefinitions,
          sources: cadEntityContextSources,
          typingSources: cadEntityContextTypingSources,
          buildWrapper: () =>
            [
              "import adsk.core",
              'def typed_sketch_reference(context: "CadContext") -> "adsk.fusion.Sketch":',
              '    return context.resolve("Section", "sketch")',
              'print("CONTEXT_COMPILED")',
              "",
            ].join("\n"),
        },
      ],
    });
    const prepared = runtime.prepare({
      operation: "fixture.entity-context",
      data: {},
      document: { creationId: "owned-offline-context", name: "Context" },
    });
    for (const queryOnly of [
      "class _CadQueryContext",
      "def _entity_query",
      "def _entity_resolve_reference",
      "def _cad_json",
      "def _expression",
    ]) {
      assert.equal(prepared.request.code.includes(queryOnly), false, queryOnly);
    }
    assert.match(prepared.request.code, /class CadContext/);
    assert.match(
      prepared.request.code,
      /def _cad_basic_reference_name_snapshot\(/
    );
    assert.match(
      prepared.request.code,
      /alias_snapshot = _cad_alias_snapshot\(ctx\.root, name\)/
    );
    assert.equal(
      prepared.request.code.includes("def _cad_alias_assert_current("),
      false
    );
    const admission = createPythonAdmission({
      typingRoot: path.resolve("runtime/python/typing"),
    });
    await admission.check(admission.prepare(prepared.request.code));
  }
);
