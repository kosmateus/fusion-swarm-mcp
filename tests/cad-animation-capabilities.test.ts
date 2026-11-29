import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const source = readFileSync(
  join(process.cwd(), "src/cad/methods/animation-capabilities.py"),
  "utf8"
);

const harness = `
import ast, json, sys, types
from typing import cast as _cad_document_cast

request = json.load(sys.stdin)
tree = ast.parse(request["source"])
functions = [node.name for node in tree.body if isinstance(node, ast.FunctionDef)]
assignments = [
    target.id
    for node in tree.body if isinstance(node, ast.Assign)
    for target in node.targets if isinstance(target, ast.Name)
]
imports = [ast.unparse(node) for node in tree.body if isinstance(node, (ast.Import, ast.ImportFrom))]
assert functions == ["_animation_capabilities"], functions
assert assignments == ["_ANIMATION_LIMITATIONS"], assignments
assert imports == [], imports
assert not any(isinstance(node, ast.ClassDef) for node in tree.body)

calls = []
class Storyboards:
    @staticmethod
    def item(*args):
        calls.append("item")
        raise AssertionError("Capabilities must not read the collection")

    @staticmethod
    def add(*args):
        calls.append("add")
        raise AssertionError("Capabilities must not create a storyboard")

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

fusion = types.ModuleType("adsk.fusion")
fusion.Storyboards = Storyboards
adsk = types.ModuleType("adsk")
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.fusion": fusion})
namespace = {
    "_cad_document_cast": _cad_document_cast,
    "_cad_document_fusion": fusion,
}
exec(compile(request["source"], "animation_capabilities.py", "exec"), namespace)
capabilities = namespace["_animation_capabilities"]

if request["mode"] == "available":
    result = capabilities(types.SimpleNamespace(animationManager=AnimationManager()), "fixture-cid")
    response = {"result": result, "calls": calls}
elif request["mode"] == "missing":
    result = capabilities(types.SimpleNamespace(), "fixture-cid")
    response = {"result": result, "calls": calls}
else:
    raise AssertionError("Unknown test mode")
json.dump(response, sys.stdout)
`;

const run = (mode: "available" | "missing") => {
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", harness], {
    input: JSON.stringify({ source, mode }),
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    calls: string[];
    result: Record<string, unknown>;
  };
};

test("animation capabilities reads class metadata without touching storyboard instance APIs", () => {
  const { result, calls } = run("available");

  assert.deepEqual(Object.keys(result).sort(), [
    "actionCreation",
    "available",
    "collectionAccess",
    "count",
    "createAvailable",
    "limitations",
    "listAvailable",
    "nativeExamples",
    "profile",
    "stop",
    "videoPublish",
    "workspaceActivationAvailable",
    "workspaceActive",
  ]);
  assert.equal(result["available"], true);
  assert.equal(result["profile"], "stable-distributed");
  assert.equal(result["workspaceActive"], false);
  assert.equal(result["listAvailable"], true);
  assert.equal(result["createAvailable"], true);
  assert.equal(result["workspaceActivationAvailable"], true);
  assert.equal(result["collectionAccess"], "notChecked");
  assert.equal(result["count"], null);
  assert.equal(result["actionCreation"], false);
  assert.equal(result["videoPublish"], false);
  assert.equal(result["stop"], false);
  assert.deepEqual(result["limitations"], [
    "No exposed stable action-creation interface or video publishing in this supported SDK profile.",
    "Storyboard refs use document creationId and zero-based index, not name/id properties.",
    "Indices are not persistent after reorder, insertion or deletion; relist before use.",
    "Playback returns started, not completed; no stop method is assumed.",
  ]);
  assert.deepEqual(result["nativeExamples"], [
    { operation: "animation.list", data: {} },
    {
      operation: "animation.create",
      data: { confirm: true, clean: true, activate: true },
    },
    {
      operation: "animation.seek",
      data: {
        confirm: true,
        seconds: 0,
        storyboard: { document: "fixture-cid", index: 0 },
      },
    },
  ]);
  assert.deepEqual(calls, []);
});

test("missing animation manager remains unavailable without accessing Storyboards", () => {
  const { result, calls } = run("missing");

  assert.equal(result["available"], false);
  assert.equal(result["workspaceActive"], null);
  assert.equal(result["listAvailable"], false);
  assert.equal(result["createAvailable"], false);
  assert.equal(result["workspaceActivationAvailable"], false);
  assert.deepEqual(calls, []);
});
