import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadApplicationRuntime } from "../src/cad/compiler";
import { planPayloadDependencies } from "../src/cad/source-registry";
import {
  cadMethod,
  cadMethodQualification,
} from "../src/cad/methods/references-refresh";
import type { JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python/admission";

const sourceRoot = resolve(process.cwd());
const runtime = createCadApplicationRuntime({
  sourceRoot,
  methods: [cadMethod],
  detachTypeCheckSources: true,
});

const actions = [
  "graph",
  "preflight",
  "sdkUpdate",
  "save",
  "coldVerify",
] as const;
type QualifiedOfflineAction = (typeof actions)[number];

const actionRoots: Readonly<Record<QualifiedOfflineAction, string>> = {
  graph: "_references_graph_action",
  preflight: "_references_preflight_action",
  sdkUpdate: "_references_sdk_update_action",
  save: "_references_save_action",
  coldVerify: "_references_cold_verify_action",
};

const legacyRoots = [
  "_references_graph_action",
  "_references_preflight_action",
  "_references_sdk_update_action",
  "_references_save_action",
  "_references_cold_verify_action",
] as const;
const registeredSymbols = new Set(
  cadMethod.sources.map(({ symbol }) => symbol)
);

const prepare = (
  action: string,
  payload: Readonly<Record<string, JsonValue>> = {}
) =>
  runtime.prepare({
    operation: cadMethod.operation,
    data: { action, data: payload },
  });

const emittedDefinitions = (source: string): readonly string[] => {
  const functionsAndClasses = [
    ...source.matchAll(/^(?:def|class) ([A-Za-z_]\w*)/gm),
  ].map((match) => match[1]!);
  const sourceAssignments = [...source.matchAll(/^([A-Za-z_]\w*)\s*=/gm)]
    .map((match) => match[1]!)
    .filter((symbol) => registeredSymbols.has(symbol));
  return [...new Set([...functionsAndClasses, ...sourceAssignments])].sort();
};

const expectedDefinitions = (
  action: QualifiedOfflineAction
): readonly string[] => {
  const roots = [actionRoots[action]];
  const symbols = planPayloadDependencies(cadMethod.definitions, roots, {});
  const runtimeSources = new Set(
    cadMethod.sources
      .filter(({ importName }) => importName === undefined)
      .map(({ symbol }) => symbol)
  );
  return symbols.filter((symbol) => runtimeSources.has(symbol)).sort();
};

test("the application target uses the exact private action/data child envelope", () => {
  assert.equal(cadMethod.target.kind, "application");
  assert.equal(cadMethodQualification, "candidate-unqualified");
  assert.throws(
    () => prepare("inspect", {}),
    /Unknown private references\.refresh SDK action/
  );
  assert.throws(
    () =>
      runtime.prepare({
        operation: cadMethod.operation,
        data: { action: "graph", data: {}, document: { name: "no-pin" } },
      }),
    /must contain only action and data/
  );
  assert.throws(
    () =>
      prepare("graph", [] as unknown as Readonly<Record<string, JsonValue>>),
    /action data must be an object/
  );
});

for (const action of actions) {
  test(`${action} emits only its prepared source closure without a document pin`, () => {
    const payload = { fixture: `${action}-payload` };
    const prepared = prepare(action, payload);
    const source = prepared.artifact.script;
    const expectedRoot = actionRoots[action];

    assert.deepEqual(emittedDefinitions(source), expectedDefinitions(action));
    assert.match(
      source,
      new RegExp(`^result = ${expectedRoot}\\(application, _data\\)$`, "m")
    );
    for (const root of legacyRoots) {
      if (root !== expectedRoot)
        assert.doesNotMatch(source, new RegExp(`^(?:def )${root}\\b`, "m"));
    }
    assert.doesNotMatch(
      source,
      /_references_refresh_internal|_references_native_update|UpdateAllLatestCmd/
    );
    assert.doesNotMatch(
      source,
      /_cad_document_pin|__swarm_document__|^\s*pin\s*:/m
    );
    assert.ok(
      source.includes(`json.loads(${JSON.stringify(JSON.stringify(payload))})`)
    );
    assert.match(source, /json\.loads\(/);
    assert.match(source, /adsk\.core\.Application\.get\(\)/);
  });
}

test("nativeUpdate stays explicitly fail-closed and names the missing watcher contract", () => {
  const prepared = prepare("nativeUpdate", {
    command: "UpdateAllLatestCmd",
    confirm: true,
    requestId: "native-candidate",
  });
  const source = prepared.artifact.script;

  assert.deepEqual(emittedDefinitions(source), []);
  assert.match(source, /"candidateUnqualified": True/);
  assert.match(source, /"actionSubmitted": False/);
  assert.match(source, /"notStarted": True/);
  assert.match(source, /requestBoundOneShotWatcherUnavailable/);
  assert.match(
    source,
    /armWatcher\(requestId, operationId, exactDocumentIdentity, commandId\)/
  );
  assert.match(source, /watcherStatus\(requestId, operationId\)/);
  assert.doesNotMatch(
    source,
    /adsk\.core\.Application\.get|^\s*UpdateAllLatestCmd\.execute\s*\(|_references_native_update/
  );

  const execution = spawnSync("python3", ["-I", "-S", "-B", "-c", source], {
    encoding: "utf8",
  });
  assert.equal(execution.status, 0, execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), {
    status: "blocked",
    actionSubmitted: false,
    notStarted: true,
    candidateUnqualified: true,
    reason: "requestBoundOneShotWatcherUnavailable",
    requiredCapability: {
      port: "application-owned request-bound one-shot UI watcher",
      requiredOperations: [
        "armWatcher(requestId, operationId, exactDocumentIdentity, commandId) before UpdateAllLatestCmd.execute",
        "watcherStatus(requestId, operationId) returning a one-shot receipt bound to the same document and command",
      ],
      currentRoute: "read-only UiSnapshotPort; no watcher arm or receipt port",
      rule: "Do not execute UpdateAllLatestCmd or claim watcher evidence without this capability.",
    },
  });
});

test("all prepared payloads pass strict Python admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const action of [...actions, "nativeUpdate"] as const) {
    const prepared = prepare(action, { fixture: `${action}-admission` });
    const source = [
      prepared.typeCheckPrelude ?? "",
      prepared.artifact.script,
    ].join("\n");
    try {
      const certificate = await admission.check(admission.prepare(source));
      assert.equal(certificate.report.status, "passed", action);
    } catch (error) {
      const report = (
        error as {
          readonly pythonCheck?: {
            readonly diagnostics?: unknown;
            readonly reasons?: unknown;
          };
        }
      ).pythonCheck;
      assert.fail(
        `${action} Python admission: ${JSON.stringify(
          { reasons: report?.reasons, diagnostics: report?.diagnostics },
          null,
          2
        )}`
      );
    }
  }
});
