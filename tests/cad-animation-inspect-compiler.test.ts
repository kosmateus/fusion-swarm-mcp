import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Animation inspect compiler fixture",
  creationId: "animation-inspect-compiler",
};
const runtime = createCadRuntime({
  sourceRoot,
  methods: loadCadMethodModules(resolve(__dirname, "../src/cad/methods")),
});

const prepare = (
  pin: DocumentPin = document,
  data: JsonValue = {
    storyboard: { document: pin.creationId, index: 0 },
  }
) =>
  runtime.prepare({
    operation: "animation.inspect",
    data,
    document: pin,
    requestId: "animation-inspect-compiler-request",
  });

const inspectPayload = (code: string) =>
  spawnSync("python3", ["-I", "-S", "-B", "-c", pythonInspection], {
    input: code,
    encoding: "utf8",
  });

test("prepared animation.inspect payload has only the pinned document and storyboard-read closure", () => {
  const prepared = prepare();
  const repeat = prepare();
  assert.equal(prepared.request.code, repeat.request.code);
  assert.equal(prepared.sourceHash, repeat.sourceHash);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(prepared.request.code).digest("hex")
  );
  assert.deepEqual(prepared.request.document, document);

  const inspection = inspectPayload(prepared.request.code);
  assert.equal(inspection.status, 0, inspection.stderr);
  assert.deepEqual(JSON.parse(inspection.stdout), {
    functions: [
      "_animation_inspect",
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
    ],
    assignments: [
      "_ANIMATION_LIMITATIONS",
      "app",
      "cad_document_creation_id",
      "cad_document_name",
      "design",
      "doc",
    ],
    moduleGuards: ["TYPE_CHECKING"],
    handlerNestedDefinitions: [],
    classes: ["_CadPinDocument", "_CadPinDocumentReferences", "_CadProducts"],
    classMethods: {
      _CadPinDocument: ["allDocumentReferences", "creationId", "name"],
      _CadPinDocumentReferences: ["count"],
      _CadProducts: ["itemByProductType"],
    },
    imports: [
      "from collections.abc import Callable",
      "from typing import Protocol as _CAD_PROTOCOL",
      "from typing import TYPE_CHECKING",
      "from typing import cast as _cad_document_cast",
      "import adsk.core",
      "import adsk.fusion as _cad_document_fusion",
      "import json",
    ],
    handlerBranches: [
      "'assetRoot' not in str(error)",
      "board is None",
      "index >= boards.count",
      "manager is None",
      "not manager.isAnimationWorkspaceActive",
    ],
    handlerCalls: [
      "RuntimeError",
      "ValueError",
      "_cad_document_cast",
      "boards.item",
      "callable",
      "getattr",
      "isinstance",
      "str",
      "type",
    ],
    handlerAttributes: [
      "boards.count",
      "boards.item",
      "descriptor.fset",
      "manager.isAnimationWorkspaceActive",
      "manager.storyboards",
    ],
    limitations: [
      "No exposed stable action-creation interface or video publishing in this supported SDK profile.",
      "Storyboard refs use document creationId and zero-based index, not name/id properties.",
      "Indices are not persistent after reorder, insertion or deletion; relist before use.",
      "Playback returns started, not completed; no stop method is assumed.",
    ],
  });

  for (const unnecessary of [
    "def _animation_native(",
    "def _animation_list(",
    "def _animation_storyboard_row(",
    "def _animation_sample(",
    "def _animation_handler(",
    "CAD_HANDLERS",
    "activateAnimationWorkspace",
    "manager.activate",
    "board.activate(",
    "board.play(",
    "def _cad_document_target(",
    "def _cad_document_pin_identity(",
    "def _cad_document_pin_validate_file_id(",
    "def _cad_document_pin_validate_version(",
    "def _cad_document_pin_verify_file_id(",
    "def _cad_document_pin_verify_version(",
    "class _CadPinFileDataFile(",
    "class _CadPinVersionDataFile(",
    "class _CadPinApplication(",
    "class _CadPinDocuments(",
    "from fmcad",
  ])
    assert.ok(!prepared.request.code.includes(unnecessary), unnecessary);
});

test("document pin variants include only the corresponding identity guards", async () => {
  const fileIdPin = { ...document, fileId: "animation-inspect-file" };
  const versionPin = {
    ...fileIdPin,
    version: 3,
  };
  const cases = [
    {
      pin: document,
      required: ["_cad_document_pin_fields", "_cad_document_target_identity"],
      absent: ["fileId", "versionNumber"],
      functions: [
        "_animation_inspect",
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
      ],
      classes: ["_CadPinDocument", "_CadPinDocumentReferences", "_CadProducts"],
      classMethods: {
        _CadPinDocument: ["allDocumentReferences", "creationId", "name"],
        _CadPinDocumentReferences: ["count"],
        _CadProducts: ["itemByProductType"],
      },
      imports: [
        "from collections.abc import Callable",
        "from typing import Protocol as _CAD_PROTOCOL",
        "from typing import TYPE_CHECKING",
        "from typing import cast as _cad_document_cast",
        "import adsk.core",
        "import adsk.fusion as _cad_document_fusion",
        "import json",
      ],
    },
    {
      pin: fileIdPin,
      required: [
        "_cad_document_pin_validate_file_id",
        "_cad_document_pin_verify_file_id",
        "data_file.id",
      ],
      absent: [
        "_cad_document_pin_validate_version",
        "_cad_document_pin_verify_version",
        "versionNumber",
      ],
      functions: [
        "_animation_inspect",
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_pin_file_id_data_file",
        "_cad_document_pin_validate_file_id",
        "_cad_document_pin_verify_file_id",
        "_cad_document_target_identity",
      ],
      classes: [
        "_CadPinApplication",
        "_CadPinDocument",
        "_CadPinDocumentReferences",
        "_CadPinDocuments",
        "_CadPinFileDataFile",
        "_CadPinFileIdDocument",
        "_CadProducts",
      ],
      classMethods: {
        _CadPinApplication: ["documents"],
        _CadPinDocument: ["allDocumentReferences", "creationId", "name"],
        _CadPinDocumentReferences: ["count"],
        _CadPinDocuments: ["count", "item"],
        _CadPinFileDataFile: ["id"],
        _CadPinFileIdDocument: ["dataFile"],
        _CadProducts: ["itemByProductType"],
      },
      imports: [
        "from collections.abc import Callable",
        "from typing import Generic as _CAD_GENERIC",
        "from typing import Protocol as _CAD_PROTOCOL",
        "from typing import TYPE_CHECKING",
        "from typing import TypeVar as _CAD_TYPEVAR",
        "from typing import cast",
        "from typing import cast as _cad_document_cast",
        "import adsk.core",
        "import adsk.fusion as _cad_document_fusion",
        "import json",
      ],
    },
    {
      pin: versionPin,
      required: [
        "_cad_document_pin_validate_version",
        "_cad_document_pin_verify_version",
        "versionNumber",
      ],
      absent: [
        "_cad_document_pin_validate_file_id",
        "_cad_document_pin_verify_file_id",
      ],
      functions: [
        "_animation_inspect",
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_pin_validate_version",
        "_cad_document_pin_verify_version",
        "_cad_document_pin_version_data_file",
        "_cad_document_target_identity",
      ],
      classes: [
        "_CadPinApplication",
        "_CadPinDocument",
        "_CadPinDocumentReferences",
        "_CadPinDocuments",
        "_CadPinFileDataFile",
        "_CadPinVersionDataFile",
        "_CadPinVersionDocument",
        "_CadProducts",
      ],
      classMethods: {
        _CadPinApplication: ["documents"],
        _CadPinDocument: ["allDocumentReferences", "creationId", "name"],
        _CadPinDocumentReferences: ["count"],
        _CadPinDocuments: ["count", "item"],
        _CadPinFileDataFile: ["id"],
        _CadPinVersionDataFile: ["versionNumber"],
        _CadPinVersionDocument: ["dataFile"],
        _CadProducts: ["itemByProductType"],
      },
      imports: [
        "from collections.abc import Callable",
        "from typing import Generic as _CAD_GENERIC",
        "from typing import Protocol as _CAD_PROTOCOL",
        "from typing import TYPE_CHECKING",
        "from typing import TypeVar as _CAD_TYPEVAR",
        "from typing import cast",
        "from typing import cast as _cad_document_cast",
        "import adsk.core",
        "import adsk.fusion as _cad_document_fusion",
        "import json",
      ],
    },
  ] as const;

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const { pin, required, absent } of cases) {
    const code = prepare(pin).request.code;
    for (const symbol of required) assert.ok(code.includes(symbol), symbol);
    for (const symbol of absent) assert.ok(!code.includes(symbol), symbol);
    const inspection = inspectPayload(code);
    assert.equal(inspection.status, 0, inspection.stderr);
    const closure = JSON.parse(inspection.stdout);
    const { functions, classes, classMethods, imports } = cases.find(
      (entry) => entry.pin === pin
    )!;
    assert.deepEqual(closure.functions, functions);
    assert.deepEqual(closure.classes, classes);
    assert.deepEqual(closure.classMethods, classMethods);
    assert.deepEqual(closure.imports, imports);
    assert.deepEqual(closure.assignments, [
      "_ANIMATION_LIMITATIONS",
      "app",
      "cad_document_creation_id",
      "cad_document_name",
      "design",
      "doc",
      ...(pin.fileId === undefined ? [] : ["pin"]),
    ]);
    assert.deepEqual(closure.moduleGuards, ["TYPE_CHECKING"]);
    assert.deepEqual(closure.handlerNestedDefinitions, []);
    assert.deepEqual(closure.handlerBranches, [
      "'assetRoot' not in str(error)",
      "board is None",
      "index >= boards.count",
      "manager is None",
      "not manager.isAnimationWorkspaceActive",
    ]);
    assert.deepEqual(closure.handlerCalls, [
      "RuntimeError",
      "ValueError",
      "_cad_document_cast",
      "boards.item",
      "callable",
      "getattr",
      "isinstance",
      "str",
      "type",
    ]);
    assert.deepEqual(closure.handlerAttributes, [
      "boards.count",
      "boards.item",
      "descriptor.fset",
      "manager.isAnimationWorkspaceActive",
      "manager.storyboards",
    ]);
    await admission.check(admission.prepare(code));
  }
});

const pythonInspection = `
import ast, json, sys

module = ast.parse(sys.stdin.read())
handler = next(
    node for node in module.body
    if isinstance(node, ast.FunctionDef) and node.name == "_animation_inspect"
)

def dotted(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        return dotted(node.value) + "." + node.attr
    return ast.unparse(node)

classes = [
    node for node in ast.walk(module)
    if isinstance(node, ast.ClassDef)
]
class_methods = {
    node.name: sorted(
        child.name for child in node.body
        if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef))
    )
    for node in classes
}
def target_names(node):
    if isinstance(node, ast.Name):
        return [node.id]
    if isinstance(node, (ast.Tuple, ast.List)):
        return [name for child in node.elts for name in target_names(child)]
    return []
assignments = sorted(
    name
    for node in module.body
    if isinstance(node, (ast.Assign, ast.AnnAssign))
    for target in (node.targets if isinstance(node, ast.Assign) else [node.target])
    for name in target_names(target)
)
imports = sorted(
    ast.unparse(node) for node in ast.walk(module)
    if isinstance(node, (ast.Import, ast.ImportFrom))
)
handler_branches = sorted(
    ast.unparse(node.test) for node in ast.walk(handler)
    if isinstance(node, ast.If)
)
handler_calls = sorted({
    dotted(node.func) for node in ast.walk(handler)
    if isinstance(node, ast.Call)
})
handler_attributes = sorted({
    dotted(node) for node in ast.walk(handler)
    if isinstance(node, ast.Attribute)
})
handler_nested_definitions = sorted(
    node.name for node in ast.walk(handler)
    if node is not handler
    and isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))
)
module_guards = sorted(
    ast.unparse(node.test) for node in module.body if isinstance(node, ast.If)
)
limitations = next(
    node.value for node in module.body
    if isinstance(node, ast.Assign)
    and any(isinstance(target, ast.Name) and target.id == "_ANIMATION_LIMITATIONS"
            for target in node.targets)
)
json.dump({
    "functions": sorted(
        node.name for node in module.body if isinstance(node, ast.FunctionDef)
    ),
    "assignments": assignments,
    "moduleGuards": module_guards,
    "handlerNestedDefinitions": handler_nested_definitions,
    "classes": sorted(node.name for node in classes),
    "classMethods": class_methods,
    "imports": imports,
    "handlerBranches": handler_branches,
    "handlerCalls": handler_calls,
    "handlerAttributes": handler_attributes,
    "limitations": ast.literal_eval(limitations),
}, sys.stdout)
`;
