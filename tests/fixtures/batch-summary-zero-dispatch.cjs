const fs = require("node:fs");
const Module = require("node:module");
const childProcess = require("node:child_process");
const net = require("node:net");
const calls = [];
const brokerCalls = [];
const deny = (kind) => () => {
  calls.push(kind);
  throw new Error("Unexpected batch summary dispatch: " + kind);
};
for (const key of [
  "spawn",
  "spawnSync",
  "exec",
  "execSync",
  "execFile",
  "execFileSync",
  "fork",
])
  childProcess[key] = deny("child_process." + key);
net.connect = deny("net.connect");
net.createConnection = deny("net.createConnection");
net.Socket.prototype.connect = deny("Socket.connect");
for (const name of ["node:http", "node:https"]) {
  const http = require(name);
  http.request = deny(name + ".request");
  http.get = deny(name + ".get");
}
global.fetch = deny("fetch");
const load = Module._load;
Module._load = function (request, parent, isMain) {
  const resolved = Module._resolveFilename(request, parent, isMain);
  const exports = load.apply(this, [request, parent, isMain]);
  if (
    typeof resolved !== "string" ||
    !resolved.endsWith("/cli/lazy-broker.js") ||
    typeof exports.createLazyBrokerPort !== "function"
  )
    return exports;
  const createLazyBrokerPort = exports.createLazyBrokerPort;
  return {
    ...exports,
    createLazyBrokerPort: (...args) => {
      const broker = createLazyBrokerPort(...args);
      return new Proxy(broker, {
        get: (target, property, receiver) => {
          const value = Reflect.get(target, property, receiver);
          if (typeof value !== "function") return value;
          return (...callArgs) => {
            brokerCalls.push(String(property));
            return Reflect.apply(value, target, callArgs);
          };
        },
      });
    },
  };
};
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (...args) {
  const resolved = resolveFilename.apply(this, args);
  if (
    typeof resolved === "string" &&
    (resolved.includes("/node_modules/fmcad/") ||
      resolved.startsWith("/home/kamil/IdeaProjects/fmcad/") ||
      resolved.startsWith("/home/kamil/.config/opencode/plugins/fmcad/"))
  )
    return deny("legacy-module")();
  return resolved;
};
process.once("exit", (code) => {
  if (!process.env.FS_BATCH_SUMMARY_TRACE)
    throw new Error("Missing batch summary dispatch trace destination");
  fs.writeFileSync(
    process.env.FS_BATCH_SUMMARY_TRACE,
    JSON.stringify({
      exitCode: code,
      externalCalls: calls,
      brokerCalls,
      legacyImports: calls.filter((call) => call === "legacy-module"),
    })
  );
});
