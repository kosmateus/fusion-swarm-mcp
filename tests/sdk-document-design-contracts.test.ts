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

test("document and design enum constants are closed literals through public admission", async () => {
  const source = [
    "import adsk.core",
    "import adsk.fusion",
    "from typing import Literal",
    "",
    "def create_document(documents: adsk.core.Documents) -> adsk.core.Document:",
    "    return documents.add(adsk.core.DocumentTypes.FusionDesignDocumentType)",
    "",
    "def set_and_read_design_type(design: adsk.fusion.Design) -> adsk.fusion.DesignType:",
    "    design.designType = adsk.fusion.DesignTypes.DirectDesignType",
    "    design.designType = adsk.fusion.DesignTypes.ParametricDesignType",
    "    current: adsk.fusion.DesignType = design.designType",
    "    return current",
    "",
    "def literal_constants() -> tuple[Literal[0], Literal[0], Literal[1]]:",
    "    return (",
    "        adsk.core.DocumentTypes.FusionDesignDocumentType,",
    "        adsk.fusion.DesignTypes.DirectDesignType,",
    "        adsk.fusion.DesignTypes.ParametricDesignType,",
    "    )",
    "",
  ].join("\n");
  const prepared = admission.prepare(source);
  const certificate = await admission.check(prepared);

  assert.equal(certificate.report.status, "passed");
  assert.equal(
    certificate.report.provenance.definitionsHash,
    sdkDefinitionsSnapshot
  );
  certificate.fence(source);
});

test("document and design enum contracts reject unknown integers and booleans", async (t) => {
  const cases = [
    {
      name: "unknown DocumentTypes integer",
      source: [
        "import adsk.core",
        "def invalid(documents: adsk.core.Documents) -> adsk.core.Document:",
        "    return documents.add(1)",
      ].join("\n"),
      rule: "reportArgumentType",
      expectedType: "DocumentType",
    },
    {
      name: "False is not a DocumentTypes value",
      source: [
        "import adsk.core",
        "def invalid(documents: adsk.core.Documents) -> adsk.core.Document:",
        "    return documents.add(False)",
      ].join("\n"),
      rule: "reportArgumentType",
      expectedType: "DocumentType",
    },
    {
      name: "True is not a DocumentTypes value",
      source: [
        "import adsk.core",
        "def invalid(documents: adsk.core.Documents) -> adsk.core.Document:",
        "    return documents.add(True)",
      ].join("\n"),
      rule: "reportArgumentType",
      expectedType: "DocumentType",
    },
    {
      name: "unknown DesignTypes integer",
      source: [
        "import adsk.fusion",
        "def invalid(design: adsk.fusion.Design) -> None:",
        "    design.designType = 2",
      ].join("\n"),
      rule: "reportAttributeAccessIssue",
      expectedType: "DesignType",
    },
    {
      name: "False is not a DesignTypes value",
      source: [
        "import adsk.fusion",
        "def invalid(design: adsk.fusion.Design) -> None:",
        "    design.designType = False",
      ].join("\n"),
      rule: "reportAttributeAccessIssue",
      expectedType: "DesignType",
    },
    {
      name: "True is not a DesignTypes value",
      source: [
        "import adsk.fusion",
        "def invalid(design: adsk.fusion.Design) -> None:",
        "    design.designType = True",
      ].join("\n"),
      rule: "reportAttributeAccessIssue",
      expectedType: "DesignType",
    },
  ];

  for (const testCase of cases) {
    await t.test(testCase.name, async () => {
      await assert.rejects(
        admission.check(admission.prepare(testCase.source)),
        (error: unknown) => {
          const report = record(record(error)["pythonCheck"]);
          assert.equal(report["status"], "failed");
          assert.ok(
            (report["diagnostics"] as Record<string, unknown>[]).some(
              (diagnostic) =>
                diagnostic["rule"] === testCase.rule &&
                String(diagnostic["message"]).includes(testCase.expectedType)
            )
          );
          return true;
        }
      );
    });
  }
});
