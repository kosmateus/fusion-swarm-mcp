import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const document = { name: "Owned", creationId: "owned" };
const code =
  'def checked(value: "HostSelectedType") -> str:\n    return value.name\n';
const prelude =
  "from typing import TYPE_CHECKING\nif TYPE_CHECKING:\n    class HostSelectedType:\n        name: str\n";

test("host typing context changes admission only, never caller or Native wire", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(__dirname, "../../runtime/python/typing"),
  });
  const raw = preparePinnedPython(code, document, "none");
  const checked = preparePinnedPython(
    code,
    document,
    "none",
    true,
    undefined,
    [],
    prelude
  );
  assert.equal(checked.code, raw.code);
  assert.equal(checked.wireHash, raw.wireHash);
  assert.equal(checked.sourceHash, raw.sourceHash);
  assert.equal(raw.admissionCode, raw.code);
  assert.notEqual(checked.admissionCode, checked.code);
  assert.doesNotMatch(checked.code, /class HostSelectedType/);
  await assert.rejects(admission.check(admission.prepare(raw.admissionCode)));
  const certificate = await admission.check(
    admission.prepare(checked.admissionCode)
  );
  certificate.fence(checked.admissionCode);
  assert.throws(() => certificate.fence(checked.code));
});

test("turn-specific exclusions re-admit the same context without shipping it", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(__dirname, "../../runtime/python/typing"),
  });
  const target = { name: "Owned", fileId: "owned-file", version: 1 };
  const raw = preparePinnedPython(code, target, "none", false, undefined, [
    "uncertain-other-document",
  ]);
  const checked = preparePinnedPython(
    code,
    target,
    "none",
    false,
    undefined,
    ["uncertain-other-document"],
    prelude
  );
  assert.equal(checked.code, raw.code);
  assert.equal(checked.wireHash, raw.wireHash);
  assert.match(checked.code, /DOCUMENT_QUARANTINED/);
  assert.doesNotMatch(checked.code, /class HostSelectedType/);
  await admission.check(admission.prepare(checked.admissionCode));
  assert.throws(() =>
    preparePinnedPython(code, document, "none", true, undefined, [], " \n")
  );
});
