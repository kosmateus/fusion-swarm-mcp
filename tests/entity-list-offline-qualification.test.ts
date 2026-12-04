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

interface DocumentPin {
  readonly name: string;
  readonly creationId: string;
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
const actualPinPath = process.env["ENTITY_LIST_QUALIFICATION_PIN_FILE"];
const actualPinSource = actualPinPath
  ? fs.readFileSync(path.resolve(actualPinPath), "utf8")
  : null;
const actualPin = actualPinSource
  ? (JSON.parse(actualPinSource) as DocumentPin)
  : null;
const qualificationPin = actualPin ?? syntheticPin;
const usesActualPin = actualPin !== null;
const qualificationPinStatus = usesActualPin
  ? "ACTUAL_PIN_FRESH_READBACK_REQUIRED_BEFORE_SDK_HANDOVER"
  : manifest.pinStatus;
const sourceCommitAtStart = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: repo,
  encoding: "utf8",
}).trim();
const sourceTreeAtStart = execFileSync(
  "git",
  ["rev-parse", `${sourceCommitAtStart}^{tree}`],
  { cwd: repo, encoding: "utf8" }
).trim();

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
        actualDocumentName: qualificationPin.name,
        actualDocumentCreationId: qualificationPin.creationId,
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
  if (usesActualPin) {
    assert.equal(
      path.resolve(actualPinPath!),
      path.join(
        os.homedir(),
        ".local",
        "share",
        "fusion-swarm-mcp",
        "evidence",
        "entity-description-public-qualification-20261204",
        "owned-fixture-pin-v2.json"
      )
    );
    assert.deepEqual(Object.keys(actualPin!).sort(), ["creationId", "name"]);
    assert.ok(actualPin!.name.trim());
    assert.match(
      actualPin!.creationId,
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    assert.doesNotMatch(actualPin!.name, /OFFLINE-PLACEHOLDER/i);
    assert.equal(
      qualificationPinStatus,
      "ACTUAL_PIN_FRESH_READBACK_REQUIRED_BEFORE_SDK_HANDOVER"
    );
  } else {
    assert.match(syntheticPin.name, /^OFFLINE-PLACEHOLDER-/);
    assert.match(syntheticPin.creationId, /placeholder/);
  }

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
  const destinationRoot = path.join(
    os.homedir(),
    ".local",
    "share",
    "fusion-swarm-mcp",
    "entity-list"
  );
  const destination = usesActualPin
    ? path.join(
        destinationRoot,
        `root-union-${sourceCommitAtStart.slice(0, 12)}`
      )
    : destinationRoot;
  const templateHomePath = path.join(
    destination,
    usesActualPin ? "operation-requests-v2.json" : "operation-requests.json"
  );
  const readbackHomeDirectory = path.join(
    destination,
    usesActualPin ? "independent-readbacks-v2" : ""
  );
  const payloadHomeDirectory = path.join(destination, "prepared-payloads");
  const readbackHomePath = usesActualPin
    ? readbackHomeDirectory
    : path.join(destination, "independent-readback.py");
  const outputManifest: TemplateManifest = {
    ...manifest,
    pinStatus: qualificationPinStatus,
    document: qualificationPin,
    templates: manifest.templates.map((template) => ({
      ...template,
      request: {
        ...(template.request as Record<string, unknown>),
        document: qualificationPin,
      },
    })),
    qualificationRules: usesActualPin
      ? [
          "This DTO uses the actual owned fixture v2 name and creationId but is still offline and not qualified.",
          "Require a fresh independent readback for this exact input before any later SDK handover.",
          "Do not reuse the existing setup/readback observation as the component-profile snapshot.",
          "RPC, live execution, and actual target qualification remain pending.",
        ]
      : manifest.qualificationRules,
  };
  const outputManifestText = JSON.stringify(outputManifest, null, 2) + "\n";
  const evidence: {
    readonly qualificationMode: "OFFLINE";
    readonly sourceCommit: string | null;
    readonly sourceTree: string | null;
    readonly pinStatus: string;
    readonly rpcStatus: "PENDING";
    readonly qualificationStatus: "NOT_QUALIFIED";
    readonly pin: {
      readonly sourcePath: string | null;
      readonly sourceSha256: string | null;
      readonly name: string;
      readonly creationId: string;
      readonly freshReadbackRequiredBeforeSdkHandover: boolean;
      readonly previousObservationUsedForComponent: false;
    };
    readonly templates: {
      readonly artifactPath: string;
      readonly sha256: string;
    };
    readonly readback: {
      readonly artifactDirectory: string;
      readonly artifacts: Array<{
        readonly templateId: string;
        readonly artifactPath: string;
        readonly sha256: string;
      }>;
      readonly executed: false;
      readonly pinQualified: false;
    };
    readonly preparedPayloads: Array<{
      readonly id: string;
      readonly caller: {
        readonly artifactPath: string;
        readonly sha256: string;
      };
      readonly native: {
        readonly artifactPath: string;
        readonly sha256: string;
      };
    }>;
    readonly requests: Array<Record<string, unknown>>;
    readonly profileAudits: Array<Record<string, unknown>>;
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
    sourceTree: null,
    pinStatus: qualificationPinStatus,
    rpcStatus: "PENDING",
    qualificationStatus: "NOT_QUALIFIED",
    pin: {
      sourcePath: actualPinPath ? path.resolve(actualPinPath) : null,
      sourceSha256: actualPinSource ? hash(actualPinSource) : null,
      name: qualificationPin.name,
      creationId: qualificationPin.creationId,
      freshReadbackRequiredBeforeSdkHandover: usesActualPin,
      previousObservationUsedForComponent: false,
    },
    templates: {
      artifactPath: templateHomePath,
      sha256: hash(outputManifestText),
    },
    readback: {
      artifactDirectory: readbackHomePath,
      artifacts: [],
      executed: false,
      pinQualified: false,
    },
    preparedPayloads: [],
    requests: [],
    profileAudits: [],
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
  const payloadArtifactsToWrite: Array<{
    readonly artifactPath: string;
    readonly contents: string;
  }> = [];
  const recordPreparedPayload = (
    id: string,
    callerCode: string,
    nativeCode: string
  ): void => {
    if (!usesActualPin) return;
    const callerPath = path.join(payloadHomeDirectory, `${id}.caller.py`);
    const nativePath = path.join(payloadHomeDirectory, `${id}.native.py`);
    evidence.preparedPayloads.push({
      id,
      caller: { artifactPath: callerPath, sha256: hash(callerCode) },
      native: { artifactPath: nativePath, sha256: hash(nativeCode) },
    });
    payloadArtifactsToWrite.push(
      { artifactPath: callerPath, contents: callerCode },
      { artifactPath: nativePath, contents: nativeCode }
    );
  };

  for (const template of manifest.templates) {
    const request = decodeOperationRequest({
      ...(template.request as Record<string, unknown>),
      document: qualificationPin,
    });
    assert.equal(request.operation, "entity.list");
    assert.deepEqual(request.document, qualificationPin);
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
    assert.deepEqual(prepared.request.document, qualificationPin);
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
    recordPreparedPayload(template.id, prepared.request.code, native.code);

    const data = request.data as Record<string, unknown>;
    if (data["kind"] === "component") {
      assert.equal(componentOracle.operation, "entity.list");
      assert.deepEqual(componentOracle.input, { kind: "component" });
      assert.match(prepared.request.code, /def _cad_entities_component\(/);
      assert.match(
        prepared.request.code,
        /def _cad_entity_component_box_snapshot\(/
      );
      assert.doesNotMatch(
        prepared.request.code,
        /_cad_entities_(?:face|edge|vertex|profile|point)\b/
      );
      assert.doesNotMatch(
        prepared.request.code,
        /def _cad_entities_(?:occurrence|parameter)\(/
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
      qualificationStatus: "NOT_QUALIFIED",
      freshReadbackRequiredBeforeSdkHandover: usesActualPin,
      previousObservationReusedForComponent: false,
    });
  }

  const profileAudits = [
    {
      id: "root-occurrence",
      data: { kind: "occurrence" },
      selectedHelpers: [
        "_cad_entities_occurrence",
        "_cad_occurrence_value_is_none",
        "_cad_entity_native_occurrence_snapshot",
      ],
      forbidden:
        /def _cad_(?:entities_(?:component|parameter|sketch|feature|face|edge|vertex|profile|plane|axis|point)|entity_parameter_description|parameter_snapshot)\(/,
    },
    {
      id: "root-parameter",
      data: { kind: "parameter" },
      selectedHelpers: [
        "_cad_entities_parameter",
        "_cad_entity_parameter_description",
        "_cad_parameter_snapshot",
        "_cad_parameter_snapshot_record",
      ],
      forbidden:
        /def _cad_(?:entities_(?:component|occurrence|sketch|feature|face|edge|vertex|profile|plane|axis|point)|entity_native_occurrence_snapshot|parameter_numeric_snapshot|parameter_info)\(/,
    },
  ] as const;
  for (const profile of profileAudits) {
    const request = decodeOperationRequest({
      requestId: `entity-list-offline-${profile.id}`,
      operation: "entity.list",
      data: profile.data,
      document: qualificationPin,
    });
    const root = {
      clientId: "entity-list-offline-profile-audit",
      requestId: request.requestId,
      buildId: planner.currentBuildId(),
      input: request,
    };
    const step = planner.next(root, []);
    if (step.kind !== "execute")
      assert.fail(`${profile.id} unexpectedly requires an SDK observation`);
    const prepared = step.prepared;
    const callerHash = hash(prepared.request.code);
    assert.equal(prepared.sourceHash, callerHash, profile.id);
    for (const symbol of profile.selectedHelpers)
      assert.match(
        prepared.request.code,
        new RegExp(`def ${symbol}\\(`),
        `${profile.id} must select ${symbol}`
      );
    assert.doesNotMatch(prepared.request.code, profile.forbidden, profile.id);

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      []
    );
    assert.equal(native.sourceHash, callerHash, profile.id);
    assert.equal(native.wireHash, hash(native.code), profile.id);
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed", profile.id);
    assert.deepEqual(checked.report.diagnostics, [], profile.id);
    recordPreparedPayload(profile.id, prepared.request.code, native.code);
    evidence.profileAudits.push({
      id: profile.id,
      operation: request.operation,
      data: request.data,
      pin: request.document,
      selectedHelpers: profile.selectedHelpers,
      callerPayloadSha256: callerHash,
      nativePayloadSha256: native.wireHash,
      sourceAdmission: "PASS",
      qualificationStatus: "OFFLINE_ONLY_FRESH_OWNED_FIXTURE_READBACK_REQUIRED",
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
  assert.match(readbackSource, /component\.boundingBox/);
  assert.match(readbackSource, /def _bounding_box\(/);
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

  const readbackArtifactsToWrite: Array<{
    readonly artifactPath: string;
    readonly contents: string;
  }> = [];
  if (usesActualPin) {
    for (const template of manifest.templates) {
      const request = template.request as Record<string, unknown>;
      const data = request["data"] as Record<string, unknown>;
      const rendered = readbackSource
        .replace(
          /^DOCUMENT_PIN = \{[\s\S]*?^\}/m,
          `DOCUMENT_PIN = ${JSON.stringify(qualificationPin)}`
        )
        .replace(
          /^REQUEST_DATA = \{\}$/m,
          `REQUEST_DATA = ${JSON.stringify(data)}`
        );
      assert.ok(
        rendered.includes(`DOCUMENT_PIN = ${JSON.stringify(qualificationPin)}`)
      );
      assert.ok(rendered.includes(`REQUEST_DATA = ${JSON.stringify(data)}`));
      assert.match(rendered, /QUALIFICATION_MODE = "OFFLINE"/);
      assert.doesNotMatch(
        rendered,
        /entityToken|nativeObject|fileId|projectId|\.activate\(|\.open\(|\.save\(/
      );
      const renderedSyntax = spawnSync(
        python,
        ["-I", "-S", "-c", "import ast,sys; ast.parse(sys.stdin.read())"],
        { encoding: "utf8", input: rendered }
      );
      assert.equal(renderedSyntax.status, 0, renderedSyntax.stderr);
      const artifactPath = path.join(
        readbackHomeDirectory,
        `independent-readback-${template.id}.py`
      );
      evidence.readback.artifacts.push({
        templateId: template.id,
        artifactPath,
        sha256: hash(rendered),
      });
      readbackArtifactsToWrite.push({ artifactPath, contents: rendered });
    }
  } else {
    evidence.readback.artifacts.push({
      templateId: "generic-offline-reader",
      artifactPath: readbackHomePath,
      sha256: hash(readbackSource),
    });
  }

  if (process.env["ENTITY_LIST_QUALIFICATION_MODE"] !== undefined)
    assert.equal(process.env["ENTITY_LIST_QUALIFICATION_MODE"], "OFFLINE");
  if (process.env["ENTITY_LIST_QUALIFICATION_MODE"] === "OFFLINE") {
    const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: repo,
      encoding: "utf8",
    }).trim();
    const sourceTree = execFileSync(
      "git",
      ["rev-parse", `${sourceCommit}^{tree}`],
      { cwd: repo, encoding: "utf8" }
    ).trim();
    assert.equal(
      execFileSync("git", ["status", "--porcelain"], {
        cwd: repo,
        encoding: "utf8",
      }).trim(),
      "",
      "offline evidence must bind a clean committed source tree"
    );
    assert.equal(sourceCommit, sourceCommitAtStart);
    assert.equal(sourceTree, sourceTreeAtStart);
    Object.assign(evidence, { sourceCommit, sourceTree });
    fs.mkdirSync(destination, { recursive: true });
    existingOrIdentical(templateHomePath, outputManifestText);
    if (usesActualPin) {
      assert.equal(evidence.readback.artifacts.length, 2);
      assert.equal(evidence.preparedPayloads.length, 4);
      fs.mkdirSync(readbackHomeDirectory, { recursive: true });
      for (const artifact of readbackArtifactsToWrite)
        existingOrIdentical(artifact.artifactPath, artifact.contents);
      fs.mkdirSync(payloadHomeDirectory, { recursive: true });
      for (const artifact of payloadArtifactsToWrite) {
        existingOrIdentical(artifact.artifactPath, artifact.contents);
        assert.equal(
          hash(fs.readFileSync(artifact.artifactPath, "utf8")),
          hash(artifact.contents)
        );
      }
    } else {
      existingOrIdentical(readbackHomePath, readbackSource);
    }
    const evidenceFile = path.join(
      destination,
      `offline-evidence-${sourceCommit.slice(0, 12)}.json`
    );
    existingOrIdentical(evidenceFile, JSON.stringify(evidence, null, 2) + "\n");
  }
});
