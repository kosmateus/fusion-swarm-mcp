import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { ESLint } from "eslint";
import { findBoundaryViolations } from "./graph.mjs";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);

const runChecker = (script, fixture) =>
  spawnSync(
    process.execPath,
    [path.join(projectRoot, "scripts/quality", script), "--src", fixture],
    {
      cwd: projectRoot,
      encoding: "utf8",
    }
  );

test("cycle checker rejects an import cycle fixture", () => {
  const result = runChecker(
    "check-cycles.mjs",
    "scripts/quality/fixtures/cycles/src"
  );
  const output = `${result.stdout}${result.stderr}`;

  assert.notEqual(result.status, 0);
  assert.match(output, /Circular dependencies found/);
  assert.match(output, /a\.ts -> b\.ts/);
});

test("boundary checker rejects forbidden imports and re-exports", () => {
  const result = runChecker(
    "check-boundaries.mjs",
    "scripts/quality/fixtures/boundaries/src"
  );
  const output = `${result.stdout}${result.stderr}`;

  assert.notEqual(result.status, 0);
  assert.doesNotMatch(output, /Madge could not resolve/);
  assert.match(output, /contracts\/ports\.ts \(contracts\) reaches native/);
  assert.match(output, /contracts\/type-port\.ts \(contracts\) reaches native/);
  assert.match(
    output,
    /broker\/contracts\/executor\.ts \(contracts\) reaches native\/adapter\.ts \(adapter:native\)/
  );
  assert.match(output, /broker\/engine\.ts \(core\) reaches persistence/);
  assert.match(output, /broker\/engine\.ts \(core\) reaches native/);
  assert.match(output, /mcp\/dispatcher\.ts \(adapter\) reaches broker/);
  assert.match(output, /shared\/native-barrel\.ts \(shared\) reaches native/);
  assert.match(output, /shared\/dynamic-wire\.ts \(shared\) reaches native/);
  assert.doesNotMatch(output, /runtime\/composition\.ts/);
});

test("native adapters may depend on the shared transport adapter", () => {
  assert.deepEqual(
    findBoundaryViolations({
      "native/client.ts": ["transport/http.ts"],
      "transport/http.ts": [],
    }),
    []
  );
});

test("CAD payload compilation belongs to the Python adapter boundary", () => {
  assert.deepEqual(
    findBoundaryViolations({
      "cad/index.ts": ["cad/compiler.ts"],
      "cad/compiler.ts": ["python/artifact.ts", "contracts/index.ts"],
      "python/artifact.ts": ["python/types.ts"],
      "python/types.ts": [],
      "contracts/index.ts": [],
    }),
    []
  );
});

test("CAD compilation does not open cross-adapter or core boundaries", () => {
  for (const source of [
    "broker/engine.ts",
    "contracts/ports.ts",
    "shared/barrel.ts",
    "mcp/dispatcher.ts",
    "native/client.ts",
  ]) {
    const violations = findBoundaryViolations({
      [source]: ["cad/index.ts"],
      "cad/index.ts": ["python/artifact.ts"],
      "python/artifact.ts": [],
    });
    assert.ok(
      violations.some(
        (item) => item.source === source && item.target === "cad/index.ts"
      ),
      `${source} must not reach CAD`
    );
    assert.ok(
      violations.some(
        (item) => item.source === source && item.target === "python/artifact.ts"
      ),
      `${source} must not reach Python through a CAD barrel`
    );
  }
  for (const target of [
    "broker/engine.ts",
    "native/client.ts",
    "transport/http.ts",
    "ipc/client.ts",
    "runtime/broker.ts",
  ]) {
    assert.equal(
      findBoundaryViolations({
        "cad/compiler.ts": [target],
        [target]: [],
      }).length,
      1,
      `CAD must not reach ${target}`
    );
  }
});

test("capability catalog stays independent of probe adapters and runtime", () => {
  for (const target of [
    "cad/capability-probe.ts",
    "native/mcp-client.ts",
    "ipc/client.ts",
    "transport/http.ts",
    "runtime/broker.ts",
  ]) {
    const violations = findBoundaryViolations({
      "catalog/capability-probe.ts": [target],
      [target]: [],
    });
    assert.ok(
      violations.some(
        (item) =>
          item.source === "catalog/capability-probe.ts" &&
          item.target === target
      ),
      `catalog must not depend on ${target}`
    );
  }
});

test("CAD capability probe stays inside the Python adapter boundary", () => {
  for (const target of [
    "mcp/dispatcher.ts",
    "native/mcp-client.ts",
    "ipc/client.ts",
    "transport/http.ts",
    "runtime/broker.ts",
  ]) {
    const violations = findBoundaryViolations({
      "cad/capability-probe.ts": [target],
      [target]: [],
    });
    assert.ok(
      violations.some(
        (item) =>
          item.source === "cad/capability-probe.ts" && item.target === target
      ),
      `CAD probe must not depend on ${target}`
    );
  }
});

test("composition roots alone may wire the concrete capability probe adapter", () => {
  assert.deepEqual(
    findBoundaryViolations({
      "cli/main.ts": ["cad/capability-probe.ts"],
      "cad/capability-probe.ts": [],
    }),
    []
  );
  for (const source of [
    "catalog/capability-probe.ts",
    "mcp/dispatcher.ts",
    "broker/engine.ts",
  ]) {
    const violations = findBoundaryViolations({
      [source]: ["cad/capability-probe.ts"],
      "cad/capability-probe.ts": [],
    });
    assert.ok(
      violations.some(
        (item) =>
          item.source === source && item.target === "cad/capability-probe.ts"
      ),
      `${source} must not wire the concrete CAD probe adapter`
    );
  }
});

test("CLI composition may wire core, adapters, and runtime", () => {
  assert.deepEqual(
    findBoundaryViolations({
      "cli/index.ts": [
        "broker/engine.ts",
        "ipc/client.ts",
        "runtime/broker.ts",
      ],
      "broker/engine.ts": [],
      "ipc/client.ts": [],
      "runtime/broker.ts": [],
    }),
    []
  );
});

test("CommonJS test fixtures may use require outside source modules", async () => {
  const eslint = new ESLint({ cwd: projectRoot });
  const [result] = await eslint.lintText('const fs = require("node:fs");', {
    filePath: "tests/require-fixture.cjs",
  });

  assert.deepEqual(
    result.messages.filter(
      (message) => message.ruleId === "@typescript-eslint/no-require-imports"
    ),
    []
  );
});

test("arrow rule flags safe-to-convert functions but preserves semantic cases", async () => {
  const eslint = new ESLint({ cwd: projectRoot });
  const unsafeText = await readFile(
    path.join(
      projectRoot,
      "scripts/quality/fixtures/arrows/unsafe-function.ts"
    ),
    "utf8"
  );
  const safeText = await readFile(
    path.join(projectRoot, "scripts/quality/fixtures/arrows/safe-functions.ts"),
    "utf8"
  );

  const [unsafe] = await eslint.lintText(unsafeText, {
    filePath: "src/arrow-rule-fixture.ts",
  });
  const [safe] = await eslint.lintText(safeText, {
    filePath: "src/arrow-safe-fixture.ts",
  });

  assert.ok(
    unsafe.messages.some(
      (message) =>
        message.ruleId === "prefer-arrow-functions/prefer-arrow-functions"
    )
  );
  assert.deepEqual(
    safe.messages.filter(
      (message) =>
        message.ruleId === "prefer-arrow-functions/prefer-arrow-functions"
    ),
    []
  );
});

test("core rule blocks filesystem modules and concrete storage factories", async () => {
  const eslint = new ESLint({ cwd: projectRoot });
  const text = await readFile(
    path.join(
      projectRoot,
      "scripts/quality/fixtures/boundaries/src/broker/requestidentity/engine.ts"
    ),
    "utf8"
  );
  const [result] = await eslint.lintText(text, {
    filePath: "src/broker/requestidentity/engine.ts",
  });
  const violations = result.messages.filter(
    (message) => message.ruleId === "quality/no-core-storage-import"
  );

  assert.equal(violations.length, 5);
  assert.ok(violations.some((message) => message.message.includes("node:fs")));
  assert.ok(
    violations.some((message) => message.message.includes("node:path"))
  );
  assert.ok(
    violations.some((message) =>
      message.message.includes("createBrokerEvidenceStore")
    )
  );
});

test("core rule accepts namespace aliases and still blocks external requires", async () => {
  const eslint = new ESLint({ cwd: projectRoot });
  const [namespaceAlias] = await eslint.lintText(
    "import Alias = API.Result;\nexport type Value = Alias;",
    { filePath: "src/broker/import-alias.ts" }
  );
  const [filesystemRequire] = await eslint.lintText(
    'import fs = require("node:fs");',
    { filePath: "src/broker/import-require.ts" }
  );
  const violations = (result) =>
    result.messages.filter(
      (message) => message.ruleId === "quality/no-core-storage-import"
    );

  assert.deepEqual(violations(namespaceAlias), []);
  assert.ok(
    violations(filesystemRequire).some((message) =>
      message.message.includes("node:fs")
    )
  );
});

test("core may re-export the persistence port as a type only", async () => {
  const eslint = new ESLint({ cwd: projectRoot });
  const [result] = await eslint.lintText(
    'export type { SnapshotStorePort } from "./persistence";',
    { filePath: "src/broker/index.ts" }
  );

  assert.deepEqual(
    result.messages.filter(
      (message) => message.ruleId === "quality/no-core-storage-import"
    ),
    []
  );
});

test("runtime composition may wire concrete storage", async () => {
  const eslint = new ESLint({ cwd: projectRoot });
  const [result] = await eslint.lintText(
    'import { createBrokerEvidenceStore } from "../broker/adapters/fs-store";',
    { filePath: "src/runtime/broker.ts" }
  );

  assert.deepEqual(
    result.messages.filter(
      (message) => message.ruleId === "quality/no-core-storage-import"
    ),
    []
  );
});

test("reference core cannot import filesystem but its composition root may", async () => {
  const eslint = new ESLint({ cwd: projectRoot });
  const source =
    'import path from "node:path"; export const root = path.resolve("owned");';
  for (const filePath of [
    "src/coordinators/reference-worker/index.ts",
    "src/coordinators/reference-layout.ts",
  ]) {
    const [core] = await eslint.lintText(source, { filePath });
    assert.ok(
      core.messages.some(
        (message) => message.ruleId === "quality/no-core-storage-import"
      )
    );
  }
  const [composition] = await eslint.lintText(source, {
    filePath: "src/composition/reference-worker.ts",
  });
  assert.deepEqual(
    composition.messages.filter(
      (message) => message.ruleId === "quality/no-core-storage-import"
    ),
    []
  );
});

test("architecture rule rejects import forms Madge cannot resolve statically", async () => {
  const eslint = new ESLint({ cwd: projectRoot });
  const [dynamicImport] = await eslint.lintText(
    "export const loadModule = (name: string) => import(name);",
    { filePath: "src/shared/dynamic-loader.ts" }
  );
  const requireText = await readFile(
    path.join(
      projectRoot,
      "scripts/quality/fixtures/boundaries/src/shared/require-wire.ts"
    ),
    "utf8"
  );
  const [staticRequire] = await eslint.lintText(requireText, {
    filePath: "src/shared/require-loader.ts",
  });
  const [dynamicRequire] = await eslint.lintText(
    "export const loadModule = (name: string) => require(name);",
    { filePath: "src/shared/require-loader.ts" }
  );

  assert.ok(
    dynamicImport.messages.some(
      (message) =>
        message.ruleId === "quality/static-architecture-imports" &&
        message.message.includes("string literal")
    )
  );
  for (const result of [staticRequire, dynamicRequire]) {
    assert.ok(
      result.messages.some(
        (message) =>
          message.ruleId === "quality/static-architecture-imports" &&
          message.message.includes("require() is unsupported")
      )
    );
  }
});
