const fs = require("node:fs");
const path = require("node:path");
const childProcess = require("node:child_process");
const net = require("node:net");

const calls = {
  broker: [],
  connections: [],
  ownerStarts: [],
  cadRuntimeConstruction: [],
  sdkPreparation: [],
  native: [],
  childProcess: [],
  network: [],
};
const tracePath = process.env.FS_DRAWING_CHECK_TRACE;
const writeTrace = fs.writeFileSync.bind(fs);

const observe =
  (category, name) =>
  (...args) => {
    calls[category].push({ name, args });
    throw new Error("Unexpected drawing.check side effect: " + name);
  };
const patchExport = (modulePath, name, category) => {
  const target = require(path.resolve(modulePath));
  if (typeof target[name] === "function")
    target[name] = observe(category, name);
};

const lazy = require(path.resolve("dist/cli/lazy-broker.js"));
const createLazyBrokerPort = lazy.createLazyBrokerPort;
lazy.createLazyBrokerPort = (factory) => {
  const broker = createLazyBrokerPort(factory);
  return new Proxy(broker, {
    get: (target, property, receiver) => {
      const value = Reflect.get(target, property, receiver);
      if (
        typeof property !== "string" ||
        !["submit", "get", "cancel", "status", "control"].includes(property)
      )
        return value;
      return (...args) => {
        calls.broker.push({ method: property, args });
        throw new Error("Unexpected drawing.check broker call");
      };
    },
  });
};

patchExport("dist/cli/client.js", "connectBroker", "connections");
patchExport("dist/runtime/broker.js", "startBrokerRuntime", "ownerStarts");
patchExport("dist/runtime/python.js", "preparePinnedPython", "sdkPreparation");
patchExport("dist/native/runtime.js", "prepareNativeRuntime", "native");
patchExport(
  "dist/native/normal-native-runtime.js",
  "discoverNormalNativeRuntime",
  "native"
);
patchExport(
  "dist/native/physical-generation-provision.js",
  "createNativePhysicalGenerationProvision",
  "native"
);
patchExport("dist/native/mcp-client.js", "createNativeMcpClient", "native");
patchExport(
  "dist/runtime/native-executor.js",
  "createNativeExecutor",
  "native"
);
const compiler = require(path.resolve("dist/cad/compiler.js"));
const createCadRuntime = compiler.createCadRuntime;
compiler.createCadRuntime = (options) => {
  calls.cadRuntimeConstruction.push({
    operations: options.methods.map((method) => method.operation),
  });
  const runtime = createCadRuntime(options);
  return new Proxy(runtime, {
    get: (target, property, receiver) => {
      const value = Reflect.get(target, property, receiver);
      if (property === "prepare" || property === "execute")
        return observe("sdkPreparation", "CadRuntime." + property);
      return value;
    },
  });
};

for (const name of [
  "spawn",
  "spawnSync",
  "exec",
  "execSync",
  "execFile",
  "execFileSync",
  "fork",
])
  childProcess[name] = observe("childProcess", name);
for (const name of ["connect", "createConnection"])
  net[name] = observe("network", "net." + name);
net.Socket.prototype.connect = observe("network", "Socket.connect");
for (const name of ["node:http", "node:https"]) {
  const http = require(name);
  http.request = observe("network", name + ".request");
  http.get = observe("network", name + ".get");
}
global.fetch = observe("network", "fetch");

process.once("exit", (exitCode) => {
  if (!tracePath) throw new Error("Missing drawing.check trace path");
  writeTrace(
    tracePath,
    JSON.stringify({
      exitCode,
      ...calls,
    })
  );
});
