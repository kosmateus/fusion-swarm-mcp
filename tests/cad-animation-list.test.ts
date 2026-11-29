import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { CadMethodModule } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const methodDirectory = resolve(__dirname, "../src/cad/methods");
const document: DocumentPin = {
  name: "Animation list fixture",
  creationId: "animation-list-document",
};

const methodModules = loadCadMethodModules(methodDirectory);
const getMethod = () => {
  const methods = methodModules.filter(
    (method) => method.operation === "animation.list"
  );
  assert.equal(methods.length, 1, "animation.list must have one method module");
  return methods[0]!;
};

const prepare = (data: JsonValue = {}, pin: DocumentPin = document) =>
  createCadRuntime({ sourceRoot, methods: [getMethod()] }).prepare({
    operation: "animation.list",
    data,
    document: pin,
    requestId: "animation-list-offline-request",
  });

const pythonHarness = String.raw`
import contextlib, io, json, sys, types

request = json.load(sys.stdin)
calls = []

class EditableBoard:
    isActive = True
    end = 12.5
    isInPlayMode = False
    def __init__(self):
        self._playhead = 3.25
    @property
    def playheadPosition(self):
        return self._playhead
    @playheadPosition.setter
    def playheadPosition(self, value):
        self._playhead = value
    def activate(self):
        raise AssertionError("animation.list must not activate a storyboard")
    def play(self):
        raise AssertionError("animation.list must not play a storyboard")

class SparseBoard:
    def __init__(self):
        self.playheadPosition = -1

class Storyboards:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        calls.append("item:" + str(index))
        return self.values[index]

class AnimationManager:
    def __init__(self, scenario):
        self.isAnimationWorkspaceActive = scenario != "inactive"
        self.collection = Storyboards(
            [] if scenario == "empty" else [EditableBoard(), SparseBoard()]
        )
        self.scenario = scenario
    @property
    def storyboards(self):
        calls.append("storyboards")
        if self.scenario == "assetRoot":
            raise RuntimeError("assetRoot is not initialized")
        if self.scenario == "otherRuntimeError":
            raise RuntimeError("unexpected collection failure")
        return self.collection
    def activateAnimationWorkspace(self):
        calls.append("activate-workspace")
        raise AssertionError("animation.list must not switch workspaces")

class Design:
    @staticmethod
    def cast(product):
        return product

class Documents:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        calls.append("document:" + str(index))
        return self.values[index]

class Document:
    def __init__(self, name, creation_id, design=None):
        self.name = name
        self.creationId = creation_id
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.products = types.SimpleNamespace(
            itemByProductType=lambda product_type: (
                calls.append("product:" + product_type) or design
            )
        )
        self.activationCount = 0
    def activate(self):
        self.activationCount += 1
        raise AssertionError("animation.list must not activate a document")

scenario = request["scenario"]
manager = None if scenario == "missingManager" else AnimationManager(scenario)
design = types.SimpleNamespace()
if manager is not None:
    design.animationManager = manager
target = Document(
    request["document"]["name"], request["document"]["creationId"], design
)
peer = Document("Unrelated peer", "peer-document", types.SimpleNamespace())
app = types.SimpleNamespace(documents=Documents([peer, target]))
core = types.ModuleType("adsk.core")
core.Application = type(
    "Application", (), {"get": staticmethod(lambda: app)}
)
fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = core
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

output = io.StringIO()
error = None
try:
    with contextlib.redirect_stdout(output):
        exec(
            compile(request["code"], "<animation-list>", "exec"),
            {"__name__": "__main__"},
        )
except Exception as caught:
    error = {
        "type": type(caught).__name__,
        "message": str(caught),
        "cause": str(caught.__cause__) if caught.__cause__ else None,
    }
response = {
    "error": error,
    "result": json.loads(output.getvalue()) if error is None else None,
    "calls": calls,
    "targetActivationCount": target.activationCount,
    "peerActivationCount": peer.activationCount,
}
json.dump(response, sys.stdout)
`;

interface PythonResult {
  readonly error: {
    readonly type: string;
    readonly message: string;
    readonly cause: string | null;
  } | null;
  readonly result: Record<string, unknown> | null;
  readonly calls: string[];
  readonly targetActivationCount: number;
  readonly peerActivationCount: number;
}

const executeCaller = (
  code: string,
  scenario: string,
  pin: DocumentPin = document
): PythonResult => {
  const execution = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({ code, document: pin, scenario }),
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  return JSON.parse(execution.stdout) as PythonResult;
};

interface PayloadProfile {
  readonly helpers: string[];
  readonly imports: string[];
  readonly typeHelpers: string[];
  readonly typeImports: string[];
}

const inspectPayload = (code: string): PayloadProfile => {
  const inspection = spawnSync(
    process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast, json, sys

tree = ast.parse(sys.stdin.read())
wrapper = next(
    index for index, node in enumerate(tree.body)
    if isinstance(node, ast.Import)
    and any(alias.name == "adsk.core" for alias in node.names)
)
prelude = tree.body[:wrapper]
type_block = next(
    node for node in prelude
    if isinstance(node, ast.If)
    and isinstance(node.test, ast.Name)
    and node.test.id == "TYPE_CHECKING"
)
helpers = [
    node.name for node in prelude
    if isinstance(node, (ast.FunctionDef, ast.ClassDef))
]
imports = [
    ast.unparse(node) for node in prelude
    if isinstance(node, (ast.Import, ast.ImportFrom))
]
type_helpers = [
    node.name for node in type_block.body
    if isinstance(node, (ast.FunctionDef, ast.ClassDef))
]
type_imports = [
    ast.unparse(node) for node in type_block.body
    if isinstance(node, (ast.Import, ast.ImportFrom))
]
json.dump({
    "helpers": helpers,
    "imports": imports,
    "typeHelpers": type_helpers,
    "typeImports": type_imports,
}, sys.stdout)
`,
    ],
    { input: code, encoding: "utf8" }
  );
  assert.equal(inspection.status, 0, inspection.stderr);
  return JSON.parse(inspection.stdout) as PayloadProfile;
};

const compileWithMethod = (method: CadMethodModule, pin = document) =>
  createCadRuntime({ sourceRoot, methods: [method] }).prepare({
    operation: "animation.list",
    data: {},
    document: pin,
    requestId: "animation-list-mutated-request",
  }).request.code;

test("animation.list is discovered from its independent method module", () => {
  assert.equal(
    methodModules.filter((method) => method.operation === "animation.list")
      .length,
    1
  );
});

test("animation.list accepts only an empty object", () => {
  assert.throws(() => prepare({ storyboard: {} }), /accepts no inputs/);
  assert.throws(() => prepare(["input"]), /accepts no inputs/);
  assert.throws(() => prepare(null), /accepts no inputs/);
});

test("animation.list reads the initialized collection without changing workspace or document", () => {
  const prepared = prepare();
  const { error, result, calls, targetActivationCount, peerActivationCount } =
    executeCaller(prepared.request.code, "active");

  assert.equal(error, null);
  assert.deepEqual(result, {
    storyboards: [
      {
        ref: { document: document.creationId, index: 0 },
        isActive: true,
        end: 12.5,
        playheadPosition: 3.25,
        isInPlayMode: false,
        methods: { activate: true, play: true },
        seekExposed: true,
      },
      {
        ref: { document: document.creationId, index: 1 },
        isActive: null,
        end: null,
        playheadPosition: -1,
        isInPlayMode: null,
        methods: { activate: false, play: false },
        seekExposed: false,
      },
    ],
    limitations: [
      "No exposed stable action-creation interface or video publishing in this supported SDK profile.",
      "Storyboard refs use document creationId and zero-based index, not name/id properties.",
      "Indices are not persistent after reorder, insertion or deletion; relist before use.",
      "Playback returns started, not completed; no stop method is assumed.",
    ],
  });
  assert.deepEqual(Object.keys(result!.storyboards[0] as object).sort(), [
    "end",
    "isActive",
    "isInPlayMode",
    "methods",
    "playheadPosition",
    "ref",
    "seekExposed",
  ]);
  assert.deepEqual(calls, [
    "document:0",
    "document:1",
    "product:DesignProductType",
    "storyboards",
    "item:0",
    "item:1",
  ]);
  assert.equal(targetActivationCount, 0);
  assert.equal(peerActivationCount, 0);
});

test("animation.list reports an empty initialized collection as an empty list", () => {
  const { error, result, calls } = executeCaller(
    prepare().request.code,
    "empty"
  );

  assert.equal(error, null);
  assert.deepEqual(result?.["storyboards"], []);
  assert.deepEqual(calls.slice(-1), ["storyboards"]);
});

test("animation.list fails closed for missing manager, inactive workspace, and uninitialized assets", () => {
  const code = prepare().request.code;
  const missing = executeCaller(code, "missingManager");
  assert.equal(missing.error?.type, "ValueError");
  assert.match(missing.error!.message, /Design\.animationManager/);
  assert.ok(!missing.calls.includes("storyboards"));

  const inactive = executeCaller(code, "inactive");
  assert.equal(inactive.error?.type, "ValueError");
  assert.match(inactive.error!.message, /animation\.workspace.*confirm:true/);
  assert.ok(!inactive.calls.includes("storyboards"));
  assert.ok(!inactive.calls.includes("activate-workspace"));

  const uninitialized = executeCaller(code, "assetRoot");
  assert.equal(uninitialized.error?.type, "RuntimeError");
  assert.match(uninitialized.error!.message, /not initialized.*assetRoot/);
  assert.match(
    uninitialized.error!.message,
    /animation\.workspace.*confirm:true/
  );
  assert.equal(uninitialized.error?.cause, "assetRoot is not initialized");
  assert.deepEqual(uninitialized.calls.slice(-1), ["storyboards"]);

  const unrelatedError = executeCaller(code, "otherRuntimeError");
  assert.equal(unrelatedError.error?.type, "RuntimeError");
  assert.equal(unrelatedError.error?.message, "unexpected collection failure");
});

test("prepared animation.list and Native payloads contain only the selected closure for each document pin", async () => {
  const pins: readonly DocumentPin[] = [
    document,
    { ...document, fileId: "animation-list-file" },
    { ...document, fileId: "animation-list-file", version: 3 },
  ];
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });

  for (const [index, pin] of pins.entries()) {
    const prepared = prepare({}, pin);
    const caller = prepared.request.code;
    const profile = inspectPayload(caller);
    const native = preparePinnedPython(
      caller,
      prepared.request.document,
      prepared.request.resultMode
    );

    assert.equal(prepared.request.resultMode, "none");
    assert.deepEqual(prepared.request.document, pin);
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(caller).digest("hex")
    );
    assert.equal(
      native.sourceHash,
      createHash("sha256").update(caller).digest("hex")
    );
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code).digest("hex")
    );
    assert.doesNotMatch(
      native.code,
      /_swarm_scope(?:\.get|\["_mcp_result"\])|str\(_swarm_scope/
    );
    assert.match(native.code, /"returnValue": None/);
    assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
    assert.match(native.code, /_swarm_assert_target\(\)/);
    assert.match(caller, /def _animation_list\(/);
    assert.match(caller, /def _animation_storyboard_row\(/);
    assert.match(
      caller,
      /_cad_document_cast\(\s*"_cad_document_fusion\.AnimationManager \| None"/
    );
    assert.match(caller, /def _cad_document_target_identity\(/);
    assert.match(caller, /def _cad_document_design\(/);
    assert.match(caller, /_ANIMATION_LIMITATIONS/);
    assert.doesNotMatch(caller, /def _animation_capabilities\(/);
    assert.doesNotMatch(caller, /def _animation_sample\(/);
    assert.doesNotMatch(caller, /def _animation_native\(/);
    assert.doesNotMatch(caller, /activateAnimationWorkspace\(/);
    assert.doesNotMatch(caller, /import (?:os|re|tempfile|time)\b/);
    assert.doesNotMatch(caller, /def _cad_document_target\(/);

    if (index === 0) {
      assert.deepEqual(profile, {
        helpers: [
          "_cad_document_pin_fields",
          "_cad_document_target_identity",
          "_cad_document_design",
          "_animation_storyboard_row",
          "_animation_list",
        ],
        imports: [
          "from typing import TYPE_CHECKING",
          "from typing import cast as _cad_document_cast",
          "import adsk.fusion as _cad_document_fusion",
        ],
        typeHelpers: [
          "_CadPinDocumentReferences",
          "_CadPinDocument",
          "_CadProducts",
        ],
        typeImports: [
          "from typing import Protocol as _CAD_PROTOCOL",
          "from collections.abc import Callable",
        ],
      });
      assert.match(caller, /list\[_CadPinDocument\]/);
      assert.doesNotMatch(caller, /_cad_document_pin_validate_file_id/);
      assert.doesNotMatch(caller, /_cad_document_pin_verify_version/);
    } else if (index === 1) {
      assert.deepEqual(profile, {
        helpers: [
          "_cad_document_pin_fields",
          "_cad_document_pin_validate_file_id",
          "_cad_document_pin_file_id_data_file",
          "_cad_document_pin_verify_file_id",
          "_cad_document_target_identity",
          "_cad_document_design",
          "_animation_storyboard_row",
          "_animation_list",
        ],
        imports: [
          "from typing import TYPE_CHECKING",
          "from typing import cast as _cad_document_cast",
          "import adsk.fusion as _cad_document_fusion",
        ],
        typeHelpers: [
          "_CadPinDocumentReferences",
          "_CadPinDocument",
          "_CadPinFileDataFile",
          "_CadPinDocuments",
          "_CadPinApplication",
          "_CadPinFileIdDocument",
          "_CadProducts",
        ],
        typeImports: [
          "from typing import Protocol as _CAD_PROTOCOL",
          "from typing import Generic as _CAD_GENERIC",
          "from typing import TypeVar as _CAD_TYPEVAR",
          "from collections.abc import Callable",
        ],
      });
      assert.match(caller, /_cad_document_pin_validate_file_id\(pin\)/);
      assert.match(
        caller,
        /_cad_document_pin_verify_file_id\(doc, pin, cad_document_name\)/
      );
      assert.doesNotMatch(caller, /_cad_document_pin_verify_version/);
    } else {
      assert.deepEqual(profile, {
        helpers: [
          "_cad_document_pin_fields",
          "_cad_document_pin_validate_version",
          "_cad_document_pin_version_data_file",
          "_cad_document_pin_verify_version",
          "_cad_document_target_identity",
          "_cad_document_design",
          "_animation_storyboard_row",
          "_animation_list",
        ],
        imports: [
          "from typing import TYPE_CHECKING",
          "from typing import cast as _cad_document_cast",
          "import adsk.fusion as _cad_document_fusion",
        ],
        typeHelpers: [
          "_CadPinDocumentReferences",
          "_CadPinDocument",
          "_CadPinFileDataFile",
          "_CadPinVersionDataFile",
          "_CadPinDocuments",
          "_CadPinApplication",
          "_CadPinVersionDocument",
          "_CadProducts",
        ],
        typeImports: [
          "from typing import Protocol as _CAD_PROTOCOL",
          "from typing import Generic as _CAD_GENERIC",
          "from typing import TypeVar as _CAD_TYPEVAR",
          "from collections.abc import Callable",
        ],
      });
      assert.match(caller, /_cad_document_pin_validate_version\(pin\)/);
      assert.match(
        caller,
        /_cad_document_pin_verify_version\(doc, pin, cad_document_name\)/
      );
    }
    await admission.check(admission.prepare(native.code));
  }
});

test("removing a required animation.list source dependency is detected by execution", () => {
  const base = getMethod();

  for (const required of [
    "_animation_storyboard_row",
    "_ANIMATION_LIMITATIONS",
  ]) {
    const mutated: CadMethodModule = {
      ...base,
      definitions: base.definitions.map((definition) =>
        definition.symbol !== "_animation_list"
          ? definition
          : {
              ...definition,
              dependencies: definition.dependencies.filter(
                ({ symbol }) => symbol !== required
              ),
            }
      ),
    };
    const result = executeCaller(compileWithMethod(mutated), "active");
    assert.equal(result.error?.type, "NameError", required);
    assert.match(result.error!.message, new RegExp(required));
  }

  for (const required of [
    "_cad_document_design",
    "_cad_document_target_identity",
  ]) {
    const mutated: CadMethodModule = {
      ...base,
      roots: (input) => {
        const roots =
          typeof base.roots === "function" ? base.roots(input) : base.roots;
        return roots.filter((symbol) => symbol !== required);
      },
    };
    const result = executeCaller(compileWithMethod(mutated), "active");
    assert.equal(result.error?.type, "NameError", required);
    assert.match(result.error!.message, new RegExp(required));
  }
});
