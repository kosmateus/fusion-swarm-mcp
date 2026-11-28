/** Appended only after the native interpreter/package/provision guards.
 * This reads the existing namespace; it never changes a generation or owner. */
export const nativeOwnerDiscovery = `
from lib.normal_runtime import discover
import sqlite3
verified=discover()
if verified!=json.loads(json.dumps(e["config"])):
    raise RuntimeError("Normal discovery changed")
db=sqlite3.connect(Path(provision["database"]).as_uri()+"?mode=ro",uri=True)
try:
    db.execute("BEGIN")
    generation=db.execute("SELECT instance,epoch FROM generation WHERE singleton=1").fetchone()
    if generation!=(d["generation"]["instance"],d["generation"]["epoch"]):
        raise RuntimeError("Native owner generation changed")
    tables={row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    owner_queue=None
    if "physical_owners" in tables:
        generation_key=json.dumps(d["generation"],sort_keys=True,separators=(",",":"))
        row=db.execute("SELECT binding FROM physical_owners WHERE generation=?",(generation_key,)).fetchone()
        if row is not None:
            previous=json.loads(row[0])
            desired=dict(d,kind="fmcad-physical-grant",version=1)
            if any(previous[key]!=value for key,value in desired.items()):
                raise RuntimeError("Native owner runtime pins differ")
            owner_queue=previous["brokerOwner"]["queueDirectory"]
    print(json.dumps(dict(config=verified,ownerQueueDirectory=owner_queue)))
finally:
    db.close()
`;
