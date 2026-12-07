import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadDatumPlaneOffsetSourcePlan } from "../src/cad/methods/shared/datum-plane-offset";
import type { CadMethodModule } from "../src/cad/types";
import type { JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document = {
  name: "Datum offset helper",
  creationId: "datum-offset-test",
};

const isRecord = (
  data: JsonValue
): data is { readonly [key: string]: JsonValue } =>
  data !== null && typeof data === "object" && !Array.isArray(data);

const offsetPlan = (data: JsonValue) => {
  if (!isRecord(data)) throw new TypeError("Expected datum-plane offset data");
  return cadDatumPlaneOffsetSourcePlan(data["plane"] ?? "XY", {});
};

const offsetMethod: CadMethodModule = {
  operation: "test.datum-plane-offset",
  resultMode: "none",
  roots: (input) => offsetPlan(input.data).roots,
  conditions: (input) => offsetPlan(input.data).conditions,
  definitions: [],
  sources: [],
  selectSourcePlan: (input) => {
    const plan = offsetPlan(input.data);
    return { definitions: plan.definitions, sources: plan.sources };
  },
  typeCheckSources: (input) => offsetPlan(input.data).typeCheckSources,
  buildWrapper: (input) => {
    const data = JSON.stringify(input.data);
    if (data === undefined) throw new TypeError("Invalid offset input");
    return [
      "import json",
      `data = _datum_plane_cast("JsonObject", json.loads(${JSON.stringify(data)}))`,
      'ctx = _datum_plane_cast("_CadQueryContext", None)',
      "result = _datum_plane(ctx, data)",
      "",
    ].join("\n");
  },
};

const moduleSymbols = (code: string): readonly string[] => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "symbols = []",
    "for node in tree.body:",
    "    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):",
    "        symbols.append(node.name)",
    "    elif isinstance(node, ast.Import):",
    "        symbols.extend(alias.asname or alias.name.split('.')[0] for alias in node.names)",
    "    elif isinstance(node, ast.ImportFrom):",
    "        symbols.extend(alias.asname or alias.name for alias in node.names)",
    "    elif isinstance(node, ast.Assign):",
    "        symbols.extend(child.id for target in node.targets for child in ast.walk(target) if isinstance(child, ast.Name) and isinstance(child.ctx, ast.Store))",
    "    elif isinstance(node, ast.AnnAssign):",
    "        symbols.extend(child.id for child in ast.walk(node.target) if isinstance(child, ast.Name) and isinstance(child.ctx, ast.Store))",
    "print(json.dumps(symbols))",
  ].join("\n");
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: code,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

test("offset source plan is exact and refuses an unobserved plane alias", () => {
  const plan = cadDatumPlaneOffsetSourcePlan("XY", {});
  const sourceIds = new Set(plan.sources.map(({ id }) => id));

  assert.ok(plan.roots.includes("_datum_plane"));
  for (const id of [
    "shared.datum-plane-offset.import.core",
    "shared.datum-plane-offset.import.fusion",
    "shared.datum-plane-offset.import.cast",
    "shared.datum-plane-offset.associativity",
    "shared.datum-plane-offset.name",
    "shared.datum-plane-offset.finish",
    "shared.datum-plane-offset.handler",
  ])
    assert.ok(sourceIds.has(id), id);
  assert.equal(
    plan.definitions.some(({ symbol }) =>
      ["_datum_plane_mid", "_datum_plane_angle"].includes(symbol)
    ),
    false
  );
  assert.equal(
    plan.sources.some(({ filename }) => filename.includes("entity-query.py")),
    false
  );
  assert.throws(
    () => cadDatumPlaneOffsetSourcePlan("mountPlane", {}),
    /observed aliases/
  );
});

test(
  "prepared offset helper contains only its handler closure and passes strict admission",
  { timeout: 30_000 },
  async () => {
    const runtime = createCadRuntime({
      sourceRoot,
      methods: [offsetMethod],
      detachTypeCheckSources: true,
    });
    const prepared = runtime.prepare({
      operation: "test.datum-plane-offset",
      data: { name: "OffsetPlane", plane: "XY", offset: "5 mm" },
      document,
    });
    const code = prepared.request.code;
    const symbols = moduleSymbols(code);

    assert.ok(symbols.includes("_datum_plane"));
    assert.ok(symbols.includes("_datum_plane_finish"));
    assert.ok(symbols.includes("_datum_plane_name"));
    assert.equal(
      symbols.some((symbol) =>
        [
          "_datum_plane_mid",
          "_datum_plane_angle",
          "_datum_plane_frame_create",
          "_entity_query",
        ].includes(symbol)
      ),
      false
    );
    assert.ok(prepared.typeCheckPrelude);

    const native = preparePinnedPython(
      code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    const admission = createPythonAdmission({
      typingRoot: resolve(sourceRoot, "runtime/python/typing"),
    });
    await admission.check(admission.prepare(native.admissionCode));
  }
);
