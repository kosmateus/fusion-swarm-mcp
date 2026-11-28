import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createPythonAdmission } from "../src/python/index.js";

const typingRoot = path.resolve("runtime/python/typing");

const nativeSourceEnvelope = (
  source: string,
  invokeRun = false
): string => {
  const script =
    "import base64, hashlib, sys, zlib\n" +
    "sys.path.insert(0, sys.argv[1])\n" +
    "from source_codec import _expected_envelope\n" +
    "source = sys.stdin.buffer.read()\n" +
    "payload = base64.b64encode(zlib.compress(source)).decode('ascii')\n" +
    "digest = hashlib.sha256(source).hexdigest()\n" +
    "wire = _expected_envelope(payload, len(source), digest)\n" +
    "sys.stdout.write(wire + ('\\nrun(\"\")\\n' if sys.argv[2] == 'true' else ''))\n";
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      script,
      typingRoot,
      String(invokeRun),
    ],
    {
      input: source,
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 16 * 1024 * 1024,
    }
  );
  if (result.error || result.status !== 0)
    throw new Error(
      `Native source fixture preparation failed: ${result.error?.message ?? result.stderr}`
    );
  return result.stdout;
};

const admission = (
  options: {
    definitionsRoot?: string;
    checkerPackageRoot?: string;
  } = {}
): ReturnType<typeof createPythonAdmission> => {
  return createPythonAdmission({
    typingRoot,
    definitionsRoot: options.definitionsRoot ?? typingRoot,
    ...(options.checkerPackageRoot
      ? { checkerPackageRoot: options.checkerPackageRoot }
      : {}),
  });
};

const record = (value: unknown): Record<string, unknown> => {
  assert.ok(value !== null && typeof value === "object");
  return value as Record<string, unknown>;
};

const assertDenied = (
  error: unknown,
  code: string
): Record<string, unknown> => {
  const value = record(error);
  assert.equal(value["code"], code);
  assert.equal(value["notStarted"], true);
  assert.equal(value["executionOutcome"], "not_started");
  assert.equal(value["userScriptSubmitted"], false);
  assert.equal(value["mayHaveMutated"], false);
  return value;
};

test("prepare preserves final UTF-8 source bytes and does not accept caller context", () => {
  const code = `print("Fusion 🧪")\r\n`;
  const prepared = admission().prepare(code);
  assert.equal(prepared.source, code);
  assert.deepEqual(Buffer.from(prepared.bytes), Buffer.from(code, "utf8"));
  assert.equal(
    prepared.sha256,
    createHash("sha256").update(Buffer.from(code, "utf8")).digest("hex")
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
    }
  );
  assert.equal(dispatches, 0);
});

test("missing SDK definitions fail closed before any dispatch", async () => {
  const checker = admission({
    definitionsRoot: path.join(os.tmpdir(), "missing-python-sdk-definitions"),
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
    }
  );
  assert.equal(dispatches, 0);
});

test("official checker accepts exact SDK code and final fence rejects changed bytes", async () => {
  const checker = admission();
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
  assert.match(
    certificate.report.provenance.definitionsHash ?? "",
    /^[a-f0-9]{64}$/
  );
  certificate.fence(source);
  assert.throws(
    () => certificate.fence(source + "print('changed')\n"),
    (error: unknown) => {
      assertDenied(error, "PYTHON_ADMISSION_CHANGED");
      return true;
    }
  );
});

test("Native execute_python envelope does not implicitly call a decoded run function", async () => {
  const source = nativeSourceEnvelope("def run() -> None:\n    pass\n");
  const checker = admission();
  const certificate = await checker.check(checker.prepare(source));

  assert.equal(certificate.report.status, "passed");
  certificate.fence(source);
});

test("ADDIN run string argument is checked against the decoded entrypoint", async () => {
  const source = nativeSourceEnvelope(
    "def run() -> None:\n    pass\n",
    true
  );
  const checker = admission();
  let dispatched = false;

  await assert.rejects(
    async () => {
      const certificate = await checker.check(checker.prepare(source));
      certificate.fence(source);
      dispatched = true;
    },
    (error: unknown) => {
      const value = assertDenied(error, "PYTHON_CHECK_REJECTED");
      const report = record(value["pythonCheck"]);
      assert.equal(report["status"], "failed");
      assert.ok((report["diagnostics"] as unknown[]).length > 0);
      return true;
    }
  );
  assert.equal(dispatched, false);
});

test("eval source is validated using Python expression compilation mode", async () => {
  const checker = admission();
  const source = "eval('x = 1')\n";
  let dispatched = false;

  await assert.rejects(
    async () => {
      const certificate = await checker.check(checker.prepare(source));
      certificate.fence(source);
      dispatched = true;
    },
    (error: unknown) => {
      const value = assertDenied(error, "PYTHON_CHECK_REJECTED");
      const report = record(value["pythonCheck"]);
      assert.equal(report["status"], "failed");
      assert.ok(
        (report["diagnostics"] as Record<string, unknown>[]).some(
          (diagnostic) =>
            diagnostic["rule"] === "syntax" &&
            String(diagnostic["message"]).includes("eval")
        )
      );
      return true;
    }
  );
  assert.equal(dispatched, false);
});

test("literal compile source is checked using its selected evaluation mode", async () => {
  const checker = admission();
  const source = "compile('x = 1', '<compile>', 'eval')\n";
  let dispatched = false;

  await assert.rejects(
    async () => {
      const certificate = await checker.check(checker.prepare(source));
      certificate.fence(source);
      dispatched = true;
    },
    (error: unknown) => {
      const value = assertDenied(error, "PYTHON_CHECK_REJECTED");
      const report = record(value["pythonCheck"]);
      assert.equal(report["status"], "failed");
      assert.ok(
        (report["diagnostics"] as Record<string, unknown>[]).some(
          (diagnostic) =>
            diagnostic["rule"] === "syntax" &&
            String(diagnostic["message"]).includes("eval")
        )
      );
      return true;
    }
  );
  assert.equal(dispatched, false);
});

test("literal compile with an unresolved mode is incomplete", async () => {
  const checker = admission();
  const source = "compile('x = 1', '<compile>', input())\n";
  let dispatched = false;

  await assert.rejects(
    async () => {
      const certificate = await checker.check(checker.prepare(source));
      certificate.fence(source);
      dispatched = true;
    },
    (error: unknown) => {
      const value = assertDenied(error, "PYTHON_CHECK_REJECTED");
      const report = record(value["pythonCheck"]);
      assert.equal(report["status"], "incomplete");
      assert.ok(
        (report["reasons"] as string[]).some((reason) =>
          reason.includes("mode")
        )
      );
      return true;
    }
  );
  assert.equal(dispatched, false);
});

test("secondary builtins module and function aliases keep dynamic code incomplete", async () => {
  const checker = admission();
  const sources = [
    "import builtins as _builtins\n" +
      "_secondary = _builtins\n" +
      "_secondary.exec(input())\n",
    "import builtins as _builtins\n" +
      "_secondary, = (_builtins,)\n" +
      "_secondary.exec(input())\n",
    "import builtins as _builtins\n" +
      "_secondary = _builtins\n" +
      "_execute = _secondary.exec\n" +
      "_execute(input())\n",
  ];

  for (const source of sources) {
    let dispatched = false;
    await assert.rejects(
      async () => {
        const certificate = await checker.check(checker.prepare(source));
        certificate.fence(source);
        dispatched = true;
      },
      (error: unknown) => {
        const value = assertDenied(error, "PYTHON_CHECK_REJECTED");
        const report = record(value["pythonCheck"]);
        assert.equal(report["status"], "incomplete");
        assert.ok(
          (report["reasons"] as string[]).some((reason) =>
            reason.includes("unresolved dynamic exec/compile/eval")
          )
        );
        return true;
      }
    );
    assert.equal(dispatched, false);
  }
});

test("checker severity summary cannot omit warnings while issuing a certificate", async () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "python-admission-warning-summary-")
  );
  const fakeCheckerRoot = path.join(directory, "basedpyright");
  fs.mkdirSync(path.join(fakeCheckerRoot, "dist", "typeshed-fallback"), {
    recursive: true,
  });
  fs.writeFileSync(
    path.join(fakeCheckerRoot, "package.json"),
    JSON.stringify({ name: "basedpyright", version: "1.40.2" })
  );
  fs.writeFileSync(path.join(fakeCheckerRoot, "dist", "pyright.js"), "");
  fs.writeFileSync(
    path.join(fakeCheckerRoot, "index.js"),
    "process.stdout.write(JSON.stringify({version:'1.40.2',generalDiagnostics:[],summary:{filesAnalyzed:1,errorCount:0,warningCount:1,informationCount:0}}));\n"
  );

  try {
    const checker = createPythonAdmission({
      typingRoot,
      definitionsRoot: typingRoot,
      checkerPackageRoot: fakeCheckerRoot,
    });
    const source = "print('warning summary mismatch')\n";
    let dispatched = false;

    await assert.rejects(
      async () => {
        const certificate = await checker.check(checker.prepare(source));
        certificate.fence(source);
        dispatched = true;
      },
      (error: unknown) => {
        const value = assertDenied(error, "PYTHON_CHECK_TOOL_ERROR");
        const report = record(value["pythonCheck"]);
        assert.equal(report["status"], "tool_error");
        assert.ok(
          (report["reasons"] as string[]).some((reason) =>
            reason.includes("severity")
          )
        );
        return true;
      }
    );
    assert.equal(dispatched, false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("SDK resource tampering invalidates an issued certificate before dispatch", async () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "python-admission-resources-")
  );
  const runtimeRoot = path.join(directory, "runtime", "python");
  const copiedTypingRoot = path.join(runtimeRoot, "typing");

  try {
    fs.mkdirSync(runtimeRoot, { recursive: true });
    fs.cpSync(path.resolve("runtime/python"), runtimeRoot, { recursive: true });
    const checker = createPythonAdmission({
      typingRoot: copiedTypingRoot,
      definitionsRoot: copiedTypingRoot,
    });
    const source = "print('resource fence')\n";
    const prepared = checker.prepare(source);
    const certificate = await checker.check(prepared);
    certificate.fence(source);

    const pointer = JSON.parse(
      fs.readFileSync(path.join(copiedTypingRoot, "current.json"), "utf8")
    ) as { snapshot: string };
    const sdkDefinition = path.join(
      copiedTypingRoot,
      "snapshots",
      pointer.snapshot,
      "adsk",
      "core.py"
    );
    fs.appendFileSync(sdkDefinition, "\n# changed after admission\n");
    let dispatches = 0;

    assert.throws(
      () => {
        certificate.fence(source);
        dispatches++;
      },
      (error: unknown) => {
        assertDenied(error, "PYTHON_ADMISSION_CHANGED");
        return true;
      }
    );
    assert.equal(dispatches, 0);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("dynamic execution diagnostics deny before dispatch and preserve the checker report", async () => {
  const checker = admission();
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
      "vars(_builtins)['exec'](input())\n"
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
          reason.includes(
            "unresolved dynamic exec/compile/eval at 2,4,6,7,8,10,11"
          )
        )
      );
      return true;
    }
  );
  assert.equal(dispatches, 0);
});

test("literal compile source and future imports are checked as caller code", async () => {
  const checker = admission();
  const source =
    "exec(compile('from __future__ import annotations\\n" +
    'value: int = "wrong"\\n' +
    "', '<swarm>', 'exec'), {'__name__': '__main__'})\n";
  const prepared = checker.prepare(source);

  await assert.rejects(checker.check(prepared), (error: unknown) => {
    const value = assertDenied(error, "PYTHON_CHECK_REJECTED");
    const report = record(value["pythonCheck"]);
    assert.equal(report["status"], "failed");
    const diagnostics = report["diagnostics"] as Record<string, unknown>[];
    assert.ok(
      diagnostics.some(
        (diagnostic) =>
          diagnostic["rule"] === "reportAssignmentType" &&
          diagnostic["filename"] === "<swarm>" &&
          diagnostic["line"] === 2
      ),
      JSON.stringify(diagnostics)
    );
    return true;
  });
});

test("syntax errors are diagnosed by basedpyright instead of silently skipped", async () => {
  const checker = admission();
  const prepared = checker.prepare("value =\n");

  await assert.rejects(checker.check(prepared), (error: unknown) => {
    const value = assertDenied(error, "PYTHON_CHECK_REJECTED");
    const report = record(value["pythonCheck"]);
    assert.equal(report["status"], "failed");
    const diagnostics = report["diagnostics"] as Record<string, unknown>[];
    assert.ok(
      diagnostics.some((diagnostic) => diagnostic["rule"] === "syntax")
    );
    return true;
  });
});

test("checker suppressions cannot hide caller errors and submitted code is never executed", async () => {
  const checker = admission();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "python-admission-"));
  const marker = path.join(directory, "executed");
  const prepared = checker.prepare(
    "# pyright: reportAssignmentType=false\n" +
      'value: int = "wrong" # type: ignore\n' +
      `open(${JSON.stringify(marker)}, "w").write("executed")\n`
  );

  try {
    await assert.rejects(checker.check(prepared), (error: unknown) => {
      const value = assertDenied(error, "PYTHON_CHECK_REJECTED");
      const report = record(value["pythonCheck"]);
      assert.equal(report["status"], "failed");
      assert.ok(
        (report["diagnostics"] as Record<string, unknown>[]).some(
          (diagnostic) => diagnostic["rule"] === "reportAssignmentType"
        )
      );
      return true;
    });
    assert.equal(fs.existsSync(marker), false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("official SDK type errors retain full basedpyright diagnostics and deny before dispatch", async () => {
  const checker = admission();
  const prepared = checker.prepare(
    'import adsk.core\npoint = adsk.core.Point3D.create("wrong", 2, 3)\n'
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
    }
  );
  assert.equal(dispatches, 0);
});
