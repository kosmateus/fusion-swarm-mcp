const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const calls = { broker: [], sdk: [], network: [], python: [] };
const write = fs.writeFileSync.bind(fs);
const refuse =
  (category, name) =>
  (...args) => {
    calls[category].push({ name, args });
    throw new Error("Unexpected reference.layout dispatch: " + name);
  };
const patch = (file, name, category) => {
  const exports = require(path.resolve(file));
  exports[name] = refuse(category, name);
};
patch("dist/cli/client.js", "connectBroker", "broker");
patch("dist/runtime/broker.js", "startBrokerRuntime", "broker");
patch("dist/runtime/python.js", "preparePinnedPython", "sdk");
const lazy = require(path.resolve("dist/cli/lazy-broker.js"));
const originalLazy = lazy.createLazyBrokerPort;
lazy.createLazyBrokerPort = (factory) =>
  new Proxy(originalLazy(factory), {
    get: (target, property, receiver) => {
      if (["submit", "get", "cancel", "status", "control"].includes(property))
        return refuse("broker", String(property));
      return Reflect.get(target, property, receiver);
    },
  });
const compiler = require(path.resolve("dist/cad/compiler.js"));
const originalRuntime = compiler.createCadRuntime;
compiler.createCadRuntime = (options) =>
  new Proxy(originalRuntime(options), {
    get: (target, property, receiver) => {
      if (property === "prepare" || property === "execute")
        return refuse("sdk", String(property));
      return Reflect.get(target, property, receiver);
    },
  });
for (const name of ["spawn", "spawnSync"]) {
  const original = cp[name];
  cp[name] = (...args) => {
    const [executable, argv, options] = args;
    calls.python.push({
      name,
      executable,
      argv,
      shell: options?.shell ?? false,
    });
    if (
      executable !== process.env.REFERENCE_TEST_PYTHON ||
      argv[0] !== "-I" ||
      argv[1] !== "-B" ||
      options?.shell
    )
      throw new Error("Unexpected non-isolated Python invocation");
    if (
      name === "spawn" &&
      (argv[2] !== path.resolve("runtime/reference/reference_images.py") ||
        argv[3] !== "reference.layout" ||
        argv.length !== 4)
    )
      throw new Error("Unexpected local worker source/operation");
    return original(...args);
  };
}
for (const name of ["exec", "execSync", "execFile", "execFileSync", "fork"])
  cp[name] = refuse("sdk", name);
const net = require("node:net");
net.connect = refuse("network", "net.connect");
net.createConnection = refuse("network", "net.createConnection");
net.Socket.prototype.connect = refuse("network", "Socket.connect");
for (const name of ["node:http", "node:https"]) {
  const http = require(name);
  http.request = refuse("network", name + ".request");
  http.get = refuse("network", name + ".get");
}
global.fetch = refuse("network", "fetch");
process.once("exit", (exitCode) => {
  if (!process.env.FS_REFERENCE_LAYOUT_TRACE)
    throw new Error("Missing trace path");
  write(
    process.env.FS_REFERENCE_LAYOUT_TRACE,
    JSON.stringify({ exitCode, ...calls })
  );
});
