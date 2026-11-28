import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { prepareNativeRuntime } from "../src/native/runtime";
import type { NativeRuntimeProfile } from "../src/native/runtime-types";
import type { PhysicalGenerationDescriptor } from "../src/native/physical-generation";

const fixture = (
  t: test.TestContext,
  endpointURL = "http://127.0.0.1:8765/mcp"
) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "swarm-native-startup-")
  );
  fs.chmodSync(directory, 0o700);
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  let owner = true;
  let issued = 0;
  const claim = {
    directory,
    owner: { pid: process.pid, birth: "birth", nonce: "nonce" },
    buildHash: "a".repeat(64),
    configHash: "b".repeat(64),
    assertBrokerOwner: () => {
      if (!owner) throw new Error("source or owner changed");
    },
  };
  const profile: NativeRuntimeProfile = {
    clientId: "swarm-test",
    transport: "node",
    runtime: {
      kind: "fmcad-physical-grant",
      version: 1,
      handoffId: "handoff",
      generation: { instance: "instance", epoch: "epoch" },
      endpointURL,
      physicalRuntime: {
        pid: 42,
        birth: "native-birth",
        version: "native",
        source: "source",
        build: "build",
      },
    },
    nativeProvision: {
      nativePython: "C:\\python.exe",
      mappedNativePython: "/fake/python",
      nativePythonSha256: "c".repeat(64),
      installedForkDirectory: "C:\\Native",
      mappedInstalledForkDirectory: "/fake/native",
      installedPackageFiles: {},
      provisionPath: "C:\\provision.json",
      localAppData: "C:\\Local",
      nativePrivateDirectory: "C:\\Private",
      mappedPrivateDirectory: "/fake/private",
      linuxGrantDirectory: directory,
    },
  };
  const ports = {
    discover: async () => profile,
    createProvision: () => ({
      provision: async (descriptor: PhysicalGenerationDescriptor) => {
        issued++;
        const bytes = Buffer.from(
          JSON.stringify({ ...descriptor, token: "private-token-".repeat(8) })
        );
        const grantFile = path.join(directory, "grant.json");
        fs.writeFileSync(grantFile, bytes, { mode: 0o600, flag: "wx" });
        return {
          grantFile,
          grantDigest: createHash("sha256").update(bytes).digest("hex"),
        };
      },
    }),
  };
  return {
    claim,
    profile,
    ports,
    issued: () => issued,
    revoke: () => {
      owner = false;
    },
  };
};

test("startup never issues a native capability without a supported discovered runtime", async (t) => {
  const f = fixture(t);
  await assert.rejects(
    prepareNativeRuntime(f.claim, {
      ...f.ports,
      discover: async () => undefined,
    }),
    { code: "NATIVE_RUNTIME_UNAVAILABLE", notStarted: true }
  );
  assert.equal(f.issued(), 0);
});

test("startup publishes only a checked owner-bound grant and diagnostics cannot alter it", async (t) => {
  const f = fixture(t);
  const runtime = await prepareNativeRuntime(f.claim, f.ports);
  assert.equal(f.issued(), 1);
  runtime.info().generation.epoch = "foreign";
  assert.equal(runtime.info().generation.epoch, "epoch");
  assert.ok(
    Object.keys(
      runtime.physical.authorizePhysicalRequest(f.profile.runtime.endpointURL)
    ).length
  );
  f.revoke();
  assert.throws(() =>
    runtime.physical.authorizePhysicalRequest(f.profile.runtime.endpointURL)
  );
});

test("wrong backend and changed ownership cannot acquire an SDK grant", async (t) => {
  const f = fixture(t, "http://127.0.0.1:27182/mcp");
  await assert.rejects(prepareNativeRuntime(f.claim, f.ports), {
    code: "PHYSICAL_GENERATION_REJECTED",
  });
  assert.equal(f.issued(), 0);
  f.revoke();
  await assert.rejects(
    prepareNativeRuntime(f.claim, f.ports),
    /source or owner changed/
  );
});
