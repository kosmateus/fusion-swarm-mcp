const fs = require("node:fs");
const Module = require("node:module");
const childProcess = require("node:child_process");
const net = require("node:net");
const calls = [];
const deny = (kind) => () => {
  calls.push(kind);
  throw new Error("Unexpected drawing export dispatch: " + kind);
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
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (...args) {
  const resolved = resolveFilename.apply(this, args);
  if (
    typeof resolved === "string" &&
    [
      "/home/kamil/IdeaProjects/fmcad/",
      "/home/kamil/IdeaProjects/fmcad-luna-broker-baseline-recovered/",
      "/home/kamil/.config/opencode/plugins/fmcad/",
    ].some((prefix) => resolved.startsWith(prefix))
  )
    return deny("external-checkout-module")();
  return resolved;
};
process.once("exit", (code) => {
  const traceFile = process.env.FS_DRAWING_DISPATCH_TRACE;
  if (!traceFile) throw new Error("Missing drawing dispatch trace destination");
  fs.writeFileSync(
    traceFile,
    JSON.stringify({
      exitCode: code,
      calls,
      sdkPayloads: [],
      nativeRpcPayloads: [],
    })
  );
});
