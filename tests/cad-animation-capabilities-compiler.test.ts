import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/animation-capabilities";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document = {
  name: "Animation capability offline fixture",
  creationId: "animation-capabilities-offline",
} satisfies DocumentPin;
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

test("animation.capabilities is discovered from its independent method module", () => {
  const methods = loadCadMethodModules(
    resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "animation.capabilities")
      .length,
    1
  );
});

const prepare = (data: JsonValue = {}, pin: DocumentPin = document) =>
  runtime.prepare({
    operation: "animation.capabilities",
    data,
    document: pin,
    requestId: "animation-capabilities-offline-request",
  });

const pythonHarness = `
import contextlib, io, json, sys, types, typing

request = json.load(sys.stdin)
calls = []
cast_types = []
original_cast = typing.cast

def tracked_cast(type_expression, value):
    cast_types.append(type_expression)
    return original_cast(type_expression, value)

typing.cast = tracked_cast

class References:
    @property
    def count(self):
        calls.append("top-level-guard")
        return 0

class Document:
    def __init__(self, name, creation_id, top_level=True):
        self.name = name
        self.creationId = creation_id
        self.top_level = top_level
        self.products = types.SimpleNamespace(
            itemByProductType=lambda product_type: design
        )

    @property
    def allDocumentReferences(self):
        if not self.top_level:
            raise RuntimeError("non-top-level document")
        return References()

class Storyboards:
    @staticmethod
    def item(*args):
        calls.append("item")
        raise AssertionError("Capabilities must not inspect storyboards")

    @staticmethod
    def add(*args):
        calls.append("add")
        raise AssertionError("Capabilities must not create storyboards")

class AnimationManager:
    @property
    def storyboards(self):
        calls.append("storyboards-getter")
        raise RuntimeError("assetRoot")

    @property
    def isAnimationWorkspaceActive(self):
        return False

    def activateAnimationWorkspace(self):
        calls.append("activate-workspace")
        raise AssertionError("Capabilities must not activate the workspace")

class Design:
    @staticmethod
    def cast(product):
        return product

design = types.SimpleNamespace(animationManager=AnimationManager())
target = Document(
    request["document"]["name"], request["document"]["creationId"]
)
child = Document(target.name, "nested-document", top_level=False)

def get_application():
    raise AssertionError("Caller must use the Native-bound document")

core = types.ModuleType("adsk.core")
core.Application = type("Application", (), {"get": staticmethod(get_application)})
fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
fusion.Storyboards = Storyboards
adsk = types.ModuleType("adsk")
adsk.core = core
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

output = io.StringIO()
try:
    with contextlib.redirect_stdout(output):
        exec(
            compile(request["code"], "<animation-capabilities>", "exec"),
            {"__name__": "__main__", "__swarm_document__": target},
        )
finally:
    typing.cast = original_cast
result = json.loads(output.getvalue())
assert result["available"] is True
assert result["workspaceActive"] is False
assert result["listAvailable"] is True
assert result["createAvailable"] is True
assert result["workspaceActivationAvailable"] is True
assert calls == ["top-level-guard"], calls
assert "_CadPinDocument" not in cast_types, cast_types

try:
    exec(
        compile(request["code"], "<animation-capabilities>", "exec"),
        {"__name__": "__main__", "__swarm_document__": child},
    )
except ValueError as error:
    assert "expected one match, found 0" in str(error), error
else:
    raise AssertionError("Capabilities must reject a non-top-level document")
`;

test("compiled animation.capabilities consumes the Native-checked handle and emits its minimum read-only closure", () => {
  const prepared = prepare();
  const repeat = prepare();
  const code = prepared.request.code;

  assert.equal(code, repeat.request.code);
  assert.equal(prepared.sourceHash, repeat.sourceHash);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(code).digest("hex")
  );
  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  for (const required of [
    "def _animation_capabilities(",
    "def _cad_document_design(",
    '    def _read_document() -> "_CadPinDocument": ...',
    '    def _read_document() -> "_CadPinDocument":',
    '        return globals()["__swarm_document__"]',
    "doc = _read_document()",
    "doc.allDocumentReferences.count",
    "type(manager)",
    "type[_cad_document_fusion.AnimationManager] | type[None]",
    'getattr(manager_type, "storyboards", None)',
    'getattr(_cad_document_fusion, "Storyboards", None)',
    "_cad_document_cast",
    "animationManager",
    "activateAnimationWorkspace",
    "doc.creationId",
    "expected one match, found 0",
    "No exposed stable action-creation interface",
    '"operation": "animation.seek"',
  ])
    assert.ok(code.includes(required), required);
  for (const unnecessary of [
    "def _cad_document_target(",
    "def _cad_document_target_identity(",
    "_cad_document_target_identity(",
    "app.documents",
    ".documents.item(",
    "Application.get",
    'doc = _cad_document_cast("_CadPinDocument"',
    "_cad_document_pin_names",
    "def _cad_document_pin_identity(",
    "def _cad_document_pin_fields(",
    "_cad_document_pin_fields({",
    "def _cad_document_pin_validate_file_id(",
    "def _cad_document_pin_validate_version(",
    "def _cad_document_pin_verify_file_id(",
    "def _cad_document_pin_verify_version(",
    "def _cad_document_pin_file_id_data_file(",
    "def _cad_document_pin_version_data_file(",
    "class _CadPinFileDataFile(",
    "class _CadPinVersionDataFile(",
    "class _CadDataFile(",
    "class _CadDocument(",
    "class _CadDocuments(",
    "class _CadApplication(",
    "class _CadPinApplication(",
    "class _CadPinDocuments(",
    "class _CadPinFileDataFile(",
    "class _CadPinVersionDataFile(",
    "class _CadPinFileIdDocument(",
    "class _CadPinVersionDocument(",
    "list[_CadPinApplicationT] |",
    "tuple[_CadPinApplicationT",
    "def _cad_document_pin_names(",
    "def _cad_document_pin_identity(",
    "isinstance(pin, dict)",
    '_cad_document_cast("dict[str, object]", pin)',
    "json.loads(",
    'request["document"]',
    "isinstance(collection, (list, tuple))",
    "collection = app.documents",
    "cad_document_pin, cad_document_name",
    "fileId",
    "version",
    "dataFile",
    "def _animation_native(",
    "def _animation_manager(",
    "def _animation_row(",
    "def _animation_sample(",
    "_animation_joint_value(",
    "manager.storyboards",
    "activateAnimationWorkspace()",
    "boards.add(",
    "boards.item(",
    "workspace =",
    "from fmcad",
  ])
    assert.ok(!code.includes(unnecessary), unnecessary);

  const execution = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({
        code,
        document,
      }),
      encoding: "utf8",
    }
  );
  assert.equal(execution.status, 0, execution.stderr);
});

test("animation.capabilities selects no Native result capture and keeps the transport envelope", () => {
  const prepared = prepare();
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");

  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code).digest("hex")
  );
  assert.doesNotMatch(native.code, /_swarm_scope\["_mcp_result"\]/);
  assert.doesNotMatch(native.code, /_swarm_scope\.get\("_mcp_result"\)/);
  assert.doesNotMatch(native.code, /str\(_swarm_scope/);
  assert.ok(
    native.code.includes(
      `"swarmSourceHash": ${JSON.stringify(prepared.sourceHash)}`
    )
  );
  assert.ok(
    native.code.includes(
      `"document": {"name": ${JSON.stringify(document.name)}, "creationId": ${JSON.stringify(document.creationId)}}`
    )
  );
  assert.ok(native.code.includes('"pid": _swarm_os.getpid()'));
  assert.match(native.code, /"__swarm_document__": _swarm_document/);
  assert.match(native.code, /_swarm_result = _swarm_json\.dumps/);
  assert.match(native.code, /_mcp_result = _swarm_result/);
  assert.ok(native.code.includes('"returnValue": None'));
  assert.match(native.code, /if len\(_swarm_matches\) != 1:/);
  assert.match(native.code, /_swarm_assert_target\(\)/);
});

test("no-input contract rejects non-empty and non-object data", () => {
  assert.throws(() => prepare({ activate: true }), /accepts no inputs/);
  assert.throws(() => prepare(["input"]), /accepts no inputs/);
  assert.throws(() => prepare(null), /accepts no inputs/);
});

test("compiled animation.capabilities passes strict SDK Python admission", async () => {
  const prepared = prepare();
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  await admission.check(admission.prepare(native.code));
});

test("prepared animation.capabilities reuses its top-level imports in selected document helpers", () => {
  const inspection = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast, json, sys

module = ast.parse(sys.stdin.read())
global_imports = []
for node in module.body:
    if isinstance(node, ast.Import):
        global_imports.extend(
            (alias.name, alias.asname or alias.name.split(".")[0])
            for alias in node.names
        )
    elif isinstance(node, ast.ImportFrom):
        global_imports.extend(
            ((node.module or "") + "." + alias.name,
             alias.asname or alias.name)
            for alias in node.names
        )

local_imports = []
for node in module.body:
    if isinstance(node, ast.FunctionDef) and node.name in {
        "_cad_document_pin_fields",
        "_cad_document_design",
    }:
        for child in node.body:
            if isinstance(child, ast.Import):
                local_imports.extend(
                    (node.name, alias.name, alias.asname or alias.name.split(".")[0])
                    for alias in child.names
                )
            elif isinstance(child, ast.ImportFrom):
                local_imports.extend(
                    (node.name, (child.module or "") + "." + alias.name,
                     alias.asname or alias.name)
                    for alias in child.names
                )

module_imports = sorted(
    item for item in global_imports
    if item[0] in {"adsk.fusion", "typing.cast"}
)
json.dump({"moduleImports": module_imports, "localImports": local_imports}, sys.stdout)
`,
    ],
    {
      input: prepare().request.code,
      encoding: "utf8",
    }
  );
  assert.equal(inspection.status, 0, inspection.stderr);
  const result: unknown = JSON.parse(inspection.stdout);
  assert.deepEqual(result, {
    moduleImports: [
      ["adsk.fusion", "_cad_document_fusion"],
      ["typing.cast", "_cad_document_cast"],
    ],
    localImports: [],
  });
});

test("prepared document-pin variants consume the same Native-checked document handle", async () => {
  const pins: readonly DocumentPin[] = [
    document,
    { ...document, fileId: "animation-capabilities-file" },
    {
      name: 'Śruba "A"\nB',
      creationId: document.creationId,
      fileId: "animation-capabilities-file",
      version: 3,
    },
  ];
  let checkedHandleCaller: string | undefined;

  for (const [index, pin] of pins.entries()) {
    const prepared = prepare({}, pin);
    const code = prepared.request.code;
    assert.deepEqual(prepared.request.document, pin);
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    if (checkedHandleCaller === undefined) checkedHandleCaller = code;
    else assert.equal(code, checkedHandleCaller);
    assert.doesNotMatch(
      code,
      /Application\.get\(\)|app\.documents|\.documents\.item\(|_cad_document_target_identity|_cad_document_pin_|_CadPinApplication|_CadPinDocuments|pin: dict\[str, object\]/
    );
    const native = preparePinnedPython(
      code,
      pin,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding
    );
    assert.match(native.code, /_swarm_assert_target\(\)/);
    if (index === 0)
      assert.ok(
        native.code.includes(
          `_swarm_candidate.creationId == ${JSON.stringify(pin.creationId)}`
        )
      );
    if (pin.fileId)
      assert.ok(
        native.code.includes(`_swarm_file.id != ${JSON.stringify(pin.fileId)}`)
      );
    if (pin.version)
      assert.ok(
        native.code.includes(`_swarm_file.versionNumber != ${pin.version}`)
      );
    const execution = spawnSync(
      "python3",
      ["-I", "-S", "-B", "-c", pythonHarness],
      {
        input: JSON.stringify({ code, document: pin }),
        encoding: "utf8",
      }
    );
    assert.equal(execution.status, 0, execution.stderr);
  }

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(checkedHandleCaller!));
});
