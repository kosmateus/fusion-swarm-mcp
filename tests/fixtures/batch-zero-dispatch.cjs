const fs = require("node:fs");
const Module = require("node:module");
const childProcess = require("node:child_process");
const net = require("node:net");
const calls = [];
const deny = (kind) => () => {
  calls.push(kind);
  throw new Error("Unexpected batch validation dispatch: " + kind);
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
    (resolved.includes("/node_modules/fmcad/") ||
      resolved.startsWith("/home/kamil/IdeaProjects/fmcad/") ||
      resolved.startsWith("/home/kamil/.config/opencode/plugins/fmcad/"))
  )
    return deny("legacy-module")();
  return resolved;
};
process.once("exit", (code) => {
  if (!process.env.FS_BATCH_DISPATCH_TRACE)
    throw new Error("Missing batch dispatch trace destination");
  fs.writeFileSync(
    process.env.FS_BATCH_DISPATCH_TRACE,
    JSON.stringify({
      exitCode: code,
      calls,
      sdkPayloads: [],
      nativeRpcPayloads: [],
    })
  );
});
