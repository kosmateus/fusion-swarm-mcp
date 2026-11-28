import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { nativeOwnerDiscovery } from "../src/native/owner-discovery";

test("guarded discovery retains the existing physical namespace through a read-only SQLite snapshot", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-native-owner-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const descriptor = {
    handoffId: "normal-start-instance-epoch",
    generation: { instance: "instance", epoch: "epoch" },
    endpointURL: "http://127.0.0.1:8765/mcp",
    physicalRuntime: {
      pid: 42,
      birth: "birth",
      version: "native",
      source: "source",
      build: "build",
    },
  };
  const config = {
    kind: "fmcad-normal-native-runtime",
    version: 1,
    descriptor,
  };
  const ownerQueueDirectory = path.join(root, "previous-physical-owner");
  const program =
    `
import hashlib,json,sqlite3,sys,types
from pathlib import Path
e=json.loads(sys.stdin.read())
d=e["descriptor"]
provision={"database":e["database"]}
db=sqlite3.connect(provision["database"])
db.executescript("CREATE TABLE generation(singleton INTEGER,instance TEXT,epoch TEXT); CREATE TABLE physical_owners(generation TEXT,binding TEXT);")
db.execute("INSERT INTO generation VALUES(1,?,?)",("instance",e["epoch"]))
db.execute("INSERT INTO physical_owners VALUES(?,?)",(
    json.dumps(d["generation"],sort_keys=True,separators=(",",":")),
    json.dumps(dict(d,kind="fmcad-physical-grant",version=1,brokerOwner={"queueDirectory":e["ownerQueue"]})),
))
db.commit()
db.close()
before=Path(provision["database"]).read_bytes()
lib=types.ModuleType("lib")
normal=types.ModuleType("lib.normal_runtime")
normal.discover=lambda: e["config"]
sys.modules["lib"]=lib
sys.modules["lib.normal_runtime"]=normal
` +
    nativeOwnerDiscovery +
    `
assert Path(provision["database"]).read_bytes()==before, "Discovery changed the authority database"
`;
  for (const epoch of ["epoch", "foreign"]) {
    const result = spawnSync("python3", ["-I", "-c", program], {
      input: JSON.stringify({
        config,
        descriptor,
        epoch,
        ownerQueue: ownerQueueDirectory,
        database: path.join(root, `${epoch}.sqlite`),
      }),
      encoding: "utf8",
      timeout: 5000,
    });
    if (epoch === "epoch") {
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), {
        config,
        ownerQueueDirectory,
      });
    } else {
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /Native owner generation changed/);
    }
  }
});
