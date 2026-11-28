import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createPythonAdmission } from "../src/python/index.js";

const typingRoot = path.resolve("runtime/python/typing");
const definitionsRoot = process.env["PYTHON_ADMISSION_TEST_DEFINITIONS_ROOT"];
const checkerPackageRoot = process.env["PYTHON_ADMISSION_TEST_CHECKER_ROOT"];
const hasOfficialResources =
  Boolean(definitionsRoot && checkerPackageRoot) &&
  fs.existsSync(definitionsRoot!) &&
  fs.existsSync(checkerPackageRoot!);

function admission(
  options: {
    definitionsRoot?: string;
    checkerPackageRoot?: string;
  } = {},
) {
  return createPythonAdmission({
    typingRoot,
    definitionsRoot: options.definitionsRoot ?? typingRoot,
    ...(options.checkerPackageRoot
      ? { checkerPackageRoot: options.checkerPackageRoot }
      : {}),
  });
}

function record(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object");
  return value as Record<string, unknown>;
}

function assertDenied(error: unknown, code: string): Record<string, unknown> {
  const value = record(error);
  assert.equal(value["code"], code);
  assert.equal(value["notStarted"], true);
  assert.equal(value["executionOutcome"], "not_started");
  assert.equal(value["userScriptSubmitted"], false);
  assert.equal(value["mayHaveMutated"], false);
  return value;
}

test("prepare preserves final UTF-8 source bytes and does not accept caller context", () => {
  const code = `print("Fusion 🧪")\r\n`;
  const prepared = admission().prepare(code);
  assert.equal(prepared.source, code);
  assert.deepEqual(Buffer.from(prepared.bytes), Buffer.from(code, "utf8"));
  assert.equal(
    prepared.sha256,
    createHash("sha256").update(Buffer.from(code, "utf8")).digest("hex"),
  );
  assert.equal(prepared.artifact.script, code);
  assert.equal(prepared.artifact.context, null);
});

test("missing checker resources fail closed before any dispatch", async () => {
  const checker = admission({
    checkerPackageRoot: path.join(typingRoot, "missing-basedpyright"),
  });
  const prepared = checker.prepare("print('not sent')\n");
  let dispatches = 0;

  await assert.rejects(
    async () => {
      const certificate = await checker.check(prepared);
      certificate.fence(prepared.source);
      dispatches++;
    },
    (error: unknown) => {
      const value = assertDenied(error, "PYTHON_CHECK_TOOL_ERROR");
      assert.equal(record(value["pythonCheck"])["status"], "tool_error");
      return true;
    },
  );
  assert.equal(dispatches, 0);
});

test(
  "missing SDK definitions fail closed before any dispatch",
  { skip: !checkerPackageRoot || !fs.existsSync(checkerPackageRoot) },
  async () => {
    const checker = admission({
      definitionsRoot: path.join(os.tmpdir(), "missing-python-sdk-definitions"),
      checkerPackageRoot: checkerPackageRoot!,
    });
    const prepared = checker.prepare("print('not sent')\n");
    let dispatches = 0;

    await assert.rejects(
      async () => {
        const certificate = await checker.check(prepared);
        certificate.fence(prepared.source);
        dispatches++;
      },
      (error: unknown) => {
        const value = assertDenied(error, "PYTHON_CHECK_TOOL_ERROR");
        assert.equal(record(value["pythonCheck"])["status"], "tool_error");
        return true;
      },
    );
    assert.equal(dispatches, 0);
  },
);

test(
  "official checker accepts exact SDK code and final fence rejects changed bytes",
  { skip: !hasOfficialResources },
  async () => {
    const checker = admission({
      definitionsRoot: definitionsRoot!,
      checkerPackageRoot: checkerPackageRoot!,
    });
    const source =
      "import adsk.core\n" +
      "point = adsk.core.Point3D.create(1, 2, 3)\n" +
      "if point is not None:\n" +
      "    print(point.x)\n";
    const prepared = checker.prepare(source);
    const certificate = await checker.check(prepared);

    assert.equal(certificate.report.status, "passed");
    assert.equal(certificate.report.provenance.checker, "basedpyright");
    assert.equal(certificate.report.provenance.checkerVersion, "1.40.2");
    assert.match(certificate.report.provenance.definitionsHash ?? "", /^[a-f0-9]{64}$/);
    certificate.fence(source);
    assert.throws(
      () => certificate.fence(source + "print('changed')\n"),
      (error: unknown) => {
        assertDenied(error, "PYTHON_ADMISSION_CHANGED");
        return true;
      },
    );
  },
);

test(
  "dynamic execution diagnostics deny before dispatch and preserve the checker report",
  { skip: !hasOfficialResources },
  async () => {
    const checker = admission({
      definitionsRoot: definitionsRoot!,
      checkerPackageRoot: checkerPackageRoot!,
    });
    const prepared = checker.prepare(
      "source = input()\n" +
        "exec(source)\n" +
        "import builtins as _builtins\n" +
        "_builtins.exec(input())\n" +
        "from builtins import exec as _execute\n" +
        "_execute(input())\n" +
        "getattr(_builtins, 'exec')(input())\n" +
        "_builtins.__dict__['exec'](input())\n" +
        "from builtins import getattr as _getattr\n" +
        "_getattr(_builtins, 'exec')(input())\n" +
        "vars(_builtins)['exec'](input())\n",
    );
    let dispatches = 0;

    await assert.rejects(
      async () => {
        const certificate = await checker.check(prepared);
        certificate.fence(prepared.source);
        dispatches++;
      },
      (error: unknown) => {
        const value = assertDenied(error, "PYTHON_CHECK_REJECTED");
        const report = record(value["pythonCheck"]);
        assert.equal(report["status"], "incomplete");
        assert.ok(
          (report["reasons"] as string[]).some((reason) =>
            reason.includes("unresolved dynamic exec/compile/eval at 2,4,6,7,8,10,11"),
          ),
        );
        return true;
      },
    );
    assert.equal(dispatches, 0);
  },
);

test(
  "literal compile source and future imports are checked as caller code",
  { skip: !hasOfficialResources },
  async () => {
    const checker = admission({
      definitionsRoot: definitionsRoot!,
      checkerPackageRoot: checkerPackageRoot!,
    });
    const source =
      "exec(compile('from __future__ import annotations\\n" +
      'value: int = "wrong"\\n' +
      "', '<swarm>', 'exec'), {'__name__': '__main__'})\n";
    const prepared = checker.prepare(source);

    await assert.rejects(
      checker.check(prepared),
      (error: unknown) => {
        const value = assertDenied(error, "PYTHON_CHECK_REJECTED");
        const report = record(value["pythonCheck"]);
        assert.equal(report["status"], "failed");
        const diagnostics = report["diagnostics"] as Record<string, unknown>[];
        assert.ok(
          diagnostics.some(
            (diagnostic) =>
              diagnostic["rule"] === "reportAssignmentType" &&
              diagnostic["filename"] === "<swarm>" &&
              diagnostic["line"] === 2,
          ),
          JSON.stringify(diagnostics),
        );
        return true;
      },
    );
  },
);

test(
  "syntax errors are diagnosed by basedpyright instead of silently skipped",
  { skip: !hasOfficialResources },
  async () => {
    const checker = admission({
      definitionsRoot: definitionsRoot!,
      checkerPackageRoot: checkerPackageRoot!,
    });
    const prepared = checker.prepare("value =\n");

    await assert.rejects(
      checker.check(prepared),
      (error: unknown) => {
        const value = assertDenied(error, "PYTHON_CHECK_REJECTED");
        const report = record(value["pythonCheck"]);
        assert.equal(report["status"], "failed");
        const diagnostics = report["diagnostics"] as Record<string, unknown>[];
        assert.ok(diagnostics.some((diagnostic) => diagnostic["rule"] === "syntax"));
        return true;
      },
    );
  },
);

test(
  "checker suppressions cannot hide caller errors and submitted code is never executed",
  { skip: !hasOfficialResources },
  async () => {
    const checker = admission({
      definitionsRoot: definitionsRoot!,
      checkerPackageRoot: checkerPackageRoot!,
    });
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "python-admission-"));
    const marker = path.join(directory, "executed");
    const prepared = checker.prepare(
      "# pyright: reportAssignmentType=false\n" +
        'value: int = "wrong" # type: ignore\n' +
        `open(${JSON.stringify(marker)}, "w").write("executed")\n`,
    );

    try {
      await assert.rejects(
        checker.check(prepared),
        (error: unknown) => {
          const value = assertDenied(error, "PYTHON_CHECK_REJECTED");
          const report = record(value["pythonCheck"]);
          assert.equal(report["status"], "failed");
          assert.ok(
            (report["diagnostics"] as Record<string, unknown>[]).some(
              (diagnostic) => diagnostic["rule"] === "reportAssignmentType",
            ),
          );
          return true;
        },
      );
      assert.equal(fs.existsSync(marker), false);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  },
);

test(
  "official SDK type errors retain full basedpyright diagnostics and deny before dispatch",
  { skip: !hasOfficialResources },
  async () => {
    const checker = admission({
      definitionsRoot: definitionsRoot!,
      checkerPackageRoot: checkerPackageRoot!,
    });
    const prepared = checker.prepare(
      'import adsk.core\npoint = adsk.core.Point3D.create("wrong", 2, 3)\n',
    );
    let dispatches = 0;

    await assert.rejects(
      async () => {
        const certificate = await checker.check(prepared);
        certificate.fence(prepared.source);
        dispatches++;
      },
      (error: unknown) => {
        const value = assertDenied(error, "PYTHON_CHECK_REJECTED");
        const report = record(value["pythonCheck"]);
        assert.equal(report["status"], "failed");
        assert.ok(Array.isArray(report["diagnostics"]));
        assert.ok((report["diagnostics"] as unknown[]).length > 0);
        return true;
      },
    );
    assert.equal(dispatches, 0);
  },
);
