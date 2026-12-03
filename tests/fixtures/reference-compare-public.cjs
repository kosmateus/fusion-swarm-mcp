const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const childProcess = require("node:child_process");
const net = require("node:net");

const calls = {
  broker: [],
  connections: [],
  ownerStarts: [],
  cadRuntimeConstruction: [],
  sdkPreparation: [],
  childProcess: [],
  network: [],
  filesystemWrites: [],
};
const tracePath = process.env.FS_REFERENCE_COMPARE_TRACE;
const allowedPython = process.env.FS_REFERENCE_COMPARE_PYTHON;
const writeTrace = fs.writeFileSync.bind(fs);

const observe =
  (category, name) =>
  (...args) => {
    calls[category].push({ name, args });
    throw new Error("Unexpected reference.compare side effect: " + name);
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
        throw new Error("Unexpected reference.compare broker call");
      };
    },
  });
};

patchExport("dist/cli/client.js", "connectBroker", "connections");
patchExport("dist/runtime/broker.js", "startBrokerRuntime", "ownerStarts");
patchExport("dist/runtime/python.js", "preparePinnedPython", "sdkPreparation");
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

const runPython =
  (name, original) =>
  (...args) => {
    const command = args[0];
    const commandArgs = Array.isArray(args[1]) ? args[1] : [];
    const options = args[2] ?? (Array.isArray(args[1]) ? {} : (args[1] ?? {}));
    calls.childProcess.push({
      name,
      command,
      args: commandArgs,
      shell: options.shell ?? false,
    });
    if (
      typeof allowedPython !== "string" ||
      command !== allowedPython ||
      (options.shell !== undefined && options.shell !== false)
    )
      throw new Error("Unexpected non-local Python subprocess");
    return original(...args);
  };

for (const name of ["spawn", "spawnSync"])
  childProcess[name] = runPython(name, childProcess[name].bind(childProcess));
for (const name of ["exec", "execSync", "execFile", "execFileSync", "fork"])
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

const writeMethods = [
  "writeFile",
  "writeFileSync",
  "appendFile",
  "appendFileSync",
  "mkdir",
  "mkdirSync",
  "rm",
  "rmSync",
  "unlink",
  "unlinkSync",
  "rename",
  "renameSync",
  "truncate",
  "truncateSync",
  "createWriteStream",
];
for (const method of writeMethods) {
  if (typeof fs[method] === "function")
    fs[method] = observe("filesystemWrites", "fs." + method);
  if (typeof fsp[method] === "function")
    fsp[method] = observe("filesystemWrites", "fs/promises." + method);
}
const writes = (flags) =>
  typeof flags === "number"
    ? (flags &
        (fs.constants.O_WRONLY |
          fs.constants.O_RDWR |
          fs.constants.O_CREAT |
          fs.constants.O_TRUNC |
          fs.constants.O_APPEND)) !==
      0
    : /[wa+]/u.test(String(flags));
for (const [module, name] of [
  [fs, "open"],
  [fs, "openSync"],
  [fsp, "open"],
]) {
  if (typeof module[name] !== "function") continue;
  const original = module[name].bind(module);
  module[name] = (...args) => {
    if (writes(args[1]))
      return observe("filesystemWrites", "fs." + name)(...args);
    return original(...args);
  };
}

process.once("exit", (exitCode) => {
  if (!tracePath) throw new Error("Missing reference.compare trace path");
  writeTrace(
    tracePath,
    JSON.stringify({
      exitCode,
      ...calls,
    })
  );
});
