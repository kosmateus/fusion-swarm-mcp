import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin & { readonly creationId: string } = {
  name: "Animation inspect compiler fixture",
  creationId: "animation-inspect-compiler",
};
const runtime = createCadRuntime({
  sourceRoot,
  methods: loadCadMethodModules(resolve(__dirname, "../src/cad/methods")),
});

const prepare = (
  pin: DocumentPin & { readonly creationId: string } = document,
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

test("prepared animation.inspect payload uses only the checked document handle and storyboard-read closure", () => {
  const prepared = prepare();
  const repeat = prepare();
  assert.equal(prepared.request.code, repeat.request.code);
  assert.equal(prepared.sourceHash, repeat.sourceHash);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(prepared.request.code).digest("hex")
  );
  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");

  const code = prepared.request.code;
  assert.ok(
    code.includes(
      '_animation_inspect(cast("adsk.core.Document", globals()["__swarm_document__"]), 0)'
    )
  );
  assert.ok(!code.includes("doc ="));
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
    "_cad_document_pin_",
    "_cad_document_target_identity",
    "Application.get",
    "activeDocument",
    "_swarm_scope",
    ".activate()",
    "_CadPinDocument",
    "_CadProducts",
  ])
    assert.ok(!code.includes(unnecessary), unnecessary);

  const inspection = inspectPayload(code);
  assert.equal(inspection.status, 0, inspection.stderr);
  assert.deepEqual(JSON.parse(inspection.stdout), {
    functions: ["_animation_inspect"],
    assignments: ["_ANIMATION_LIMITATIONS"],
    moduleGuards: ["TYPE_CHECKING"],
    handlerNestedDefinitions: [],
    classes: [],
    classMethods: {},
    imports: [
      "from typing import TYPE_CHECKING",
      "from typing import cast",
      "import adsk.core",
      "import adsk.fusion",
      "import json",
    ],
    handlerBranches: [
      "'assetRoot' not in str(error)",
      "board is None",
      "design is None",
      "index >= boards.count",
      "manager is None",
      "not manager.isAnimationWorkspaceActive",
    ],
    handlerCalls: [
      "RuntimeError",
      "ValueError",
      "boards.item",
      "callable",
      "cast",
      "document.products.itemByProductType",
      "getattr",
      "getattr(adsk.fusion.Design, 'cast')",
      "isinstance",
      "str",
      "type",
    ],
    handlerAttributes: [
      "adsk.fusion",
      "adsk.fusion.Design",
      "boards.count",
      "boards.item",
      "descriptor.fset",
      "document.creationId",
      "document.name",
      "document.products",
      "document.products.itemByProductType",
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
});

test("document pin variants use the same minimal checked-handle caller and pass strict admission", async () => {
  const fileIdPin = { ...document, fileId: "animation-inspect-file" };
  const versionPin = { ...fileIdPin, version: 3 };
  const pins = [document, fileIdPin, versionPin];
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  let caller: string | undefined;

  for (const pin of pins) {
    const prepared = prepare(pin);
    assert.deepEqual(prepared.request.document, pin);
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    if (caller === undefined) caller = prepared.request.code;
    else assert.equal(prepared.request.code, caller);
    await admission.check(admission.prepare(prepared.request.code));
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
