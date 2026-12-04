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
    readonly pin?: "profiles-v3" | "default-v4";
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

interface QueryScopeOracle {
  readonly format: string;
  readonly operation: string;
  readonly input: Readonly<Record<string, unknown>>;
  readonly query: Readonly<Record<string, unknown>>;
  readonly candidateNames: readonly string[];
  readonly matches: readonly string[];
  readonly fixture: Readonly<Record<string, unknown>>;
  readonly result: { readonly entities: readonly Record<string, unknown>[] };
}

interface DocumentPin {
  readonly name: string;
  readonly creationId: string;
}

interface OwnedFixtureVerification {
  readonly document: DocumentPin;
  readonly setupTerminalSha256: string;
  readonly readbackTerminalSha256: string;
  readonly setupJob: string;
  readonly readbackJob: string;
  readonly expectedOwnedFixtureStateMatchesIndependentSDKReadback: boolean;
  readonly publicMethodQualification: boolean;
  readonly cleanup: string;
}

interface OwnedFixtureObservation {
  readonly document: DocumentPin;
  readonly owner: string;
  readonly components: readonly Record<string, unknown>[];
  readonly occurrence: Record<string, unknown>;
  readonly parameters: readonly Record<string, unknown>[];
  readonly saved: boolean;
  readonly modified: boolean;
}

interface DefaultFixtureVerification {
  readonly document: DocumentPin;
  readonly owner: string;
  readonly independentReadbackMatchesSetupTokens: boolean;
  readonly positiveRootFamilyCounts: Readonly<Record<string, number>>;
  readonly readbackRequestId: string;
  readonly readbackReceiptSha256: string;
  readonly publicMethodQualified: boolean;
  readonly cleanup: string;
}

interface DefaultFixtureObservation {
  readonly document: DocumentPin;
  readonly owner: string;
  readonly body: readonly {
    readonly name: string;
    readonly token: string;
    readonly valid: boolean;
  }[];
  readonly sketch: readonly {
    readonly name: string;
    readonly token: string;
    readonly valid: boolean;
  }[];
  readonly feature: readonly {
    readonly name: string;
    readonly token: string;
    readonly valid: boolean;
  }[];
  readonly plane: readonly {
    readonly name: string;
    readonly token: string;
    readonly valid: boolean;
  }[];
  readonly axis: readonly {
    readonly name: string;
    readonly token: string;
    readonly valid: boolean;
  }[];
  readonly point: readonly {
    readonly name: string;
    readonly token: string;
    readonly valid: boolean;
  }[];
  readonly publicMethodQualified: boolean;
}

interface FixtureTerminal {
  readonly id: string;
  readonly requestId: string;
  readonly state: string;
  readonly result: { readonly returnValue: string };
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
const profilePinPath =
  process.env["ENTITY_LIST_QUALIFICATION_PROFILE_PIN_FILE"];
const actualPinSource = actualPinPath
  ? fs.readFileSync(path.resolve(actualPinPath), "utf8")
  : null;
const actualPin = actualPinSource
  ? (JSON.parse(actualPinSource) as DocumentPin)
  : null;
const profilePinSource = profilePinPath
  ? fs.readFileSync(path.resolve(profilePinPath), "utf8")
  : null;
const profilePin = profilePinSource
  ? (JSON.parse(profilePinSource) as DocumentPin)
  : null;
const usesActualPins = actualPin !== null && profilePin !== null;
const actualFixtureRoot = actualPinPath
  ? path.dirname(path.resolve(actualPinPath))
  : null;
const profileFixtureRoot = profilePinPath
  ? path.dirname(path.resolve(profilePinPath))
  : null;
const profileVerificationPath = profileFixtureRoot
  ? path.join(
      profileFixtureRoot,
      "owned-description-profiles-v3-verification.json"
    )
  : null;
const profileSetupTerminalPath = profileFixtureRoot
  ? path.join(
      profileFixtureRoot,
      "setup-owned-description-profiles-v3-offline-r2",
      "terminal.json"
    )
  : null;
const profileReadbackTerminalPath = profileFixtureRoot
  ? path.join(
      profileFixtureRoot,
      "readback-owned-description-profiles-v3-bound",
      "terminal.json"
    )
  : null;
const profileObservationPath = profileFixtureRoot
  ? path.join(
      profileFixtureRoot,
      "readback-owned-description-profiles-v3-bound",
      "observation.json"
    )
  : null;
const occurrencePathReadbackPath = profileFixtureRoot
  ? path.join(
      profileFixtureRoot,
      "readback-v3-occurrence-full-path",
      "observation.json"
    )
  : null;
const defaultVerificationPath = actualFixtureRoot
  ? path.join(actualFixtureRoot, "owned-list-default-v4-verification.json")
  : null;
const defaultSetupTerminalPath = actualFixtureRoot
  ? path.join(
      actualFixtureRoot,
      "setup-owned-list-default-v4",
      "live",
      "terminal.json"
    )
  : null;
const defaultReadbackTerminalPath = actualFixtureRoot
  ? path.join(
      actualFixtureRoot,
      "readback-owned-list-default-v4",
      "live",
      "terminal.json"
    )
  : null;
const defaultObservationPath = actualFixtureRoot
  ? path.join(
      actualFixtureRoot,
      "readback-owned-list-default-v4",
      "observation.json"
    )
  : null;
const profileVerificationSource = profileVerificationPath
  ? fs.readFileSync(profileVerificationPath, "utf8")
  : null;
const profileSetupTerminalSource = profileSetupTerminalPath
  ? fs.readFileSync(profileSetupTerminalPath, "utf8")
  : null;
const profileReadbackTerminalSource = profileReadbackTerminalPath
  ? fs.readFileSync(profileReadbackTerminalPath, "utf8")
  : null;
const profileObservationSource = profileObservationPath
  ? fs.readFileSync(profileObservationPath, "utf8")
  : null;
const occurrencePathReadbackSource = occurrencePathReadbackPath
  ? fs.readFileSync(occurrencePathReadbackPath, "utf8")
  : null;
const defaultVerificationSource = defaultVerificationPath
  ? fs.readFileSync(defaultVerificationPath, "utf8")
  : null;
const defaultSetupTerminalSource = defaultSetupTerminalPath
  ? fs.readFileSync(defaultSetupTerminalPath, "utf8")
  : null;
const defaultReadbackTerminalSource = defaultReadbackTerminalPath
  ? fs.readFileSync(defaultReadbackTerminalPath, "utf8")
  : null;
const defaultObservationSource = defaultObservationPath
  ? fs.readFileSync(defaultObservationPath, "utf8")
  : null;
const profileVerification = profileVerificationSource
  ? (JSON.parse(profileVerificationSource) as OwnedFixtureVerification)
  : null;
const profileSetupTerminal = profileSetupTerminalSource
  ? (JSON.parse(profileSetupTerminalSource) as FixtureTerminal)
  : null;
const profileReadbackTerminal = profileReadbackTerminalSource
  ? (JSON.parse(profileReadbackTerminalSource) as FixtureTerminal)
  : null;
const profileObservation = profileObservationSource
  ? (JSON.parse(profileObservationSource) as OwnedFixtureObservation)
  : null;
const occurrencePathReadback = occurrencePathReadbackSource
  ? (JSON.parse(occurrencePathReadbackSource) as {
      readonly document: DocumentPin;
      readonly owner: string;
      readonly occurrence: {
        readonly name: string;
        readonly token: string;
        readonly fullPathName: string;
        readonly componentToken: string;
        readonly isValid: boolean;
      };
      readonly publicMethodQualified: boolean;
    })
  : null;
const defaultVerification = defaultVerificationSource
  ? (JSON.parse(defaultVerificationSource) as DefaultFixtureVerification)
  : null;
const defaultSetupTerminal = defaultSetupTerminalSource
  ? (JSON.parse(defaultSetupTerminalSource) as FixtureTerminal)
  : null;
const defaultReadbackTerminal = defaultReadbackTerminalSource
  ? (JSON.parse(defaultReadbackTerminalSource) as FixtureTerminal)
  : null;
const defaultObservation = defaultObservationSource
  ? (JSON.parse(defaultObservationSource) as DefaultFixtureObservation)
  : null;
const qualificationPin = profilePin ?? actualPin ?? syntheticPin;
const usesActualPin = usesActualPins;
const actualVerificationPath = profileVerificationPath;
const actualSetupTerminalPath = profileSetupTerminalPath;
const actualReadbackTerminalPath = profileReadbackTerminalPath;
const actualObservationPath = profileObservationPath;
const actualVerificationSource = profileVerificationSource;
const actualSetupTerminalSource = profileSetupTerminalSource;
const actualReadbackTerminalSource = profileReadbackTerminalSource;
const actualObservationSource = profileObservationSource;
const actualVerification = profileVerification;
const actualObservation = profileObservation;
const qualificationPinStatus = usesActualPins
  ? "FIXTURE_V3_PROFILE_AND_V4_DEFAULT_READBACK_VERIFIED_PUBLIC_METHOD_PENDING"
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
const queryScopeOraclePath = path.resolve(
  repo,
  "tests/fixtures/entity-list-query-scope-oracle.json"
);
const queryScopeOracle = JSON.parse(
  fs.readFileSync(queryScopeOraclePath, "utf8")
) as QueryScopeOracle;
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
  fixture: Readonly<Record<string, unknown>>,
  document: DocumentPin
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
        actualDocumentName: document.name,
        actualDocumentCreationId: document.creationId,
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

const observationBoundingBox = (
  entity: Record<string, unknown>
): Record<string, unknown> => {
  const bounds = entity["boundingBox"] as Record<string, unknown>;
  assert.equal(bounds["objectType"], "adsk::core::BoundingBox3D");
  for (const axis of ["min", "max"]) {
    const coordinates = bounds[axis];
    assert.ok(Array.isArray(coordinates));
    assert.equal(coordinates.length, 3);
    for (const coordinate of coordinates)
      assert.equal(Number.isFinite(coordinate), true);
  }
  return {
    min: bounds["min"],
    max: bounds["max"],
    units: "cm",
  };
};

const actualComponentFixture = (
  observation: OwnedFixtureObservation
): {
  readonly root: Record<string, unknown>;
  readonly components: readonly Record<string, unknown>[];
} => {
  const [root, ...children] = observation.components;
  assert.ok(root);
  return {
    root: {
      name: root["name"],
      entityToken: root["token"],
      isValid: root["isValid"],
      boundingBox: {
        ...(root["boundingBox"] as Record<string, unknown>),
      },
    },
    components: [
      { useRoot: true },
      ...children.map((component) => ({
        name: component["name"],
        entityToken: component["token"],
        isValid: component["isValid"],
        boundingBox: {
          ...(component["boundingBox"] as Record<string, unknown>),
        },
      })),
    ],
  };
};

const actualComponentContract = (
  observation: OwnedFixtureObservation
): { readonly entities: readonly Record<string, unknown>[] } => ({
  entities: observation.components.map((component, index) => ({
    ...(index === 0 ? {} : { token: component["token"] }),
    kind: "component",
    name: index === 0 ? "root" : component["name"],
    objectType: component["objectType"],
    isValid: component["isValid"],
    boundingBox: observationBoundingBox(component),
  })),
});

const auditProjectedContextConstructor = (
  code: string,
  kind: string | null,
  id: string
): void => {
  const expectsReferenceContext = kind !== "component";
  const requiresComponentLocal =
    kind !== "component" &&
    (kind === null || !["occurrence", "parameter"].includes(kind));
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "classes = [node for node in tree.body if isinstance(node, ast.ClassDef)]",
    "context = next((node for node in classes if node.name == 'CadContext'), None)",
    "if not " + (expectsReferenceContext ? "True" : "False") + ":",
    "    assert context is None, 'component profile must not emit CadContext'",
    "else:",
    "    assert context is not None, 'general profile must emit CadContext'",
    "    methods = {node.name: node for node in context.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))}",
    "    assert set(methods) == {'__init__', 'assert_identity', 'ref'}, sorted(methods)",
    "    args = [arg.arg for arg in methods['__init__'].args.posonlyargs + methods['__init__'].args.args]",
    "    assert args == ['self', 'doc', 'design', 'basic_reference_serializer'], args",
    "    assert any(isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == 'self' and node.attr == '_basic_reference_serializer' for node in ast.walk(methods['__init__']))",
    "    assert any(isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == '_basic_reference_serializer' for node in ast.walk(methods['ref']))",
    "    attrs = {node.attr for node in ast.walk(context) if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == 'self'}",
    "    assert not attrs.intersection({'basic_reference_aliases', '_profile_selections', 'component', 'occurrence'}), sorted(attrs)",
    "    assert not {'resolve', '_scope', 'record_profile_selection'}.intersection(methods), sorted(methods)",
    "assigned = set()",
    "for node in tree.body:",
    "    if isinstance(node, ast.Assign):",
    "        targets = node.targets",
    "    elif isinstance(node, ast.AnnAssign):",
    "        targets = [node.target]",
    "    else:",
    "        continue",
    "    for target in targets:",
    "        assigned.update(child.id for child in ast.walk(target) if isinstance(child, ast.Name))",
    "assert 'data' not in assigned, sorted(assigned)",
    "assert 'occurrence' not in assigned, sorted(assigned)",
    "assert ('component' in assigned) is " +
      (requiresComponentLocal ? "True" : "False") +
      ", sorted(assigned)",
    "print(json.dumps({'methods': sorted(methods) if context else [], 'constructorArgs': args if context else []}))",
  ].join("\n");
  const result = spawnSync(python, ["-I", "-S", "-c", script], {
    encoding: "utf8",
    input: code,
  });
  assert.equal(result.status, 0, `${id}: ${result.stderr}`);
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
  if (actualPinPath !== undefined || profilePinPath !== undefined) {
    assert.ok(usesActualPins, "both ROOT-owned fixture pins are required");
    assert.equal(
      path.resolve(actualPinPath!),
      path.join(
        os.homedir(),
        ".local",
        "share",
        "fusion-swarm-mcp",
        "evidence",
        "entity-description-public-qualification-20261204",
        "owned-fixture-pin-v4.json"
      )
    );
    assert.equal(
      path.resolve(profilePinPath!),
      path.join(
        os.homedir(),
        ".local",
        "share",
        "fusion-swarm-mcp",
        "evidence",
        "entity-description-public-qualification-20261204",
        "owned-fixture-pin-v3.json"
      )
    );
    assert.deepEqual(Object.keys(actualPin!).sort(), ["creationId", "name"]);
    assert.deepEqual(Object.keys(profilePin!).sort(), ["creationId", "name"]);
    assert.ok(actualPin!.name.trim());
    assert.ok(profilePin!.name.trim());
    assert.match(
      actualPin!.creationId,
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    assert.doesNotMatch(actualPin!.name, /OFFLINE-PLACEHOLDER/i);
    assert.doesNotMatch(profilePin!.name, /OFFLINE-PLACEHOLDER/i);
    assert.deepEqual(defaultVerification?.document, actualPin);
    assert.deepEqual(profileVerification?.document, profilePin);
    assert.deepEqual(defaultObservation?.document, actualPin);
    assert.deepEqual(profileObservation?.document, profilePin);
    assert.ok(defaultVerification);
    assert.ok(defaultSetupTerminal);
    assert.ok(defaultReadbackTerminal);
    assert.ok(defaultObservation);
    assert.ok(profileVerification);
    assert.ok(profileSetupTerminal);
    assert.ok(profileReadbackTerminal);
    assert.ok(profileObservation);
    assert.ok(occurrencePathReadback);
    assert.deepEqual(occurrencePathReadback.document, profilePin);
    assert.equal(
      occurrencePathReadback.owner,
      "entity-description-qualification-20261204-profiles-v3"
    );
    assert.equal(occurrencePathReadback.publicMethodQualified, false);
    assert.equal(
      defaultVerification.owner,
      "entity-list-default-families-20261204-v4"
    );
    assert.equal(
      defaultVerification.independentReadbackMatchesSetupTokens,
      true
    );
    assert.equal(defaultVerification.publicMethodQualified, false);
    assert.equal(
      defaultVerification.cleanup,
      "prepared, strict-admitted, NOT submitted; retained for entity.list qualification"
    );
    assert.match(defaultVerification.readbackReceiptSha256, /^[a-f0-9]{64}$/);
    assert.equal(
      defaultVerification.readbackReceiptSha256,
      hash(defaultReadbackTerminalSource!)
    );
    assert.deepEqual(defaultVerification.positiveRootFamilyCounts, {
      body: 1,
      sketch: 1,
      feature: 1,
      plane: 1,
      axis: 1,
      point: 1,
    });
    const defaultFamilies = {
      body: defaultObservation.body,
      sketch: defaultObservation.sketch,
      feature: defaultObservation.feature,
      plane: defaultObservation.plane,
      axis: defaultObservation.axis,
      point: defaultObservation.point,
    };
    const setupDefault = JSON.parse(
      defaultSetupTerminal.result.returnValue
    ) as {
      readonly document: DocumentPin;
      readonly owner: string;
      readonly counts: Record<string, number>;
      readonly tokens: Record<string, string>;
    };
    assert.equal(defaultSetupTerminal.state, "succeeded");
    assert.equal(defaultReadbackTerminal.state, "succeeded");
    assert.equal(
      defaultReadbackTerminal.requestId,
      defaultVerification.readbackRequestId
    );
    assert.deepEqual(setupDefault.document, actualPin);
    assert.equal(setupDefault.owner, defaultVerification.owner);
    assert.deepEqual(
      setupDefault.counts,
      defaultVerification.positiveRootFamilyCounts
    );
    assert.deepEqual(
      JSON.parse(defaultReadbackTerminal.result.returnValue),
      defaultObservation
    );
    assert.equal(defaultObservation.publicMethodQualified, false);
    for (const kind of defaultKinds) {
      const family = defaultFamilies[kind as keyof typeof defaultFamilies];
      assert.equal(family.length, 1, `${kind} readback count`);
      assert.equal(family[0]?.valid, true, `${kind} must be valid`);
      assert.equal(typeof family[0]?.name, "string", `${kind} name`);
      assert.equal(typeof family[0]?.token, "string", `${kind} token`);
      assert.equal(
        family[0]?.token,
        setupDefault.tokens[kind],
        `${kind} setup/readback identity`
      );
    }
    assert.deepEqual(
      profileVerification.expectedOwnedFixtureStateMatchesIndependentSDKReadback,
      true
    );
    assert.equal(profileVerification.publicMethodQualification, false);
    assert.equal(profileVerification.cleanup, "prepared, not dispatched");
    assert.equal(profileSetupTerminal.state, "succeeded");
    assert.equal(profileReadbackTerminal.state, "succeeded");
    assert.equal(profileSetupTerminal.id, profileVerification.setupJob);
    assert.equal(profileReadbackTerminal.id, profileVerification.readbackJob);
    assert.equal(
      hash(profileSetupTerminalSource!),
      profileVerification.setupTerminalSha256
    );
    assert.equal(
      hash(profileReadbackTerminalSource!),
      profileVerification.readbackTerminalSha256
    );
    assert.deepEqual(
      JSON.parse(profileSetupTerminal.result.returnValue).document,
      profilePin
    );
    assert.deepEqual(
      JSON.parse(profileReadbackTerminal.result.returnValue),
      profileObservation
    );
    assert.equal(profileObservation.saved, false);
    assert.equal(profileObservation.components.length, 2);
    assert.equal(profileObservation.parameters.length, 2);
    for (const component of profileObservation.components) {
      assert.equal(component["objectType"], "adsk::fusion::Component");
      assert.equal(component["isValid"], true);
      assert.ok(component["name"]);
      assert.ok(component["token"]);
      observationBoundingBox(component);
    }
    const occurrence = profileObservation.occurrence;
    assert.equal(occurrence["objectType"], "adsk::fusion::Occurrence");
    assert.equal(occurrence["isValid"], true);
    assert.equal(occurrence["isVisible"], true);
    assert.equal(
      occurrence["componentToken"],
      profileObservation.components[1]?.["token"]
    );
    observationBoundingBox(occurrence);
    const transform = occurrence["transform"];
    assert.ok(Array.isArray(transform));
    assert.equal(transform.length, 16);
    assert.equal(
      transform.some(
        (value, index) =>
          value !== [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1][index]
      ),
      true
    );
    const numericParameter = profileObservation.parameters.find(
      (parameter) => (parameter["unit"] as string).toLowerCase() !== "text"
    );
    const textParameter = profileObservation.parameters.find(
      (parameter) => (parameter["unit"] as string).toLowerCase() === "text"
    );
    assert.ok(numericParameter);
    assert.ok(textParameter);
    assert.equal(numericParameter["objectType"], "adsk::fusion::UserParameter");
    assert.equal(numericParameter["isValid"], true);
    assert.equal(typeof numericParameter["value"], "number");
    assert.equal(typeof numericParameter["expression"], "string");
    assert.equal(typeof numericParameter["comment"], "string");
    assert.ok(
      numericParameter["metadataRaw"] &&
        typeof JSON.parse(numericParameter["metadataRaw"] as string) ===
          "object"
    );
    assert.equal(textParameter["objectType"], "adsk::fusion::UserParameter");
    assert.equal(textParameter["isValid"], true);
    assert.equal(typeof textParameter["value"], "string");
    assert.equal(typeof textParameter["expression"], "string");
    assert.equal(typeof textParameter["comment"], "string");
    assert.equal(textParameter["metadataRaw"], null);
    assert.equal(
      qualificationPinStatus,
      "FIXTURE_V3_PROFILE_AND_V4_DEFAULT_READBACK_VERIFIED_PUBLIC_METHOD_PENDING"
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
    [
      "readonly-kind-component-root",
      "readonly-default-root-enumeration",
      "readonly-kind-occurrence-root",
      "readonly-kind-parameter-root",
      "readonly-body-in-component-query-scope",
    ]
  );
  assert.deepEqual(
    manifest.templates.map(({ request }) => {
      const requestRecord = request as Record<string, unknown>;
      return requestRecord["data"];
    }),
    [
      { kind: "component" },
      {},
      { kind: "occurrence" },
      { kind: "parameter" },
      queryScopeOracle.input,
    ]
  );
  assert.deepEqual(
    manifest.templates.map(({ request }) => {
      const requestRecord = request as Record<string, unknown>;
      return Object.keys(requestRecord).sort();
    }),
    [
      ["data", "document", "operation", "requestId"],
      ["data", "document", "operation", "requestId"],
      ["data", "document", "operation", "requestId"],
      ["data", "document", "operation", "requestId"],
      ["data", "document", "operation", "requestId"],
    ]
  );
  assert.deepEqual(
    manifest.templates.map(({ pin }) => pin),
    ["profiles-v3", "default-v4", "profiles-v3", "profiles-v3", "profiles-v3"]
  );
  assert.equal(manifest.qualificationRules.length, 7);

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
    usesActualPin
      ? "operation-requests-profiles-v3-default-v4.json"
      : "operation-requests.json"
  );
  const payloadHomeDirectory = path.join(destination, "prepared-payloads");
  const readbackHomePath = usesActualPin
    ? actualObservationPath!
    : path.join(destination, "independent-readback.py");
  const outputManifest: TemplateManifest = {
    ...manifest,
    pinStatus: qualificationPinStatus,
    document: qualificationPin,
    templates: manifest.templates.map((template) => ({
      ...template,
      request: {
        ...(template.request as Record<string, unknown>),
        document:
          template.pin === "default-v4"
            ? (actualPin ?? syntheticPin)
            : (profilePin ?? syntheticPin),
      },
    })),
    qualificationRules: usesActualPin
      ? [
          "Component, occurrence, and parameter DTOs use the ROOT-owned v3 fixture pin; default enumeration uses the ROOT-owned v4 fixture pin.",
          "The independent readback qualifies the fixture only; public entity.list execution and qualification remain pending.",
          "Each input is compared only against fields actually captured by its independent fixture readback.",
          "The v4 default readback contains one valid root body, sketch, feature, plane, axis, and point; this does not establish public method behavior.",
          "The component-query scope is exercised only against the synthetic offline oracle; the pinned readback confirms the selected component name exists.",
          "The evidence records Caller and Native payloads plus an execute_cad JSON-RPC plan that is not dispatched.",
          "No fixture setup, readback, cleanup, host, queue, RPC, or SDK operation is performed by this offline run.",
          "Cleanup remains owned by ROOT and is prepared but not dispatched.",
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
      readonly fixtureReadbackVerified: boolean;
      readonly publicMethodReadbackRequired: true;
      readonly v2ObservationUsed: false;
      readonly defaultV4: {
        readonly sourcePath: string | null;
        readonly sourceSha256: string | null;
        readonly name: string;
        readonly creationId: string;
        readonly fixtureReadbackVerified: boolean;
      };
    };
    readonly templates: {
      readonly artifactPath: string;
      readonly sha256: string;
    };
    readonly readback: {
      readonly fixtureEvidence: {
        readonly verificationPath: string | null;
        readonly verificationSha256: string | null;
        readonly setupTerminalPath: string | null;
        readonly setupTerminalSha256: string | null;
        readonly readbackTerminalPath: string | null;
        readonly readbackTerminalSha256: string | null;
        readonly observationPath: string | null;
        readonly observationSha256: string | null;
        readonly fixtureMatchesIndependentReadback: boolean;
        readonly publicMethodQualification: false;
        readonly cleanup: string | null;
      };
      readonly defaultFixtureEvidence: {
        readonly verificationPath: string | null;
        readonly verificationSha256: string | null;
        readonly setupTerminalPath: string | null;
        readonly setupTerminalSha256: string | null;
        readonly readbackTerminalPath: string | null;
        readonly readbackTerminalSha256: string | null;
        readonly observationPath: string | null;
        readonly observationSha256: string | null;
        readonly fixtureMatchesIndependentReadback: boolean;
        readonly publicMethodQualification: false;
        readonly cleanup: string | null;
      };
      readonly inputComparisons: Array<Record<string, unknown>>;
      readonly publicMethodReadbackExecuted: false;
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
    readonly calibration: {
      readonly componentProfile: {
        readonly result: "PASS";
        readonly oraclePath: string;
        readonly oracleSha256: string;
      };
      readonly queryScope: {
        readonly result: "PASS";
        readonly oraclePath: string;
        readonly oracleSha256: string;
        readonly candidateNames: readonly string[];
        readonly matches: readonly string[];
        readonly pinnedFixtureNameMatched: boolean | null;
        readonly publicMethodReadbackExecuted: false;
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
      sourcePath: profilePinPath ? path.resolve(profilePinPath) : null,
      sourceSha256: profilePinSource ? hash(profilePinSource) : null,
      name: qualificationPin.name,
      creationId: qualificationPin.creationId,
      fixtureReadbackVerified: usesActualPin,
      publicMethodReadbackRequired: true,
      v2ObservationUsed: false,
      defaultV4: {
        sourcePath: actualPinPath ? path.resolve(actualPinPath) : null,
        sourceSha256: actualPinSource ? hash(actualPinSource) : null,
        name: (actualPin ?? syntheticPin).name,
        creationId: (actualPin ?? syntheticPin).creationId,
        fixtureReadbackVerified: usesActualPin,
      },
    },
    templates: {
      artifactPath: templateHomePath,
      sha256: hash(outputManifestText),
    },
    readback: {
      fixtureEvidence: {
        verificationPath: actualVerificationPath,
        verificationSha256: actualVerificationSource
          ? hash(actualVerificationSource)
          : null,
        setupTerminalPath: actualSetupTerminalPath,
        setupTerminalSha256: actualSetupTerminalSource
          ? hash(actualSetupTerminalSource)
          : null,
        readbackTerminalPath: actualReadbackTerminalPath,
        readbackTerminalSha256: actualReadbackTerminalSource
          ? hash(actualReadbackTerminalSource)
          : null,
        observationPath: actualObservationPath,
        observationSha256: actualObservationSource
          ? hash(actualObservationSource)
          : null,
        fixtureMatchesIndependentReadback:
          actualVerification?.expectedOwnedFixtureStateMatchesIndependentSDKReadback ??
          false,
        publicMethodQualification: false,
        cleanup: actualVerification?.cleanup ?? null,
      },
      defaultFixtureEvidence: {
        verificationPath: defaultVerificationPath,
        verificationSha256: defaultVerificationSource
          ? hash(defaultVerificationSource)
          : null,
        setupTerminalPath: defaultSetupTerminalPath,
        setupTerminalSha256: defaultSetupTerminalSource
          ? hash(defaultSetupTerminalSource)
          : null,
        readbackTerminalPath: defaultReadbackTerminalPath,
        readbackTerminalSha256: defaultReadbackTerminalSource
          ? hash(defaultReadbackTerminalSource)
          : null,
        observationPath: defaultObservationPath,
        observationSha256: defaultObservationSource
          ? hash(defaultObservationSource)
          : null,
        fixtureMatchesIndependentReadback:
          defaultVerification?.independentReadbackMatchesSetupTokens ?? false,
        publicMethodQualification: false,
        cleanup: defaultVerification?.cleanup ?? null,
      },
      inputComparisons: [],
      publicMethodReadbackExecuted: false,
    },
    preparedPayloads: [],
    requests: [],
    calibration: {
      componentProfile: {
        result: "PASS",
        oraclePath: path.relative(repo, componentOraclePath),
        oracleSha256: hash(fs.readFileSync(componentOraclePath, "utf8")),
      },
      queryScope: {
        result: "PASS",
        oraclePath: path.relative(repo, queryScopeOraclePath),
        oracleSha256: hash(fs.readFileSync(queryScopeOraclePath, "utf8")),
        candidateNames: queryScopeOracle.candidateNames,
        matches: queryScopeOracle.matches,
        pinnedFixtureNameMatched: usesActualPin
          ? actualObservation!.components.some(
              (component) => component["name"] === queryScopeOracle.matches[0]
            )
          : null,
        publicMethodReadbackExecuted: false,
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
    const requestPin =
      template.pin === "default-v4"
        ? (actualPin ?? syntheticPin)
        : (profilePin ?? syntheticPin);
    const request = decodeOperationRequest({
      ...(template.request as Record<string, unknown>),
      document: requestPin,
    });
    assert.equal(request.operation, "entity.list");
    assert.deepEqual(request.document, requestPin);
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
    assert.deepEqual(prepared.request.document, requestPin);
    const callerHash = hash(prepared.request.code);
    assert.equal(prepared.sourceHash, callerHash);

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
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
    if (template.id !== "readonly-body-in-component-query-scope")
      auditProjectedContextConstructor(
        prepared.request.code,
        typeof data["kind"] === "string" ? data["kind"] : null,
        template.id
      );
    let fixtureReadbackStatus: string | null = null;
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
      if (usesActualPin) {
        const observation = actualObservation!;
        const result = runComponentOracle(
          prepared.request.code,
          actualComponentFixture(observation),
          requestPin
        );
        assert.equal(result.error, undefined, template.id);
        assert.deepEqual(
          JSON.parse(result.stdout ?? "null"),
          actualComponentContract(observation),
          template.id
        );
        fixtureReadbackStatus =
          "FIXTURE_FIELDS_MATCHED_BY_OFFLINE_CALLER_EXECUTION";
        evidence.readback.inputComparisons.push({
          templateId: template.id,
          status: fixtureReadbackStatus,
          observedComponentCount: observation.components.length,
          comparedFields: [
            "collection order",
            "root/native child reference",
            "objectType",
            "isValid",
            "boundingBox.min/max",
            "boundingBox units",
          ],
        });
      } else {
        for (const oracleCase of componentOracle.cases) {
          const result = runComponentOracle(
            prepared.request.code,
            oracleCase.fixture,
            requestPin
          );
          assert.equal(result.error, undefined, oracleCase.name);
          assert.deepEqual(
            JSON.parse(result.stdout ?? "null"),
            oracleCase.result,
            oracleCase.name
          );
        }
      }
    } else if (data["kind"] === "occurrence") {
      const selectedHelpers = [
        "_cad_entities_occurrence",
        "_cad_entity_native_occurrence_snapshot",
      ];
      for (const symbol of selectedHelpers)
        assert.match(
          prepared.request.code,
          new RegExp(`def ${symbol}\\(`),
          `${template.id} must select ${symbol}`
        );
      for (const payload of [prepared.request.code, native.code]) {
        assert.doesNotMatch(payload, /_cad_occurrence_value_is_none/);
        assert.doesNotMatch(
          payload,
          /class _CadOccurrenceDescriptionInput|from typing import Protocol/
        );
      }
      assert.match(
        prepared.typeCheckPrelude ?? "",
        /class _CadOccurrenceDescriptionInput/
      );
      assert.match(
        prepared.typeCheckPrelude ?? "",
        /from typing import Protocol/
      );
      assert.doesNotMatch(
        prepared.request.code,
        /def _cad_(?:entities_(?:component|parameter|sketch|feature|face|edge|vertex|profile|plane|axis|point)|entity_parameter_description|parameter_snapshot)\(/
      );
      assert.match(
        prepared.request.code,
        /_cad_entity_native_occurrence_snapshot\(entity, ctx\.ref\(entity\)\)/
      );
      assert.match(
        prepared.request.code,
        /result\['path'\].*fullPathName|result\["path"\].*fullPathName/
      );
      if (usesActualPin) {
        const observation = actualObservation!;
        const occurrence = observation.occurrence;
        const child = observation.components[1];
        assert.ok(child);
        assert.ok(typeof occurrence["token"] === "string");
        assert.ok(typeof occurrence["name"] === "string");
        assert.deepEqual(
          {
            token: occurrence["componentToken"],
            kind: "component",
            name: child["name"],
          },
          {
            token: child["token"],
            kind: "component",
            name: child["name"],
          }
        );
        const transform = occurrence["transform"] as readonly number[];
        const occurrenceContract = {
          reference: {
            token: occurrence["token"],
            kind: "occurrence",
            name: occurrence["name"],
            component: {
              token: child["token"],
              kind: "component",
              name: child["name"],
            },
          },
          description: {
            objectType: occurrence["objectType"],
            isValid: occurrence["isValid"],
            isVisible: occurrence["isVisible"],
            boundingBox: observationBoundingBox(occurrence),
            transform: { type: "Matrix3D", matrix: transform },
          },
        };
        assert.ok(occurrencePathReadback);
        assert.deepEqual(occurrencePathReadback.document, requestPin);
        assert.equal(occurrencePathReadback.publicMethodQualified, false);
        assert.equal(
          occurrencePathReadback.occurrence.token,
          occurrence["token"]
        );
        assert.equal(
          occurrencePathReadback.occurrence.name,
          occurrence["name"]
        );
        assert.equal(
          occurrencePathReadback.occurrence.componentToken,
          child["token"]
        );
        assert.equal(occurrencePathReadback.occurrence.isValid, true);
        assert.equal(
          typeof occurrencePathReadback.occurrence.fullPathName,
          "string"
        );
        assert.equal(
          occurrencePathReadback.occurrence.fullPathName,
          occurrencePathReadback.occurrence.name
        );
        fixtureReadbackStatus = "FIXTURE_FIELDS_AND_FULL_PATH_READBACK_MATCHED";
        evidence.readback.inputComparisons.push({
          templateId: template.id,
          status: fixtureReadbackStatus,
          observedContractFields: occurrenceContract,
          occurrenceFullPathReadback: {
            sourcePath: occurrencePathReadbackPath,
            name: occurrencePathReadback.occurrence.name,
            fullPathName: occurrencePathReadback.occurrence.fullPathName,
          },
        });
      }
    } else if (data["kind"] === "parameter") {
      const selectedHelpers = [
        "_cad_entities_parameter",
        "_cad_entity_parameter_description",
        "_cad_parameter_snapshot",
        "_cad_parameter_snapshot_record",
      ];
      for (const symbol of selectedHelpers)
        assert.match(
          prepared.request.code,
          new RegExp(`def ${symbol}\\(`),
          `${template.id} must select ${symbol}`
        );
      for (const payload of [prepared.request.code, native.code]) {
        assert.doesNotMatch(
          payload,
          /\bmetadata\s*=\s*snapshot\[['"]metadata['"]\]/
        );
      }
      assert.doesNotMatch(
        prepared.request.code,
        /def _cad_(?:entities_(?:component|occurrence|sketch|feature|face|edge|vertex|profile|plane|axis|point)|entity_native_occurrence_snapshot|parameter_numeric_snapshot|parameter_info)\(/
      );
      assert.match(
        prepared.request.code,
        /_cad_entity_parameter_description\(entity, ctx\.ref\(entity\)\)/
      );
      if (usesActualPin) {
        const observation = actualObservation!;
        const parameterContract = observation.parameters.map((parameter) => {
          const unit = parameter["unit"] as string;
          const isText = unit.toLowerCase() === "text";
          const metadataRaw = parameter["metadataRaw"];
          return {
            reference: {
              token: parameter["token"],
              kind: "parameter",
              name: parameter["name"],
            },
            description: {
              objectType: parameter["objectType"],
              isValid: parameter["isValid"],
              name: parameter["name"],
              expression: parameter["expression"],
              unit,
              value: parameter["value"],
              valueType: isText ? "text" : "numeric",
              valueUnits: isText
                ? null
                : "Fusion internal units (cm, rad, kg, s)",
              comment: parameter["comment"],
              metadata:
                metadataRaw === null ? {} : JSON.parse(metadataRaw as string),
            },
          };
        });
        fixtureReadbackStatus =
          "FIXTURE_NUMERIC_TEXT_AND_METADATA_FIELDS_MAPPED";
        evidence.readback.inputComparisons.push({
          templateId: template.id,
          status: fixtureReadbackStatus,
          observedContractFields: parameterContract,
        });
      }
    } else if (template.id === "readonly-body-in-component-query-scope") {
      assert.equal(
        queryScopeOracle.format,
        "fusion-swarm.entity-list.query-scope-oracle.v1"
      );
      assert.equal(queryScopeOracle.operation, request.operation);
      assert.deepEqual(data, queryScopeOracle.input);
      for (const fragment of [
        "def _reference_query_query_for_plan_0(",
        "def _cad_entity_list_query_for_scope(",
        "def _cad_entity_list_scope(",
        "def _cad_entity_candidate_bodies(",
        "def _cad_entity_list_root_body_description(",
        "ctx.assert_identity()",
      ]) {
        assert.ok(prepared.request.code.includes(fragment), fragment);
        assert.ok(native.code.includes(fragment), `Native: ${fragment}`);
      }
      for (const fragment of [
        "def _reference_query_resolve_for_plan",
        "def _reference_query_filter_adjacency_for_plan",
        "def _reference_query_candidates_occurrence_scoped",
        "def _entity_query(",
        "def _entity_filters(",
        "def _entity_reasons(",
      ]) {
        assert.equal(prepared.request.code.includes(fragment), false, fragment);
        assert.equal(
          native.code.includes(fragment),
          false,
          `Native: ${fragment}`
        );
      }
      const result = runComponentOracle(
        prepared.request.code,
        queryScopeOracle.fixture,
        prepared.request.document
      );
      assert.equal(result.error, undefined, template.id);
      assert.deepEqual(
        JSON.parse(result.stdout ?? "null"),
        queryScopeOracle.result,
        template.id
      );
      if (usesActualPin) {
        assert.equal(
          actualObservation!.components.some(
            (component) => component["name"] === queryScopeOracle.matches[0]
          ),
          true,
          "the oracle's selected component name must exist in the exact pinned fixture readback"
        );
        fixtureReadbackStatus =
          "PINNED_COMPONENT_NAME_MATCHED; QUERY_RESULT_VERIFIED_ONLY_BY_SYNTHETIC_OFFLINE_ORACLE";
      } else {
        fixtureReadbackStatus =
          "SYNTHETIC_OFFLINE_QUERY_ORACLE_PASS; NO_PINNED_READBACK";
      }
    } else if (Object.keys(data).length === 0) {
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
      if (usesActualPin) {
        fixtureReadbackStatus =
          "DEFAULT_FIXTURE_READBACK_MATCHED_ALL_SIX_FAMILIES";
        evidence.readback.inputComparisons.push({
          templateId: template.id,
          status: fixtureReadbackStatus,
          observedFamilies: defaultKinds.map((kind) => ({
            kind,
            ...(defaultObservation?.[
              kind as keyof Omit<
                DefaultFixtureObservation,
                "document" | "owner" | "publicMethodQualified"
              >
            ][0] ?? {}),
          })),
          independentReadbackPath: defaultObservationPath,
        });
      }
    } else {
      assert.fail(`${template.id} has no offline profile audit`);
    }

    const rpcArguments = {
      requestId: request.requestId,
      operation: request.operation,
      data: request.data,
      document: request.document,
      ...(request.timeoutMs === undefined
        ? {}
        : { timeoutMs: request.timeoutMs }),
    };
    const rpcPlanId = `OFFLINE-NOT-DISPATCHED-${template.id}`;
    const rpcEnvelope = {
      jsonrpc: "2.0",
      id: rpcPlanId,
      method: "tools/call",
      params: { name: "execute_cad", arguments: rpcArguments },
    };
    evidence.requests.push({
      templateId: template.id,
      requestId: request.requestId,
      operation: request.operation,
      data: request.data,
      pin: request.document,
      callerSourceSha256: prepared.sourceHash,
      callerPayloadSha256: callerHash,
      nativePayloadSha256: native.wireHash,
      rpcPlan: {
        status: "NOT_DISPATCHED",
        method: rpcEnvelope.method,
        tool: rpcEnvelope.params.name,
        jsonRpcId: rpcPlanId,
        argumentsSha256: hash(JSON.stringify(rpcArguments)),
        envelopeSha256: hash(JSON.stringify(rpcEnvelope)),
        nativePayloadSha256: native.wireHash,
      },
      sourceAdmission: "PASS",
      rpc: "PENDING",
      qualificationStatus: "NOT_QUALIFIED",
      fixtureReadbackStatus: fixtureReadbackStatus ?? "NOT_AVAILABLE",
      publicMethodExecution: "NOT_RUN",
    });
  }

  const readbackSource = fs.readFileSync(readbackPath, "utf8");
  assert.equal(evidence.requests.length, manifest.templates.length);
  for (const request of evidence.requests) {
    const rpcPlan = request["rpcPlan"] as Record<string, unknown> | undefined;
    assert.ok(rpcPlan);
    assert.equal(rpcPlan["status"], "NOT_DISPATCHED");
    assert.equal(rpcPlan["method"], "tools/call");
    assert.equal(rpcPlan["tool"], "execute_cad");
    assert.equal(
      rpcPlan["jsonRpcId"],
      `OFFLINE-NOT-DISPATCHED-${request["templateId"]}`
    );
    assert.equal(
      rpcPlan["nativePayloadSha256"],
      request["nativePayloadSha256"]
    );
  }
  assert.equal(
    evidence.calibration.queryScope.publicMethodReadbackExecuted,
    false
  );
  if (usesActualPin)
    assert.equal(
      evidence.calibration.queryScope.pinnedFixtureNameMatched,
      true
    );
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
      assert.equal(evidence.readback.inputComparisons.length, 4);
      assert.equal(evidence.preparedPayloads.length, 5);
      assert.equal(
        evidence.readback.inputComparisons.find(
          (input) => input["templateId"] === "readonly-default-root-enumeration"
        )?.["status"],
        "DEFAULT_FIXTURE_READBACK_MATCHED_ALL_SIX_FAMILIES"
      );
      assert.match(
        evidence.readback.inputComparisons.find(
          (input) => input["templateId"] === "readonly-kind-occurrence-root"
        )?.["status"] as string,
        /FIELDS_AND_FULL_PATH_READBACK_MATCHED/
      );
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
