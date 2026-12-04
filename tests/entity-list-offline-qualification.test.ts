import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { decodeOperationRequest } from "../src/contracts";
import { loadPackagedCadMethodModules } from "../src/cad/compiler";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import { cadOperationTool } from "../src/mcp/tools";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

interface TemplateManifest {
  readonly format: string;
  readonly qualificationMode: string;
  readonly qualificationStatus: string;
  readonly pinStatus: string;
  readonly transportStatus: string;
  readonly liveStatus: string;
  readonly document: {
    readonly name: string;
    readonly creationId: string;
  };
  readonly templates: readonly {
    readonly id: string;
    readonly purpose: string;
    readonly request: unknown;
  }[];
  readonly qualificationRules: readonly string[];
}

interface ComponentOracle {
  readonly operation: string;
  readonly input: { readonly kind: "component" };
  readonly cases: readonly {
    readonly name: string;
    readonly fixture: Readonly<Record<string, unknown>>;
    readonly result: { readonly entities: readonly Record<string, unknown>[] };
  }[];
}

interface EnumerationOracle {
  readonly operation: string;
  readonly enumerationCases: readonly {
    readonly kind: string | null;
    readonly names: readonly string[];
  }[];
}

const repo = process.cwd();
const templatePath = path.resolve(
  repo,
  "tests/fixtures/entity-list-offline-operation-requests.json"
);
const readbackPath = path.resolve(
  repo,
  "scripts/qualification/entity-list-independent-readback.py"
);
const manifest = JSON.parse(
  fs.readFileSync(templatePath, "utf8")
) as TemplateManifest;
const hash = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");
const syntheticPin = manifest.document;

const componentOracle = JSON.parse(
  fs.readFileSync(
    path.resolve(
      repo,
      "tests/fixtures/entity-list-component-profile-oracle.json"
    ),
    "utf8"
  )
) as ComponentOracle;
const enumerationOracle = JSON.parse(
  fs.readFileSync(
    path.resolve(repo, "tests/fixtures/entity-list-oracle.json"),
    "utf8"
  )
) as EnumerationOracle;
const componentOraclePath = path.resolve(
  repo,
  "tests/fixtures/entity-list-component-profile-oracle.json"
);
const enumerationOraclePath = path.resolve(
  repo,
  "tests/fixtures/entity-list-oracle.json"
);
const defaultKinds = ["body", "sketch", "feature", "plane", "axis", "point"];

const componentProfileRunner = path.resolve(
  repo,
  "tests/fixtures/entity-list-component-profile-test.py"
);
const python =
  process.env["REFERENCE_TEST_PYTHON"] ??
  process.env["FMCAD_REFERENCE_PYTHON"] ??
  process.env["FMCAD_PYTHON"] ??
  "python3";

const runComponentOracle = (
  code: string,
  fixture: Readonly<Record<string, unknown>>
): { readonly stdout?: string | null; readonly error?: string } => {
  const execution = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-B",
      componentProfileRunner,
      Buffer.from(code, "utf8").toString("base64"),
    ],
    {
      encoding: "utf8",
      input: JSON.stringify({
        ...fixture,
        actualDocumentName: syntheticPin.name,
        actualDocumentCreationId: syntheticPin.creationId,
      }),
    }
  );
  assert.equal(execution.status, 0, `${execution.stdout}\n${execution.stderr}`);
  return JSON.parse(execution.stdout.trim()) as ReturnType<
    typeof runComponentOracle
  >;
};

const existingOrIdentical = (file: string, contents: string): void => {
  try {
    assert.equal(fs.readFileSync(file, "utf8"), contents);
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !("code" in error) ||
      error.code !== "ENOENT"
    )
      throw error;
    fs.writeFileSync(file, contents, { flag: "wx" });
  }
};

test("OFFLINE public entity.list templates pass schemas, source admission, oracle, and hashes", async () => {
  assert.equal(
    manifest.format,
    "fusion-swarm.entity-list.offline-operation-requests.v1"
  );
  assert.equal(manifest.qualificationMode, "OFFLINE");
  assert.equal(manifest.qualificationStatus, "NOT_QUALIFIED");
  assert.equal(
    manifest.pinStatus,
    "SYNTHETIC_PLACEHOLDER_FAIL_CLOSED_UNTIL_FRESH_READBACK"
  );
  assert.equal(manifest.transportStatus, "RPC_PENDING");
  assert.equal(manifest.liveStatus, "NOT_RUN");
  assert.match(syntheticPin.name, /^OFFLINE-PLACEHOLDER-/);
  assert.match(syntheticPin.creationId, /placeholder/);

  const schema = cadOperationTool.inputSchema;
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.required, [
    "requestId",
    "operation",
    "data",
    "document",
  ]);
  assert.deepEqual(schema.properties.document.required, ["name"]);
  assert.equal(schema.properties.document.additionalProperties, false);
  assert.equal(schema.properties.document.properties.creationId.maxLength, 256);
  assert.equal(schema.properties.document.properties.fileId.maxLength, 1024);

  assert.deepEqual(
    manifest.templates.map(({ id }) => id),
    ["readonly-kind-component-root", "readonly-default-root-enumeration"]
  );
  assert.deepEqual(
    manifest.templates.map(({ request }) => {
      const requestRecord = request as Record<string, unknown>;
      return requestRecord["data"];
    }),
    [{ kind: "component" }, {}]
  );
  assert.deepEqual(
    manifest.templates.map(({ request }) => {
      const requestRecord = request as Record<string, unknown>;
      return Object.keys(requestRecord).sort();
    }),
    [
      ["data", "document", "operation", "requestId"],
      ["data", "document", "operation", "requestId"],
    ]
  );
  assert.equal(manifest.qualificationRules.length, 4);

  const method = loadPackagedCadMethodModules().find(
    (candidate) => candidate.operation === "entity.list"
  );
  assert.ok(method?.createObservedPlanner);
  const build = createCadObservedBuildFence("OFFLINE-entity-list-fixed-build");
  const planner = method.createObservedPlanner({
    sourceRoot: repo,
    build,
  });
  const admission = createPythonAdmission({
    typingRoot: path.resolve(repo, "runtime/python/typing"),
  });
  const destination = path.join(
    os.homedir(),
    ".local",
    "share",
    "fusion-swarm-mcp",
    "entity-list"
  );
  const templateHomePath = path.join(destination, "operation-requests.json");
  const readbackHomePath = path.join(destination, "independent-readback.py");
  const evidence: {
    readonly qualificationMode: "OFFLINE";
    readonly sourceCommit: string | null;
    readonly pinStatus: string;
    readonly rpcStatus: "PENDING";
    readonly qualificationStatus: "NOT_QUALIFIED";
    readonly templates: {
      readonly artifactPath: string;
      readonly sha256: string;
    };
    readonly readback: {
      readonly artifactPath: string;
      readonly artifactSha256: string;
      readonly executed: false;
      readonly pinQualified: false;
    };
    readonly requests: Array<Record<string, unknown>>;
    readonly calibration: {
      readonly componentProfile: {
        readonly result: "PASS";
        readonly oraclePath: string;
        readonly oracleSha256: string;
      };
      readonly defaultEnumeration: {
        readonly result: "PLAN_MATCH_PASS";
        readonly kinds: readonly string[];
        readonly oraclePath: string;
        readonly oracleSha256: string;
      };
    };
  } = {
    qualificationMode: "OFFLINE",
    sourceCommit: null,
    pinStatus: manifest.pinStatus,
    rpcStatus: "PENDING",
    qualificationStatus: "NOT_QUALIFIED",
    templates: {
      artifactPath: templateHomePath,
      sha256: hash(fs.readFileSync(templatePath, "utf8")),
    },
    readback: {
      artifactPath: readbackHomePath,
      artifactSha256: hash(fs.readFileSync(readbackPath, "utf8")),
      executed: false,
      pinQualified: false,
    },
    requests: [],
    calibration: {
      componentProfile: {
        result: "PASS",
        oraclePath: path.relative(repo, componentOraclePath),
        oracleSha256: hash(fs.readFileSync(componentOraclePath, "utf8")),
      },
      defaultEnumeration: {
        result: "PLAN_MATCH_PASS",
        kinds: defaultKinds,
        oraclePath: path.relative(repo, enumerationOraclePath),
        oracleSha256: hash(fs.readFileSync(enumerationOraclePath, "utf8")),
      },
    },
  };

  for (const template of manifest.templates) {
    const request = decodeOperationRequest(template.request);
    assert.equal(request.operation, "entity.list");
    assert.deepEqual(request.document, syntheticPin);
    assert.equal(Object.hasOwn(request.document, "fileId"), false);
    assert.equal(Object.hasOwn(request.document, "projectId"), false);
    assert.equal(Object.hasOwn(request.document, "version"), false);

    const root = {
      clientId: "entity-list-offline-qualification",
      requestId: request.requestId,
      buildId: planner.currentBuildId(),
      input: request,
    };
    const step = planner.next(root, []);
    if (step.kind !== "execute")
      assert.fail(`${template.id} unexpectedly requires an SDK observation`);

    const prepared = step.prepared;
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.resultMode, "none");
    assert.deepEqual(prepared.request.document, syntheticPin);
    const callerHash = hash(prepared.request.code);
    assert.equal(prepared.sourceHash, callerHash);

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      []
    );
    assert.equal(native.sourceHash, callerHash);
    assert.equal(native.wireHash, hash(native.code));
    assert.ok(native.code.includes(JSON.stringify(prepared.request.code)));
    assert.equal((native.code.match(/exec\(compile\(/g) ?? []).length, 1);
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed", template.id);
    assert.deepEqual(checked.report.diagnostics, [], template.id);

    const data = request.data as Record<string, unknown>;
    if (data["kind"] === "component") {
      assert.equal(componentOracle.operation, "entity.list");
      assert.deepEqual(componentOracle.input, { kind: "component" });
      assert.doesNotMatch(
        prepared.request.code,
        /_cad_entities_(?:face|edge|vertex|profile|point)\b/
      );
      assert.doesNotMatch(prepared.request.code, /areaProperties|geometry =/);
      for (const oracleCase of componentOracle.cases) {
        const result = runComponentOracle(
          prepared.request.code,
          oracleCase.fixture
        );
        assert.equal(result.error, undefined, oracleCase.name);
        assert.deepEqual(
          JSON.parse(result.stdout ?? "null"),
          oracleCase.result,
          oracleCase.name
        );
      }
    } else {
      const defaultCase = enumerationOracle.enumerationCases.find(
        (candidate) => candidate.kind === null
      );
      assert.ok(defaultCase);
      const sourceSymbols = [
        "_cad_entity_candidate_bodies",
        "_cad_entities_sketch",
        "_cad_entities_feature",
        "_cad_entities_plane",
        "_cad_entities_axis",
        "_cad_entity_list_default_points",
      ];
      assert.equal(defaultKinds.length, defaultCase.names.length);
      let previousIndex = -1;
      for (const symbol of sourceSymbols) {
        const index = prepared.request.code.indexOf(`def ${symbol}(`);
        assert.ok(index > previousIndex, `missing/out-of-order ${symbol}`);
        previousIndex = index;
      }
      for (const excluded of [
        "_cad_entities_face",
        "_cad_entities_edge",
        "_cad_entities_vertex",
        "_cad_entities_profile",
        "_cad_entities_point",
        "_cad_entities_component",
        "_cad_entities_occurrence",
      ])
        assert.doesNotMatch(
          prepared.request.code,
          new RegExp(`def ${excluded}\\(`)
        );
      assert.match(
        prepared.request.code,
        /_cad_entity_list_default_points\(component\)/
      );
    }

    evidence.requests.push({
      templateId: template.id,
      operation: request.operation,
      data: request.data,
      pin: request.document,
      callerSourceSha256: prepared.sourceHash,
      callerPayloadSha256: callerHash,
      nativePayloadSha256: native.wireHash,
      sourceAdmission: "PASS",
      rpc: "PENDING",
    });
  }

  const readbackSource = fs.readFileSync(readbackPath, "utf8");
  assert.doesNotMatch(
    readbackSource,
    /entityToken|nativeObject|fileId|projectId|\.activate\(|\.open\(|\.save\(/
  );
  assert.match(readbackSource, /rootComponent/);
  assert.match(readbackSource, /allOccurrences/);
  assert.match(readbackSource, /bRepBodies/);
  assert.match(readbackSource, /QUALIFICATION_MODE = "OFFLINE"/);
  const syntaxCheck = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-c",
      "import ast, pathlib, sys; ast.parse(pathlib.Path(sys.argv[1]).read_text())",
      readbackPath,
    ],
    { encoding: "utf8" }
  );
  assert.equal(syntaxCheck.status, 0, syntaxCheck.stderr);

  if (process.env["ENTITY_LIST_QUALIFICATION_MODE"] !== undefined)
    assert.equal(process.env["ENTITY_LIST_QUALIFICATION_MODE"], "OFFLINE");
  if (process.env["ENTITY_LIST_QUALIFICATION_MODE"] === "OFFLINE") {
    const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: repo,
      encoding: "utf8",
    }).trim();
    assert.equal(
      execFileSync("git", ["status", "--porcelain"], {
        cwd: repo,
        encoding: "utf8",
      }).trim(),
      "",
      "offline evidence must bind a clean committed source tree"
    );
    Object.assign(evidence, { sourceCommit });
    fs.mkdirSync(destination, { recursive: true });
    existingOrIdentical(
      templateHomePath,
      fs.readFileSync(templatePath, "utf8")
    );
    existingOrIdentical(readbackHomePath, readbackSource);
    const evidenceFile = path.join(
      destination,
      `offline-evidence-${sourceCommit.slice(0, 12)}.json`
    );
    existingOrIdentical(evidenceFile, JSON.stringify(evidence, null, 2) + "\n");
  }
});
