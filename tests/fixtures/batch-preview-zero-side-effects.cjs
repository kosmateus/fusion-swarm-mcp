const fs = require("node:fs");
const Module = require("node:module");
const childProcess = require("node:child_process");
const net = require("node:net");
const externalCalls = [];
const filesystemWrites = [];
const legacyImports = [];
const tracePath = process.env.FS_BATCH_PREVIEW_TRACE;
const originalWriteFileSync = fs.writeFileSync.bind(fs);
const originalResolveFilename = Module._resolveFilename;
const originalFetch = global.fetch;
const originals = [];

const snapshot = (value) => {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  )
    return value;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return String(value);
  }
};

const intercept = (object, key, report, kind, shouldBlock = () => true) => {
  const original = object[key];
  if (typeof original !== "function") return;
  originals.push([object, key, original]);
  object[key] = function (...args) {
    if (!shouldBlock(args)) return original.apply(this, args);
    report.push({ kind, args: args.map(snapshot) });
    throw new Error("Unexpected batch.preview side effect: " + kind);
  };
};

const isWriteFlags = (flags) => {
  if (typeof flags === "string") return !["r", "rs", "sr"].includes(flags);
  if (typeof flags !== "number") return false;
  return (
    (flags & fs.constants.O_ACCMODE) !== fs.constants.O_RDONLY ||
    (flags &
      (fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_TRUNC)) !==
      0
  );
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
  intercept(childProcess, key, externalCalls, "child_process." + key);
for (const key of ["connect", "createConnection"])
  intercept(net, key, externalCalls, "net." + key);
intercept(net.Socket.prototype, "connect", externalCalls, "Socket.connect");
for (const name of ["node:http", "node:https"]) {
  const http = require(name);
  for (const key of ["request", "get"])
    intercept(http, key, externalCalls, name + "." + key);
}
global.fetch = (...args) => {
  externalCalls.push({ kind: "fetch", args: args.map(snapshot) });
  throw new Error("Unexpected batch.preview side effect: fetch");
};

for (const key of [
  "writeFile",
  "writeFileSync",
  "appendFile",
  "appendFileSync",
  "mkdir",
  "mkdirSync",
  "mkdtemp",
  "mkdtempSync",
  "rm",
  "rmSync",
  "rmdir",
  "rmdirSync",
  "unlink",
  "unlinkSync",
  "rename",
  "renameSync",
  "copyFile",
  "copyFileSync",
  "createWriteStream",
  "truncate",
  "truncateSync",
])
  intercept(fs, key, filesystemWrites, "fs." + key);
for (const key of ["open", "openSync"])
  intercept(fs, key, filesystemWrites, "fs." + key, (args) =>
    isWriteFlags(args[1])
  );
for (const key of ["write", "writeSync", "writev", "writevSync"])
  intercept(
    fs,
    key,
    filesystemWrites,
    "fs." + key,
    (args) => args[0] !== 1 && args[0] !== 2
  );
for (const key of [
  "writeFile",
  "appendFile",
  "mkdir",
  "mkdtemp",
  "rm",
  "rmdir",
  "unlink",
  "rename",
  "copyFile",
  "truncate",
])
  intercept(fs.promises, key, filesystemWrites, "fs.promises." + key);
intercept(fs.promises, "open", filesystemWrites, "fs.promises.open", (args) =>
  isWriteFlags(args[1])
);

const isLegacy = (value) =>
  typeof value === "string" &&
  (value === "fmcad" ||
    value.startsWith("fmcad/") ||
    value.includes("/node_modules/fmcad/") ||
    value.startsWith("/home/kamil/IdeaProjects/fmcad/") ||
    value.startsWith("/home/kamil/.config/opencode/plugins/fmcad/"));
Module._resolveFilename = function (request, ...args) {
  if (isLegacy(request)) {
    legacyImports.push(request);
    throw new Error("Unexpected legacy fmcad import");
  }
  const resolved = originalResolveFilename.call(this, request, ...args);
  if (isLegacy(resolved)) {
    legacyImports.push(resolved);
    throw new Error("Unexpected legacy fmcad import");
  }
  return resolved;
};

process.once("exit", (exitCode) => {
  for (const [object, key, original] of originals.reverse())
    object[key] = original;
  Module._resolveFilename = originalResolveFilename;
  global.fetch = originalFetch;
  if (!tracePath) throw new Error("Missing FS_BATCH_PREVIEW_TRACE destination");
  originalWriteFileSync(
    tracePath,
    JSON.stringify({ exitCode, externalCalls, filesystemWrites, legacyImports })
  );
});
