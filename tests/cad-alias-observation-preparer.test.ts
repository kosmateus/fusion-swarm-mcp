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
import { preparePinnedPython } from "../src/runtime/python";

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
const prepareDetached = createCadAliasObservationPreparer({
  sourceRoot: process.cwd(),
  detachTypeCheckSources: true,
});
const admission = createPythonAdmission({
  typingRoot: path.resolve("runtime/python/typing"),
});

test("observation consumes the checked background document without another selection", () => {
  for (const optional of [
    {},
    { fileId: "file" },
    { fileId: "file", version: 3 },
  ]) {
    const { request } = prepare(
      {
        ...root,
        input: {
          ...root.input,
          document: { ...root.input.document, ...optional },
        },
      },
      ["owned-alias"],
      {},
      0
    );
    assert.equal(request.activateDocument, false);
    assert.equal(request.documentBinding, "__swarm_document__");
    assert.match(request.code, /globals\(\)\["__swarm_document__"\]/);
    assert.doesNotMatch(
      request.code,
      /Application\.get|_cad_document_select|_cad_document_pin_/
    );
  }
});

test("first raw observation has only snapshot reads and pinned identity", async () => {
  const prepared = prepare(root, ["owned-alias"], {}, 0);
  assert.equal(prepared.request.resultMode, "none");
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

test("actual observation Native payload omits caller-result capture but keeps its envelope", async () => {
  const { request } = prepare(root, ["owned-alias"], {}, 0);
  const native = preparePinnedPython(
    request.code,
    request.document,
    request.resultMode,
    request.activateDocument,
    request.documentBinding
  );
  assert.doesNotMatch(
    native.code,
    /_swarm_scope\.get|_swarm_scope\["_mcp_result"\]/
  );
  assert.match(native.code, /"returnValue": None/);
  assert.match(native.code, /^_mcp_result = /m);
  await admission.check(admission.prepare(native.code));
});

test("detached typing context stays outside alias Caller and Native payloads", async () => {
  const prepared = prepareDetached(root, ["owned-alias"], {}, 0);
  const prelude = prepared.typeCheckPrelude;
  assert.ok(prelude);
  assert.match(prelude, /\bTYPE_CHECKING\b/);
  assert.doesNotMatch(prepared.request.code, /\bTYPE_CHECKING\b/);

  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prelude
  );
  assert.doesNotMatch(native.code, /\bTYPE_CHECKING\b/);
  assert.match(native.admissionCode, /\bTYPE_CHECKING\b/);
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
});

test("collector owns its SDK document cast independently of the alias snapshot helper", async () => {
  const code = prepare(root, ["owned-alias"], {}, 0).request.code;
  assert.match(
    code,
    /doc = _cad_document_cast\("adsk.core.Document", globals\(\)\["__swarm_document__"\]\)/
  );
  assert.match(code, /from typing import cast as _cad_document_cast/);
  assert.equal(
    [...code.matchAll(/^\s+import adsk\.core$/gm)].length,
    1,
    "Collector must own its document SDK type independently of raw alias typing"
  );
  await admission.check(admission.prepare(code));
});

for (const optional of [
  { fileId: "owned-file" },
  { fileId: "owned-file", version: 3 },
]) {
  test(`known ${"version" in optional ? "version" : "fileId"} observation preserves optional identity guards without an input cast`, async () => {
    const { request } = prepare(
      {
        ...root,
        input: {
          ...root.input,
          document: { ...root.input.document, ...optional },
        },
      },
      ["owned-alias"],
      {},
      0
    );
    const code = request.code;
    assert.doesNotMatch(
      code,
      /def _cad_document_pin_names\(|def _cad_document_pin_identity\(|isinstance\(pin|json\.loads/
    );
    assert.doesNotMatch(code, /pin: dict|_cad_document_pin_|Application\.get/);
    assert.match(code, /ctx = _CadDocumentContext\(doc, design\)/);
    const native = preparePinnedPython(
      code,
      request.document,
      request.resultMode,
      request.activateDocument,
      request.documentBinding
    );
    assert.match(native.code, /_swarm_file\.id != "owned-file"/);
    if ("version" in optional)
      assert.match(native.code, /_swarm_file\.versionNumber != 3/);
    await admission.check(admission.prepare(code));
    await admission.check(admission.prepare(native.code));
  });
}

test("subsequent collection guards every raw presence and absence before new reads", async () => {
  const prepared = prepare(root, ["next"], { absent: null, empty: "" }, 1);
  const code = prepared.request.code;
  const absent = '_cad_alias_assert_absent(ctx.root, "absent")';
  const empty = '_cad_alias_assert_current(ctx.root, "empty", "")';
  assert.ok(code.includes(absent));
  assert.ok(code.includes(empty));
  assert.ok(code.indexOf(absent) < code.indexOf("aliases = {"));
  assert.ok(code.indexOf(empty) < code.indexOf("aliases = {"));
  assert.ok(code.includes('_cad_alias_snapshot(ctx.root, "next")'));
  assert.ok(!code.includes("json.loads"));
  await admission.check(admission.prepare(code));
});

test("absent raw observation selects the presence-only guard, not a nullable value read", () => {
  assert.deepEqual(
    cadAliasObservationGuardLines({ missing: null, empty: "" }),
    [
      '_cad_alias_assert_current(ctx.root, "empty", "")',
      '_cad_alias_assert_absent(ctx.root, "missing")',
    ]
  );
});

for (const previous of [{ missing: null }, { empty: "" }, {}]) {
  test(`collector selects only the guards needed by ${JSON.stringify(previous)}`, async () => {
    const code = prepare(root, ["next"], previous, 1).request.code;
    assert.equal(
      code.includes("def _cad_alias_assert_absent("),
      Object.values(previous).includes(null)
    );
    assert.equal(
      code.includes("def _cad_alias_assert_current("),
      Object.values(previous).some((value) => value !== null)
    );
    assert.match(code, /def _cad_alias_snapshot\(/);
    assert.doesNotMatch(code, /expected: 'str \| None'/);
    await admission.check(admission.prepare(code));
  });
}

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
  // Actual pin and typing preparations are consumed without broad fallback.
  const code = prepare(root, ["owned-alias"], {}, 0).request.code;
  assert.doesNotMatch(code, /cad_document_pin,\s*cad_document_name/);
  assert.doesNotMatch(code, /isinstance\(collection, \(list, tuple\)\)/);
  assert.doesNotMatch(
    code,
    /_CAD_GENERIC|_CAD_TYPEVAR|_CadPinApplicationT|_CadPinDocumentT/
  );
  assert.doesNotMatch(
    code,
    /def _cad_document_pin_names\(|isinstance\(pin|pin: dict/
  );
  assert.doesNotMatch(code, /_cad_document_pin_fields|Application\.get/);
  assert.match(code, /globals\(\)\["__swarm_document__"\]/);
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
        exec(payload["code"], {"__swarm_document__": doc})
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
