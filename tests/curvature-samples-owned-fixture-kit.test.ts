import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import fs from "node:fs";
import path, { resolve } from "node:path";
import test from "node:test";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import type { DocumentPin, JobView, JsonValue } from "../src/contracts";

const sourceRoot = resolve(__dirname, "../..");
const fixtureRoot = resolve(sourceRoot, "tests/fixtures/cad-methods");
const fixtureKit = createRequire(__filename)(
  resolve(
    sourceRoot,
    "scripts/qualification/measure-curvature-samples-owned-fixture-kit.mjs"
  )
) as typeof import("../scripts/qualification/measure-curvature-samples-owned-fixture-kit.mjs");
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});
const hash = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const isRecord = (value: unknown): value is Record<string, JsonValue> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const fakeSourcePin = () => ({
  schema: "fusion-swarm.measure-curvature-samples-source-pin.v1",
  state: "FROZEN_ACTIVE_CANDIDATE",
  approved: true,
  root: "/opt/fusion-swarm-host",
  commit: fixtureKit.FUTURE_HOST_COMMIT,
  runtimeSourceBuildId: "a".repeat(64),
  methodTsSha256:
    "d1b2307fb8f61d34bf9ad0173bd136eaee7647a38c50fe20031f015f9ee65b34",
  methodPythonSha256:
    "b49514d66397dadfb5f283da7122af33190f47abf58c3edaccbfe2862f5a88ca",
  queue: {
    directory: "/var/tmp/fusion-queue",
    wireCaptureDirectory: "/var/tmp/fusion-wire",
    instanceId: "broker-instance",
    generationFloor: 7,
  },
  protectedAnchor: {
    name: fixtureKit.PROTECTED_ANCHOR.name,
    creationId: fixtureKit.PROTECTED_ANCHOR.creationId,
  },
});

const sourceScope = [
  "owned-design.create-curvature-fixture",
  "measure.curvature-samples",
  "owned-fixture.exact-target-readback",
  "owned-design.guarded-close-unsaved",
  "public-document-discovery",
  "broker.status",
];

test("decodes the real public SDK result.returnValue envelope, not stdout", () => {
  const setupJob = JSON.parse(
    fs.readFileSync(
      path.join(fixtureRoot, "fastener-setup-result-return-value.jobview.json"),
      "utf8"
    )
  ) as JobView;
  const receipt = fixtureKit.decodeSdkReturnValue(
    setupJob,
    "owned-design-setup"
  );
  assert.ok(isRecord(receipt["fixture"]));
  assert.equal(receipt["fixture"]["creationId"], "fixture-created-document");
  const setupResult = setupJob.result;
  assert.ok(isRecord(setupResult));
  assert.equal(setupResult["stdout"], "");
  const actualReturnValue = setupResult["returnValue"];
  if (typeof actualReturnValue !== "string")
    throw new TypeError("sanitized setup receipt fixture is malformed");
  assert.throws(
    () =>
      fixtureKit.decodeSdkReturnValue(
        {
          ...setupJob,
          result: {
            stdout: actualReturnValue,
            stderr: "",
            returnValue: null,
          },
        },
        "owned-design-setup"
      ),
    /result\.returnValue/
  );
});

test("a failed fixture-pinned close receipt cannot be mistaken for cleanup success", () => {
  const failedClose = JSON.parse(
    fs.readFileSync(
      path.join(fixtureRoot, "fastener-post-close-guard-failure.jobview.json"),
      "utf8"
    )
  ) as JobView;
  assert.throws(
    () =>
      fixtureKit.decodeSdkReturnValue(
        failedClose,
        "guarded-owned-design-close"
      ),
    /result\.returnValue/
  );

  const protectedAnchor: DocumentPin = {
    name: fixtureKit.PROTECTED_ANCHOR.name,
    creationId: fixtureKit.PROTECTED_ANCHOR.creationId,
  };
  const fixture: DocumentPin = {
    name: "Owned fixture",
    creationId: "owned-fixture-id",
  };
  const closeRequest = fixtureKit.makeGuardedCloseRequest(
    "close-request",
    "document.close(False)",
    fixture,
    protectedAnchor
  );
  assert.deepEqual(closeRequest.document, protectedAnchor);
  assert.notDeepEqual(closeRequest.document, fixture);
  assert.throws(
    () =>
      fixtureKit.makeGuardedCloseRequest(
        "anchor-close-request",
        "document.close(False)",
        protectedAnchor,
        protectedAnchor
      ),
    /protected anchor/
  );
  assert.equal(closeRequest.activateDocument, false);
  assert.equal(closeRequest.documentBinding, "__swarm_document__");
});

test("root grant binding is exact to the b5b8119 host, session, source pin, scope, and output", () => {
  const sourcePin = fakeSourcePin();
  const sourcePinSha256 = hash(JSON.stringify(sourcePin));
  const rootGrant = {
    schema: "fusion-swarm.measure-curvature-samples-root-grant.v1",
    approved: true,
    state: "GRANTED",
    grantId: "curvature-grant",
    assignee: "luna-new-curvature-samples",
    sessionID: "ses-curvature",
    sourcePinSha256,
    sourceCommit: sourcePin.commit,
    sourceRoot: sourcePin.root,
    runtimeSourceBuildId: sourcePin.runtimeSourceBuildId,
    queueDirectory: sourcePin.queue.directory,
    wireCaptureDirectory: sourcePin.queue.wireCaptureDirectory,
    instanceId: sourcePin.queue.instanceId,
    generationFloor: sourcePin.queue.generationFloor,
    protectedAnchor: sourcePin.protectedAnchor,
    outputDirectory: "/var/tmp/curvature-owned-run",
    expiresAt: "2099-12-31T23:59:59.000Z",
    scope: sourceScope,
  };
  const options = {
    sourcePinSha256,
    sessionID: "ses-curvature",
    confirmedGrantId: "curvature-grant",
  };

  assert.deepEqual(
    fixtureKit.validateRootGrantBinding(sourcePin, rootGrant, options),
    { sourcePin, rootGrant }
  );
  assert.throws(
    () =>
      fixtureKit.validateRootGrantBinding(sourcePin, rootGrant, {
        ...options,
        sessionID: "another-session",
      }),
    /Root grant/
  );
  assert.throws(
    () =>
      fixtureKit.validateRootGrantBinding(sourcePin, rootGrant, {
        ...options,
        sourcePinSha256: "f".repeat(64),
      }),
    /Root grant/
  );
  assert.throws(
    () =>
      fixtureKit.validateRootGrantBinding(
        { ...sourcePin, commit: "wrong-host" },
        rootGrant,
        options
      ),
    /Source pin/
  );
  assert.throws(
    () =>
      fixtureKit.validateRootGrantBinding(
        sourcePin,
        { ...rootGrant, scope: [...sourceScope.slice(1), sourceScope[1]] },
        options
      ),
    /Root grant/
  );
  assert.throws(
    () =>
      fixtureKit.validateRootGrantBinding(
        {
          ...sourcePin,
          protectedAnchor: { name: "Different doc", creationId: "other-id" },
        },
        rootGrant,
        options
      ),
    /Source pin/
  );
});

test("all four owned-fixture SDK templates pass strict offline Python admission", async () => {
  const common = {
    __FIXTURE_NAME__: "FMCAD-CURVATURE-SAMPLES-OWNED-OFFLINE",
    __FIXTURE_CREATION_ID__: "offline-fixture-id",
    __OWNER_VALUE__: "offline-grant:offline-owner",
    __ROOT_TOKEN__: "offline-root-token",
    __ANCHOR_NAME__: "Protected anchor",
    __ANCHOR_CREATION_ID__: "offline-anchor-id",
    __EXPECTED_INVENTORY_JSON__: JSON.stringify([
      { name: "Protected anchor", creationId: "offline-anchor-id" },
    ]),
    __EXPECTED_BASELINE_JSON__: JSON.stringify([
      {
        name: "Protected anchor",
        creationId: "offline-anchor-id",
        isValid: true,
        isSaved: false,
        isModified: false,
      },
    ]),
    __LINE_TOKEN__: "offline-line-token",
    __CIRCLE_TOKEN__: "offline-circle-token",
    __SPLINE_TOKEN__: "offline-spline-token",
    __CIRCLE_FRACTIONS_JSON__: JSON.stringify([0, 0.25, 0.5, 0.5, 1]),
    __LINE_FRACTIONS_JSON__: JSON.stringify([0, 0.5, 1]),
    __SPLINE_FRACTIONS_JSON__: JSON.stringify([0, 0.2, 0.5, 0.8, 1]),
    __DESCRIPTOR_FRACTIONS_JSON__: JSON.stringify([0, 0.25, 0.5, 0.75, 1]),
  };
  const templates = [
    [
      "setup-owned-design.py.template",
      {
        __EXPECTED_INVENTORY_JSON__: JSON.stringify([
          { name: "Protected anchor", creationId: "offline-anchor-id" },
        ]),
        __ANCHOR_NAME__: "Protected anchor",
        __ANCHOR_CREATION_ID__: "offline-anchor-id",
        __FIXTURE_NAME__: common.__FIXTURE_NAME__,
        __OWNER_VALUE__: common.__OWNER_VALUE__,
      },
    ],
    [
      "exact-target-readback.py.template",
      {
        ...common,
        __READBACK_PHASE__: "preflight",
      },
    ],
    [
      "guarded-close-owned-design.py.template",
      {
        ...common,
        __EXPECTED_TARGET_STATE_JSON__: JSON.stringify({}),
      },
    ],
    [
      "protected-anchor-readback.py.template",
      {
        ...common,
      },
    ],
  ] as const;
  const document: DocumentPin = {
    name: "offline fixture",
    creationId: "offline-fixture-id",
  };
  for (const [name, bindings] of templates) {
    const code = fixtureKit.renderFixtureTemplate(name, bindings);
    if (name === "setup-owned-design.py.template") {
      assert.match(
        code,
        /REFUSING_TO_ROLL_BACK_PROTECTED_OR_UNPINNED_DOCUMENT/
      );
      assert.doesNotMatch(code, /_anchor\.(?:close|save)\s*\(/);
    }
    if (name === "guarded-close-owned-design.py.template") {
      assert.match(code, /REFUSING_TO_CLOSE_PROTECTED_ANCHOR/);
      assert.doesNotMatch(code, /_anchor\.(?:close|save)\s*\(/);
    }
    const native = preparePinnedPython(
      code,
      document,
      "capture",
      false,
      "__swarm_document__"
    );
    const certificate = await admission.check(
      admission.prepare(native.admissionCode)
    );
    certificate.fence(native.admissionCode);
  }
});

test("fixture cases have independent analytic circle and straight-line expectations", () => {
  const circle = fixtureKit.CASES.find((item) => item.id === "circle");
  const line = fixtureKit.CASES.find((item) => item.id === "line");
  const spline = fixtureKit.CASES.find((item) => item.id === "spline");
  const descriptor = fixtureKit.CASES.find((item) => item.id === "descriptor");
  assert.deepEqual(circle?.data["samples"], {
    fractions: [0, 0.25, 0.5, 0.5, 1],
  });
  assert.deepEqual(line?.data["samples"], { fractions: [0, 0.5, 1] });
  assert.deepEqual(spline?.data["samples"], {
    fractions: [0, 0.2, 0.5, 0.8, 1],
  });
  assert.deepEqual(descriptor?.data["samples"], {
    fractions: [0, 0.25, 0.5, 0.75, 1],
  });
  assert.deepEqual(descriptor?.data["source"], {
    nurbs: {
      degree: 2,
      controlPoints: [
        ["0 mm", "0 mm", "0 mm"],
        ["10 mm", "10 mm", "0 mm"],
        ["20 mm", "-10 mm", "0 mm"],
      ],
      knots: [0, 0, 0, 1, 1, 1],
      periodic: false,
    },
  });
  assert.equal(
    fixtureKit.FUTURE_HOST_COMMIT,
    "b5b8119bef91b456870a006c1285a0825be1e70b"
  );
});

test("exact-target evaluator fractions stay bound to the operation cases", () => {
  const fractions = (id: string) => {
    const item = fixtureKit.CASES.find((candidate) => candidate.id === id);
    const samples = item?.data["samples"];
    if (!isRecord(samples) || !Array.isArray(samples["fractions"]))
      throw new TypeError(`Fixture case ${id} has no sample fractions`);
    const values = samples["fractions"];
    if (values.some((value) => typeof value !== "number"))
      throw new TypeError(`Fixture case ${id} has invalid sample fractions`);
    return values;
  };
  const bindings = {
    __FIXTURE_NAME__: "FMCAD-CURVATURE-SAMPLES-OWNED-OFFLINE",
    __FIXTURE_CREATION_ID__: "offline-fixture-id",
    __OWNER_VALUE__: "offline-grant:offline-owner",
    __ROOT_TOKEN__: "offline-root-token",
    __ANCHOR_NAME__: "Protected anchor",
    __ANCHOR_CREATION_ID__: "offline-anchor-id",
    __EXPECTED_INVENTORY_JSON__: JSON.stringify([
      { name: "Protected anchor", creationId: "offline-anchor-id" },
    ]),
    __EXPECTED_BASELINE_JSON__: JSON.stringify([]),
    __READBACK_PHASE__: "preflight",
    __LINE_TOKEN__: "offline-line-token",
    __CIRCLE_TOKEN__: "offline-circle-token",
    __SPLINE_TOKEN__: "offline-spline-token",
    __CIRCLE_FRACTIONS_JSON__: JSON.stringify(fractions("circle")),
    __LINE_FRACTIONS_JSON__: JSON.stringify(fractions("line")),
    __SPLINE_FRACTIONS_JSON__: JSON.stringify(fractions("spline")),
    __DESCRIPTOR_FRACTIONS_JSON__: JSON.stringify(fractions("descriptor")),
  };
  const code = fixtureKit.renderFixtureTemplate(
    "exact-target-readback.py.template",
    bindings
  );
  for (const id of ["circle", "line", "spline", "descriptor"])
    assert.ok(
      code.includes(`json.loads("${JSON.stringify(fractions(id))}")`),
      `exact-target oracle has the same fractions as the ${id} input`
    );
});

test("method result checker enforces oracle, finite values, radii, and endpoints", () => {
  const fractions = [0, 0.5, 1];
  const oracle = [
    { fraction: 0, parameter: 2, curvaturePerMm: 0 },
    { fraction: 0.5, parameter: 3, curvaturePerMm: 0.2 },
    { fraction: 1, parameter: 4, curvaturePerMm: 0.1 },
  ];
  const result = {
    schemaVersion: 1,
    frame: "component-local",
    units: "mm",
    parameterRange: [2, 4],
    parameterization: "normalizedParameter",
    coverage: "samplesOnly",
    continuousVerified: false,
    complete: true,
    samples: [
      {
        fraction: 0,
        parameter: 2,
        status: "ok",
        curvature: 0,
        radius: null,
        straight: true,
      },
      {
        fraction: 0.5,
        parameter: 3,
        status: "ok",
        curvature: 0.2,
        radius: 5,
      },
      {
        fraction: 1,
        parameter: 4,
        status: "ok",
        curvature: 0.1,
        radius: 10,
      },
    ],
    minimumSampledRadius: 5,
  };
  assert.doesNotThrow(() =>
    fixtureKit.assertMethodResult(result, fractions, oracle, "test")
  );
  assert.throws(
    () =>
      fixtureKit.assertMethodResult(
        {
          ...result,
          samples: [
            result.samples[0],
            { ...result.samples[1], curvature: Number.NaN },
            result.samples[2],
          ],
        },
        fractions,
        oracle,
        "nonfinite"
      ),
    /oracle mismatch/
  );
  assert.throws(
    () =>
      fixtureKit.assertMethodResult(
        { ...result, parameterRange: [2, 3.9] },
        fractions,
        oracle,
        "parameter-range"
      ),
    /Parameter range/
  );
});
