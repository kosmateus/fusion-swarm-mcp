import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import {
  cadAliasObservationGuardLines,
  createCadAliasObservationPreparer,
} from "../src/cad/alias-observation-preparer";
import {
  cadObservedChildRequestId,
  type CadObservedRoot,
} from "../src/cad/observed-advance";
import { createPythonAdmission } from "../src/python";

const root: CadObservedRoot = {
  clientId: "host",
  requestId: "owned-root",
  buildId: "bound-build",
  input: {
    operation: "fixture.alias.target",
    data: { entity: "owned-alias" },
    document: { name: "Owned", creationId: "owned-id" },
  },
};

const prepare = createCadAliasObservationPreparer({
  sourceRoot: process.cwd(),
});
const admission = createPythonAdmission({
  typingRoot: path.resolve("runtime/python/typing"),
});

test("first raw observation has only snapshot reads and pinned identity", async () => {
  const prepared = prepare(root, ["owned-alias"], {}, 0);
  assert.equal(prepared.request.requestId, cadObservedChildRequestId(root, 0));
  assert.deepEqual(prepared.request.document, root.input.document);
  for (const absent of [
    "class CadContext",
    "class _CadRootBodyContext",
    "def ref(",
    "def resolve(",
    "_entity_query",
    "_cad_alias_assert_current",
    "json.loads",
    "boundingBox",
    "allOccurrences",
    "isLightBulbOn",
  ])
    assert.ok(!prepared.request.code.includes(absent), absent);
  assert.ok(prepared.request.code.includes("ctx.assert_identity()"));
  assert.ok(
    prepared.request.code.includes(
      '_cad_alias_snapshot(ctx.root, "owned-alias")'
    )
  );
  await admission.check(admission.prepare(prepared.request.code));
});

test("subsequent collection guards every raw presence and absence before new reads", async () => {
  const prepared = prepare(root, ["next"], { absent: null, empty: "" }, 1);
  const code = prepared.request.code;
  const absent = '_cad_alias_assert_current(ctx.root, "absent", None)';
  const empty = '_cad_alias_assert_current(ctx.root, "empty", "")';
  assert.ok(code.includes(absent));
  assert.ok(code.includes(empty));
  assert.ok(code.indexOf(absent) < code.indexOf("aliases = {"));
  assert.ok(code.indexOf(empty) < code.indexOf("aliases = {"));
  assert.ok(code.includes('_cad_alias_snapshot(ctx.root, "next")'));
  assert.ok(!code.includes("json.loads"));
  await admission.check(admission.prepare(code));
});

test("invalid raw snapshots and repeated names are not silently normalized", () => {
  assert.throws(() => prepare(root, [], {}, 0), /distinct new names/);
  assert.throws(
    () => prepare(root, ["same", "same"], {}, 0),
    /distinct new names/
  );
  assert.throws(
    () => prepare(root, ["same"], { same: null }, 0),
    /distinct new names/
  );
  const invalid = Object.fromEntries([["missing", undefined]]);
  assert.throws(
    () => cadAliasObservationGuardLines(invalid as never),
    /exact raw strings/
  );
  assert.deepEqual(cadAliasObservationGuardLines({ quoted: '"\n\\' }), [
    '_cad_alias_assert_current(ctx.root, "quoted", "\\"\\n\\\\")',
  ]);
});

test("NameCID observation emits neither unused raw pin tuple nor legacy collection branches", () => {
  // Regression for the pending canonical fix fmcad-9ni.63. Not a live PASS.
  const code = prepare(root, ["owned-alias"], {}, 0).request.code;
  assert.doesNotMatch(code, /cad_document_pin,\s*cad_document_name/);
  assert.doesNotMatch(code, /isinstance\(collection, \(list, tuple\)\)/);
});

test("actual collector refuses changed presence or bytes before reading any new alias", () => {
  const code = prepare(root, ["next"], { absent: null, empty: "" }, 1).request
    .code;
  const fixture = `
import contextlib, io, json, sys, types
payload = json.load(sys.stdin)
reads = []
class Attributes:
    def itemByName(self, group, name):
        assert group == "fmcad.aliases"
        reads.append(name)
        if name == "next" and payload.get("invalidate"):
            doc.isValid = False
        value = payload["values"].get(name)
        return None if value is None else types.SimpleNamespace(value=value)
doc = types.SimpleNamespace(name="Owned", creationId="owned-id", isValid=True,
                            allDocumentReferences=types.SimpleNamespace(count=0))
design = types.SimpleNamespace(parentDocument=doc,
                               rootComponent=types.SimpleNamespace(attributes=Attributes()))
doc.products = types.SimpleNamespace(itemByProductType=lambda kind: design)
class Documents:
    count = 1
    def item(self, index):
        assert index == 0
        return doc
app = types.SimpleNamespace(documents=Documents())
adsk = types.ModuleType("adsk")
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
core.Application = types.SimpleNamespace(get=lambda: app)
fusion.Design = types.SimpleNamespace(cast=lambda value: value)
adsk.core, adsk.fusion = core, fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})
output = io.StringIO()
error = None
try:
    with contextlib.redirect_stdout(output):
        exec(payload["code"], {})
except Exception as failure:
    error = str(failure)
print(json.dumps({"reads": reads, "error": error, "stdout": output.getvalue()}))
`;
  for (const [values, expectedReads, succeeds, invalidate] of [
    [{ empty: "", next: '"target"' }, ["absent", "empty", "next"], true],
    [{ absent: "", empty: "" }, ["absent"], false],
    [{ empty: "changed" }, ["absent", "empty"], false],
    [{}, ["absent", "empty"], false],
    [{ empty: "", next: '"target"' }, ["absent", "empty", "next"], false, true],
  ] as const) {
    const run = spawnSync("python3", ["-c", fixture], {
      input: JSON.stringify({ code, values, invalidate }),
      encoding: "utf8",
      timeout: 5000,
    });
    assert.equal(run.status, 0, run.stderr);
    const result = JSON.parse(run.stdout);
    assert.deepEqual(result.reads, expectedReads);
    if (succeeds) {
      assert.equal(result.error, null);
      assert.deepEqual(JSON.parse(result.stdout).aliases, { next: '"target"' });
    } else {
      assert.match(result.error, invalidate ? /identity changed/i : /alias/i);
      assert.equal(result.stdout, "");
    }
  }
});
