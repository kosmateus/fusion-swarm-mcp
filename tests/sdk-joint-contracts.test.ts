import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { createPythonAdmission } from "../src/python";
import { sdkDefinitionsSnapshot } from "../src/python/checker-definitions";

const typingRoot = path.resolve("runtime/python/typing");
const admission = createPythonAdmission({
  typingRoot,
  definitionsRoot: typingRoot,
});

const record = (value: unknown): Record<string, unknown> => {
  assert.ok(value !== null && typeof value === "object");
  return value as Record<string, unknown>;
};

test("joint enum constants and rigid as-built geometry pass strict admission", async () => {
  const source =
    "import adsk.fusion\n" +
    "\n" +
    "def joint_direction_stub_mismatch(\n" +
    "    joint_input: adsk.fusion.JointInput,\n" +
    ") -> None:\n" +
    "    joint_input.setAsRevoluteJointMotion(\n" +
    "        adsk.fusion.JointDirections.ZAxisJointDirection\n" +
    "    )\n" +
    "\n" +
    "def rigid_asbuilt_geometry_stub_mismatch(\n" +
    "    joints: adsk.fusion.AsBuiltJoints,\n" +
    "    first: adsk.fusion.Occurrence,\n" +
    "    second: adsk.fusion.Occurrence,\n" +
    ") -> adsk.fusion.AsBuiltJointInput:\n" +
    "    return joints.createInput(first, second, None)\n";
  const prepared = admission.prepare(source);
  const certificate = await admission.check(prepared);

  assert.equal(certificate.report.status, "passed");
  assert.equal(
    certificate.report.provenance.definitionsHash,
    sdkDefinitionsSnapshot
  );
  certificate.fence(source);
});

test("joint enum overlay rejects values outside the documented enumerator", async () => {
  const source =
    "import adsk.fusion\n" +
    "def invalid_joint_direction(joint_input: adsk.fusion.JointInput) -> None:\n" +
    "    joint_input.setAsRevoluteJointMotion(99)\n";

  await assert.rejects(
    admission.check(admission.prepare(source)),
    (error: unknown) => {
      const report = record(record(error)["pythonCheck"]);
      assert.equal(report["status"], "failed");
      assert.ok(
        (report["diagnostics"] as Record<string, unknown>[]).some(
          (diagnostic) =>
            diagnostic["rule"] === "reportArgumentType" &&
            String(diagnostic["message"]).includes("JointDirection")
        )
      );
      return true;
    }
  );
});

test("as-built geometry overlay still rejects unrelated geometry values", async () => {
  const source =
    "import adsk.fusion\n" +
    "def invalid_geometry(\n" +
    "    joints: adsk.fusion.AsBuiltJoints,\n" +
    "    first: adsk.fusion.Occurrence,\n" +
    "    second: adsk.fusion.Occurrence,\n" +
    ") -> adsk.fusion.AsBuiltJointInput:\n" +
    "    return joints.createInput(first, second, 'not geometry')\n";

  await assert.rejects(
    admission.check(admission.prepare(source)),
    (error: unknown) => {
      const report = record(record(error)["pythonCheck"]);
      assert.equal(report["status"], "failed");
      assert.ok(
        (report["diagnostics"] as Record<string, unknown>[]).some(
          (diagnostic) => diagnostic["rule"] === "reportArgumentType"
        )
      );
      return true;
    }
  );
});
