const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const Module = require("node:module");
const childProcess = require("node:child_process");
const net = require("node:net");
const root = path.resolve(__dirname, "../..");
const queuePath = path.resolve(process.env.FS_REFERENCE_CALIBRATE_QUEUE || "");
const tracePath = process.env.FS_REFERENCE_CALIBRATE_TRACE;
const traceWrite = fs.writeFileSync.bind(fs);
const calls = {
  localPythonProbes: [],
  localPythonWorkers: [],
  otherProcesses: [],
  brokerCalls: [],
  brokerConnections: [],
  ownerStarts: [],
  cadRuntimeMethods: [],
  sdkCalls: [],
  nativeRpcCalls: [],
  networkCalls: [],
  queueCreation: [],
  legacyImports: [],
};
const fail =
  (category, name) =>
  (...args) => {
    calls[category].push({ name, args });
    throw new Error("Unexpected reference.calibrate dispatch: " + name);
  };
const patchExport = (file, name, category) => {
  const target = require(path.join(root, "dist", file));
  if (typeof target[name] === "function")
    target[name] = fail(category, file + "." + name);
};

const lazy = require(path.join(root, "dist/cli/lazy-broker.js"));
const createLazyBrokerPort = lazy.createLazyBrokerPort;
lazy.createLazyBrokerPort = (factory) => {
  const broker = createLazyBrokerPort(factory);
  return new Proxy(broker, {
    get: (target, property, receiver) => {
      const value = Reflect.get(target, property, receiver);
      if (
        typeof property === "string" &&
        ["submit", "get", "cancel", "status", "control"].includes(property)
      )
        return fail("brokerCalls", property);
      return value;
    },
  });
};
patchExport("cli/client.js", "connectBroker", "brokerConnections");
patchExport("runtime/broker.js", "startBrokerRuntime", "ownerStarts");
patchExport("runtime/python.js", "preparePinnedPython", "sdkCalls");

const compiler = require(path.join(root, "dist/cad/compiler.js"));
const createCadRuntime = compiler.createCadRuntime;
compiler.createCadRuntime = (options) => {
  calls.cadRuntimeMethods.push(
    options.methods.map((method) => method.operation)
  );
  const runtime = createCadRuntime(options);
  return new Proxy(runtime, {
    get: (target, property, receiver) => {
      const value = Reflect.get(target, property, receiver);
      if (property === "prepare" || property === "execute")
        return fail("sdkCalls", "CadRuntime." + property);
      return value;
    },
  });
};

const native = require(path.join(root, "dist/native/mcp-client.js"));
const createNativeMcpClient = native.createNativeMcpClient;
native.createNativeMcpClient = (...args) => {
  const client = createNativeMcpClient(...args);
  return new Proxy(client, {
    get: (target, property, receiver) => {
      const value = Reflect.get(target, property, receiver);
      if (property === "execute")
        return fail("nativeRpcCalls", "NativeMcpClient.execute");
      return value;
    },
  });
};
patchExport("transport/http.js", "postHttp", "nativeRpcCalls");
patchExport("transport/curl.js", "postCurl", "nativeRpcCalls");

const spawn = childProcess.spawn;
childProcess.spawn = (executable, args, options) => {
  const argv = Array.isArray(args) ? args : [];
  const workerIndex = argv.findIndex(
    (argument) =>
      typeof argument === "string" &&
      argument.endsWith(path.sep + "reference_images.py")
  );
  if (
    workerIndex >= 0 &&
    argv[workerIndex + 1] === "reference.calibrate" &&
    argv[0] === "-I" &&
    argv[1] === "-B" &&
    options?.shell === false
  ) {
    calls.localPythonWorkers.push({
      executable,
      args: argv,
      shell: options.shell,
      detached: options.detached,
    });
    return spawn(executable, args, options);
  }
  calls.otherProcesses.push({ executable, args: argv });
  throw new Error("Unexpected non-local child process");
};
const spawnSync = childProcess.spawnSync;
childProcess.spawnSync = (executable, args, options) => {
  const argv = Array.isArray(args) ? args : [];
  if (
    argv[0] === "-I" &&
    argv[1] === "-B" &&
    argv[2] === "-c" &&
    typeof argv[3] === "string" &&
    argv[3].includes("import sys, platform, importlib, json, contextlib, io") &&
    argv[4] === '["PIL","numpy","scipy"]'
  ) {
    calls.localPythonProbes.push({ executable, args: argv });
    return spawnSync(executable, args, options);
  }
  calls.otherProcesses.push({ executable, args: argv });
  throw new Error("Unexpected non-local synchronous child process");
};
for (const name of ["exec", "execSync", "execFile", "execFileSync", "fork"])
  childProcess[name] = fail("otherProcesses", "child_process." + name);

const insideQueue = (value) => {
  const candidate = path.resolve(String(value));
  return candidate === queuePath || candidate.startsWith(queuePath + path.sep);
};
const mkdirSync = fs.mkdirSync.bind(fs);
fs.mkdirSync = (directory, ...args) => {
  if (insideQueue(directory)) {
    calls.queueCreation.push(String(directory));
    throw new Error("Unexpected broker queue creation");
  }
  return mkdirSync(directory, ...args);
};
const mkdir = fsp.mkdir.bind(fsp);
fsp.mkdir = (directory, ...args) => {
  if (insideQueue(directory)) {
    calls.queueCreation.push(String(directory));
    throw new Error("Unexpected broker queue creation");
  }
  return mkdir(directory, ...args);
};

for (const name of ["connect", "createConnection"])
  net[name] = fail("networkCalls", "net." + name);
net.Socket.prototype.connect = fail("networkCalls", "Socket.connect");
for (const name of ["node:http", "node:https"]) {
  const http = require(name);
  http.request = fail("networkCalls", name + ".request");
  http.get = fail("networkCalls", name + ".get");
}
global.fetch = fail("networkCalls", "fetch");

const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (...args) {
  const resolved = resolveFilename.apply(this, args);
  if (
    typeof resolved === "string" &&
    (resolved.startsWith("/home/kamil/IdeaProjects/fmcad/") ||
      resolved.startsWith("/home/kamil/.config/opencode/plugins/fmcad/") ||
      resolved.includes("/node_modules/fmcad/"))
  ) {
    calls.legacyImports.push(resolved);
    throw new Error("Unexpected old fmcad checkout import");
  }
  return resolved;
};

process.once("exit", (exitCode) => {
  if (!tracePath)
    throw new Error("Missing reference.calibrate dispatch trace destination");
  traceWrite(tracePath, JSON.stringify({ exitCode, ...calls }));
});
