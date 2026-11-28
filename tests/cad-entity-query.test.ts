import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
  cadEntityQueryContextDefinitions,
  cadEntityQueryContextSources,
} from "../src/cad/methods/shared/entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
  cadEntityQueryTypingSources,
} from "../src/cad/methods/shared/entity-query";
import { createPythonAdmission } from "../src/python";

test("full query source plan stays narrow and the resolver closure passes strict Python", async () => {
  const definitions = [
    ...cadEntityContextDefinitions,
    ...cadEntityQueryContextDefinitions,
    ...cadEntityQueryDefinitions,
  ];
  const sources = [
    ...cadEntityContextSources,
    ...cadEntityQueryContextSources,
    ...cadEntityQuerySources,
  ];
  const typingSources = [
    ...cadEntityContextTypingSources,
    ...cadEntityQueryTypingSources,
  ];
  const buildWrapper = () =>
    'import adsk.core\nprint("ENTITY_QUERY_COMPILED")\n';
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.entity-query",
        roots: ["_cad_entity_query_context", "_entity_resolve_reference"],
        conditions: {},
        definitions,
        sources,
        typingSources,
        buildWrapper,
      },
      {
        operation: "fixture.entity-query.strict",
        roots: ["_cad_entity_context", "_entity_resolve_reference"],
        conditions: {},
        definitions,
        sources,
        typingSources,
        buildWrapper,
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.entity-query",
    data: {},
    document: { creationId: "owned-offline-query", name: "Query" },
  });

  for (const required of [
    "def _entity_resolve_reference",
    "def _entity_query",
    "def _entity_filters",
    "def _entity_stats",
    "def _entity_describe",
    "def _cad_parameter_info",
    "class _CadQueryContext",
  ]) {
    assert.ok(prepared.request.code.includes(required), required);
  }
  for (const excluded of [
    "def _entity_find",
    "def _entity_inspect",
    "CAD_HANDLERS.update",
  ]) {
    assert.equal(prepared.request.code.includes(excluded), false, excluded);
  }

  const resolver = runtime.prepare({
    operation: "fixture.entity-query.strict",
    data: {},
    document: { creationId: "owned-offline-query", name: "Query" },
  });
  assert.match(resolver.request.code, /def _entity_resolve_reference/);
  assert.equal(resolver.request.code.includes("class _CadQueryContext"), false);
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(resolver.request.code));
  await admission.check(admission.prepare(prepared.request.code));
});

test("historical query-reference edge cases pass offline", () => {
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", path.resolve("tests/fixtures/entity-query-test.py")],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
});
