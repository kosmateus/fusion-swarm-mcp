import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  discoverNormalNativeRuntime,
  mapWindowsRuntimePath,
} from "../src/native/normal-native-runtime";

const fixture = (t: test.TestContext) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-discovery-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const installed = path.join(root, "installed");
  fs.mkdirSync(path.join(installed, "lib"), { recursive: true });
  fs.writeFileSync(
    path.join(installed, "lib", "normal_runtime.py"),
    "# owned fixture\n"
  );
  const python = path.join(root, "python.exe");
  fs.writeFileSync(python, "owned fake interpreter");
  const config = {
    kind: "fmcad-normal-native-runtime",
    version: 1,
    installedForkDirectory: "C:\\AddIns\\AutodeskFusionMCP",
    provisionPath:
      "C:\\Local\\AutodeskFusionMCP\\physical\\normal-provisions\\instance.json",
    nativePrivateDirectory: "C:\\Local\\AutodeskFusionMCP\\clients",
    descriptor: {
      handoffId: "normal-start-instance-epoch",
      generation: { instance: "instance", epoch: "epoch" },
      endpointURL: "http://127.0.0.1:8765/mcp",
      physicalRuntime: {
        pid: 42,
        birth: "birth",
        source: "source",
        build: "build",
        version: "native",
      },
    },
  };
  const metadata = {
    config,
    nativePython: "C:\\Fusion\\Python\\python.exe",
    localAppData: "C:\\Local",
    installedForkDirectory: config.installedForkDirectory,
  };
  const mapPath = (value: string) =>
    value === metadata.installedForkDirectory
      ? installed
      : value === metadata.nativePython
        ? python
        : path.join(root, "clients");
  return { root, installed, python, config, metadata, mapPath };
};

test("normal discovery verifies the native source and interpreter before returning a profile", async (t) => {
  const f = fixture(t);
  let reads = 0;
  const profile = await discoverNormalNativeRuntime(f.root, {
    environment: { WSL_DISTRO_NAME: "test" },
    mapPath: f.mapPath,
    run: async (executable, args, input) => {
      if (++reads === 1) return JSON.stringify(f.metadata);
      assert.equal(executable, f.python);
      assert.deepEqual(args.slice(0, 3), ["-I", "-S", "-B"]);
      assert.ok(args[4]?.includes("from lib.normal_runtime import discover"));
      const request = JSON.parse(input) as {
        pins: Record<string, unknown>;
        descriptor: unknown;
      };
      assert.deepEqual(request.descriptor, f.config.descriptor);
      assert.match(
        String(request.pins["nativePythonSha256"]),
        /^[a-f0-9]{64}$/
      );
      assert.deepEqual(
        Object.keys(request.pins["installedPackageFiles"] as object),
        ["lib/normal_runtime.py"]
      );
      return JSON.stringify({ config: f.config, ownerQueueDirectory: null });
    },
  });
  assert.equal(reads, 2);
  assert.equal(profile?.clientId, "fusion-swarm-normal-broker");
  assert.equal(profile?.runtime.endpointURL, "http://127.0.0.1:8765/mcp");
  assert.equal(fs.existsSync(path.join(f.root, "broker.lock")), false);
});

test("missing discovery does not create a store or issue a grant", async (t) => {
  const f = fixture(t);
  const missing = path.join(f.root, "not-created");
  let reads = 0;
  assert.equal(
    await discoverNormalNativeRuntime(missing, {
      environment: { WSL_DISTRO_NAME: "test" },
      run: async () => {
        reads++;
        return "null";
      },
    }),
    undefined
  );
  assert.equal(reads, 1);
  assert.equal(fs.existsSync(missing), false);
});

test("changed native projection and symlinked source fail closed", async (t) => {
  const f = fixture(t);
  let reads = 0;
  await assert.rejects(
    discoverNormalNativeRuntime(f.root, {
      environment: { WSL_DISTRO_NAME: "test" },
      mapPath: f.mapPath,
      run: async () =>
        ++reads === 1
          ? JSON.stringify(f.metadata)
          : JSON.stringify({
              config: { ...f.config, kind: "foreign-runtime" },
              ownerQueueDirectory: null,
            }),
    }),
    { code: "NATIVE_RUNTIME_DISCOVERY_REJECTED" }
  );
  fs.symlinkSync(f.python, path.join(f.installed, "unowned.py"));
  reads = 0;
  await assert.rejects(
    discoverNormalNativeRuntime(f.root, {
      environment: { WSL_DISTRO_NAME: "test" },
      mapPath: f.mapPath,
      run: async () => {
        reads++;
        return JSON.stringify(f.metadata);
      },
    }),
    { code: "NATIVE_RUNTIME_DISCOVERY_REJECTED" }
  );
  assert.equal(reads, 1, "No interpreter execution after source substitution");
});

test("Windows mapping accepts only canonical drive paths", () => {
  assert.equal(
    mapWindowsRuntimePath("C:\\Local\\file.json"),
    "/mnt/c/Local/file.json"
  );
  for (const value of [
    "\\\\server\\share\\file",
    "relative",
    "C:\\Local\\..\\file",
    "C:/Local/file",
  ])
    assert.throws(() => mapWindowsRuntimePath(value));
});
