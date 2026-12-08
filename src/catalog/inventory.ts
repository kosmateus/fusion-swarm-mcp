// Generated declaration metadata; not evidence of migrated execution.
import type { CapabilityEntry } from "./capabilities";
export const capabilityInventory: readonly CapabilityEntry[] = [
  {
    item: {
      id: "param.import",
      kind: "operation",
      method: "param import",
      summary:
        "param import: versioned data preflight, explicit units, provenance and ownership; guarded document mutation.",
      implementation: "catalog-declared",
      service: "python:param.import",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "conditional",
        cloud: "unknown",
        requiredInputs: ["version"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/DATA_IMPORT.md for typed record schemas. Full data preflight precedes mutations; kernel failures can leave partial state and are never retried.",
        "Offline checks do not inspect Fusion. Neutral geometry is importedReference, poses are snapshots, parameters reuse native expressions. Missing evidence is unknown, not pass.",
        "No implicit save, scaling, source approval, material substitution or automatic downstream reference repair.",
      ],
    },
    searchText:
      'param.import param import cad param import param import: versioned data preflight, explicit units, provenance and ownership; guarded document mutation. version source records baseDir schema owner revision onExisting expectedRevision maxItems budgetMs inspectModel observed Required integer 1 (adapter format version). CSV/JSON path on the CLI host; mutually exclusive with records. Relative paths use baseDir (default CLI cwd). Inline array of records, mutually exclusive with source. Absolute CLI-host directory for source and model paths. Never interpreted on the Fusion host. Optional {recordsPath, columns, defaults, values, delimiter}. columns maps canonical field names to source dotted paths; values provides explicit enum/value maps. Nested CSV values are JSON. See docs/DATA_IMPORT.md. Required nonempty import ownership namespace for mutations. Required nonempty source revision for mutations; retained with SHA256 provenance. error (default), reuse (exact owned revision/content/state), update (owned prior revision with expectedRevision). Required prior owned revision for update; no adoption of unowned objects. Positive integer work/expansion bound, default 10000, maximum 100000. Positive integer native cooperative execution budget in milliseconds; default 120000. An in-flight SDK call cannot be cancelled; partial results require inspection. Checks only: true compares current Fusion state; otherwise checks supplied data offline without a backend. Optional check evidence: catalog {instances:[{id,item,parent}], identity?, revision?} or placement {poses:[{id,transform}], identity?,revision?}. Historical snapshot, not live proof. version {"version":1,"owner":"example","revision":"r1","records":[{"name":"wall","expression":"2 mm","unit":"mm","status":"CONFIRMED","source":"Fixture drawing"}]} See docs/DATA_IMPORT.md for typed record schemas. Full data preflight precedes mutations; kernel failures can leave partial state and are never retried. Offline checks do not inspect Fusion. Neutral geometry is importedReference, poses are snapshots, parameters reuse native expressions. Missing evidence is unknown, not pass. No implicit save, scaling, source approval, material substitution or automatic downstream reference repair. param import: versioned data preflight, explicit units, provenance and ownership; guarded document mutation. param import --doc <name> --file <adapter.json> [--json] [--preview]',
    example: {
      version: 1,
      owner: "example",
      revision: "r1",
      records: [
        {
          name: "wall",
          expression: "2 mm",
          unit: "mm",
          status: "CONFIRMED",
          source: "Fixture drawing",
        },
      ],
    },
  },
  {
    item: {
      id: "catalog.import",
      kind: "operation",
      method: "catalog import",
      summary:
        "catalog import: versioned data preflight, explicit units, provenance and ownership; guarded document mutation.",
      implementation: "catalog-declared",
      service: "python:catalog.import",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "conditional",
        cloud: "unknown",
        requiredInputs: ["version"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/DATA_IMPORT.md for typed record schemas. Full data preflight precedes mutations; kernel failures can leave partial state and are never retried.",
        "Offline checks do not inspect Fusion. Neutral geometry is importedReference, poses are snapshots, parameters reuse native expressions. Missing evidence is unknown, not pass.",
        "No implicit save, scaling, source approval, material substitution or automatic downstream reference repair.",
      ],
    },
    searchText:
      'catalog.import catalog import cad catalog import catalog import: versioned data preflight, explicit units, provenance and ownership; guarded document mutation. version source records baseDir schema owner revision onExisting expectedRevision maxItems budgetMs inspectModel observed bom instances Required integer 1 (adapter format version). CSV/JSON path on the CLI host; mutually exclusive with records. Relative paths use baseDir (default CLI cwd). Inline array of records, mutually exclusive with source. Absolute CLI-host directory for source and model paths. Never interpreted on the Fusion host. Optional {recordsPath, columns, defaults, values, delimiter}. columns maps canonical field names to source dotted paths; values provides explicit enum/value maps. Nested CSV values are JSON. See docs/DATA_IMPORT.md. Required nonempty import ownership namespace for mutations. Required nonempty source revision for mutations; retained with SHA256 provenance. error (default), reuse (exact owned revision/content/state), update (owned prior revision with expectedRevision). Required prior owned revision for update; no adoption of unowned objects. Positive integer work/expansion bound, default 10000, maximum 100000. Positive integer native cooperative execution budget in milliseconds; default 120000. An in-flight SDK call cannot be cancelled; partial results require inspection. Checks only: true compares current Fusion state; otherwise checks supplied data offline without a backend. Optional check evidence: catalog {instances:[{id,item,parent}], identity?, revision?} or placement {poses:[{id,transform}], identity?,revision?}. Historical snapshot, not live proof. Optional array {id,quantity,basis:physical|purchase|contents}, or {source,schema?,baseDir?} CSV/JSON adapter. Quantities compared independently; no inferred PCBA mass. Optional explicit array {id,item,parent,localKey,placement?}. parent is another instance ID or null. Reused assembly definitions must have identical local child structure. version {"version":1,"owner":"example","revision":"r1","records":[{"id":"plate","name":"Plate","kind":"part","quantity":1,"parent":null,"placement":{"frame":"parent","translation":["0 mm","0 mm","0 mm"],"rotation":[1,0,0,0,1,0,0,0,1]},"status":"CONFIRMED"}]} See docs/DATA_IMPORT.md for typed record schemas. Full data preflight precedes mutations; kernel failures can leave partial state and are never retried. Offline checks do not inspect Fusion. Neutral geometry is importedReference, poses are snapshots, parameters reuse native expressions. Missing evidence is unknown, not pass. No implicit save, scaling, source approval, material substitution or automatic downstream reference repair. catalog import: versioned data preflight, explicit units, provenance and ownership; guarded document mutation. catalog import --doc <name> --file <adapter.json> [--json] [--preview]',
    example: {
      version: 1,
      owner: "example",
      revision: "r1",
      records: [
        {
          id: "plate",
          name: "Plate",
          kind: "part",
          quantity: 1,
          parent: null,
          placement: {
            frame: "parent",
            translation: ["0 mm", "0 mm", "0 mm"],
            rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
          },
          status: "CONFIRMED",
        },
      ],
    },
  },
  {
    item: {
      id: "catalog.check",
      kind: "operation",
      method: "catalog check",
      summary:
        "catalog check: versioned data preflight, explicit units, provenance and ownership; offline ledger or requested live comparison.",
      implementation: "catalog-declared",
      service: "python:catalog.check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "conditional",
        cloud: "unknown",
        requiredInputs: ["version"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/DATA_IMPORT.md for typed record schemas. Full data preflight precedes mutations; kernel failures can leave partial state and are never retried.",
        "Offline checks do not inspect Fusion. Neutral geometry is importedReference, poses are snapshots, parameters reuse native expressions. Missing evidence is unknown, not pass.",
        "No implicit save, scaling, source approval, material substitution or automatic downstream reference repair.",
      ],
    },
    searchText:
      'catalog.check catalog check cad catalog check catalog check: versioned data preflight, explicit units, provenance and ownership; offline ledger or requested live comparison. version source records baseDir schema owner revision onExisting expectedRevision maxItems budgetMs inspectModel observed bom instances Required integer 1 (adapter format version). CSV/JSON path on the CLI host; mutually exclusive with records. Relative paths use baseDir (default CLI cwd). Inline array of records, mutually exclusive with source. Absolute CLI-host directory for source and model paths. Never interpreted on the Fusion host. Optional {recordsPath, columns, defaults, values, delimiter}. columns maps canonical field names to source dotted paths; values provides explicit enum/value maps. Nested CSV values are JSON. See docs/DATA_IMPORT.md. Required nonempty import ownership namespace for mutations. Required nonempty source revision for mutations; retained with SHA256 provenance. error (default), reuse (exact owned revision/content/state), update (owned prior revision with expectedRevision). Required prior owned revision for update; no adoption of unowned objects. Positive integer work/expansion bound, default 10000, maximum 100000. Positive integer native cooperative execution budget in milliseconds; default 120000. An in-flight SDK call cannot be cancelled; partial results require inspection. Checks only: true compares current Fusion state; otherwise checks supplied data offline without a backend. Optional check evidence: catalog {instances:[{id,item,parent}], identity?, revision?} or placement {poses:[{id,transform}], identity?,revision?}. Historical snapshot, not live proof. Optional array {id,quantity,basis:physical|purchase|contents}, or {source,schema?,baseDir?} CSV/JSON adapter. Quantities compared independently; no inferred PCBA mass. Optional explicit array {id,item,parent,localKey,placement?}. parent is another instance ID or null. Reused assembly definitions must have identical local child structure. version {"version":1,"owner":"example","revision":"r1","inspectModel":true,"records":[{"id":"plate","name":"Plate","kind":"part","quantity":1,"parent":null,"placement":{"frame":"parent","translation":["0 mm","0 mm","0 mm"],"rotation":[1,0,0,0,1,0,0,0,1]},"status":"CONFIRMED"}]} See docs/DATA_IMPORT.md for typed record schemas. Full data preflight precedes mutations; kernel failures can leave partial state and are never retried. Offline checks do not inspect Fusion. Neutral geometry is importedReference, poses are snapshots, parameters reuse native expressions. Missing evidence is unknown, not pass. No implicit save, scaling, source approval, material substitution or automatic downstream reference repair. catalog check: versioned data preflight, explicit units, provenance and ownership; offline ledger or requested live comparison. catalog check [--doc <name> --inspect-model true] --file <adapter.json> [--json] [--preview]',
    example: {
      version: 1,
      owner: "example",
      revision: "r1",
      inspectModel: true,
      records: [
        {
          id: "plate",
          name: "Plate",
          kind: "part",
          quantity: 1,
          parent: null,
          placement: {
            frame: "parent",
            translation: ["0 mm", "0 mm", "0 mm"],
            rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
          },
          status: "CONFIRMED",
        },
      ],
    },
  },
  {
    item: {
      id: "placement.import",
      kind: "operation",
      method: "placement import",
      summary:
        "placement import: versioned data preflight, explicit units, provenance and ownership; guarded document mutation.",
      implementation: "catalog-declared",
      service: "python:placement.import",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "conditional",
        cloud: "unknown",
        requiredInputs: ["version"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/DATA_IMPORT.md for typed record schemas. Full data preflight precedes mutations; kernel failures can leave partial state and are never retried.",
        "Offline checks do not inspect Fusion. Neutral geometry is importedReference, poses are snapshots, parameters reuse native expressions. Missing evidence is unknown, not pass.",
        "No implicit save, scaling, source approval, material substitution or automatic downstream reference repair.",
      ],
    },
    searchText:
      'placement.import placement import cad placement import placement import: versioned data preflight, explicit units, provenance and ownership; guarded document mutation. version source records baseDir schema owner revision onExisting expectedRevision maxItems budgetMs inspectModel observed tolerance angleTolerance Required integer 1 (adapter format version). CSV/JSON path on the CLI host; mutually exclusive with records. Relative paths use baseDir (default CLI cwd). Inline array of records, mutually exclusive with source. Absolute CLI-host directory for source and model paths. Never interpreted on the Fusion host. Optional {recordsPath, columns, defaults, values, delimiter}. columns maps canonical field names to source dotted paths; values provides explicit enum/value maps. Nested CSV values are JSON. See docs/DATA_IMPORT.md. Required nonempty import ownership namespace for mutations. Required nonempty source revision for mutations; retained with SHA256 provenance. error (default), reuse (exact owned revision/content/state), update (owned prior revision with expectedRevision). Required prior owned revision for update; no adoption of unowned objects. Positive integer work/expansion bound, default 10000, maximum 100000. Positive integer native cooperative execution budget in milliseconds; default 120000. An in-flight SDK call cannot be cancelled; partial results require inspection. Checks only: true compares current Fusion state; otherwise checks supplied data offline without a backend. Optional check evidence: catalog {instances:[{id,item,parent}], identity?, revision?} or placement {poses:[{id,transform}], identity?,revision?}. Historical snapshot, not live proof. Check translation tolerance with units (default 0.001 mm). Check rotation tolerance with units (default 0.01 deg). version {"version":1,"owner":"example","revision":"r1","records":[{"id":"plate:1","occurrence":"Plate:1","placement":{"frame":"parent","translation":["0 mm","0 mm","0 mm"],"rotation":[1,0,0,0,1,0,0,0,1]},"status":"CONFIRMED"}]} See docs/DATA_IMPORT.md for typed record schemas. Full data preflight precedes mutations; kernel failures can leave partial state and are never retried. Offline checks do not inspect Fusion. Neutral geometry is importedReference, poses are snapshots, parameters reuse native expressions. Missing evidence is unknown, not pass. No implicit save, scaling, source approval, material substitution or automatic downstream reference repair. placement import: versioned data preflight, explicit units, provenance and ownership; guarded document mutation. placement import --doc <name> --file <adapter.json> [--json] [--preview]',
    example: {
      version: 1,
      owner: "example",
      revision: "r1",
      records: [
        {
          id: "plate:1",
          occurrence: "Plate:1",
          placement: {
            frame: "parent",
            translation: ["0 mm", "0 mm", "0 mm"],
            rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
          },
          status: "CONFIRMED",
        },
      ],
    },
  },
  {
    item: {
      id: "placement.check",
      kind: "operation",
      method: "placement check",
      summary:
        "placement check: versioned data preflight, explicit units, provenance and ownership; offline ledger or requested live comparison.",
      implementation: "catalog-declared",
      service: "python:placement.check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "conditional",
        cloud: "unknown",
        requiredInputs: ["version"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/DATA_IMPORT.md for typed record schemas. Full data preflight precedes mutations; kernel failures can leave partial state and are never retried.",
        "Offline checks do not inspect Fusion. Neutral geometry is importedReference, poses are snapshots, parameters reuse native expressions. Missing evidence is unknown, not pass.",
        "No implicit save, scaling, source approval, material substitution or automatic downstream reference repair.",
      ],
    },
    searchText:
      'placement.check placement check cad placement check placement check: versioned data preflight, explicit units, provenance and ownership; offline ledger or requested live comparison. version source records baseDir schema owner revision onExisting expectedRevision maxItems budgetMs inspectModel observed tolerance angleTolerance Required integer 1 (adapter format version). CSV/JSON path on the CLI host; mutually exclusive with records. Relative paths use baseDir (default CLI cwd). Inline array of records, mutually exclusive with source. Absolute CLI-host directory for source and model paths. Never interpreted on the Fusion host. Optional {recordsPath, columns, defaults, values, delimiter}. columns maps canonical field names to source dotted paths; values provides explicit enum/value maps. Nested CSV values are JSON. See docs/DATA_IMPORT.md. Required nonempty import ownership namespace for mutations. Required nonempty source revision for mutations; retained with SHA256 provenance. error (default), reuse (exact owned revision/content/state), update (owned prior revision with expectedRevision). Required prior owned revision for update; no adoption of unowned objects. Positive integer work/expansion bound, default 10000, maximum 100000. Positive integer native cooperative execution budget in milliseconds; default 120000. An in-flight SDK call cannot be cancelled; partial results require inspection. Checks only: true compares current Fusion state; otherwise checks supplied data offline without a backend. Optional check evidence: catalog {instances:[{id,item,parent}], identity?, revision?} or placement {poses:[{id,transform}], identity?,revision?}. Historical snapshot, not live proof. Check translation tolerance with units (default 0.001 mm). Check rotation tolerance with units (default 0.01 deg). version {"version":1,"owner":"example","revision":"r1","inspectModel":true,"records":[{"id":"plate:1","occurrence":"Plate:1","placement":{"frame":"parent","translation":["0 mm","0 mm","0 mm"],"rotation":[1,0,0,0,1,0,0,0,1]},"status":"CONFIRMED"}]} See docs/DATA_IMPORT.md for typed record schemas. Full data preflight precedes mutations; kernel failures can leave partial state and are never retried. Offline checks do not inspect Fusion. Neutral geometry is importedReference, poses are snapshots, parameters reuse native expressions. Missing evidence is unknown, not pass. No implicit save, scaling, source approval, material substitution or automatic downstream reference repair. placement check: versioned data preflight, explicit units, provenance and ownership; offline ledger or requested live comparison. placement check [--doc <name> --inspect-model true] --file <adapter.json> [--json] [--preview]',
    example: {
      version: 1,
      owner: "example",
      revision: "r1",
      inspectModel: true,
      records: [
        {
          id: "plate:1",
          occurrence: "Plate:1",
          placement: {
            frame: "parent",
            translation: ["0 mm", "0 mm", "0 mm"],
            rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
          },
          status: "CONFIRMED",
        },
      ],
    },
  },
  {
    item: {
      id: "cots.replace",
      kind: "operation",
      method: "cots replace",
      summary:
        "cots replace: versioned data preflight, explicit units, provenance and ownership; guarded document mutation.",
      implementation: "catalog-declared",
      service: "python:cots.replace",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "conditional",
        cloud: "unknown",
        requiredInputs: ["version"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/DATA_IMPORT.md for typed record schemas. Full data preflight precedes mutations; kernel failures can leave partial state and are never retried.",
        "Offline checks do not inspect Fusion. Neutral geometry is importedReference, poses are snapshots, parameters reuse native expressions. Missing evidence is unknown, not pass.",
        "No implicit save, scaling, source approval, material substitution or automatic downstream reference repair.",
      ],
    },
    searchText:
      'cots.replace cots replace cad cots replace cots replace: versioned data preflight, explicit units, provenance and ownership; guarded document mutation. version source records baseDir schema owner revision onExisting expectedRevision maxItems budgetMs inspectModel observed target model occurrencePolicy occurrences childrenPolicy datumMap impacts acceptInvalidation mass Required integer 1 (adapter format version). CSV/JSON path on the CLI host; mutually exclusive with records. Relative paths use baseDir (default CLI cwd). Inline array of records, mutually exclusive with source. Absolute CLI-host directory for source and model paths. Never interpreted on the Fusion host. Optional {recordsPath, columns, defaults, values, delimiter}. columns maps canonical field names to source dotted paths; values provides explicit enum/value maps. Nested CSV values are JSON. See docs/DATA_IMPORT.md. Required nonempty import ownership namespace for mutations. Required nonempty source revision for mutations; retained with SHA256 provenance. error (default), reuse (exact owned revision/content/state), update (owned prior revision with expectedRevision). Required prior owned revision for update; no adoption of unowned objects. Positive integer work/expansion bound, default 10000, maximum 100000. Positive integer native cooperative execution budget in milliseconds; default 120000. An in-flight SDK call cannot be cancelled; partial results require inspection. Checks only: true compares current Fusion state; otherwise checks supplied data offline without a backend. Optional check evidence: catalog {instances:[{id,item,parent}], identity?, revision?} or placement {poses:[{id,transform}], identity?,revision?}. Historical snapshot, not live proof. Owned catalog item ID to replace. Required {path,representation:vendor|envelope,source,status,revision?,sha256?}; native geometry, never scaled. all or selected; selected requires exact occurrence refs. Replacement invalidates geometry refs. Exact occurrence refs for selected policy. error (default) or preserve. Preserve separately cataloged child occurrences in world space; requires model.includedItems and rejects duplicate included children. Nonempty array {name,old,new}; old/new are complete local-to-component rigid transforms. Every datum must imply the same replacement transform. Required {matingParts,routings,refs,mass}; each {status:known|unknown,items:[],source?}. Missing evidence stays unknown. Exactly true acknowledges invalidated geometry refs and downstream checks; constrained/externally referenced targets remain blocked. Optional replacement mass evidence object; absent mass remains unknown, never zero. version {"version":1,"owner":"example","revision":"r2","expectedRevision":"r1","target":"sensor","model":{"path":"replacement.step","representation":"envelope","source":"Example only","status":"ESTIMATED"},"occurrencePolicy":"all","datumMap":[{"name":"mount","old":{"frame":"component","translation":["0 mm","0 mm","0 mm"],"rotation":[1,0,0,0,1,0,0,0,1]},"new":{"frame":"component","translation":["0 mm","0 mm","0 mm"],"rotation":[1,0,0,0,1,0,0,0,1]}}],"impacts":{"matingParts":{"status":"unknown","items":[]},"routings":{"status":"unknown","items":[]},"refs":{"status":"unknown","items":[]},"mass":{"status":"unknown","items":[]}},"acceptInvalidation":true} See docs/DATA_IMPORT.md for typed record schemas. Full data preflight precedes mutations; kernel failures can leave partial state and are never retried. Offline checks do not inspect Fusion. Neutral geometry is importedReference, poses are snapshots, parameters reuse native expressions. Missing evidence is unknown, not pass. No implicit save, scaling, source approval, material substitution or automatic downstream reference repair. cots replace: versioned data preflight, explicit units, provenance and ownership; guarded document mutation. cots replace --doc <name> --file <adapter.json> [--json] [--preview]',
    example: {
      version: 1,
      owner: "example",
      revision: "r2",
      expectedRevision: "r1",
      target: "sensor",
      model: {
        path: "replacement.step",
        representation: "envelope",
        source: "Example only",
        status: "ESTIMATED",
      },
      occurrencePolicy: "all",
      datumMap: [
        {
          name: "mount",
          old: {
            frame: "component",
            translation: ["0 mm", "0 mm", "0 mm"],
            rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
          },
          new: {
            frame: "component",
            translation: ["0 mm", "0 mm", "0 mm"],
            rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
          },
        },
      ],
      impacts: {
        matingParts: { status: "unknown", items: [] },
        routings: { status: "unknown", items: [] },
        refs: { status: "unknown", items: [] },
        mass: { status: "unknown", items: [] },
      },
      acceptInvalidation: true,
    },
  },
  {
    item: {
      id: "sketch.profile-file",
      kind: "operation",
      method: "sketch profile-file",
      summary:
        "sketch.profile-file: bounded native curve operation with explicit sample provenance (GM07 v1).",
      implementation: "catalog-declared",
      service: "python:sketch.profile-file",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "schemaVersion",
          "sketch",
          "frame",
          "columns",
          "units",
          "plane",
          "closed",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/GM07.md. Imported coordinates are importedReference; offsets retain native expressions/references. Native acceptance pending; sampled checks do not certify global regularity.",
      ],
    },
    searchText:
      'sketch.profile-file sketch profile-file cad sketch profile-file sketch.profile-file: bounded native curve operation with explicit sample provenance (GM07 v1). schemaVersion sketch frame tolerance maxSamples budgetMs source records baseDir format columns recordsPath delimiter units plane closed winding interpolation revision Required 1. Existing native sketch reference. Required sketch: coordinates in the selected sketch frame. Positive length, default 0.001 mm; closure and stroke tolerance. Integer 2..10000, default 2000. Bounds input and native strokes. Integer 1..120000, default 10000; cooperative budget, cannot interrupt SDK calls. CLI-host CSV/JSON path, exclusive with records. Inline sample records. Absolute source directory; default CLI cwd. Never parsed in Fusion. csv or json; inferred from source suffix if omitted. Exact mapping {x,y}, {x,y,z}, or {angle,radius}; optional loop/status. Values are source field names or array indexes. Optional dotted JSON path to record array. CSV delimiter, default comma. Required {length:mm|cm|m|in|ft, angle?:deg|rad}. Unit-bearing cells override column units. Required sketchXY: XY/polar are local; XYZ must have z within tolerance (no implicit projection). Required boolean. Closed data must already repeat the first endpoint within tolerance; never adds a missing chord. preserve (default), cw, ccw. Orientation requests require closed loops. lines (default) or spline. Native interpolating fit, not smoothing. Optional source revision retained in provenance. schemaVersion sketch frame columns units plane closed {"schemaVersion":1,"sketch":"Profile","frame":"sketch","plane":"sketchXY","columns":{"x":"x","y":"y"},"units":{"length":"mm"},"closed":false,"records":[{"x":0,"y":0},{"x":10,"y":5}]} See docs/GM07.md. Imported coordinates are importedReference; offsets retain native expressions/references. Native acceptance pending; sampled checks do not certify global regularity. sketch.profile-file: bounded native curve operation with explicit sample provenance (GM07 v1).',
    example: {
      schemaVersion: 1,
      sketch: "Profile",
      frame: "sketch",
      plane: "sketchXY",
      columns: { x: "x", y: "y" },
      units: { length: "mm" },
      closed: false,
      records: [
        { x: 0, y: 0 },
        { x: 10, y: 5 },
      ],
    },
  },
  {
    item: {
      id: "curve.fit",
      kind: "operation",
      method: "curve fit",
      summary:
        "curve.fit: bounded native curve operation with explicit sample provenance (GM07 v1).",
      implementation: "catalog-declared",
      service: "python:curve.fit",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "schemaVersion",
          "sketch",
          "frame",
          "columns",
          "units",
          "plane",
          "closed",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/GM07.md. Imported coordinates are importedReference; offsets retain native expressions/references. Native acceptance pending; sampled checks do not certify global regularity.",
      ],
    },
    searchText:
      'curve.fit curve fit cad curve fit curve.fit: bounded native curve operation with explicit sample provenance (GM07 v1). schemaVersion sketch frame tolerance maxSamples budgetMs source records baseDir format columns recordsPath delimiter units plane closed winding interpolation revision Required 1. Existing native sketch reference. Required sketch: coordinates in the selected sketch frame. Positive length, default 0.001 mm; closure and stroke tolerance. Integer 2..10000, default 2000. Bounds input and native strokes. Integer 1..120000, default 10000; cooperative budget, cannot interrupt SDK calls. CLI-host CSV/JSON path, exclusive with records. Inline sample records. Absolute source directory; default CLI cwd. Never parsed in Fusion. csv or json; inferred from source suffix if omitted. Exact mapping {x,y}, {x,y,z}, or {angle,radius}; optional loop/status. Values are source field names or array indexes. Optional dotted JSON path to record array. CSV delimiter, default comma. Required {length:mm|cm|m|in|ft, angle?:deg|rad}. Unit-bearing cells override column units. Required sketchXY: XY/polar are local; XYZ must have z within tolerance (no implicit projection). Required boolean. Closed data must already repeat the first endpoint within tolerance; never adds a missing chord. preserve (default), cw, ccw. Orientation requests require closed loops. lines (default) or spline. Native interpolating fit, not smoothing. Optional source revision retained in provenance. schemaVersion sketch frame columns units plane closed {"schemaVersion":1,"sketch":"Profile","frame":"sketch","plane":"sketchXY","columns":{"x":"x","y":"y"},"units":{"length":"mm"},"closed":false,"records":[{"x":0,"y":0},{"x":10,"y":5}]} See docs/GM07.md. Imported coordinates are importedReference; offsets retain native expressions/references. Native acceptance pending; sampled checks do not certify global regularity. curve.fit: bounded native curve operation with explicit sample provenance (GM07 v1).',
    example: {
      schemaVersion: 1,
      sketch: "Profile",
      frame: "sketch",
      plane: "sketchXY",
      columns: { x: "x", y: "y" },
      units: { length: "mm" },
      closed: false,
      records: [
        { x: 0, y: 0 },
        { x: 10, y: 5 },
      ],
    },
  },
  {
    item: {
      id: "curve.inspect",
      kind: "operation",
      method: "curve inspect",
      summary:
        "curve.inspect: bounded native curve operation with explicit sample provenance (GM07 v1).",
      implementation: "catalog-declared",
      service: "python:curve.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "sketch", "frame", "entities"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/GM07.md. Imported coordinates are importedReference; offsets retain native expressions/references. Native acceptance pending; sampled checks do not certify global regularity.",
      ],
    },
    searchText:
      'curve.inspect curve inspect cad curve inspect curve.inspect: bounded native curve operation with explicit sample provenance (GM07 v1). schemaVersion sketch frame tolerance maxSamples budgetMs entities Required 1. Existing native sketch reference. Required sketch: coordinates in the selected sketch frame. Positive length, default 0.001 mm; closure and stroke tolerance. Integer 2..10000, default 2000. Bounds input and native strokes. Integer 1..120000, default 10000; cooperative budget, cannot interrupt SDK calls. Nonempty native sketch curve refs, in flow order. schemaVersion sketch frame entities {"schemaVersion":1,"sketch":"Profile","frame":"sketch","entities":[{"token":"curve-token"}]} See docs/GM07.md. Imported coordinates are importedReference; offsets retain native expressions/references. Native acceptance pending; sampled checks do not certify global regularity. curve.inspect: bounded native curve operation with explicit sample provenance (GM07 v1).',
    example: {
      schemaVersion: 1,
      sketch: "Profile",
      frame: "sketch",
      entities: [{ token: "curve-token" }],
    },
  },
  {
    item: {
      id: "curve.offset",
      kind: "operation",
      method: "curve offset",
      summary:
        "curve.offset: bounded native curve operation with explicit sample provenance (GM07 v1).",
      implementation: "catalog-declared",
      service: "python:curve.offset",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "schemaVersion",
          "sketch",
          "frame",
          "entities",
          "distance",
          "side",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/GM07.md. Imported coordinates are importedReference; offsets retain native expressions/references. Native acceptance pending; sampled checks do not certify global regularity.",
      ],
    },
    searchText:
      'curve.offset curve offset cad curve offset curve.offset: bounded native curve operation with explicit sample provenance (GM07 v1). schemaVersion sketch frame tolerance maxSamples budgetMs entities distance side Required 1. Existing native sketch reference. Required sketch: coordinates in the selected sketch frame. Positive length, default 0.001 mm; closure and stroke tolerance. Integer 2..10000, default 2000. Bounds input and native strokes. Integer 1..120000, default 10000; cooperative budget, cannot interrupt SDK calls. Nonempty native sketch curve refs, in flow order. Positive length expression retained in native offset parameter. left or right relative to SDK flow; circles/ellipses flow counterclockwise. schemaVersion sketch frame entities distance side {"schemaVersion":1,"sketch":"Profile","frame":"sketch","entities":[{"token":"curve-token"}],"distance":"1 mm","side":"right"} See docs/GM07.md. Imported coordinates are importedReference; offsets retain native expressions/references. Native acceptance pending; sampled checks do not certify global regularity. curve.offset: bounded native curve operation with explicit sample provenance (GM07 v1).',
    example: {
      schemaVersion: 1,
      sketch: "Profile",
      frame: "sketch",
      entities: [{ token: "curve-token" }],
      distance: "1 mm",
      side: "right",
    },
  },
  {
    item: {
      id: "curve.offset-edit",
      kind: "operation",
      method: "curve offset-edit",
      summary:
        "curve.offset-edit: edit the native offset dimension expression of an existing curve offset (GM07 v1).",
      implementation: "catalog-declared",
      service: "python:curve.offset-edit",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "parameter", "distance"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/GM07.md. The native offset dimension must still exist; a deleted dimension cannot be edited. The expression is retained by Fusion and can reference other parameters.",
      ],
    },
    searchText:
      'curve.offset-edit curve offset-edit cad curve offset-edit curve.offset-edit: edit the native offset dimension expression of an existing curve offset (GM07 v1). schemaVersion frame parameter distance Required 1. Required sketch. Native offset dimension parameter name (e.g. d203) or {token,name,kind:"parameter"} reference. New length expression for the native offset dimension; the sign preserves the offset side. schemaVersion frame parameter distance {"schemaVersion":1,"frame":"sketch","parameter":"d203","distance":"8 mm"} See docs/GM07.md. The native offset dimension must still exist; a deleted dimension cannot be edited. The expression is retained by Fusion and can reference other parameters. curve.offset-edit: edit the native offset dimension expression of an existing curve offset (GM07 v1).',
    example: {
      schemaVersion: 1,
      frame: "sketch",
      parameter: "d203",
      distance: "8 mm",
    },
  },
  {
    item: {
      id: "surface.patch",
      kind: "operation",
      method: "surface patch",
      summary:
        "Native surface patch with explicit availability and measured-evidence limits (GM08 v1).",
      implementation: "catalog-declared",
      service: "python:surface.patch",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "boundary"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/SURFACE.md. Native acceptance pending. Continuity labels on creation are requested conditions, not measurements. No automatic retry/rollback or inferred styling.",
      ],
    },
    searchText:
      'surface.patch surface patch cad surface patch Native surface patch with explicit availability and measured-evidence limits (GM08 v1). schemaVersion frame representation name onExisting protected maxItems budgetMs boundary interior continuity weight reverse Required 1. Required component; native refs in the selected component only. native (default); unsupported installed SDK returns blocked, never substitutes geometry. Optional unique feature name; collisions fail. error only (default). Optional body/face/edge refs. Conservative whole-body exclusion for modifying operations. Integer 1..10000, default 1000. Integer 1..120000, default 10000; cooperative only. Profile ref or existing path descriptor {kind:path,curves,chain:none}; closed boundary required. Optional curves/points/path descriptors to interpolate. G0 (default), G1, G2; G1/G2 require BRep boundary, never silently applied to sketch curves. Positive numeric continuity weight, default 0.5. Flip continuity direction; boolean. schemaVersion frame boundary {"schemaVersion":1,"frame":"component","boundary":{"kind":"profile","sketch":"Section","index":0}} See docs/SURFACE.md. Native acceptance pending. Continuity labels on creation are requested conditions, not measurements. No automatic retry/rollback or inferred styling. Native surface patch with explicit availability and measured-evidence limits (GM08 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      boundary: { kind: "profile", sketch: "Section", index: 0 },
    },
  },
  {
    item: {
      id: "surface.stitch",
      kind: "operation",
      method: "surface stitch",
      summary:
        "Native surface stitch with explicit availability and measured-evidence limits (GM08 v1).",
      implementation: "catalog-declared",
      service: "python:surface.stitch",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "bodies", "tolerance"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/SURFACE.md. Native acceptance pending. Continuity labels on creation are requested conditions, not measurements. No automatic retry/rollback or inferred styling.",
      ],
    },
    searchText:
      'surface.stitch surface stitch cad surface stitch Native surface stitch with explicit availability and measured-evidence limits (GM08 v1). schemaVersion frame representation name onExisting protected maxItems budgetMs bodies tolerance expectSolid Required 1. Required component; native refs in the selected component only. native (default); unsupported installed SDK returns blocked, never substitutes geometry. Optional unique feature name; collisions fail. error only (default). Optional body/face/edge refs. Conservative whole-body exclusion for modifying operations. Integer 1..10000, default 1000. Integer 1..120000, default 10000; cooperative only. Nonempty open surface body refs. Required positive length expression. Optional boolean; verify actual resulting bodies. schemaVersion frame bodies tolerance {"schemaVersion":1,"frame":"component","bodies":["SurfaceA","SurfaceB"],"tolerance":"0.01 mm"} See docs/SURFACE.md. Native acceptance pending. Continuity labels on creation are requested conditions, not measurements. No automatic retry/rollback or inferred styling. Native surface stitch with explicit availability and measured-evidence limits (GM08 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      bodies: ["SurfaceA", "SurfaceB"],
      tolerance: "0.01 mm",
    },
  },
  {
    item: {
      id: "surface.trim",
      kind: "operation",
      method: "surface trim",
      summary:
        "Native surface trim with explicit availability and measured-evidence limits (GM08 v1).",
      implementation: "catalog-declared",
      service: "python:surface.trim",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "tool", "mode"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/SURFACE.md. Native acceptance pending. Continuity labels on creation are requested conditions, not measurements. No automatic retry/rollback or inferred styling.",
      ],
    },
    searchText:
      'surface.trim surface trim cad surface trim Native surface trim with explicit availability and measured-evidence limits (GM08 v1). schemaVersion frame representation name onExisting protected maxItems budgetMs tool mode plan removeCells Required 1. Required component; native refs in the selected component only. native (default); unsupported installed SDK returns blocked, never substitutes geometry. Optional unique feature name; collisions fail. error only (default). Optional body/face/edge refs. Conservative whole-body exclusion for modifying operations. Integer 1..10000, default 1000. Integer 1..120000, default 10000; cooperative only. Surface body, face, construction plane, or sketch curve ref. plan or apply. Planning starts native partial compute and always cancels it; not read-only. Required for apply: exact returned plan containing document identity, cells and tool. Apply: nonempty unique indexes into the verified plan; selected cells are removed. schemaVersion frame tool mode {"schemaVersion":1,"frame":"component","tool":"XZ","mode":"plan"} See docs/SURFACE.md. Native acceptance pending. Continuity labels on creation are requested conditions, not measurements. No automatic retry/rollback or inferred styling. Native surface trim with explicit availability and measured-evidence limits (GM08 v1).',
    example: { schemaVersion: 1, frame: "component", tool: "XZ", mode: "plan" },
  },
  {
    item: {
      id: "surface.extend",
      kind: "operation",
      method: "surface extend",
      summary:
        "Native surface extend with explicit availability and measured-evidence limits (GM08 v1).",
      implementation: "catalog-declared",
      service: "python:surface.extend",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "edges", "distance"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/SURFACE.md. Native acceptance pending. Continuity labels on creation are requested conditions, not measurements. No automatic retry/rollback or inferred styling.",
      ],
    },
    searchText:
      'surface.extend surface extend cad surface extend Native surface extend with explicit availability and measured-evidence limits (GM08 v1). schemaVersion frame representation name onExisting protected maxItems budgetMs edges distance type tangentChain Required 1. Required component; native refs in the selected component only. native (default); unsupported installed SDK returns blocked, never substitutes geometry. Optional unique feature name; collisions fail. error only (default). Optional body/face/edge refs. Conservative whole-body exclusion for modifying operations. Integer 1..10000, default 1000. Integer 1..120000, default 10000; cooperative only. Outer edge refs from one open body. Required length expression; positive except perpendicular may be negative. natural (default), tangent, perpendicular. Boolean, default false; true incompatible with protected zones. schemaVersion frame edges distance {"schemaVersion":1,"frame":"component","edges":[{"token":"edge-token"}],"distance":"2 mm"} See docs/SURFACE.md. Native acceptance pending. Continuity labels on creation are requested conditions, not measurements. No automatic retry/rollback or inferred styling. Native surface extend with explicit availability and measured-evidence limits (GM08 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      edges: [{ token: "edge-token" }],
      distance: "2 mm",
    },
  },
  {
    item: {
      id: "surface.offset",
      kind: "operation",
      method: "surface offset",
      summary:
        "Native surface offset with explicit availability and measured-evidence limits (GM08 v1).",
      implementation: "catalog-declared",
      service: "python:surface.offset",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "faces", "distance"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/SURFACE.md. Native acceptance pending. Continuity labels on creation are requested conditions, not measurements. No automatic retry/rollback or inferred styling.",
      ],
    },
    searchText:
      'surface.offset surface offset cad surface offset Native surface offset with explicit availability and measured-evidence limits (GM08 v1). schemaVersion frame representation name onExisting protected maxItems budgetMs faces distance tangentChain Required 1. Required component; native refs in the selected component only. native (default); unsupported installed SDK returns blocked, never substitutes geometry. Optional unique feature name; collisions fail. error only (default). Optional body/face/edge refs. Conservative whole-body exclusion for modifying operations. Integer 1..10000, default 1000. Integer 1..120000, default 10000; cooperative only. Nonempty face refs. Required signed length expression; positive follows face normal, zero copies. Boolean, default false; true incompatible with protected zones. schemaVersion frame faces distance {"schemaVersion":1,"frame":"component","faces":[{"token":"face-token"}],"distance":"1 mm"} See docs/SURFACE.md. Native acceptance pending. Continuity labels on creation are requested conditions, not measurements. No automatic retry/rollback or inferred styling. Native surface offset with explicit availability and measured-evidence limits (GM08 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      faces: [{ token: "face-token" }],
      distance: "1 mm",
    },
  },
  {
    item: {
      id: "surface.check",
      kind: "operation",
      method: "surface check",
      summary:
        "Native surface check with explicit availability and measured-evidence limits (GM08 v1).",
      implementation: "catalog-declared",
      service: "python:surface.check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "bodies"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/SURFACE.md. Native acceptance pending. Continuity labels on creation are requested conditions, not measurements. No automatic retry/rollback or inferred styling.",
      ],
    },
    searchText:
      'surface.check surface check cad surface check Native surface check with explicit availability and measured-evidence limits (GM08 v1). schemaVersion frame representation name onExisting protected maxItems budgetMs bodies expectSolid expectClosed allowedOpenEdges seams samples tolerance angleTolerance curvatureTolerance Required 1. Required component; native refs in the selected component only. native (default); unsupported installed SDK returns blocked, never substitutes geometry. Optional unique feature name; collisions fail. error only (default). Optional body/face/edge refs. Conservative whole-body exclusion for modifying operations. Integer 1..10000, default 1000. Integer 1..120000, default 10000; cooperative only. Nonempty body refs. Optional expected solid status. Optional boolean: compare free-edge absence. Explicit permitted free edge refs when expectClosed:true. Optional [{edgeA,faceA,edgeB,faceB,reverse?}] for measured G0/G1/G2; faces must use specified edges. Integer 2..1001, default 17 per seam, at equal arc-length fractions. Positive seam distance tolerance; default 0.001 mm. Positive angle; default 0.1 deg. Positive numeric value with 1/cm units, default 0.001 1/cm. Frobenius norm of world curvature tensor difference. schemaVersion frame bodies {"schemaVersion":1,"frame":"component","bodies":["SurfaceA"]} See docs/SURFACE.md. Native acceptance pending. Continuity labels on creation are requested conditions, not measurements. No automatic retry/rollback or inferred styling. Native surface check with explicit availability and measured-evidence limits (GM08 v1).',
    example: { schemaVersion: 1, frame: "component", bodies: ["SurfaceA"] },
  },
  {
    item: {
      id: "curve.helix",
      kind: "operation",
      method: "curve helix",
      summary:
        "Generate a real helical centerline (BRep recipe, never native Coil) with optional section sweep (GM12 v1).",
      implementation: "catalog-declared",
      service: "python:curve.helix",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "radius"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Sampled helix plus fitted NURBS recipe; native Coil is never claimed.",
        "Native persistent 3D helical path insertion is a declared gap; see docs/HELIX_SPRING.md.",
      ],
    },
    searchText:
      'curve.helix curve helix cad curve helix Generate a real helical centerline (BRep recipe, never native Coil) with optional section sweep (GM12 v1). schemaVersion frame radius axis pitch turns height hand startPhase tolerance maxSamples representation section name operation Required 1. Required component. Positive helix radius length expression. Optional axis {origin:[x,y,z],direction:[x,y,z]} or native axis/edge ref; default +Z at origin. Positive length expression; exclusive with height. Positive number of turns; required with height when pitch is omitted. Positive total axial length expression; exclusive with pitch. right (default) or left. Angular expression, default 0 deg. Positive curve tolerance length, default 0.01 mm. Integer 4..100000, default 10000. recipe (default) or native (blocked; no persistent helix feature API). Optional profile ref to sweep along the generated helix. Optional feature name. newBody, join, cut or intersect. schemaVersion frame radius {"schemaVersion":1,"frame":"component","radius":"4 mm","pitch":"5.75 mm","turns":8,"hand":"right","startPhase":"0 deg","tolerance":"0.01 mm"} Sampled helix plus fitted NURBS recipe; native Coil is never claimed. Native persistent 3D helical path insertion is a declared gap; see docs/HELIX_SPRING.md. Generate a real helical centerline (BRep recipe, never native Coil) with optional section sweep (GM12 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      radius: "4 mm",
      pitch: "5.75 mm",
      turns: 8,
      hand: "right",
      startPhase: "0 deg",
      tolerance: "0.01 mm",
    },
  },
  {
    item: {
      id: "shape.spring",
      kind: "operation",
      method: "shape spring",
      summary:
        "Generate spring geometry (helix + wire section) with wire length, mass, solid height and stiffness; ground/plain ends are recipe representations only (GM12 v1).",
      implementation: "catalog-declared",
      service: "python:shape.spring",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "schemaVersion",
          "frame",
          "name",
          "wireDiameter",
          "meanDiameter",
          "activeCoils",
          "totalCoils",
          "freeLength",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Recipe is not atomic.",
        "Ground-end geometry and the wire-section sweep require a persistent native 3D helical path (declared gap); see docs/HELIX_SPRING.md.",
      ],
    },
    searchText:
      'shape.spring shape spring cad shape spring Generate spring geometry (helix + wire section) with wire length, mass, solid height and stiffness; ground/plain ends are recipe representations only (GM12 v1). schemaVersion frame wireDiameter meanDiameter activeCoils totalCoils freeLength shearModulus density material endStyle transition hand installedLength compressedLength deflection guide name operation section Required 1. Required component. Positive wire diameter length expression. Positive mean coil diameter length expression, strictly greater than wireDiameter. Positive number of active coils; drives stiffness. Positive number of total coils; drives mass and solid height (>= activeCoils). Positive free length expression, strictly greater than solid height. Unit-bearing pressure quantity (N/mm^2, MPa, GPa, ...); default 79000 MPa. Unit-bearing density quantity (kg/m^3, g/cm^3, ...); default 7850 kg/m^3. Optional material name retained as provenance only. plain (default), ground or open; ground/plain ends are recipe representations only, no native end-coil geometry is cut or generated. Optional transition description between active and end coils. right (default) or left. Optional installed (rest) length expression. Optional compressed (cocked) length expression. Optional deflection expression, exclusive with compressedLength. Optional {kind:rod|tube,diameter} guide clearance check. Optional feature name (shape spring only). newBody, join, cut or intersect. Optional profile ref override for the wire section. schemaVersion frame name wireDiameter meanDiameter activeCoils totalCoils freeLength {"schemaVersion":1,"frame":"component","name":"Spring","wireDiameter":"0.5 mm","meanDiameter":"8 mm","activeCoils":6,"totalCoils":8,"freeLength":"35 mm","endStyle":"ground","hand":"right"} Recipe is not atomic. Ground-end geometry and the wire-section sweep require a persistent native 3D helical path (declared gap); see docs/HELIX_SPRING.md. Generate spring geometry (helix + wire section) with wire length, mass, solid height and stiffness; ground/plain ends are recipe representations only (GM12 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      name: "Spring",
      wireDiameter: "0.5 mm",
      meanDiameter: "8 mm",
      activeCoils: 6,
      totalCoils: 8,
      freeLength: "35 mm",
      endStyle: "ground",
      hand: "right",
    },
  },
  {
    item: {
      id: "spring.evaluate",
      kind: "operation",
      method: "spring evaluate",
      summary:
        "Evaluate spring stiffness, forces, energy, wire length, mass and solid height (GM12 v1).",
      implementation: "catalog-declared",
      service: "python:spring.evaluate",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "schemaVersion",
          "frame",
          "wireDiameter",
          "meanDiameter",
          "activeCoils",
          "totalCoils",
          "freeLength",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Linear spring model; no buckling or fatigue.",
        "Active coils drive stiffness; total coils drive mass and solid height.",
      ],
    },
    searchText:
      'spring.evaluate spring evaluate cad spring evaluate Evaluate spring stiffness, forces, energy, wire length, mass and solid height (GM12 v1). schemaVersion frame wireDiameter meanDiameter activeCoils totalCoils freeLength shearModulus density material endStyle transition hand installedLength compressedLength deflection guide name operation section Required 1. Required component. Positive wire diameter length expression. Positive mean coil diameter length expression, strictly greater than wireDiameter. Positive number of active coils; drives stiffness. Positive number of total coils; drives mass and solid height (>= activeCoils). Positive free length expression, strictly greater than solid height. Unit-bearing pressure quantity (N/mm^2, MPa, GPa, ...); default 79000 MPa. Unit-bearing density quantity (kg/m^3, g/cm^3, ...); default 7850 kg/m^3. Optional material name retained as provenance only. plain (default), ground or open; ground/plain ends are recipe representations only, no native end-coil geometry is cut or generated. Optional transition description between active and end coils. right (default) or left. Optional installed (rest) length expression. Optional compressed (cocked) length expression. Optional deflection expression, exclusive with compressedLength. Optional {kind:rod|tube,diameter} guide clearance check. Optional feature name (shape spring only). newBody, join, cut or intersect. Optional profile ref override for the wire section. schemaVersion frame wireDiameter meanDiameter activeCoils totalCoils freeLength {"schemaVersion":1,"frame":"component","wireDiameter":"0.5 mm","meanDiameter":"8 mm","activeCoils":6,"totalCoils":8,"freeLength":"35 mm","shearModulus":"77000 N/mm^2","density":"7850 kg/m^3","installedLength":"27 mm","compressedLength":"17 mm"} Linear spring model; no buckling or fatigue. Active coils drive stiffness; total coils drive mass and solid height. Evaluate spring stiffness, forces, energy, wire length, mass and solid height (GM12 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      wireDiameter: "0.5 mm",
      meanDiameter: "8 mm",
      activeCoils: 6,
      totalCoils: 8,
      freeLength: "35 mm",
      shearModulus: "77000 N/mm^2",
      density: "7850 kg/m^3",
      installedLength: "27 mm",
      compressedLength: "17 mm",
    },
  },
  {
    item: {
      id: "spring.configure",
      kind: "operation",
      method: "spring configure",
      summary:
        "Configure installed/compressed spring state with guide, solid-height and material-volume checks (GM12 v1).",
      implementation: "catalog-declared",
      service: "python:spring.configure",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "schemaVersion",
          "frame",
          "wireDiameter",
          "meanDiameter",
          "activeCoils",
          "totalCoils",
          "freeLength",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Compressed config below solid height fails (material volume would change silently).",
        "No buckling/fatigue/lateral-stability certification.",
      ],
    },
    searchText:
      'spring.configure spring configure cad spring configure Configure installed/compressed spring state with guide, solid-height and material-volume checks (GM12 v1). schemaVersion frame wireDiameter meanDiameter activeCoils totalCoils freeLength shearModulus density material endStyle transition hand installedLength compressedLength deflection guide name operation section Required 1. Required component. Positive wire diameter length expression. Positive mean coil diameter length expression, strictly greater than wireDiameter. Positive number of active coils; drives stiffness. Positive number of total coils; drives mass and solid height (>= activeCoils). Positive free length expression, strictly greater than solid height. Unit-bearing pressure quantity (N/mm^2, MPa, GPa, ...); default 79000 MPa. Unit-bearing density quantity (kg/m^3, g/cm^3, ...); default 7850 kg/m^3. Optional material name retained as provenance only. plain (default), ground or open; ground/plain ends are recipe representations only, no native end-coil geometry is cut or generated. Optional transition description between active and end coils. right (default) or left. Optional installed (rest) length expression. Optional compressed (cocked) length expression. Optional deflection expression, exclusive with compressedLength. Optional {kind:rod|tube,diameter} guide clearance check. Optional feature name (shape spring only). newBody, join, cut or intersect. Optional profile ref override for the wire section. schemaVersion frame wireDiameter meanDiameter activeCoils totalCoils freeLength {"schemaVersion":1,"frame":"component","wireDiameter":"0.5 mm","meanDiameter":"8 mm","activeCoils":6,"totalCoils":8,"freeLength":"35 mm","shearModulus":"77000 N/mm^2","installedLength":"27 mm","compressedLength":"17 mm","guide":{"kind":"rod","diameter":"7.4 mm"}} Compressed config below solid height fails (material volume would change silently). No buckling/fatigue/lateral-stability certification. Configure installed/compressed spring state with guide, solid-height and material-volume checks (GM12 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      wireDiameter: "0.5 mm",
      meanDiameter: "8 mm",
      activeCoils: 6,
      totalCoils: 8,
      freeLength: "35 mm",
      shearModulus: "77000 N/mm^2",
      installedLength: "27 mm",
      compressedLength: "17 mm",
      guide: { kind: "rod", diameter: "7.4 mm" },
    },
  },
  {
    item: {
      id: "thread.catalog",
      kind: "operation",
      method: "thread catalog",
      summary:
        "List and query a curated ISO metric coarse thread table with pitch/minor diameters and lead (GM13 v1).",
      implementation: "catalog-declared",
      service: "python:thread.catalog",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Curated subset, not the full installed Fusion table.",
        "lead = starts * pitch; turns-per-length is a separate quantity.",
      ],
    },
    searchText:
      'thread.catalog thread catalog cad thread catalog List and query a curated ISO metric coarse thread table with pitch/minor diameters and lead (GM13 v1). schemaVersion frame system query starts Required 1. Required component. iso-metric-coarse (only curated table available). Optional exact designation filter (e.g. M10). Optional positive integer of starts applied to lead. schemaVersion frame {"schemaVersion":1,"frame":"component","system":"iso-metric-coarse","query":"M10"} Curated subset, not the full installed Fusion table. lead = starts * pitch; turns-per-length is a separate quantity. List and query a curated ISO metric coarse thread table with pitch/minor diameters and lead (GM13 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      system: "iso-metric-coarse",
      query: "M10",
    },
  },
  {
    item: {
      id: "thread.custom-profile",
      kind: "operation",
      method: "thread custom-profile",
      summary:
        "Define and validate a custom (non-tabular) thread profile with computed lead and depth (GM13 v1).",
      implementation: "catalog-declared",
      service: "python:thread.custom-profile",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "majorDiameter", "pitch"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Custom profile is a BRep recipe, never a native tabular thread or visual texture.",
      ],
    },
    searchText:
      'thread.custom-profile thread custom-profile cad thread custom-profile Define and validate a custom (non-tabular) thread profile with computed lead and depth (GM13 v1). schemaVersion frame majorDiameter minorDiameter pitchDiameter pitch starts hand flankAngle rootShape length runout clearance Required 1. Required component. Positive major diameter length expression. Positive minor diameter length expression, exclusive with pitchDiameter. Positive pitch diameter length expression, exclusive with minorDiameter. Positive thread pitch length expression. Positive integer number of starts; lead = starts * pitch. right (default) or left. Flank angle expression, default 60 deg. flat (default) or rounded. Optional threaded length expression. Optional runout length expression, default 0. Optional clearance length expression, default 0. schemaVersion frame majorDiameter pitch {"schemaVersion":1,"frame":"component","majorDiameter":"10 mm","pitch":"1.5 mm","starts":1,"hand":"right","flankAngle":"60 deg","rootShape":"flat","length":"20 mm","runout":"1.5 mm","clearance":"0.1 mm"} Custom profile is a BRep recipe, never a native tabular thread or visual texture. Define and validate a custom (non-tabular) thread profile with computed lead and depth (GM13 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      majorDiameter: "10 mm",
      pitch: "1.5 mm",
      starts: 1,
      hand: "right",
      flankAngle: "60 deg",
      rootShape: "flat",
      length: "20 mm",
      runout: "1.5 mm",
      clearance: "0.1 mm",
    },
  },
  {
    item: {
      id: "thread.pair-check",
      kind: "operation",
      method: "thread pair-check",
      summary:
        "Check external/internal thread pair fit, cross-section, lead and engagement depth (GM13 v1).",
      implementation: "catalog-declared",
      service: "python:thread.pair-check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "external", "internal"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Lead and starts must both match; lead equality alone is not enough.",
        "Geometric fit check, not a torque/preload or sealing certification.",
      ],
    },
    searchText:
      'thread.pair-check thread pair-check cad thread pair-check Check external/internal thread pair fit, cross-section, lead and engagement depth (GM13 v1). schemaVersion frame external internal tolerance Required 1. Required component. External (bolt) thread profile: majorDiameter, pitch, minorDiameter?|pitchDiameter?, starts?, hand?. Internal (nut) thread profile with the same shape. Lead match tolerance, default 0.01 mm. schemaVersion frame external internal {"schemaVersion":1,"frame":"component","external":{"majorDiameter":"10 mm","minorDiameter":"8.16 mm","pitch":"1.5 mm","starts":1,"hand":"right"},"internal":{"majorDiameter":"10 mm","minorDiameter":"8.38 mm","pitch":"1.5 mm","starts":1,"hand":"right"}} Lead and starts must both match; lead equality alone is not enough. Geometric fit check, not a torque/preload or sealing certification. Check external/internal thread pair fit, cross-section, lead and engagement depth (GM13 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      external: {
        majorDiameter: "10 mm",
        minorDiameter: "8.16 mm",
        pitch: "1.5 mm",
        starts: 1,
        hand: "right",
      },
      internal: {
        majorDiameter: "10 mm",
        minorDiameter: "8.38 mm",
        pitch: "1.5 mm",
        starts: 1,
        hand: "right",
      },
    },
  },
  {
    item: {
      id: "cam.profile",
      kind: "operation",
      method: "cam profile",
      summary:
        "Compute pitch and roller working profiles (normal offset), pressure angle and curvature from a rise law (GM14 v1).",
      implementation: "catalog-declared",
      service: "python:cam.profile",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "rise"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Rise-only sources stay open; no chord closure or eccentric substitution.",
        "Normal offset, never radial substitution.",
      ],
    },
    searchText:
      'cam.profile cam profile cad cam profile Compute pitch and roller working profiles (normal offset), pressure angle and curvature from a rise law (GM14 v1). schemaVersion frame rise baseRadius rollerRadius followerLine phase direction minimumCurvatureRadius maximumPressureAngle release dwell returnLaw followerCoupling Required 1. Required component. Rise description: {law:halfCosine,lift,angle} or {samples:[{angle,lift},...]}. Base circle radius length expression, default 15 mm. Roller radius length expression, default 5 mm. Follower direction as three unitless numbers, default [0,1,0] (+Y). Rotation angle expression applied to align the follower, default 0 deg. ccw (default) or cw. Optional required minimum pitch curvature radius (cam evaluate). Optional maximum pressure angle expression (cam evaluate). Optional explicit release law; omitted means unresolved. Optional explicit dwell law; omitted means unresolved. Optional explicit return law (cam cycle-check). Optional spring-return, force-closed or form-closed. schemaVersion frame rise {"schemaVersion":1,"frame":"component","baseRadius":"15 mm","rollerRadius":"5 mm","rise":{"law":"halfCosine","lift":"10 mm","angle":"240 deg"},"followerLine":[0,1,0],"phase":"0 deg","direction":"ccw"} Rise-only sources stay open; no chord closure or eccentric substitution. Normal offset, never radial substitution. Compute pitch and roller working profiles (normal offset), pressure angle and curvature from a rise law (GM14 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      baseRadius: "15 mm",
      rollerRadius: "5 mm",
      rise: { law: "halfCosine", lift: "10 mm", angle: "240 deg" },
      followerLine: [0, 1, 0],
      phase: "0 deg",
      direction: "ccw",
    },
  },
  {
    item: {
      id: "cam.evaluate",
      kind: "operation",
      method: "cam evaluate",
      summary:
        "Evaluate pressure angle and pitch curvature against declared limits (GM14 v1).",
      implementation: "catalog-declared",
      service: "python:cam.evaluate",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "rise"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Evaluated against declared limits; missing limits are notEvaluated.",
      ],
    },
    searchText:
      'cam.evaluate cam evaluate cad cam evaluate Evaluate pressure angle and pitch curvature against declared limits (GM14 v1). schemaVersion frame rise baseRadius rollerRadius followerLine phase direction minimumCurvatureRadius maximumPressureAngle release dwell returnLaw followerCoupling Required 1. Required component. Rise description: {law:halfCosine,lift,angle} or {samples:[{angle,lift},...]}. Base circle radius length expression, default 15 mm. Roller radius length expression, default 5 mm. Follower direction as three unitless numbers, default [0,1,0] (+Y). Rotation angle expression applied to align the follower, default 0 deg. ccw (default) or cw. Optional required minimum pitch curvature radius (cam evaluate). Optional maximum pressure angle expression (cam evaluate). Optional explicit release law; omitted means unresolved. Optional explicit dwell law; omitted means unresolved. Optional explicit return law (cam cycle-check). Optional spring-return, force-closed or form-closed. schemaVersion frame rise {"schemaVersion":1,"frame":"component","baseRadius":"15 mm","rollerRadius":"5 mm","rise":{"law":"halfCosine","lift":"10 mm","angle":"240 deg"},"maximumPressureAngle":"12 deg","minimumCurvatureRadius":"10 mm"} Evaluated against declared limits; missing limits are notEvaluated. Evaluate pressure angle and pitch curvature against declared limits (GM14 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      baseRadius: "15 mm",
      rollerRadius: "5 mm",
      rise: { law: "halfCosine", lift: "10 mm", angle: "240 deg" },
      maximumPressureAngle: "12 deg",
      minimumCurvatureRadius: "10 mm",
    },
  },
  {
    item: {
      id: "cam.cycle-check",
      kind: "operation",
      method: "cam cycle-check",
      summary:
        "Resolve cam cycle intervals and flag unresolved release/dwell without forcing closure (GM14 v1).",
      implementation: "catalog-declared",
      service: "python:cam.cycle-check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Drop edge and dynamics remain blocked until properly defined.",
        "Release without an explicit law is unresolved, never auto-closed.",
      ],
    },
    searchText:
      'cam.cycle-check cam cycle-check cad cam cycle-check Resolve cam cycle intervals and flag unresolved release/dwell without forcing closure (GM14 v1). schemaVersion frame rise baseRadius rollerRadius followerLine phase direction minimumCurvatureRadius maximumPressureAngle release dwell returnLaw followerCoupling Required 1. Required component. Rise description: {law:halfCosine,lift,angle} or {samples:[{angle,lift},...]}. Base circle radius length expression, default 15 mm. Roller radius length expression, default 5 mm. Follower direction as three unitless numbers, default [0,1,0] (+Y). Rotation angle expression applied to align the follower, default 0 deg. ccw (default) or cw. Optional required minimum pitch curvature radius (cam evaluate). Optional maximum pressure angle expression (cam evaluate). Optional explicit release law; omitted means unresolved. Optional explicit dwell law; omitted means unresolved. Optional explicit return law (cam cycle-check). Optional spring-return, force-closed or form-closed. schemaVersion frame {"schemaVersion":1,"frame":"component","rise":{"law":"halfCosine","lift":"10 mm","angle":"240 deg"},"returnLaw":"spring-return"} Drop edge and dynamics remain blocked until properly defined. Release without an explicit law is unresolved, never auto-closed. Resolve cam cycle intervals and flag unresolved release/dwell without forcing closure (GM14 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      rise: { law: "halfCosine", lift: "10 mm", angle: "240 deg" },
      returnLaw: "spring-return",
    },
  },
  {
    item: {
      id: "shape.o_ring",
      kind: "operation",
      method: "shape o_ring",
      summary:
        "Generate a free torus O-ring (revolve of a cross-section circle) and verify volume V = 2*pi^2*R*r^2 (GM15 v1).",
      implementation: "catalog-declared",
      service: "python:shape.o_ring",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "name", "id", "cs"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Free torus only; an installed/compressed O-ring is a different deformed body.",
        "Recipe is not atomic.",
      ],
    },
    searchText:
      'shape.o_ring shape o_ring cad shape o_ring Generate a free torus O-ring (revolve of a cross-section circle) and verify volume V = 2*pi^2*R*r^2 (GM15 v1). schemaVersion frame name id cs plane axis operation Required 1. Required component. Feature name. Inner diameter length expression (positive). Cross-section diameter length expression (positive, < id). Construction plane for the section; must contain the revolve axis (default auto-picked: XZ for axis Z). Revolve axis, default Z. newBody, join, cut or intersect. schemaVersion frame name id cs {"schemaVersion":1,"frame":"component","name":"ORing","id":"10 mm","cs":"2 mm"} Free torus only; an installed/compressed O-ring is a different deformed body. Recipe is not atomic. Generate a free torus O-ring (revolve of a cross-section circle) and verify volume V = 2*pi^2*R*r^2 (GM15 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      name: "ORing",
      id: "10 mm",
      cs: "2 mm",
    },
  },
  {
    item: {
      id: "seal.gland",
      kind: "operation",
      method: "seal gland",
      summary:
        "Compute a radial/face/dynamic gland groove and squeeze/fill/gap ranges from declared dimensions, tolerances, stretch/squeeze/swelling and hard stop (GM15 v1).",
      implementation: "catalog-declared",
      service: "python:seal.gland",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "type", "oRing"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Geometric groove envelope only; no material/sealing solution is implied.",
        "Default squeeze/fill bounds are conventional targets, not a certification.",
      ],
    },
    searchText:
      'seal.gland seal gland cad seal gland Compute a radial/face/dynamic gland groove and squeeze/fill/gap ranges from declared dimensions, tolerances, stretch/squeeze/swelling and hard stop (GM15 v1). schemaVersion frame type oRing gland squeeze swell stretch squeezeMin squeezeMax fillMin fillMax tolerance hardStop Required 1. Required component. radial, face or dynamic. O-ring {id, cs} length expressions. Optional {depth,width} groove dimensions (exclusive with squeeze). Optional target nominal squeeze fraction (exclusive with gland.depth). Optional volume swell fraction (default 0). Optional installed stretch ratio (default 1). Optional minimum acceptable squeeze fraction (default 0.08). Optional maximum acceptable squeeze fraction (default 0.30). Optional minimum fill fraction (default 0.60). Optional maximum fill fraction (default 0.85). Optional {depth:{minus,plus},width:{minus,plus}} length tolerances. Optional {clearance} metallic hard stop. schemaVersion frame type oRing {"schemaVersion":1,"frame":"component","type":"radial","oRing":{"id":"10 mm","cs":"2 mm"},"squeeze":0.15,"swell":0.03,"hardStop":{"clearance":"0.05 mm"}} Geometric groove envelope only; no material/sealing solution is implied. Default squeeze/fill bounds are conventional targets, not a certification. Compute a radial/face/dynamic gland groove and squeeze/fill/gap ranges from declared dimensions, tolerances, stretch/squeeze/swelling and hard stop (GM15 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      type: "radial",
      oRing: { id: "10 mm", cs: "2 mm" },
      squeeze: 0.15,
      swell: 0.03,
      hardStop: { clearance: "0.05 mm" },
    },
  },
  {
    item: {
      id: "seal.profile",
      kind: "operation",
      method: "seal profile",
      summary:
        "Accept an approved cross-section and layout (gasket path or face/poppet revolution); a non-circular cross-section is never reclassified as an O-ring (GM15 v1).",
      implementation: "catalog-declared",
      service: "python:seal.profile",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "crossSection", "layout"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Continuity is geometric closure only; no self-intersection or leak-tightness proof.",
        "P060 is a shaped gasket profile, not a plain O-ring.",
      ],
    },
    searchText:
      'seal.profile seal profile cad seal profile Accept an approved cross-section and layout (gasket path or face/poppet revolution); a non-circular cross-section is never reclassified as an O-ring (GM15 v1). schemaVersion frame crossSection layout path axis sweepLength Required 1. Required component. {shape:circle,radius} or {shape:custom,points:[[x,y],...]} (closed). gasket, face or poppet. Required for gasket: {closed:true,length}. Revolve axis for face/poppet, default Z. Optional sweep length. schemaVersion frame crossSection layout {"schemaVersion":1,"frame":"component","crossSection":{"shape":"custom","points":[["0 mm","0 mm"],["2 mm","0 mm"],["2 mm","1.5 mm"],["0 mm","1.5 mm"],["0 mm","0 mm"]]},"layout":"gasket","path":{"closed":true,"length":"80 mm"}} Continuity is geometric closure only; no self-intersection or leak-tightness proof. P060 is a shaped gasket profile, not a plain O-ring. Accept an approved cross-section and layout (gasket path or face/poppet revolution); a non-circular cross-section is never reclassified as an O-ring (GM15 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      crossSection: {
        shape: "custom",
        points: [
          ["0 mm", "0 mm"],
          ["2 mm", "0 mm"],
          ["2 mm", "1.5 mm"],
          ["0 mm", "1.5 mm"],
          ["0 mm", "0 mm"],
        ],
      },
      layout: "gasket",
      path: { closed: true, length: "80 mm" },
    },
  },
  {
    item: {
      id: "seal.evaluate",
      kind: "operation",
      method: "seal evaluate",
      summary:
        "Evaluate an installed seal: squeeze, fill, gland volume, extrusion gap and hard stop against declared data (GM15 v1).",
      implementation: "catalog-declared",
      service: "python:seal.evaluate",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "oRing", "gland"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Extrusion gap limit is reported unknown unless pressure and material hardness are declared.",
        "Geometric groove fit only; no leak-tightness or contact-pressure certification.",
      ],
    },
    searchText:
      'seal.evaluate seal evaluate cad seal evaluate Evaluate an installed seal: squeeze, fill, gland volume, extrusion gap and hard stop against declared data (GM15 v1). schemaVersion frame oRing gland type gap extrusionGapLimit swell stretch hardStop Required 1. Required component. O-ring {id, cs}. Installed groove {depth,width}. radial, face or dynamic (default radial). Optional diametral clearance. Optional gap limit (requires pressure + hardness data). Optional volume swell fraction. Optional installed stretch ratio. Optional {clearance}. schemaVersion frame oRing gland {"schemaVersion":1,"frame":"component","oRing":{"id":"10 mm","cs":"2 mm"},"gland":{"depth":"1.6 mm","width":"2.4 mm"},"type":"radial"} Extrusion gap limit is reported unknown unless pressure and material hardness are declared. Geometric groove fit only; no leak-tightness or contact-pressure certification. Evaluate an installed seal: squeeze, fill, gland volume, extrusion gap and hard stop against declared data (GM15 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      oRing: { id: "10 mm", cs: "2 mm" },
      gland: { depth: "1.6 mm", width: "2.4 mm" },
      type: "radial",
    },
  },
  {
    item: {
      id: "dock.sequence-check",
      kind: "operation",
      method: "dock sequence-check",
      summary:
        "Resolve dock connect/disconnect event order in both directions and report the worst-case seal-before-open margin (GM15 v1).",
      implementation: "catalog-declared",
      service: "python:dock.sequence-check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "connect"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Event order resolved from declared positions; no sealing or valve-function certification.",
        "Jumps and float are represented as worst-case axial/locator tolerances.",
      ],
    },
    searchText:
      'dock.sequence-check dock sequence-check cad dock sequence-check Resolve dock connect/disconnect event order in both directions and report the worst-case seal-before-open margin (GM15 v1). schemaVersion frame connect disconnect float axialTolerance locatorTolerance minimumSealBeforeOpen Required 1. Required component. Ordered [{event,at}] with a seal-contact and at least one valve-open event. Optional [{event,at}]; defaults to reversed connect. Optional float travel length. Optional axial tolerance. Optional locator tolerance. Optional required margin, default 0.5 mm. schemaVersion frame connect {"schemaVersion":1,"frame":"component","connect":[{"event":"lead-in","at":"0 mm"},{"event":"locator-engage","at":"2 mm"},{"event":"seal-contact","at":"4 mm"},{"event":"valve-open","at":"4.6 mm"},{"event":"both-valve-open","at":"5 mm"}],"axialTolerance":"0.1 mm","minimumSealBeforeOpen":"0.5 mm"} Event order resolved from declared positions; no sealing or valve-function certification. Jumps and float are represented as worst-case axial/locator tolerances. Resolve dock connect/disconnect event order in both directions and report the worst-case seal-before-open margin (GM15 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      connect: [
        { event: "lead-in", at: "0 mm" },
        { event: "locator-engage", at: "2 mm" },
        { event: "seal-contact", at: "4 mm" },
        { event: "valve-open", at: "4.6 mm" },
        { event: "both-valve-open", at: "5 mm" },
      ],
      axialTolerance: "0.1 mm",
      minimumSealBeforeOpen: "0.5 mm",
    },
  },
  {
    item: {
      id: "mount.create",
      kind: "operation",
      method: "mount create",
      summary:
        "Define a PCB mount: pin+slot locating datums, clearance hole pattern, boss/insert support and mate fit (GM16 v1).",
      implementation: "catalog-declared",
      service: "python:mount.create",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "schemaVersion",
          "frame",
          "name",
          "scheme",
          "pin",
          "slot",
          "holes",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Locating datums are created; holes/boss are declared feature prescriptions (recipeRegeneration).",
        "A PCB is located, not certified; thermal/material behaviour needs declared data.",
      ],
    },
    searchText:
      'mount.create mount create cad mount create Define a PCB mount: pin+slot locating datums, clearance hole pattern, boss/insert support and mate fit (GM16 v1). schemaVersion frame name scheme pin slot holes boss insert support material process Required 1. Required component. Mount name. pin-slot, two-pin or 2-2-2. Primary locating datum {x,y} expressions. Secondary locating datum {x,y} expressions. Hole pattern {diameter,clearance?,positions:[{x,y},...]}. Optional {diameter,height} connector standoff. Optional {type,outerDiameter,innerDiameter,length}. Optional {connector}. Optional material name. Optional process name. schemaVersion frame name scheme pin slot holes {"schemaVersion":1,"frame":"component","name":"PcbMount","scheme":"pin-slot","pin":{"x":"0 mm","y":"0 mm"},"slot":{"x":"40 mm","y":"0 mm"},"holes":{"diameter":"3 mm","clearance":"0.5 mm","positions":[{"x":"10 mm","y":"10 mm"},{"x":"30 mm","y":"10 mm"},{"x":"10 mm","y":"30 mm"},{"x":"30 mm","y":"30 mm"}]},"boss":{"diameter":"6 mm","height":"8 mm"},"support":{"connector":true},"material":"FR-4 + brass insert","process":"injection molded"} Locating datums are created; holes/boss are declared feature prescriptions (recipeRegeneration). A PCB is located, not certified; thermal/material behaviour needs declared data. Define a PCB mount: pin+slot locating datums, clearance hole pattern, boss/insert support and mate fit (GM16 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      name: "PcbMount",
      scheme: "pin-slot",
      pin: { x: "0 mm", y: "0 mm" },
      slot: { x: "40 mm", y: "0 mm" },
      holes: {
        diameter: "3 mm",
        clearance: "0.5 mm",
        positions: [
          { x: "10 mm", y: "10 mm" },
          { x: "30 mm", y: "10 mm" },
          { x: "10 mm", y: "30 mm" },
          { x: "30 mm", y: "30 mm" },
        ],
      },
      boss: { diameter: "6 mm", height: "8 mm" },
      support: { connector: true },
      material: "FR-4 + brass insert",
      process: "injection molded",
    },
  },
  {
    item: {
      id: "mount.check",
      kind: "operation",
      method: "mount check",
      summary:
        "Check a mount for over-constraint (PCB fixed through every hole) and connector support (GM16 v1).",
      implementation: "catalog-declared",
      service: "python:mount.check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "scheme", "holes"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Over-constraint and connector support are evaluated from declared clearances and support presence.",
      ],
    },
    searchText:
      'mount.check mount check cad mount check Check a mount for over-constraint (PCB fixed through every hole) and connector support (GM16 v1). schemaVersion frame scheme holes connector pcb process Required 1. Required component. pin-slot, two-pin or 2-2-2. Array of {diameter,clearance,x?,y?}. Optional {supported,supportPresent?,standoff?}. Optional PCB data. Optional process name. schemaVersion frame scheme holes {"schemaVersion":1,"frame":"component","scheme":"pin-slot","holes":[{"diameter":"3 mm","clearance":"0.5 mm"},{"diameter":"3 mm","clearance":"0.5 mm"},{"diameter":"3 mm","clearance":"0.5 mm"},{"diameter":"3 mm","clearance":"0.5 mm"}],"connector":{"supported":true,"supportPresent":true}} Over-constraint and connector support are evaluated from declared clearances and support presence. Check a mount for over-constraint (PCB fixed through every hole) and connector support (GM16 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      scheme: "pin-slot",
      holes: [
        { diameter: "3 mm", clearance: "0.5 mm" },
        { diameter: "3 mm", clearance: "0.5 mm" },
        { diameter: "3 mm", clearance: "0.5 mm" },
        { diameter: "3 mm", clearance: "0.5 mm" },
      ],
      connector: { supported: true, supportPresent: true },
    },
  },
  {
    item: {
      id: "fastener.stack",
      kind: "operation",
      method: "fastener stack",
      summary:
        "Compute a fastener clamp stack: clamped length, thread engagement, bottoming and tool access from declared data (GM16 v1).",
      implementation: "catalog-declared",
      service: "python:fastener.stack",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "screw", "stack"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Engagement is threadLength minus clamped stack; torque is declared, never derived from diameter.",
        "Bottoming/access reported only when receptacle depth / tool recess are declared.",
      ],
    },
    searchText:
      'fastener.stack fastener stack cad fastener stack Compute a fastener clamp stack: clamped length, thread engagement, bottoming and tool access from declared data (GM16 v1). schemaVersion frame screw stack receptacle torque tool chamfer gap material process Required 1. Required component. {length,threadLength,majorDiameter?,pitch?,headDiameter?,driver?,material?}. Array of clamped parts {id?,thickness,material?}. Optional {kind:nut|tapped|insert,threadLength?,depth?}. Optional declared torque string (never derived from diameter). Optional {diameter,recess?,length?}. Optional entry chamfer data. Optional gap data. Optional material. Optional process. schemaVersion frame screw stack {"schemaVersion":1,"frame":"component","screw":{"length":"12 mm","threadLength":"10 mm","majorDiameter":"3 mm","pitch":"0.5 mm","headDiameter":"6 mm"},"stack":[{"id":"bracket","thickness":"4 mm"},{"id":"pcb","thickness":"1.6 mm"}],"receptacle":{"kind":"insert","depth":"8 mm"},"torque":"0.5 N*m","tool":{"diameter":"4 mm","recess":"5 mm"}} Engagement is threadLength minus clamped stack; torque is declared, never derived from diameter. Bottoming/access reported only when receptacle depth / tool recess are declared. Compute a fastener clamp stack: clamped length, thread engagement, bottoming and tool access from declared data (GM16 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      screw: {
        length: "12 mm",
        threadLength: "10 mm",
        majorDiameter: "3 mm",
        pitch: "0.5 mm",
        headDiameter: "6 mm",
      },
      stack: [
        { id: "bracket", thickness: "4 mm" },
        { id: "pcb", thickness: "1.6 mm" },
      ],
      receptacle: { kind: "insert", depth: "8 mm" },
      torque: "0.5 N*m",
      tool: { diameter: "4 mm", recess: "5 mm" },
    },
  },
  {
    item: {
      id: "fastener.check",
      kind: "operation",
      method: "fastener check",
      summary:
        "Validate a fastener stack: engagement, bottoming and tool access against declared requirements (GM16 v1).",
      implementation: "catalog-declared",
      service: "python:fastener.check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "screw", "stack"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Engagement/bottoming/access evaluated only from declared thread, receptacle and tool data.",
      ],
    },
    searchText:
      'fastener.check fastener check cad fastener check Validate a fastener stack: engagement, bottoming and tool access against declared requirements (GM16 v1). schemaVersion frame screw stack minimumEngagement receptacle tool torque material process Required 1. Required component. {length,threadLength,...}. Clamped parts. Optional minimum engagement length (thread class provides it, not diameter). Optional {kind,threadLength?,depth?}. Optional {diameter,recess?,length?}. Optional declared torque. Optional material. Optional process. schemaVersion frame screw stack {"schemaVersion":1,"frame":"component","screw":{"length":"12 mm","threadLength":"10 mm"},"stack":[{"thickness":"4 mm"},{"thickness":"1.6 mm"}],"minimumEngagement":"4 mm","receptacle":{"kind":"insert","depth":"8 mm"},"tool":{"diameter":"4 mm","recess":"5 mm"}} Engagement/bottoming/access evaluated only from declared thread, receptacle and tool data. Validate a fastener stack: engagement, bottoming and tool access against declared requirements (GM16 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      screw: { length: "12 mm", threadLength: "10 mm" },
      stack: [{ thickness: "4 mm" }, { thickness: "1.6 mm" }],
      minimumEngagement: "4 mm",
      receptacle: { kind: "insert", depth: "8 mm" },
      tool: { diameter: "4 mm", recess: "5 mm" },
    },
  },
  {
    item: {
      id: "fastener.measured-check",
      kind: "operation",
      method: "fastener measured-check",
      summary:
        "Measure screw engagement, blind-hole bottoming, protrusion, alignment and tool access from versioned native references (GM16 v2).",
      implementation: "catalog-declared",
      service: "python:fastener.measured-check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "mode", "native"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Axial thread-boundary overlap is not exact helical thread-flank contact or strength proof; source refs, sourceVersion, frame and coverage are reported.",
        "Missing or unsupported native reads remain unknown and never fall back to declaredEvidence.",
        "Native tool obstacles use conservative axis-aligned solid bounds and the existing sampled cylindrical tool.access calculation; this is not continuous collision proof. Declared point/box obstacles are a distinct evidence source.",
        "The legacy component-local calculator and its original units remain available through fastener.stack and fastener.check.",
        "Offline fixtures are not native Fusion qualification; live synthetic-document qualification and restoration require separate explicit approval.",
      ],
    },
    searchText:
      'fastener.measured-check fastener measured-check cad fastener measured-check Measure screw engagement, blind-hole bottoming, protrusion, alignment and tool access from versioned native references (GM16 v2). schemaVersion mode native declaredEvidence toolAccess Required 1. Required native; this operation never substitutes declared dimensions for native reads. Versioned native refs: {schemaVersion:1,frame:{space,component},tolerance:{axisOffset,axisAngle,minimumEngagement?},screw:{axis?,headBearing?,tip?,threadStart?,threadEnd?},receptacle:{kind,axis?,threadStart?,threadEnd?,bottom?},layers?:[{id?,start?,end?}]}. Missing refs return unknown coverage. Optional unchanged {operation:fastener.stack|fastener.check,...legacy input}; its component frame and units remain separate from native measurements. Optional {tool:{diameter,length},target:{origin,axis,engagementDepth?},entry:{origin,direction},nativeObstacles:[{name?,body}],declaredObstacles?:[point/radius or box],minimumClearance?,samples?}. At least one native body ref is required for pass; only selected bodies are covered, by conservative bounds. Declared shapes remain separately labeled and no exhaustive scene scan is claimed. schemaVersion mode native {"schemaVersion":1,"mode":"native","native":{"schemaVersion":1,"frame":{"space":"assembly","component":{"kind":"component","name":"root"}},"tolerance":{"axisOffset":"0.05 mm","axisAngle":"1 deg","minimumEngagement":"4 mm"},"screw":{"axis":{"kind":"axis","name":"ScrewAxis"},"headBearing":{"kind":"point","name":"HeadBearing"},"tip":{"kind":"point","name":"ScrewTip"},"threadStart":{"kind":"point","name":"ScrewThreadStart"},"threadEnd":{"kind":"point","name":"ScrewThreadEnd"}},"receptacle":{"kind":"blind","axis":{"kind":"axis","name":"HoleAxis"},"threadStart":{"kind":"point","name":"HoleThreadStart"},"threadEnd":{"kind":"point","name":"HoleThreadEnd"},"bottom":{"kind":"point","name":"HoleBottom"}},"layers":[{"id":"bracket","start":{"kind":"point","name":"StackNear"},"end":{"kind":"point","name":"StackFar"}}]},"declaredEvidence":{"operation":"fastener.check","schemaVersion":1,"frame":"component","screw":{"length":"12 mm","threadLength":"10 mm"},"stack":[{"id":"bracket","thickness":"5 mm"}],"minimumEngagement":"4 mm"}} Axial thread-boundary overlap is not exact helical thread-flank contact or strength proof; source refs, sourceVersion, frame and coverage are reported. Missing or unsupported native reads remain unknown and never fall back to declaredEvidence. Native tool obstacles use conservative axis-aligned solid bounds and the existing sampled cylindrical tool.access calculation; this is not continuous collision proof. Declared point/box obstacles are a distinct evidence source. The legacy component-local calculator and its original units remain available through fastener.stack and fastener.check. Offline fixtures are not native Fusion qualification; live synthetic-document qualification and restoration require separate explicit approval. Measure screw engagement, blind-hole bottoming, protrusion, alignment and tool access from versioned native references (GM16 v2).',
    example: {
      schemaVersion: 1,
      mode: "native",
      native: {
        schemaVersion: 1,
        frame: {
          space: "assembly",
          component: { kind: "component", name: "root" },
        },
        tolerance: {
          axisOffset: "0.05 mm",
          axisAngle: "1 deg",
          minimumEngagement: "4 mm",
        },
        screw: {
          axis: { kind: "axis", name: "ScrewAxis" },
          headBearing: { kind: "point", name: "HeadBearing" },
          tip: { kind: "point", name: "ScrewTip" },
          threadStart: { kind: "point", name: "ScrewThreadStart" },
          threadEnd: { kind: "point", name: "ScrewThreadEnd" },
        },
        receptacle: {
          kind: "blind",
          axis: { kind: "axis", name: "HoleAxis" },
          threadStart: { kind: "point", name: "HoleThreadStart" },
          threadEnd: { kind: "point", name: "HoleThreadEnd" },
          bottom: { kind: "point", name: "HoleBottom" },
        },
        layers: [
          {
            id: "bracket",
            start: { kind: "point", name: "StackNear" },
            end: { kind: "point", name: "StackFar" },
          },
        ],
      },
      declaredEvidence: {
        operation: "fastener.check",
        schemaVersion: 1,
        frame: "component",
        screw: { length: "12 mm", threadLength: "10 mm" },
        stack: [{ id: "bracket", thickness: "5 mm" }],
        minimumEngagement: "4 mm",
      },
    },
  },
  {
    item: {
      id: "fastener.schedule",
      kind: "operation",
      method: "fastener schedule",
      summary:
        "Build a fastener schedule from declared torque/process/material/vendor data, reporting missing data (GM16 v1).",
      implementation: "catalog-declared",
      service: "python:fastener.schedule",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "fasteners"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No torque or fit is derived from diameter; the schedule reports declared data only.",
      ],
    },
    searchText:
      'fastener.schedule fastener schedule cad fastener schedule Build a fastener schedule from declared torque/process/material/vendor data, reporting missing data (GM16 v1). schemaVersion frame fasteners Required 1. Required component. Array of {id,torque?,process?,material?,vendor?,stack?,screw?}. schemaVersion frame fasteners {"schemaVersion":1,"frame":"component","fasteners":[{"id":"M3-01","torque":"0.5 N*m","process":"torque wrench","material":"A2-70","vendor":"VENDOR-A"},{"id":"M3-02","torque":"0.5 N*m","process":"torque wrench","material":"A2-70","vendor":"VENDOR-A"}]} No torque or fit is derived from diameter; the schedule reports declared data only. Build a fastener schedule from declared torque/process/material/vendor data, reporting missing data (GM16 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      fasteners: [
        {
          id: "M3-01",
          torque: "0.5 N*m",
          process: "torque wrench",
          material: "A2-70",
          vendor: "VENDOR-A",
        },
        {
          id: "M3-02",
          torque: "0.5 N*m",
          process: "torque wrench",
          material: "A2-70",
          vendor: "VENDOR-A",
        },
      ],
    },
  },
  {
    item: {
      id: "bearing.stack-check",
      kind: "operation",
      method: "bearing stack-check",
      summary:
        "Check a bearing stack: ring/journal/seat fits, axial load chain and fixed/floating arrangement (GM16 v1).",
      implementation: "catalog-declared",
      service: "python:bearing.stack-check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "rings", "journal", "seat"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No default preload is assumed; floating arrangement clearance is declared, not derived.",
        "Fit classes are declared; clearance values are reported when given.",
      ],
    },
    searchText:
      'bearing.stack-check bearing stack-check cad bearing stack-check Check a bearing stack: ring/journal/seat fits, axial load chain and fixed/floating arrangement (GM16 v1). schemaVersion frame rings journal seat fits shaftClearance housingClearance radialInternalClearance shoulder spacer retainer arrangement axialLoad Required 1. Required component. {inner:{bore?,width?},outer:{od?,width?}}. Shaft diameter length. Housing bore length. Optional {shaft,housing} fit classes. Optional shaft clearance length (signed). Optional housing clearance length (signed). Optional radial internal clearance. Optional {inner?,outer?} fixed-ring shoulder. Optional spacer data. Optional retainer data. fixed-floating (default), fixed-fixed or floating. Optional axial load. schemaVersion frame rings journal seat {"schemaVersion":1,"frame":"component","rings":{"inner":{"bore":"10 mm"},"outer":{"od":"26 mm"}},"journal":"10 mm","seat":"26 mm","shaftClearance":"0.005 mm","housingClearance":"0.0 mm","shoulder":{"inner":true},"arrangement":"fixed-floating"} No default preload is assumed; floating arrangement clearance is declared, not derived. Fit classes are declared; clearance values are reported when given. Check a bearing stack: ring/journal/seat fits, axial load chain and fixed/floating arrangement (GM16 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      rings: { inner: { bore: "10 mm" }, outer: { od: "26 mm" } },
      journal: "10 mm",
      seat: "26 mm",
      shaftClearance: "0.005 mm",
      housingClearance: "0.0 mm",
      shoulder: { inner: true },
      arrangement: "fixed-floating",
    },
  },
  {
    item: {
      id: "shaft.interface",
      kind: "operation",
      method: "shaft interface",
      summary:
        "Check a shaft/hub interface: D-flat/key mate, split-clamp gap and axial retention (GM16 v1).",
      implementation: "catalog-declared",
      service: "python:shaft.interface",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "shaft", "hub"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Mate profile consistency only; no torque transmission or strength claim.",
        "A D-flat shaft must mate a D-flat bore, never a round hole.",
      ],
    },
    searchText:
      'shaft.interface shaft interface cad shaft interface Check a shaft/hub interface: D-flat/key mate, split-clamp gap and axial retention (GM16 v1). schemaVersion frame shaft hub seatedLength retainer Required 1. Required component. {type:D-flat|keyed|round,d,flat?:{depth},key?:{width,height}}. {bore,boreType?,splitClampGap?,shoulders?,retainer?}. Optional seating length. Optional retainer data. schemaVersion frame shaft hub {"schemaVersion":1,"frame":"component","shaft":{"type":"D-flat","d":"6 mm","flat":{"depth":"0.5 mm"}},"hub":{"bore":"6 mm","boreType":"D-flat","splitClampGap":"0.8 mm","shoulders":[{}]}} Mate profile consistency only; no torque transmission or strength claim. A D-flat shaft must mate a D-flat bore, never a round hole. Check a shaft/hub interface: D-flat/key mate, split-clamp gap and axial retention (GM16 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      shaft: { type: "D-flat", d: "6 mm", flat: { depth: "0.5 mm" } },
      hub: {
        bore: "6 mm",
        boreType: "D-flat",
        splitClampGap: "0.8 mm",
        shoulders: [{}],
      },
    },
  },
  {
    item: {
      id: "retention.bayonet",
      kind: "operation",
      method: "retention bayonet",
      summary:
        "Resolve a bayonet retention: lugs, stroke/rotation, capture and the assembly/unlock path (GM16 v1).",
      implementation: "catalog-declared",
      service: "python:retention.bayonet",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "schemaVersion",
          "frame",
          "lugs",
          "stroke",
          "rotation",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Assembly path is geometric; no retention force or release-safety certification.",
      ],
    },
    searchText:
      'retention.bayonet retention bayonet cad retention bayonet Resolve a bayonet retention: lugs, stroke/rotation, capture and the assembly/unlock path (GM16 v1). schemaVersion frame lugs stroke rotation ramps stops capture clearances Required 1. Required component. {count,width,height}. Insertion stroke length. Bayonet rotation angle. Optional ramp array. Optional stop array. Optional {depth}. Optional {axial?,radial?}. schemaVersion frame lugs stroke rotation {"schemaVersion":1,"frame":"component","lugs":{"count":3,"width":"4 mm","height":"2 mm"},"stroke":"6 mm","rotation":"30 deg","capture":{"depth":"1.5 mm"},"clearances":{"radial":"0.2 mm"}} Assembly path is geometric; no retention force or release-safety certification. Resolve a bayonet retention: lugs, stroke/rotation, capture and the assembly/unlock path (GM16 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      lugs: { count: 3, width: "4 mm", height: "2 mm" },
      stroke: "6 mm",
      rotation: "30 deg",
      capture: { depth: "1.5 mm" },
      clearances: { radial: "0.2 mm" },
    },
  },
  {
    item: {
      id: "snap.define",
      kind: "operation",
      method: "snap define",
      summary:
        "Define a cantilever snap geometry and material (shape definition) (GM16 v1).",
      implementation: "catalog-declared",
      service: "python:snap.define",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "geometry", "material"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No material default; modulus and yield strength must be declared for evaluation.",
      ],
    },
    searchText:
      'snap.define snap define cad snap define Define a cantilever snap geometry and material (shape definition) (GM16 v1). schemaVersion frame geometry material retention support Required 1. Required component. {length,width,thickness,engagementDepth,angle?}. {name,modulus?,yieldStrength?}. Optional retention style (default straight). Optional support data. schemaVersion frame geometry material {"schemaVersion":1,"frame":"component","geometry":{"length":"10 mm","width":"4 mm","thickness":"1 mm","engagementDepth":"0.6 mm"},"material":{"name":"ABS","modulus":"2.1 GPa","yieldStrength":"40 MPa"}} No material default; modulus and yield strength must be declared for evaluation. Define a cantilever snap geometry and material (shape definition) (GM16 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      geometry: {
        length: "10 mm",
        width: "4 mm",
        thickness: "1 mm",
        engagementDepth: "0.6 mm",
      },
      material: { name: "ABS", modulus: "2.1 GPa", yieldStrength: "40 MPa" },
    },
  },
  {
    item: {
      id: "snap.evaluate",
      kind: "operation",
      method: "snap evaluate",
      summary:
        "Estimate snap deflection/strain/force with a linear elastic beam model from declared geometry and material (GM16 v1).",
      implementation: "catalog-declared",
      service: "python:snap.evaluate",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "schemaVersion",
          "frame",
          "geometry",
          "material",
          "support",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Linear elastic small-deflection beam estimate; no fatigue-life claim.",
        "Material modulus/yield are declared, never defaulted.",
      ],
    },
    searchText:
      'snap.evaluate snap evaluate cad snap evaluate Estimate snap deflection/strain/force with a linear elastic beam model from declared geometry and material (GM16 v1). schemaVersion frame geometry material support Required 1. Required component. {length,width,thickness,engagementDepth,angle?,deflection?}. {name,modulus,yieldStrength?}. {condition:cantilever|fixed-fixed}. schemaVersion frame geometry material support {"schemaVersion":1,"frame":"component","geometry":{"length":"10 mm","width":"4 mm","thickness":"1 mm","engagementDepth":"0.6 mm","deflection":"0.6 mm"},"material":{"name":"ABS","modulus":"2.1 GPa","yieldStrength":"40 MPa"},"support":{"condition":"cantilever"}} Linear elastic small-deflection beam estimate; no fatigue-life claim. Material modulus/yield are declared, never defaulted. Estimate snap deflection/strain/force with a linear elastic beam model from declared geometry and material (GM16 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      geometry: {
        length: "10 mm",
        width: "4 mm",
        thickness: "1 mm",
        engagementDepth: "0.6 mm",
        deflection: "0.6 mm",
      },
      material: { name: "ABS", modulus: "2.1 GPa", yieldStrength: "40 MPa" },
      support: { condition: "cantilever" },
    },
  },
  {
    item: {
      id: "shape.hose_barb",
      kind: "operation",
      method: "shape hose_barb",
      summary:
        "Generate a hose barb (axisymmetric revolve) and check channel continuity and barb seating (GM16 v1).",
      implementation: "catalog-declared",
      service: "python:shape.hose_barb",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "schemaVersion",
          "frame",
          "name",
          "tubeId",
          "tubeOd",
          "bore",
          "barbs",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Axisymmetric revolve recipe; seating is geometric interference, not a leak-tightness proof.",
        "Recipe is not atomic.",
      ],
    },
    searchText:
      'shape.hose_barb shape hose_barb cad shape hose_barb Generate a hose barb (axisymmetric revolve) and check channel continuity and barb seating (GM16 v1). schemaVersion frame name tubeId tubeOd bore barbs blend clampZone axis plane operation Required 1. Required component. Feature name. Tube inner diameter length. Tube outer diameter length (> tubeId). Through-bore diameter length (<= tubeId). Array of {crest,root,length} (crest > root >= tubeOd). Optional blend radius. Optional clamp zone length. Revolve axis, default X. Section plane, default XY. newBody, join, cut or intersect. schemaVersion frame name tubeId tubeOd bore barbs {"schemaVersion":1,"frame":"component","name":"Barb","tubeId":"4 mm","tubeOd":"6 mm","bore":"3 mm","barbs":[{"crest":"7 mm","root":"6 mm","length":"3 mm"},{"crest":"7 mm","root":"6 mm","length":"3 mm"}]} Axisymmetric revolve recipe; seating is geometric interference, not a leak-tightness proof. Recipe is not atomic. Generate a hose barb (axisymmetric revolve) and check channel continuity and barb seating (GM16 v1).',
    example: {
      schemaVersion: 1,
      frame: "component",
      name: "Barb",
      tubeId: "4 mm",
      tubeOd: "6 mm",
      bore: "3 mm",
      barbs: [
        { crest: "7 mm", root: "6 mm", length: "3 mm" },
        { crest: "7 mm", root: "6 mm", length: "3 mm" },
      ],
    },
  },
  {
    item: {
      id: "drawing.package",
      kind: "operation",
      method: "drawing package",
      summary:
        "GM35 local drawing package; external SVG/PDF/DXF artifacts with semantic dimensions, item table, balloons and source map. No Fusion/backend.",
      implementation: "catalog-declared",
      service: "local:drawing-package",
      prerequisites: {
        backend: ["local"],
        sdk: "none",
        cloud: "none",
        requiredInputs: [
          "schemaVersion",
          "documentIdentity",
          "sheet",
          "views",
          "out",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No native Fusion Drawing authoring or associativity; the native gate stays blocked and documented in docs/DRAWING.md.",
        "GD&T supported range is datum features plus flatness/position/parallelism/perpendicularity; other controls are rejected.",
        "ESTIMATED sources never become production tolerances; OPEN sources block the package. Artifacts are 2D sheet evidence, not 3D model certification.",
      ],
    },
    searchText:
      'drawing.package drawing package cad drawing package GM35 local drawing package; external SVG/PDF/DXF artifacts with semantic dimensions, item table, balloons and source map. No Fusion/backend. schemaVersion representation documentIdentity sheet views dimensions datums controls notes items balloons fits axisTolerance out Required 1. Optional external (default) or native. native is blocked with the manual workflow; never silently replaced by external artifacts. Required {name, revision?}: declared model/revision identity of the drawing package. Required {format:A0-A4|LETTER|custom, orientation?:landscape|portrait (default landscape), custom?:[w,h], titleBlock?:{drawingNumber?,author?,date?,scale?}}. Required nonempty [{id,kind:projection|section|detail,orientation?(projection),parent?(section/detail; listed earlier),cutFrom/cutTo?(section, parent-local),detailFrom/detailRadius?(detail, parent-local),scale?,origin:[sheet mm],geometry:[entities]}]. Entities: line{from,to}, circle{center,r}, arc{center,r,startDeg,sweepDeg}, polyline{points,closed?}, hatch{boundary,spacing,angleDeg?}, text{at,text,height}; optional ids. View-local mm. Optional [{id,view,kind:linear|radius|diameter|angle, points as [x,y] or {entity,role,index?}, value unit expression (optional for radius/diameter), offset?(linear), tolerance?:{upper,lower} (CONFIRMED source only), source:{path,status}}]. Optional [{id,view,kind:plane|axis,at,label?,direction? (plane),source}]. Optional GD&T frames [{id,view,kind:flatness|position|parallelism|perpendicularity,target,value,datums? (required except flatness),anchor?,source}]. Optional [{id,text,kind:material|process|general|finish,at:[sheet mm],height?,source}]. Optional item table [{item,qty,partId,description,purchased?,source}]. Optional [{id,view,item,at,anchor}]; unique balloon ids and one balloon per item per view. Optional axis/hole pairs [{id,view,shaft,bore,clearance:{min,max,source}}]; both circles in the same view. Optional concentricity length, default 0.05 mm. NEW output directory with existing parent. schemaVersion documentIdentity sheet views out {"schemaVersion":1,"documentIdentity":{"name":"Seal Subassembly","revision":"A"},"sheet":{"format":"A3","titleBlock":{"drawingNumber":"CW-100","scale":"1:1"}},"views":[{"id":"front","kind":"projection","orientation":"front","scale":1,"origin":[40,40],"geometry":[{"id":"plate","kind":"polyline","points":[[0,0],[60,0],[60,40],[0,40]],"closed":true},{"id":"bore","kind":"circle","center":[30,20],"r":5},{"id":"shaft","kind":"circle","center":[30,20],"r":3}]}],"dimensions":[{"id":"width","view":"front","kind":"linear","a":[0,0],"b":[60,0],"offset":-10,"value":"60 mm","tolerance":{"upper":"0.1 mm","lower":"-0.1 mm"},"source":{"path":"specs/seal.json","status":"CONFIRMED"}},{"id":"bore-dia","view":"front","kind":"diameter","circle":"bore","value":"10 mm","source":{"path":"specs/seal.json","status":"CONFIRMED"}}],"items":[{"item":1,"partId":"P020","description":"Housing","qty":1,"source":{"path":"BOM.csv","status":"CONFIRMED"}}],"balloons":[{"id":"b1","view":"front","item":1,"at":[70,55],"anchor":{"entity":"plate","role":"vertex","index":2}}],"fits":[{"id":"seal-fit","view":"front","shaft":"shaft","bore":"bore","clearance":{"min":"1.9 mm","max":"2.1 mm","source":{"path":"tolerance-strategy.md","status":"CONFIRMED"}}}],"out":"drawing-output"} No native Fusion Drawing authoring or associativity; the native gate stays blocked and documented in docs/DRAWING.md. GD&T supported range is datum features plus flatness/position/parallelism/perpendicularity; other controls are rejected. ESTIMATED sources never become production tolerances; OPEN sources block the package. Artifacts are 2D sheet evidence, not 3D model certification. GM35 local drawing package; external SVG/PDF/DXF artifacts with semantic dimensions, item table, balloons and source map. No Fusion/backend. drawing package --file request.json [--json]',
    example: {
      schemaVersion: 1,
      documentIdentity: { name: "Seal Subassembly", revision: "A" },
      sheet: {
        format: "A3",
        titleBlock: { drawingNumber: "CW-100", scale: "1:1" },
      },
      views: [
        {
          id: "front",
          kind: "projection",
          orientation: "front",
          scale: 1,
          origin: [40, 40],
          geometry: [
            {
              id: "plate",
              kind: "polyline",
              points: [
                [0, 0],
                [60, 0],
                [60, 40],
                [0, 40],
              ],
              closed: true,
            },
            { id: "bore", kind: "circle", center: [30, 20], r: 5 },
            { id: "shaft", kind: "circle", center: [30, 20], r: 3 },
          ],
        },
      ],
      dimensions: [
        {
          id: "width",
          view: "front",
          kind: "linear",
          a: [0, 0],
          b: [60, 0],
          offset: -10,
          value: "60 mm",
          tolerance: { upper: "0.1 mm", lower: "-0.1 mm" },
          source: { path: "specs/seal.json", status: "CONFIRMED" },
        },
        {
          id: "bore-dia",
          view: "front",
          kind: "diameter",
          circle: "bore",
          value: "10 mm",
          source: { path: "specs/seal.json", status: "CONFIRMED" },
        },
      ],
      items: [
        {
          item: 1,
          partId: "P020",
          description: "Housing",
          qty: 1,
          source: { path: "BOM.csv", status: "CONFIRMED" },
        },
      ],
      balloons: [
        {
          id: "b1",
          view: "front",
          item: 1,
          at: [70, 55],
          anchor: { entity: "plate", role: "vertex", index: 2 },
        },
      ],
      fits: [
        {
          id: "seal-fit",
          view: "front",
          shaft: "shaft",
          bore: "bore",
          clearance: {
            min: "1.9 mm",
            max: "2.1 mm",
            source: { path: "tolerance-strategy.md", status: "CONFIRMED" },
          },
        },
      ],
      out: "drawing-output",
    },
  },
  {
    item: {
      id: "drawing.check",
      kind: "operation",
      method: "drawing check",
      summary:
        "GM35 local drawing check; external SVG/PDF/DXF artifacts with semantic dimensions, item table, balloons and source map. No Fusion/backend.",
      implementation: "catalog-declared",
      service: "local:drawing-check",
      prerequisites: {
        backend: ["local"],
        sdk: "none",
        cloud: "none",
        requiredInputs: ["schemaVersion", "package", "out"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No native Fusion Drawing authoring or associativity; the native gate stays blocked and documented in docs/DRAWING.md.",
        "GD&T supported range is datum features plus flatness/position/parallelism/perpendicularity; other controls are rejected.",
        "ESTIMATED sources never become production tolerances; OPEN sources block the package. Artifacts are 2D sheet evidence, not 3D model certification.",
      ],
    },
    searchText:
      'drawing.check drawing check cad drawing check GM35 local drawing check; external SVG/PDF/DXF artifacts with semantic dimensions, item table, balloons and source map. No Fusion/backend. schemaVersion package out Required 1. Existing drawing.package report.json; identity and scene hashes are rechecked. NEW output directory with existing parent. schemaVersion package out {"schemaVersion":1,"package":"drawing-output/report.json","out":"check-output"} No native Fusion Drawing authoring or associativity; the native gate stays blocked and documented in docs/DRAWING.md. GD&T supported range is datum features plus flatness/position/parallelism/perpendicularity; other controls are rejected. ESTIMATED sources never become production tolerances; OPEN sources block the package. Artifacts are 2D sheet evidence, not 3D model certification. GM35 local drawing check; external SVG/PDF/DXF artifacts with semantic dimensions, item table, balloons and source map. No Fusion/backend. drawing check --file request.json [--json]',
    example: {
      schemaVersion: 1,
      package: "drawing-output/report.json",
      out: "check-output",
    },
  },
  {
    item: {
      id: "drawing.export",
      kind: "operation",
      method: "drawing export",
      summary:
        "GM35 local drawing export; external SVG/PDF/DXF artifacts with semantic dimensions, item table, balloons and source map. No Fusion/backend.",
      implementation: "catalog-declared",
      service: "local:drawing-export",
      prerequisites: {
        backend: ["local"],
        sdk: "none",
        cloud: "none",
        requiredInputs: ["schemaVersion", "package", "formats", "out"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No native Fusion Drawing authoring or associativity; the native gate stays blocked and documented in docs/DRAWING.md.",
        "GD&T supported range is datum features plus flatness/position/parallelism/perpendicularity; other controls are rejected.",
        "ESTIMATED sources never become production tolerances; OPEN sources block the package. Artifacts are 2D sheet evidence, not 3D model certification.",
      ],
    },
    searchText:
      'drawing.export drawing export cad drawing export GM35 local drawing export; external SVG/PDF/DXF artifacts with semantic dimensions, item table, balloons and source map. No Fusion/backend. schemaVersion package formats out Required 1. Existing drawing.package report.json; identity and scene hashes are rechecked. Nonempty unique subset of [svg, pdf, dxf]. NEW output directory with existing parent. schemaVersion package formats out {"schemaVersion":1,"package":"drawing-output/report.json","formats":["svg","pdf","dxf"],"out":"export-output"} No native Fusion Drawing authoring or associativity; the native gate stays blocked and documented in docs/DRAWING.md. GD&T supported range is datum features plus flatness/position/parallelism/perpendicularity; other controls are rejected. ESTIMATED sources never become production tolerances; OPEN sources block the package. Artifacts are 2D sheet evidence, not 3D model certification. GM35 local drawing export; external SVG/PDF/DXF artifacts with semantic dimensions, item table, balloons and source map. No Fusion/backend. drawing export --file request.json [--json]',
    example: {
      schemaVersion: 1,
      package: "drawing-output/report.json",
      formats: ["svg", "pdf", "dxf"],
      out: "export-output",
    },
  },
  {
    item: {
      id: "animation.sequence",
      kind: "operation",
      method: "animation sequence",
      summary:
        "Plan a deterministic presentation timeline over declared tracks (camera, visibility, section, joint, occurrence) with an easing law, timing and fps, producing a frame manifest. Read-only: nothing is mutated and no native storyboard action is authored.",
      implementation: "catalog-declared",
      service: "python:animation.sequence",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "tracks", "duration", "fps"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Deterministic evaluated frame manifest, not a native storyboard action sequence. Camera/visibility/section values are plan data, not a rendered-view equivalence proof. Continuous tracks ease within their phase; discrete visibility/section steps apply at their phase start.",
      ],
    },
    searchText:
      'animation.sequence animation sequence cad animation sequence Plan a deterministic presentation timeline over declared tracks (camera, visibility, section, joint, occurrence) with an easing law, timing and fps, producing a frame manifest. Read-only: nothing is mutated and no native storyboard action is authored. schemaVersion tracks phases duration fps easing frame Required integer 1. Nonempty array of typed tracks: camera {from:{eye,target,up},to:{eye,target,up}}; visibility {ref,visible:bool}; section {name,isLightBulbOn:bool}; joint {ref,rotation?{from,to},slide?{from,to}}; occurrence {ref,axis,distance}. Each may declare a phase. Optional ordered phase names (equal time slices). Tracks without a phase join the last phase. Required positive total duration in seconds. Required positive integer frames per second. Optional one of linear, smoothstep, easeIn, easeOut, easeInOut; default linear. Optional frame label. schemaVersion tracks duration fps {"schemaVersion":1,"tracks":[{"type":"camera","phase":"intro","from":{"eye":["0 cm","0 cm","30 cm"],"target":["0 cm","0 cm","0 cm"],"up":[0,0,1]},"to":{"eye":["10 cm","0 cm","30 cm"],"target":["0 cm","0 cm","0 cm"],"up":[0,0,1]}},{"type":"visibility","phase":"reveal","ref":"Sketch1","visible":false}],"phases":["intro","reveal"],"duration":"2 s","fps":30} Deterministic evaluated frame manifest, not a native storyboard action sequence. Camera/visibility/section values are plan data, not a rendered-view equivalence proof. Continuous tracks ease within their phase; discrete visibility/section steps apply at their phase start. Plan a deterministic presentation timeline over declared tracks (camera, visibility, section, joint, occurrence) with an easing law, timing and fps, producing a frame manifest. Read-only: nothing is mutated and no native storyboard action is authored.',
    example: {
      schemaVersion: 1,
      tracks: [
        {
          type: "camera",
          phase: "intro",
          from: {
            eye: ["0 cm", "0 cm", "30 cm"],
            target: ["0 cm", "0 cm", "0 cm"],
            up: [0, 0, 1],
          },
          to: {
            eye: ["10 cm", "0 cm", "30 cm"],
            target: ["0 cm", "0 cm", "0 cm"],
            up: [0, 0, 1],
          },
        },
        { type: "visibility", phase: "reveal", ref: "Sketch1", visible: false },
      ],
      phases: ["intro", "reveal"],
      duration: "2 s",
      fps: 30,
    },
  },
  {
    item: {
      id: "animation.export",
      kind: "operation",
      method: "animation export",
      summary:
        "Encode already-rendered frame files into a film through a declared encoder. With no declared (or unavailable) encoder the result is blocked and no fake video file is written. ffmpeg uses a concat template producing a genuinely playable mp4.",
      implementation: "catalog-declared",
      service: "python:animation.export",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frames", "output", "confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Without a declared (and runnable) encoder no film file is written; a fake or empty video is never produced. The encoder runs on the Fusion machine. Output is verified nonempty but not transcoded/validated byte-for-byte here.",
      ],
    },
    searchText:
      'animation.export animation export cad animation export Encode already-rendered frame files into a film through a declared encoder. With no declared (or unavailable) encoder the result is blocked and no fake video file is written. ffmpeg uses a concat template producing a genuinely playable mp4. schemaVersion frames output encoder fps frame confirm Required integer 1. Nonempty array of existing .png frame paths on the Fusion machine (CLI maps WSL/native paths). Nonempty film path; must not already exist. Parent directory must exist. Optional {name, program?, arguments?} or {name, command:[argv...]}. name \'ffmpeg\' uses a concat template; other names append frames + output to the declared argv. Omitted or unavailable -> blocked, no file written. Optional positive integer; required for the ffmpeg concat template and reported as provenance. Optional frame label. Must be true; writes a file. schemaVersion frames output confirm {"schemaVersion":1,"frames":["C:/cad-output/frame-000.png","C:/cad-output/frame-001.png"],"output":"C:/cad-output/film.mp4","encoder":{"name":"ffmpeg"},"fps":30,"confirm":true} Without a declared (and runnable) encoder no film file is written; a fake or empty video is never produced. The encoder runs on the Fusion machine. Output is verified nonempty but not transcoded/validated byte-for-byte here. Encode already-rendered frame files into a film through a declared encoder. With no declared (or unavailable) encoder the result is blocked and no fake video file is written. ffmpeg uses a concat template producing a genuinely playable mp4.',
    example: {
      schemaVersion: 1,
      frames: ["C:/cad-output/frame-000.png", "C:/cad-output/frame-001.png"],
      output: "C:/cad-output/film.mp4",
      encoder: { name: "ffmpeg" },
      fps: 30,
      confirm: true,
    },
  },
  {
    item: {
      id: "animation.capabilities",
      kind: "operation",
      method: "animation capabilities",
      summary:
        "Discover stable AnimationManager availability and class-level collection/workspace API exposure without evaluating the storyboards getter or activating a workspace.",
      implementation: "catalog-declared",
      service: "python:animation.capabilities",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Availability flags describe class descriptors/methods, not initialized document data or successful execution. collectionAccess is notChecked and count is null; no Storyboards instance is retrieved. Inspect individual storyboards after explicit workspace activation for play/activate/seek exposure.",
        "No stable action-creation interface, video publishing or assumed stop method in this supported SDK profile.",
      ],
    },
    searchText:
      "animation.capabilities animation capabilities cad animation capabilities Discover stable AnimationManager availability and class-level collection/workspace API exposure without evaluating the storyboards getter or activating a workspace. {} Availability flags describe class descriptors/methods, not initialized document data or successful execution. collectionAccess is notChecked and count is null; no Storyboards instance is retrieved. Inspect individual storyboards after explicit workspace activation for play/activate/seek exposure. No stable action-creation interface, video publishing or assumed stop method in this supported SDK profile. Discover stable AnimationManager availability and class-level collection/workspace API exposure without evaluating the storyboards getter or activating a workspace.",
    example: {},
  },
  {
    item: {
      id: "animation.list",
      kind: "operation",
      method: "animation list",
      summary:
        "List native storyboards with document creationId/index refs, duration, playhead and exposed methods; no workspace switch.",
      implementation: "catalog-declared",
      service: "python:animation.list",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Requires an already active Animation workspace. Inactive or uninitialized data produces an actionable explicit animation.workspace requirement, never implicit initialization or an empty-list substitute.",
        "No name/id properties assumed. Zero-based indices are not persistent after reorder, insertion or deletion; relist before use.",
      ],
    },
    searchText:
      "animation.list animation list cad animation list List native storyboards with document creationId/index refs, duration, playhead and exposed methods; no workspace switch. {} Requires an already active Animation workspace. Inactive or uninitialized data produces an actionable explicit animation.workspace requirement, never implicit initialization or an empty-list substitute. No name/id properties assumed. Zero-based indices are not persistent after reorder, insertion or deletion; relist before use. List native storyboards with document creationId/index refs, duration, playhead and exposed methods; no workspace switch.",
    example: {},
  },
  {
    item: {
      id: "animation.inspect",
      kind: "operation",
      method: "animation inspect",
      summary:
        "Inspect an existing storyboard without activating it or its workspace.",
      implementation: "catalog-declared",
      service: "python:animation.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["storyboard"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Requires an already active Animation workspace. Inactive or uninitialized data requires explicit animation.workspace with confirm:true before retry; inspection never initializes data.",
        "Read-only state observation, not action enumeration. Relist after reorder; no persistent storyboard identifier is claimed.",
      ],
    },
    searchText:
      'animation.inspect animation inspect cad animation inspect Inspect an existing storyboard without activating it or its workspace. storyboard Exact {document: document creationId, index: zero-based integer} ref returned by animation.list; not persistent after collection changes. storyboard {"storyboard":{"document":"creationId-from-animation.list","index":0}} Requires an already active Animation workspace. Inactive or uninitialized data requires explicit animation.workspace with confirm:true before retry; inspection never initializes data. Read-only state observation, not action enumeration. Relist after reorder; no persistent storyboard identifier is claimed. Inspect an existing storyboard without activating it or its workspace.',
    example: {
      storyboard: { document: "creationId-from-animation.list", index: 0 },
    },
  },
  {
    item: {
      id: "animation.workspace",
      kind: "operation",
      method: "animation workspace",
      summary:
        "Explicitly activate the scoped design's Animation workspace using AnimationManager.activateAnimationWorkspace.",
      implementation: "catalog-declared",
      service: "python:animation.workspace",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Calls the workspace API without accessing storyboards, including before animation data is initialized. No collection readiness claim is made.",
        "No automatic workspace restoration or document save. Requires no interactive command. Shared CAD wrapper may activate the target document for mutating commands.",
      ],
    },
    searchText:
      "animation.workspace animation workspace cad animation workspace Explicitly activate the scoped design's Animation workspace using AnimationManager.activateAnimationWorkspace. confirm Must be true. Changes workspace/UI state. confirm {\"confirm\":true} Calls the workspace API without accessing storyboards, including before animation data is initialized. No collection readiness claim is made. No automatic workspace restoration or document save. Requires no interactive command. Shared CAD wrapper may activate the target document for mutating commands. Explicitly activate the scoped design's Animation workspace using AnimationManager.activateAnimationWorkspace.",
    example: { confirm: true },
  },
  {
    item: {
      id: "animation.create",
      kind: "operation",
      method: "animation create",
      summary:
        "Create a real native storyboard with Storyboards.add(clean), returning its document/index ref.",
      implementation: "catalog-declared",
      service: "python:animation.create",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No name/id setters or actions are invented. Native creation may change active storyboard. No video publishing, save or rollback.",
        "Explicit activate:true initializes an inactive workspace before accessing its collection; collection-level validation can still fail afterward. Refs are document creationId/index, not persistent after reorder. Shared wrapper may activate the scoped document.",
      ],
    },
    searchText:
      'animation.create animation create cad animation create Create a real native storyboard with Storyboards.add(clean), returning its document/index ref. confirm clean activate Must be true; creates a document object. Boolean, default true: initial design transforms. False inherits previous storyboard transforms per SDK. Boolean, default false. Explicit opt-in to activate Animation workspace; otherwise it must already be active. confirm {"confirm":true,"clean":true,"activate":true} No name/id setters or actions are invented. Native creation may change active storyboard. No video publishing, save or rollback. Explicit activate:true initializes an inactive workspace before accessing its collection; collection-level validation can still fail afterward. Refs are document creationId/index, not persistent after reorder. Shared wrapper may activate the scoped document. Create a real native storyboard with Storyboards.add(clean), returning its document/index ref.',
    example: { confirm: true, clean: true, activate: true },
  },
  {
    item: {
      id: "animation.activate",
      kind: "operation",
      method: "animation activate",
      summary:
        "Activate an existing native storyboard using its exposed activate method.",
      implementation: "catalog-declared",
      service: "python:animation.activate",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["storyboard", "confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No automatic restoration. Missing stable methods fail explicitly. Explicit activate:true precedes collection-level validation when the workspace is inactive; activation may remain if later validation fails. Shared wrapper may activate the scoped document.",
      ],
    },
    searchText:
      'animation.activate animation activate cad animation activate Activate an existing native storyboard using its exposed activate method. storyboard confirm activate Document creationId/index ref from a fresh animation.list. Must be true; changes active storyboard and view. Boolean, default false. Explicit workspace activation opt-in. storyboard confirm {"storyboard":{"document":"creationId-from-animation.list","index":0},"confirm":true,"activate":true} No automatic restoration. Missing stable methods fail explicitly. Explicit activate:true precedes collection-level validation when the workspace is inactive; activation may remain if later validation fails. Shared wrapper may activate the scoped document. Activate an existing native storyboard using its exposed activate method.',
    example: {
      storyboard: { document: "creationId-from-animation.list", index: 0 },
      confirm: true,
      activate: true,
    },
  },
  {
    item: {
      id: "animation.play",
      kind: "operation",
      method: "animation play",
      summary:
        "Start playback of an already active storyboard; returns status:started and completed:false, not a completion claim.",
      implementation: "catalog-declared",
      service: "python:animation.play",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["storyboard", "confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No polling, background callback, guessed stop method or completion wait. Empty storyboards cannot play a positive interval.",
        "Explicit activate:true precedes collection/interval validation when the workspace is inactive; activation may remain if later validation fails. Shared wrapper may activate the scoped document. No action creation or video publishing.",
      ],
    },
    searchText:
      'animation.play animation play cad animation play Start playback of an already active storyboard; returns status:started and completed:false, not a completion claim. storyboard confirm activate begin end Fresh document creationId/index ref; storyboard must already be active. Must be true. Boolean, default false; opt in to workspace activation only, not storyboard activation. Finite seconds; default current playhead. Finite seconds; default storyboard.end. Requires 0 <= begin < end <= storyboard.end. storyboard confirm {"storyboard":{"document":"creationId-from-animation.list","index":0},"confirm":true,"begin":0,"end":5} No polling, background callback, guessed stop method or completion wait. Empty storyboards cannot play a positive interval. Explicit activate:true precedes collection/interval validation when the workspace is inactive; activation may remain if later validation fails. Shared wrapper may activate the scoped document. No action creation or video publishing. Start playback of an already active storyboard; returns status:started and completed:false, not a completion claim.',
    example: {
      storyboard: { document: "creationId-from-animation.list", index: 0 },
      confirm: true,
      begin: 0,
      end: 5,
    },
  },
  {
    item: {
      id: "animation.seek",
      kind: "operation",
      method: "animation seek",
      summary:
        "Set an already active storyboard's exposed writable playheadPosition in seconds.",
      implementation: "catalog-declared",
      service: "python:animation.seek",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["storyboard", "seconds", "confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No fake fallback if the property is unavailable/read-only. Explicit activate:true precedes collection/interval validation when the workspace is inactive; activation may remain if later validation fails. Shared wrapper may activate the scoped document. No restoration or video output.",
      ],
    },
    searchText:
      'animation.seek animation seek cad animation seek Set an already active storyboard\'s exposed writable playheadPosition in seconds. storyboard seconds confirm activate Fresh document creationId/index ref to an already active storyboard. Finite seconds within 0..storyboard.end, or -1 for scratch zone. Must be true; changes playback/view state. Boolean, default false; explicit workspace activation opt-in. storyboard seconds confirm {"storyboard":{"document":"creationId-from-animation.list","index":0},"seconds":0,"confirm":true} No fake fallback if the property is unavailable/read-only. Explicit activate:true precedes collection/interval validation when the workspace is inactive; activation may remain if later validation fails. Shared wrapper may activate the scoped document. No restoration or video output. Set an already active storyboard\'s exposed writable playheadPosition in seconds.',
    example: {
      storyboard: { document: "creationId-from-animation.list", index: 0 },
      seconds: 0,
      confirm: true,
    },
  },
  {
    item: {
      id: "motion.sample",
      kind: "operation",
      method: "motion sample",
      summary:
        "Synchronously sample explicit joint tracks through compiled joint.drive handlers, return actual joint values/checks/optional PNG files, and restore motion/camera by default in finally.",
      implementation: "catalog-declared",
      service: "python:motion.sample",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["tracks", "frameCount", "confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Kinematic samples, not FEA, dynamics, contact solving, continuous collision verification or persistent native storyboard actions.",
        "Requires active valid target document, idle/SelectCommand, non-Animation workspace, timeline end and no pending positions. Never switches workspace. Shared wrapper may activate the scoped document before the handler.",
        "Original values of all exposed DOFs must be within enabled limits even when restore:false. Native/proxy/external mutation eligibility is deferred to joint.drive; a later invalid track can fail after earlier tracks move. Inspect every native joint before sampling.",
        "No computeAll after joint.drive: recomputing can reset positions. Reads actual values after all tracks are driven, not just requested interpolation.",
        "Restoration is not rollback. Captured snapshots and document modified state can remain. Untracked solver-coupled state is not verified; unrelated objects are not deleted.",
        "If events change document/command/workspace, sampling aborts and unsafe restoration is skipped with explicit restoreErrors. No background thread, auto-save or document close.",
        "Files are not written by default; exported nonempty files are reported, not claimed as video. Completed frame exports remain on failure. Atomic no-overwrite publication requires filesystem hard-link support; no overwrite fallback. Owned temporary export directories are cleaned up.",
      ],
    },
    searchText:
      'motion.sample motion sample cad motion sample Synchronously sample explicit joint tracks through compiled joint.drive handlers, return actual joint values/checks/optional PNG files, and restore motion/camera by default in finally. tracks frameCount confirm restore checks frameFiles directory prefix width height realtime delay 1..64 distinct Joint/AsBuiltJoint tracks: {joint:token-ref, rotation?:{from:angle-expression,to:angle-expression}, slide?:{from:length-expression,to:length-expression}}. At least one supported DOF per track. Integer 2..240 inclusive. Linear interpolation includes both endpoints; all values/limits are validated before motion. Must be true even when restoring; joint.drive may capture position snapshots. Boolean, default true. Restore all exposed rotation/slide values on tracked joints and camera in finally; errors reported separately. False deliberately leaves the final/partial pose. Optional array, at most 64 existing check command inputs. Validated read-only at initial pose and evaluated per sampled pose; failed acceptance makes passed:false. Optional array of exactly frameCount distinct .png paths. CLI maps WSL/native paths like other exports; handler receives absolute native Fusion-machine paths. Existing parents required; no overwrite. Do not supply with directory/prefix. Optional output directory, CLI-mapped from WSL/native paths like other exports. Must already exist on the Fusion machine; creates prefix-000.png etc., never the directory. No default directory or overwrite. Optional filename prefix with 1..64 ASCII letters/digits/_/-, default frame; requires directory. Optional PNG width, integer 32..4096, default 1280; requires targets. Optional PNG height, integer 32..4096, default 720; requires targets. Boolean, default false. Explicit user-visible preview via Viewport.refresh/adsk.doEvents on the same UI thread. Active document and command checked each frame and after events. Finite seconds 0..0.1, default 0; nonzero requires realtime:true. Bounded synchronous delay, not real-time timing accuracy. tracks frameCount confirm {"tracks":[{"joint":{"token":"joint-token"},"rotation":{"from":"0 deg","to":"90 deg"},"slide":{"from":"0 mm","to":"10 mm"}}],"frameCount":5,"confirm":true} Kinematic samples, not FEA, dynamics, contact solving, continuous collision verification or persistent native storyboard actions. Requires active valid target document, idle/SelectCommand, non-Animation workspace, timeline end and no pending positions. Never switches workspace. Shared wrapper may activate the scoped document before the handler. Original values of all exposed DOFs must be within enabled limits even when restore:false. Native/proxy/external mutation eligibility is deferred to joint.drive; a later invalid track can fail after earlier tracks move. Inspect every native joint before sampling. No computeAll after joint.drive: recomputing can reset positions. Reads actual values after all tracks are driven, not just requested interpolation. Restoration is not rollback. Captured snapshots and document modified state can remain. Untracked solver-coupled state is not verified; unrelated objects are not deleted. If events change document/command/workspace, sampling aborts and unsafe restoration is skipped with explicit restoreErrors. No background thread, auto-save or document close. Files are not written by default; exported nonempty files are reported, not claimed as video. Completed frame exports remain on failure. Atomic no-overwrite publication requires filesystem hard-link support; no overwrite fallback. Owned temporary export directories are cleaned up. Synchronously sample explicit joint tracks through compiled joint.drive handlers, return actual joint values/checks/optional PNG files, and restore motion/camera by default in finally.',
    example: {
      tracks: [
        {
          joint: { token: "joint-token" },
          rotation: { from: "0 deg", to: "90 deg" },
          slide: { from: "0 mm", to: "10 mm" },
        },
      ],
      frameCount: 5,
      confirm: true,
    },
  },
  {
    item: {
      id: "animation.joints",
      kind: "operation",
      method: "animation joints",
      summary:
        "Alias of motion.sample: explicit bounded joint-track sampling, actual values, optional checks/PNG files, default finally restoration.",
      implementation: "catalog-declared",
      service: "python:animation.joints",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["tracks", "frameCount", "confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Same contract and limitations as motion.sample. Not FEA/dynamics, native storyboard actions or video publishing.",
        "Original values of all exposed DOFs must be within enabled limits even when restore:false. A later proxy/external track can fail joint.drive after earlier tracks move because eligibility is not fully preflighted; inspect all native joints first.",
        "Restores tracked joint motion and camera by default; snapshots/modified state and untracked solver-coupled state are not rolled back. Failures and restoreErrors are separate.",
        "No workspace switch, recompute, save, close or background callbacks. Existing shared wrapper may activate the scoped document. PNG publication requires filesystem hard-link support for atomic no-overwrite.",
      ],
    },
    searchText:
      'animation.joints animation joints cad animation joints Alias of motion.sample: explicit bounded joint-track sampling, actual values, optional checks/PNG files, default finally restoration. tracks frameCount confirm restore checks frameFiles directory prefix width height realtime delay As motion.sample: 1..64 distinct joint refs with explicit rotation and/or slide {from,to} dimensional expressions. Integer 2..240 inclusive. Must be true. Boolean, default true; motion/camera restoration, not rollback. At most 64 check inputs, prevalidated and measured per frame. Exactly frameCount nonexisting PNG targets with existing parents. CLI maps WSL/native paths like other exports; handler receives absolute native Fusion-machine paths. Mutually exclusive with directory/prefix; no overwrite. CLI-mapped WSL/native output directory, which must already exist on the Fusion machine. No automatic directory creation, default output or overwrite. 1..64 ASCII letters/digits/_/-, default frame; requires directory. Integer 32..4096, default 1280; requires output. Integer 32..4096, default 720; requires output. Boolean, default false; guarded synchronous UI refresh/events. Seconds 0..0.1; nonzero requires realtime:true. tracks frameCount confirm {"tracks":[{"joint":{"token":"slider-joint-token"},"slide":{"from":"0 mm","to":"10 mm"}}],"frameCount":3,"confirm":true} Same contract and limitations as motion.sample. Not FEA/dynamics, native storyboard actions or video publishing. Original values of all exposed DOFs must be within enabled limits even when restore:false. A later proxy/external track can fail joint.drive after earlier tracks move because eligibility is not fully preflighted; inspect all native joints first. Restores tracked joint motion and camera by default; snapshots/modified state and untracked solver-coupled state are not rolled back. Failures and restoreErrors are separate. No workspace switch, recompute, save, close or background callbacks. Existing shared wrapper may activate the scoped document. PNG publication requires filesystem hard-link support for atomic no-overwrite. Alias of motion.sample: explicit bounded joint-track sampling, actual values, optional checks/PNG files, default finally restoration.',
    example: {
      tracks: [
        {
          joint: { token: "slider-joint-token" },
          slide: { from: "0 mm", to: "10 mm" },
        },
      ],
      frameCount: 3,
      confirm: true,
    },
  },
  {
    item: {
      id: "appearance.create",
      kind: "operation",
      method: "appearance create",
      summary:
        "Create a design-local appearance by copying a library or design appearance (with a new name) or, when the installed SDK supports it, a neutral appearance. Returns the actual copy ID, never an assumed ID.",
      implementation: "catalog-declared",
      service: "python:appearance.create",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Appearances.add is a preview feature; prefer copying an existing appearance by id. The copy is design-local and its actual ID is returned; a copied ID is never assumed unique. Appearance is visual only and independent from physical material.",
      ],
    },
    searchText:
      'appearance.create appearance create cad appearance create Create a design-local appearance by copying a library or design appearance (with a new name) or, when the installed SDK supports it, a neutral appearance. Returns the actual copy ID, never an assumed ID. name id library surfaceType Required nonempty new name; must be unique within the design appearances. Optional exact appearance ID to copy (from appearance.list). Optional loaded library ID containing the appearance; omit for design-local. Optional opaque/metal/transparent for a neutral add; ignored when copying by id. name {"name":"Custom Paint","id":"appearance-id","library":"loaded-library-id"} Appearances.add is a preview feature; prefer copying an existing appearance by id. The copy is design-local and its actual ID is returned; a copied ID is never assumed unique. Appearance is visual only and independent from physical material. Create a design-local appearance by copying a library or design appearance (with a new name) or, when the installed SDK supports it, a neutral appearance. Returns the actual copy ID, never an assumed ID.',
    example: {
      name: "Custom Paint",
      id: "appearance-id",
      library: "loaded-library-id",
    },
  },
  {
    item: {
      id: "appearance.edit",
      kind: "operation",
      method: "appearance edit",
      summary:
        "Edit a design-local appearance: rename it and set typed properties through appearanceProperties. Returns before/after typed properties.",
      implementation: "catalog-declared",
      service: "python:appearance.edit",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["id"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Targets design-local appearances only; copy a library resource first with appearance.create. Typed properties are set via the concrete Property subclasses; read-only properties are rejected. Editing a property value removes any connected texture on a FloatProperty.",
      ],
    },
    searchText:
      'appearance.edit appearance edit cad appearance edit Edit a design-local appearance: rename it and set typed properties through appearanceProperties. Returns before/after typed properties. id name properties Required exact design-local appearance ID from appearance.list. Optional new unique name. Optional nonempty array of {id, value}; value type must match the property (float/int/bool/string/choice/color). id {"id":"appearance-id","name":"Matte Red","properties":[{"id":"surface_roughness","value":0.4}]} Targets design-local appearances only; copy a library resource first with appearance.create. Typed properties are set via the concrete Property subclasses; read-only properties are rejected. Editing a property value removes any connected texture on a FloatProperty. Edit a design-local appearance: rename it and set typed properties through appearanceProperties. Returns before/after typed properties.',
    example: {
      id: "appearance-id",
      name: "Matte Red",
      properties: [{ id: "surface_roughness", value: 0.4 }],
    },
  },
  {
    item: {
      id: "appearance.texture",
      kind: "operation",
      method: "appearance texture",
      summary:
        "Connect or disconnect a texture image on an appearance channel (color/normal/roughness) and set real-world scale, bump type and rotation.",
      implementation: "catalog-declared",
      service: "python:appearance.texture",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["id", "channel"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "colorTexture/normalTexture/roughnessTexture are preview features; the image is embedded in the document but the returned path may differ after save/reopen. Real-world scale and bump use appearanceProperties only when a writable property exists; otherwise those sub-fields are reported blocked, never silently ignored.",
      ],
    },
    searchText:
      'appearance.texture appearance texture cad appearance texture Connect or disconnect a texture image on an appearance channel (color/normal/roughness) and set real-world scale, bump type and rotation. id channel image scaleX scaleY rotation bump lock Required design-local appearance ID. color, normal, or roughness. Optional path to the texture image; empty string disconnects it. Optional real-world scale X length expression. Optional real-world scale Y length expression. Optional angle expression. Optional boolean; true selects height-map bump on the normal channel. Optional boolean; true makes scaleX/scaleY follow each other when only one is given. id channel {"id":"appearance-id","channel":"normal","image":"C:/textures/height.png","bump":true} colorTexture/normalTexture/roughnessTexture are preview features; the image is embedded in the document but the returned path may differ after save/reopen. Real-world scale and bump use appearanceProperties only when a writable property exists; otherwise those sub-fields are reported blocked, never silently ignored. Connect or disconnect a texture image on an appearance channel (color/normal/roughness) and set real-world scale, bump type and rotation.',
    example: {
      id: "appearance-id",
      channel: "normal",
      image: "C:/textures/height.png",
      bump: true,
    },
  },
  {
    item: {
      id: "appearance.projection",
      kind: "operation",
      method: "appearance projection",
      summary:
        "Read or set the texture projection type (automatic/planar/box/spherical/cylindrical) of a design-local appearance.",
      implementation: "catalog-declared",
      service: "python:appearance.projection",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["id"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Projection is a texture property, not a geometric projection frame. If the installed SDK exposes no writable texture_ProjectionType property, a set request is blocked.",
      ],
    },
    searchText:
      'appearance.projection appearance projection cad appearance projection Read or set the texture projection type (automatic/planar/box/spherical/cylindrical) of a design-local appearance. id projection Required design-local appearance ID. automatic, planar, box, spherical, or cylindrical; omitted reads current. id {"id":"appearance-id","projection":"planar"} Projection is a texture property, not a geometric projection frame. If the installed SDK exposes no writable texture_ProjectionType property, a set request is blocked. Read or set the texture projection type (automatic/planar/box/spherical/cylindrical) of a design-local appearance.',
    example: { id: "appearance-id", projection: "planar" },
  },
  {
    item: {
      id: "appearance.assign-map",
      kind: "operation",
      method: "appearance assign-map",
      summary:
        "Read the visual appearance assignment map across selected entities and optionally compare it against an expected physical appearance, returning mismatches.",
      implementation: "catalog-declared",
      service: "python:appearance.assign-map",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Read-only. A face reads its body appearance and an occurrence reads its component definition. Equal IDs do not establish inheritance provenance. A duplicate name/ID is a mismatch candidate, never assumed equivalent.",
      ],
    },
    searchText:
      'appearance.assign-map appearance assign-map cad appearance assign-map Read the visual appearance assignment map across selected entities and optionally compare it against an expected physical appearance, returning mismatches. refs expected library Optional nonempty Component/BRepBody/BRepFace/Occurrence refs; omit to map all bodies/components/faces/occurrences. Optional map of {ref name -> expected appearance id}; mismatches are reported. Optional library ID; not used for the read, kept for workflow symmetry. {"refs":[{"kind":"body","token":"body-token"}],"expected":{"Body":"appearance-id"}} Read-only. A face reads its body appearance and an occurrence reads its component definition. Equal IDs do not establish inheritance provenance. A duplicate name/ID is a mismatch candidate, never assumed equivalent. Read the visual appearance assignment map across selected entities and optionally compare it against an expected physical appearance, returning mismatches.',
    example: {
      refs: [{ kind: "body", token: "body-token" }],
      expected: { Body: "appearance-id" },
    },
  },
  {
    item: {
      id: "material.create",
      kind: "operation",
      method: "material create",
      summary:
        "Create a design-local physical material by copying a library or design material with a new name. Returns the actual copy ID.",
      implementation: "catalog-declared",
      service: "python:material.create",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "id"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Physical materials can only be copied (Materials.addByCopy); there is no neutral add. The copy is design-local and the actual ID is returned. No density/mass validation is performed.",
      ],
    },
    searchText:
      'material.create material create cad material create Create a design-local physical material by copying a library or design material with a new name. Returns the actual copy ID. name id library Required nonempty new name; must be unique within the design materials. Required exact material ID to copy (from material.list). Optional loaded library ID containing the material. name id {"name":"Custom ABS","id":"material-id","library":"loaded-library-id"} Physical materials can only be copied (Materials.addByCopy); there is no neutral add. The copy is design-local and the actual ID is returned. No density/mass validation is performed. Create a design-local physical material by copying a library or design material with a new name. Returns the actual copy ID.',
    example: {
      name: "Custom ABS",
      id: "material-id",
      library: "loaded-library-id",
    },
  },
  {
    item: {
      id: "material.edit",
      kind: "operation",
      method: "material edit",
      summary:
        "Edit a design-local physical material: rename, set description and set typed physical properties through materialProperties.",
      implementation: "catalog-declared",
      service: "python:material.edit",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["id"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Targets design-local materials only; copy a library resource first with material.create. A missing density is reported, never replaced by a default. Physical material is separate from visual appearance.",
      ],
    },
    searchText:
      'material.edit material edit cad material edit Edit a design-local physical material: rename, set description and set typed physical properties through materialProperties. id name description properties Required exact design-local material ID. Optional new unique name. Optional material description string. Optional nonempty array of {id, value}; value type must match the property. id {"id":"material-id","name":"Custom ABS","properties":[{"id":"density","value":1.05}]} Targets design-local materials only; copy a library resource first with material.create. A missing density is reported, never replaced by a default. Physical material is separate from visual appearance. Edit a design-local physical material: rename, set description and set typed physical properties through materialProperties.',
    example: {
      id: "material-id",
      name: "Custom ABS",
      properties: [{ id: "density", value: 1.05 }],
    },
  },
  {
    item: {
      id: "material.assign-map",
      kind: "operation",
      method: "material assign-map",
      summary:
        "Read the physical material assignment map across selected entities and optionally compare it against expected materials, returning mismatches.",
      implementation: "catalog-declared",
      service: "python:material.assign-map",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Read-only. A face reads its body material and an occurrence reads its component definition. Equal IDs do not establish inheritance. No mass or density validation is performed.",
      ],
    },
    searchText:
      'material.assign-map material assign-map cad material assign-map Read the physical material assignment map across selected entities and optionally compare it against expected materials, returning mismatches. refs expected library Optional nonempty Component/BRepBody/BRepFace/Occurrence refs; omit to map all. Optional map of {ref name -> expected material id}; mismatches are reported. Optional library ID; not used for the read. {"refs":[{"kind":"body","token":"body-token"}],"expected":{"Body":"material-id"}} Read-only. A face reads its body material and an occurrence reads its component definition. Equal IDs do not establish inheritance. No mass or density validation is performed. Read the physical material assignment map across selected entities and optionally compare it against expected materials, returning mismatches.',
    example: {
      refs: [{ kind: "body", token: "body-token" }],
      expected: { Body: "material-id" },
    },
  },
  {
    item: {
      id: "styles.report",
      kind: "operation",
      method: "styles report",
      summary:
        "Aggregate appearance and material states across definitions/instances/faces with duplicate name/ID and missing-density detection.",
      implementation: "catalog-declared",
      service: "python:styles.report",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Read-only. A duplicate name/ID is reported, not assumed equivalent. A missing material density is reported, never replaced. Appearance and physical material are reported separately.",
      ],
    },
    searchText:
      'styles.report styles report cad styles report Aggregate appearance and material states across definitions/instances/faces with duplicate name/ID and missing-density detection. refs Optional nonempty refs to scope the report; omit to map all bodies/components/faces/occurrences. {"refs":[{"kind":"body","token":"body-token"}]} Read-only. A duplicate name/ID is reported, not assumed equivalent. A missing material density is reported, never replaced. Appearance and physical material are reported separately. Aggregate appearance and material states across definitions/instances/faces with duplicate name/ID and missing-density detection.',
    example: { refs: [{ kind: "body", token: "body-token" }] },
  },
  {
    item: {
      id: "component.inspect",
      kind: "operation",
      method: "component inspect",
      summary:
        "Inspect a component definition and its native bodies/direct child occurrences. Returns component, bodies and occurrences.",
      implementation: "catalog-declared",
      service: "python:component.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Definition inspection, not recursive assembly geometry. Does not activate or recompute.",
      ],
    },
    searchText:
      'component.inspect component inspect cad component inspect Inspect a component definition and its native bodies/direct child occurrences. Returns component, bodies and occurrences. component Unique component reference; defaults to the explicitly configured context component, or root when none is configured (not the UI selection). {"component":"root"} Definition inspection, not recursive assembly geometry. Does not activate or recompute. Inspect a component definition and its native bodies/direct child occurrences. Returns component, bodies and occurrences.',
    example: { component: "root" },
  },
  {
    item: {
      id: "component.create",
      kind: "operation",
      method: "component create",
      summary:
        "Create a component and occurrence directly under root. Returns component, occurrence, bodies and atomic:false.",
      implementation: "catalog-declared",
      service: "python:component.create",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Root children only. Placement expressions are evaluated, not persistent equations. Parametric history must be at its end with no pending positions. No external file insertion, save or activation.",
      ],
    },
    searchText:
      'component.create component create cad component create Create a component and occurrence directly under root. Returns component, occurrence, bodies and atomic:false. name placement Nonempty component name, must not already exist. Optional absolute root-frame {translation:[three length expressions],axis:[three unitless numbers],angle:angle expression}. Axis and angle must appear together. Defaults to identity. name {"name":"Bracket","placement":{"translation":["0 mm","0 mm","20 mm"]}} Root children only. Placement expressions are evaluated, not persistent equations. Parametric history must be at its end with no pending positions. No external file insertion, save or activation. Create a component and occurrence directly under root. Returns component, occurrence, bodies and atomic:false.',
    example: {
      name: "Bracket",
      placement: { translation: ["0 mm", "0 mm", "20 mm"] },
    },
  },
  {
    item: {
      id: "component.rename",
      kind: "operation",
      method: "component rename",
      summary:
        "Rename a component definition; all linked occurrences reflect the change. Returns component and affectsAllInstances:true.",
      implementation: "catalog-declared",
      service: "python:component.rename",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["component", "name"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Not an occurrence-only label. References should use tokens after rename; duplicate display names remain ambiguous.",
      ],
    },
    searchText:
      'component.rename component rename cad component rename Rename a component definition; all linked occurrences reflect the change. Returns component and affectsAllInstances:true. component name Unique component reference through core resolution. Nonempty new definition name. component name {"component":"Bracket","name":"MountBracket"} Not an occurrence-only label. References should use tokens after rename; duplicate display names remain ambiguous. Rename a component definition; all linked occurrences reflect the change. Returns component and affectsAllInstances:true.',
    example: { component: "Bracket", name: "MountBracket" },
  },
  {
    item: {
      id: "component.reparent",
      kind: "operation",
      method: "component reparent",
      summary:
        "Move an occurrence into a destination occurrence's component while preserving world pose. Returns the moved occurrence reference and affected paths.",
      implementation: "catalog-declared",
      service: "python:component.reparent",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["occurrence", "target", "confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No root destination, external referenced occurrences/ancestors or component cycles. Repeated destination requires sharedParentPolicy:allInstances; every instance becomes a parent. World pose is preserved (moveToComponent) and read back. Requires end-of-history and no pending positions. Fusion failures propagate without rollback.",
      ],
    },
    searchText:
      'component.reparent component reparent cad component reparent Move an occurrence into a destination occurrence\'s component while preserving world pose. Returns the moved occurrence reference and affected paths. occurrence target confirm sharedParentPolicy Native occurrence reference; direct root or nested (unambiguous root-context full path). External referenced occurrences and their ancestors are rejected. Destination occurrence; its component becomes the parent. A repeated (multi-instance) destination requires sharedParentPolicy:allInstances. Must be true; changes assembly hierarchy and may affect dependencies. Optional; must be allInstances when the destination component is repeated. Nested reparent of a repeated source definition is rejected. occurrence target confirm {"occurrence":"Bolt:1","target":"Bracket:1","confirm":true} No root destination, external referenced occurrences/ancestors or component cycles. Repeated destination requires sharedParentPolicy:allInstances; every instance becomes a parent. World pose is preserved (moveToComponent) and read back. Requires end-of-history and no pending positions. Fusion failures propagate without rollback. Move an occurrence into a destination occurrence\'s component while preserving world pose. Returns the moved occurrence reference and affected paths.',
    example: { occurrence: "Bolt:1", target: "Bracket:1", confirm: true },
  },
  {
    item: {
      id: "component.from_bodies",
      kind: "operation",
      method: "component from_bodies",
      summary:
        "Create a root child component and move explicit root bodies into it. Returns component, occurrence, moved bodies and atomic:false.",
      implementation: "catalog-declared",
      service: "python:component.from_bodies",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "bodies", "confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Only native root BRep bodies. Moves preserve assembly position. Does not reconstruct or relocate an entire original feature history. Non-atomic; later body moves may fail after component creation.",
      ],
    },
    searchText:
      'component.from_bodies component from_bodies cad component from_bodies Create a root child component and move explicit root bodies into it. Returns component, occurrence, moved bodies and atomic:false. name bodies confirm placement New unique component name. Nonempty array of distinct native root body references. Must be true; bodies move, they are not copied. Optional absolute root-frame translation/axis/angle object as in component.create. name bodies confirm {"name":"Housing","bodies":[{"token":"body-token"}],"confirm":true} Only native root BRep bodies. Moves preserve assembly position. Does not reconstruct or relocate an entire original feature history. Non-atomic; later body moves may fail after component creation. Create a root child component and move explicit root bodies into it. Returns component, occurrence, moved bodies and atomic:false.',
    example: {
      name: "Housing",
      bodies: [{ token: "body-token" }],
      confirm: true,
    },
  },
  {
    item: {
      id: "occurrence.add",
      kind: "operation",
      method: "occurrence add",
      summary:
        "Instance an existing component or make an independent definition copy. Returns occurrence, component, copyMode and affected paths.",
      implementation: "catalog-declared",
      service: "python:occurrence.add",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["component", "copyMode"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No external referenced component insertion. Destination may be root or a nested occurrence; placementSpace root|parent is required for nested placement. Placement expressions are not regenerated. Requires timeline end and no pending positions.",
      ],
    },
    searchText:
      'occurrence.add occurrence add cad occurrence add Instance an existing component or make an independent definition copy. Returns occurrence, component, copyMode and affected paths. component copyMode placement name destination placementSpace sharedParentPolicy Unique non-root component reference. Required explicit linked (addExistingComponent) or independent (addNewComponentCopy/Paste New). Optional absolute root-frame {translation:[length expressions],axis:[unitless numbers],angle:angle expression}; default identity. Optional name of an independent component copy; forbidden for linked mode. Optional; \'root\' (default) or an occurrence reference (direct root or nested full path). A repeated destination component requires sharedParentPolicy:allInstances; cycles are rejected. Optional; only valid with placement and a non-root destination. root evaluates placement in the root frame; parent evaluates it in the destination parent-local frame. Required for nested placement. Optional; must be allInstances when a linked destination parent is repeated (multi-instance). component copyMode {"component":"Bolt","copyMode":"linked","placement":{"translation":["20 mm","0 mm","0 mm"]}} No external referenced component insertion. Destination may be root or a nested occurrence; placementSpace root|parent is required for nested placement. Placement expressions are not regenerated. Requires timeline end and no pending positions. Instance an existing component or make an independent definition copy. Returns occurrence, component, copyMode and affected paths.',
    example: {
      component: "Bolt",
      copyMode: "linked",
      placement: { translation: ["20 mm", "0 mm", "0 mm"] },
    },
  },
  {
    item: {
      id: "occurrence.duplicate",
      kind: "operation",
      method: "occurrence duplicate",
      summary:
        "Duplicate an occurrence with explicit linked versus independent semantics. Returns occurrence, component, copyMode and affected paths.",
      implementation: "catalog-declared",
      service: "python:occurrence.duplicate",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["occurrence", "copyMode"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No external referenced source or destination. Nested destinations are resolved by unambiguous root-context path; placementSpace root|parent is required for nested placement. Without placement, a root duplicate copies the source transform2, while a nested duplicate converts the source world pose to the destination parent-local frame. Copy semantics are not inferred. Placement is a snapshot, not a parameter equation.",
      ],
    },
    searchText:
      'occurrence.duplicate occurrence duplicate cad occurrence duplicate Duplicate an occurrence with explicit linked versus independent semantics. Returns occurrence, component, copyMode and affected paths. occurrence copyMode placement name destination placementSpace sharedParentPolicy Native occurrence reference; direct root or nested (unambiguous root-context full path). External referenced occurrences and their ancestors are rejected. linked shares the definition; independent uses Paste New API to copy its own sketches/features. Optional absolute root-frame translation/axis/angle; omitted means copy source pose. Optional independent-copy component name; prohibited in linked mode. Optional; \'root\' (default) or an occurrence reference (direct root or nested full path). A repeated destination component requires sharedParentPolicy:allInstances; cycles are rejected. Optional; root|parent selects the coordinate frame a supplied placement is expressed in, and is required when placement is supplied with a non-root destination: root means root-frame (converted to the destination parent-local frame), parent means already in the destination parent-local frame. Optional; must be allInstances when a linked destination parent is repeated (multi-instance). occurrence copyMode {"occurrence":"Bolt:1","copyMode":"independent","name":"SpecialBolt"} No external referenced source or destination. Nested destinations are resolved by unambiguous root-context path; placementSpace root|parent is required for nested placement. Without placement, a root duplicate copies the source transform2, while a nested duplicate converts the source world pose to the destination parent-local frame. Copy semantics are not inferred. Placement is a snapshot, not a parameter equation. Duplicate an occurrence with explicit linked versus independent semantics. Returns occurrence, component, copyMode and affected paths.',
    example: {
      occurrence: "Bolt:1",
      copyMode: "independent",
      name: "SpecialBolt",
    },
  },
  {
    item: {
      id: "occurrence.transform",
      kind: "operation",
      method: "occurrence transform",
      summary:
        "Set an absolute root-frame occurrence transform and capture pending positions in parametric designs. Returns occurrence inspection, snapshot and relationship description.",
      implementation: "catalog-declared",
      service: "python:occurrence.transform",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["occurrence", "placement"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence.",
        "Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused.",
        "Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback.",
      ],
    },
    searchText:
      'occurrence.transform occurrence transform cad occurrence transform Set an absolute root-frame occurrence transform and capture pending positions in parametric designs. Returns occurrence inspection, snapshot and relationship description. occurrence placement schemaVersion frame sharedParentPolicy Explicit ungrounded occurrence, including a full nested path. Shared parent edits require allInstances policy. Absolute translation/axis/angle as before, or {matrix:[16 row-major finite numbers],translationUnits:mm|cm|m|in|ft}. Proper rigid transforms only; from occurrence-local to frame (default root). Optional integer 1. Version 1 frame creation defaults onExisting to error. root, component, context, or {component:REF}, {occurrence:REF,datum?:NAME}, {component:REF,datum:NAME}, {sketch:REF}. Full nested occurrence paths are supported; repeated definitions require explicit occurrence context. error (default) or allInstances for a nested native occurrence reused through multiple parent instances. occurrence placement {"occurrence":"Bracket:1","placement":{"translation":["10 mm","0 mm","0 mm"],"axis":[0,0,1],"angle":"90 deg"}} GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence. Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused. Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback. Set an absolute root-frame occurrence transform and capture pending positions in parametric designs. Returns occurrence inspection, snapshot and relationship description.',
    example: {
      occurrence: "Bracket:1",
      placement: {
        translation: ["10 mm", "0 mm", "0 mm"],
        axis: [0, 0, 1],
        angle: "90 deg",
      },
    },
  },
  {
    item: {
      id: "occurrence.align",
      kind: "operation",
      method: "occurrence align",
      summary:
        "Match a root occurrence's origin and axes to another occurrence once, with parametric position capture. Returns occurrence inspection and snapshot.",
      implementation: "catalog-declared",
      service: "python:occurrence.align",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["occurrence", "target"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence.",
        "Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused.",
        "Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback.",
      ],
    },
    searchText:
      'occurrence.align occurrence align cad occurrence align Match a root occurrence\'s origin and axes to another occurrence once, with parametric position capture. Returns occurrence inspection and snapshot. occurrence target schemaVersion source sharedParentPolicy Explicit ungrounded occurrence, including a full nested path. Shared parent edits require allInstances policy. Occurrence reference as before, or an explicit frame descriptor (including named datum/sketch). Optional integer 1. Version 1 frame creation defaults onExisting to error. Optional frame descriptor explicitly scoped to the moved occurrence (usually {occurrence:REF,datum:NAME}). Defaults to occurrence origin. error or allInstances; nested native placement edits all repeated parent-definition instances. occurrence target {"occurrence":"Bracket:1","target":"Fixture:1"} GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence. Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused. Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback. Match a root occurrence\'s origin and axes to another occurrence once, with parametric position capture. Returns occurrence inspection and snapshot.',
    example: { occurrence: "Bracket:1", target: "Fixture:1" },
  },
  {
    item: {
      id: "joint.rigid",
      kind: "operation",
      method: "joint rigid",
      summary:
        "Create a rigid joint: default asBuilt preserves current placement; opt-in regular creates an associative root Joint with explicit origins and pose policy.",
      implementation: "catalog-declared",
      service: "python:joint.rigid",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "occurrenceOne", "occurrenceTwo"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence.",
        "Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused.",
        "Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback.",
      ],
    },
    searchText:
      'joint.rigid joint rigid cad joint rigid Create a rigid joint: default asBuilt preserves current placement; opt-in regular creates an associative root Joint with explicit origins and pose policy. name occurrenceOne occurrenceTwo mode confirm originOne originTwo posePolicy angle offset isFlipped linearTolerance angularTolerance groundingPolicy schemaVersion Nonempty unique joint name. Explicit full-path occurrence reference, including nested instances. Distinct non-ancestor occurrence reference, including nested instances. Optional asBuilt (default, legacy-compatible) or regular. Required true in regular mode; optional true in asBuilt mode if supplied. Regular only: {ref:JointOrigin} native to occurrenceOne\'s component, or {point,xAxis,zAxis} native SDK refs owned by that same input component. Regular only: matching JointOrigin or scoped point/axis refs owned by occurrenceTwo\'s component. Regular only: preserve verifies all occurrence poses within declared tolerances; moveSecond permits movement only in occurrenceTwo\'s subtree. Regular only: angle expression, default 0 deg. Regular only: length expression, default 0 mm. Regular only: boolean, default false. Regular only: required positive length tolerance for protected world-pose comparisons. Regular only: required positive angle tolerance for protected world-pose comparisons. Regular only: only reject is accepted; grounded inputs are rejected and never automatically ungrounded. Optional integer 1. Version 1 frame creation defaults onExisting to error. name occurrenceOne occurrenceTwo {"name":"FixedMount","occurrenceOne":"Base:1","occurrenceTwo":"Bracket:1"} GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence. Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused. Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback. Create a rigid joint: default asBuilt preserves current placement; opt-in regular creates an associative root Joint with explicit origins and pose policy.',
    example: {
      name: "FixedMount",
      occurrenceOne: "Base:1",
      occurrenceTwo: "Bracket:1",
    },
  },
  {
    item: {
      id: "joint.revolute",
      kind: "operation",
      method: "joint revolute",
      summary:
        "Create a real one-rotation-DOF as-built joint. Returns joint inspection, type and asBuilt:true.",
      implementation: "catalog-declared",
      service: "python:joint.revolute",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "occurrenceOne", "occurrenceTwo"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence.",
        "Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused.",
        "Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback.",
      ],
    },
    searchText:
      'joint.revolute joint revolute cad joint revolute Create a real one-rotation-DOF as-built joint. Returns joint inspection, type and asBuilt:true. name occurrenceOne occurrenceTwo point axis limits confirm schemaVersion frame associativity Joint name. Explicit full-path occurrence reference, including nested instances. Distinct non-ancestor occurrence reference, including nested instances. ConstructionPoint, SketchPoint or BRepVertex native to root or in an explicit proxy context of one input occurrence. Bare origin always means the native root origin, regardless of selected component. X, Y, Z or {ref:ConstructionAxis reference}. Explicit axes must belong to root or one input occurrence. Raw vectors are not accepted. Optional {rotation:{...}} using joint.limits fields; requires confirm:true. Prevalidated against input motion before add, then applied to the real created joint and read back. Native add does not reliably transfer input limits. Must be true when limits are supplied. Optional integer 1. Version 1 frame creation defaults onExisting to error. Optional FRAME descriptor replacing point+axis. Uses frame +Z and snapshot helper geometry. Does not reposition occurrences. snapshot required with frame; the resulting joint natively references constant helpers. name occurrenceOne occurrenceTwo {"name":"Hinge","occurrenceOne":"Base:1","occurrenceTwo":"Arm:1","point":"origin","axis":"Z"} GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence. Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused. Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback. Create a real one-rotation-DOF as-built joint. Returns joint inspection, type and asBuilt:true.',
    example: {
      name: "Hinge",
      occurrenceOne: "Base:1",
      occurrenceTwo: "Arm:1",
      point: "origin",
      axis: "Z",
    },
  },
  {
    item: {
      id: "joint.slider",
      kind: "operation",
      method: "joint slider",
      summary:
        "Create a real one-translation-DOF as-built joint. Returns joint inspection, type and asBuilt:true.",
      implementation: "catalog-declared",
      service: "python:joint.slider",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "occurrenceOne", "occurrenceTwo"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence.",
        "Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused.",
        "Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback.",
      ],
    },
    searchText:
      'joint.slider joint slider cad joint slider Create a real one-translation-DOF as-built joint. Returns joint inspection, type and asBuilt:true. name occurrenceOne occurrenceTwo point axis limits confirm schemaVersion frame associativity Joint name. Explicit full-path occurrence reference, including nested instances. Distinct non-ancestor occurrence reference, including nested instances. Native root point/vertex or explicit point/vertex proxy belonging to one input occurrence. Bare origin always means native root origin. X, Y, Z or {ref:ConstructionAxis reference}. Explicit axes must belong to root or one input occurrence. Raw vectors are not accepted. Optional {slide:{...}} using joint.limits fields; prevalidated against input motion before add, then applied to the real created joint and read back. Must be true when limits are supplied. Optional integer 1. Version 1 frame creation defaults onExisting to error. Optional FRAME descriptor replacing point+axis. Uses frame +Z and snapshot helper geometry. Does not reposition occurrences. snapshot required with frame; the resulting joint natively references constant helpers. name occurrenceOne occurrenceTwo {"name":"Rail","occurrenceOne":"Base:1","occurrenceTwo":"Carriage:1","point":"origin","axis":"X"} GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence. Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused. Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback. Create a real one-translation-DOF as-built joint. Returns joint inspection, type and asBuilt:true.',
    example: {
      name: "Rail",
      occurrenceOne: "Base:1",
      occurrenceTwo: "Carriage:1",
      point: "origin",
      axis: "X",
    },
  },
  {
    item: {
      id: "joint.cylindrical",
      kind: "operation",
      method: "joint cylindrical",
      summary:
        "Create a real coaxial rotation-and-slide as-built joint. Returns joint inspection, type and asBuilt:true.",
      implementation: "catalog-declared",
      service: "python:joint.cylindrical",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "occurrenceOne", "occurrenceTwo"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence.",
        "Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused.",
        "Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback.",
      ],
    },
    searchText:
      'joint.cylindrical joint cylindrical cad joint cylindrical Create a real coaxial rotation-and-slide as-built joint. Returns joint inspection, type and asBuilt:true. name occurrenceOne occurrenceTwo point axis limits confirm schemaVersion frame associativity Joint name. Explicit full-path occurrence reference, including nested instances. Distinct non-ancestor occurrence reference, including nested instances. Native root construction/sketch point or BRep vertex, or explicit proxy in one input occurrence. Bare origin always means native root origin. X, Y, Z or {ref:ConstructionAxis reference}. Explicit axes must belong to root or one input occurrence. Raw vectors are not accepted. Optional {rotation:{...},slide:{...}} using joint.limits fields. Both axes prevalidated against input motion before add, then applied to the real created joint and read back. Post-add failure retains the created reference; no automatic deletion. Must be true when limits are supplied. Optional integer 1. Version 1 frame creation defaults onExisting to error. Optional FRAME descriptor replacing point+axis. Uses frame +Z and snapshot helper geometry. Does not reposition occurrences. snapshot required with frame; the resulting joint natively references constant helpers. name occurrenceOne occurrenceTwo {"name":"ShaftGuide","occurrenceOne":"Guide:1","occurrenceTwo":"Shaft:1","point":"origin","axis":"Z"} GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence. Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused. Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback. Create a real coaxial rotation-and-slide as-built joint. Returns joint inspection, type and asBuilt:true.',
    example: {
      name: "ShaftGuide",
      occurrenceOne: "Guide:1",
      occurrenceTwo: "Shaft:1",
      point: "origin",
      axis: "Z",
    },
  },
  {
    item: {
      id: "joint.inspect",
      kind: "operation",
      method: "joint inspect",
      summary:
        "Read a real Joint/AsBuiltJoint, actual motion values and limits without mutation. Returns joint, motionType, occurrences, scope, units, limits and rotationValue/slideValue when available.",
      implementation: "catalog-declared",
      service: "python:joint.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["joint"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "limits.rotation/slide report actual minimumValue, maximumValue, restValue and all three is...ValueEnabled flags, including disabled stored values. Per-axis units are rad/cm. Values are doubles, not model parameter expressions; parametricExpressions:false.",
        "Native joint definitions and explicit occurrence proxies can be inspected. A null occurrence is preserved as null (for joints to root). No activation, animation, recompute, pending-position capture or selection changes. Joint names are not enumerated; use tokens.",
      ],
    },
    searchText:
      'joint.inspect joint inspect cad joint inspect Read a real Joint/AsBuiltJoint, actual motion values and limits without mutation. Returns joint, motionType, occurrences, scope, units, limits and rotationValue/slideValue when available. joint Core-resolvable token reference to Joint or AsBuiltJoint; use returned tokens, not bare joint names. joint {"joint":{"token":"joint-token"}} limits.rotation/slide report actual minimumValue, maximumValue, restValue and all three is...ValueEnabled flags, including disabled stored values. Per-axis units are rad/cm. Values are doubles, not model parameter expressions; parametricExpressions:false. Native joint definitions and explicit occurrence proxies can be inspected. A null occurrence is preserved as null (for joints to root). No activation, animation, recompute, pending-position capture or selection changes. Joint names are not enumerated; use tokens. Read a real Joint/AsBuiltJoint, actual motion values and limits without mutation. Returns joint, motionType, occurrences, scope, units, limits and rotationValue/slideValue when available.',
    example: { joint: { token: "joint-token" } },
  },
  {
    item: {
      id: "joint.limits",
      kind: "operation",
      method: "joint limits",
      summary:
        "Set real joint limits after full prevalidation and explicit confirmation. Returns actual joint/motion/limit inspection. Use joint.inspect for read-only limits.",
      implementation: "catalog-declared",
      service: "python:joint.limits",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["joint", "limits", "confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Every supplied axis is validated before any writes. Values must be finite, stored minimum <= maximum, and an enabled or explicitly supplied rest must lie within enabled bounds. Irrelevant axes, unknown fields, empty edits and incompatible/unitless expressions are rejected. Requires timeline end and no pending positions.",
        "JointLimits properties are numeric doubles in rad/cm, not expression-owned ModelParameters. Expressions are evaluated once; no persistent parameter link is created. Neither this operation nor joint.drive creates parameter equations.",
        "Temporarily disables flags during assignments, then restores the requested flags and verifies readback. On failure attempts restoration of every edited axis and flag; raises an error containing original error, rollback.restored/errors, actual limits and atomic:false. Restoration can fail and is never claimed to be an atomic model/solver rollback.",
        "No custom axes, nested joint creation, motion animation or collision checking. Read-only inspection remains joint.inspect, not joint.limits without confirm.",
      ],
    },
    searchText:
      'joint.limits joint limits cad joint limits Set real joint limits after full prevalidation and explicit confirmation. Returns actual joint/motion/limit inspection. Use joint.inspect for read-only limits. joint limits confirm Native Joint/AsBuiltJoint token in this design. Component-native definitions are supported, including nested definitions, and affect all their instances. Proxy and external joint mutations are rejected. Nonempty object with rotation (revolute/cylindrical) and/or slide (slider/cylindrical). Each nonempty axis object accepts minimumValue, maximumValue, restValue as dimensional expression strings (explicit units or dimensional parameter references), and isMinimumValueEnabled, isMaximumValueEnabled, isRestValueEnabled as booleans. Omitted fields retain actual state; supplying a value does not implicitly enable it. Must be true. Changes the real joint definition, not merely drive validation metadata. joint limits confirm {"joint":{"token":"joint-token"},"confirm":true,"limits":{"rotation":{"minimumValue":"-45 deg","maximumValue":"90 deg","restValue":"0 deg","isMinimumValueEnabled":true,"isMaximumValueEnabled":true,"isRestValueEnabled":false}}} Every supplied axis is validated before any writes. Values must be finite, stored minimum <= maximum, and an enabled or explicitly supplied rest must lie within enabled bounds. Irrelevant axes, unknown fields, empty edits and incompatible/unitless expressions are rejected. Requires timeline end and no pending positions. JointLimits properties are numeric doubles in rad/cm, not expression-owned ModelParameters. Expressions are evaluated once; no persistent parameter link is created. Neither this operation nor joint.drive creates parameter equations. Temporarily disables flags during assignments, then restores the requested flags and verifies readback. On failure attempts restoration of every edited axis and flag; raises an error containing original error, rollback.restored/errors, actual limits and atomic:false. Restoration can fail and is never claimed to be an atomic model/solver rollback. No custom axes, nested joint creation, motion animation or collision checking. Read-only inspection remains joint.inspect, not joint.limits without confirm. Set real joint limits after full prevalidation and explicit confirmation. Returns actual joint/motion/limit inspection. Use joint.inspect for read-only limits.',
    example: {
      joint: { token: "joint-token" },
      confirm: true,
      limits: {
        rotation: {
          minimumValue: "-45 deg",
          maximumValue: "90 deg",
          restValue: "0 deg",
          isMinimumValueEnabled: true,
          isMaximumValueEnabled: true,
          isRestValueEnabled: false,
        },
      },
    },
  },
  {
    item: {
      id: "joint.edit",
      kind: "operation",
      method: "joint edit",
      summary:
        "Rename or suppress/unsuppress an existing real joint. Returns current joint and motion inspection.",
      implementation: "catalog-declared",
      service: "python:joint.edit",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["joint"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Native definitions in this design only; affects all instances. Proxy/external mutations rejected. No joint-type conversion, geometry replacement or offsets. Use joint.limits for confirmed limits editing. Does not fake editing by moving occurrences. Multiple edits are non-atomic.",
      ],
    },
    searchText:
      'joint.edit joint edit cad joint edit Rename or suppress/unsuppress an existing real joint. Returns current joint and motion inspection. joint name suppressed Joint/AsBuiltJoint token reference. Optional nonempty new name. Optional boolean; requires parametric history. At least name or suppressed is required. joint {"joint":{"token":"joint-token"},"name":"Hinge","suppressed":false} Native definitions in this design only; affects all instances. Proxy/external mutations rejected. No joint-type conversion, geometry replacement or offsets. Use joint.limits for confirmed limits editing. Does not fake editing by moving occurrences. Multiple edits are non-atomic. Rename or suppress/unsuppress an existing real joint. Returns current joint and motion inspection.',
    example: {
      joint: { token: "joint-token" },
      name: "Hinge",
      suppressed: false,
    },
  },
  {
    item: {
      id: "joint.drive",
      kind: "operation",
      method: "joint drive",
      summary:
        "Set supported joint motion values after dimensional and limit validation; capture pending positions when applicable. Returns actual motion inspection and snapshot.",
      implementation: "catalog-declared",
      service: "python:joint.drive",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["joint"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Native joint definitions in this design only, including nested component definitions; affects all instances. Proxy/external mutations rejected. Single motion state, not animation or collision checking. All supplied values are prevalidated against actual enabled minimum/maximum limits before writes. Returned motion values are actual API readback, not echoes of requested values.",
        "Values are evaluated doubles in rad/cm, not persistent equations. Requires no pending positions and timeline end; multi-DOF assignment is not atomic. Real solver behavior needs live verification; offline tests only verify the handler contract.",
      ],
    },
    searchText:
      'joint.drive joint drive cad joint drive Set supported joint motion values after dimensional and limit validation; capture pending positions when applicable. Returns actual motion inspection and snapshot. joint rotation slide Joint/AsBuiltJoint token reference. Optional angular expression, only for motion exposing rotationValue. Optional length expression, only for motion exposing slideValue. Supply at least one motion value. joint {"joint":{"token":"joint-token"},"rotation":"45 deg"} Native joint definitions in this design only, including nested component definitions; affects all instances. Proxy/external mutations rejected. Single motion state, not animation or collision checking. All supplied values are prevalidated against actual enabled minimum/maximum limits before writes. Returned motion values are actual API readback, not echoes of requested values. Values are evaluated doubles in rad/cm, not persistent equations. Requires no pending positions and timeline end; multi-DOF assignment is not atomic. Real solver behavior needs live verification; offline tests only verify the handler contract. Set supported joint motion values after dimensional and limit validation; capture pending positions when applicable. Returns actual motion inspection and snapshot.',
    example: { joint: { token: "joint-token" }, rotation: "45 deg" },
  },
  {
    item: {
      id: "assembly.ground",
      kind: "operation",
      method: "assembly ground",
      summary:
        "Ground an occurrence using the real isGrounded property. Returns occurrence and grounded state.",
      implementation: "catalog-declared",
      service: "python:assembly.ground",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["occurrence"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No nested/proxy/external occurrences. Requires timeline end and no pending positions. Grounding is not substituted for assembly joints.",
      ],
    },
    searchText:
      'assembly.ground assembly ground cad assembly ground Ground an occurrence using the real isGrounded property. Returns occurrence and grounded state. occurrence Direct root occurrence reference. occurrence {"occurrence":"Base:1"} No nested/proxy/external occurrences. Requires timeline end and no pending positions. Grounding is not substituted for assembly joints. Ground an occurrence using the real isGrounded property. Returns occurrence and grounded state.',
    example: { occurrence: "Base:1" },
  },
  {
    item: {
      id: "assembly.unground",
      kind: "operation",
      method: "assembly unground",
      summary: "Unground an occurrence. Returns occurrence and grounded state.",
      implementation: "catalog-declared",
      service: "python:assembly.unground",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["occurrence"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No nested/proxy/external occurrences. Does not delete joints or rigid groups; those relationships can still constrain motion.",
      ],
    },
    searchText:
      'assembly.unground assembly unground cad assembly unground Unground an occurrence. Returns occurrence and grounded state. occurrence Direct root occurrence reference. occurrence {"occurrence":"Arm:1"} No nested/proxy/external occurrences. Does not delete joints or rigid groups; those relationships can still constrain motion. Unground an occurrence. Returns occurrence and grounded state.',
    example: { occurrence: "Arm:1" },
  },
  {
    item: {
      id: "assembly.rigid_group",
      kind: "operation",
      method: "assembly rigid_group",
      summary:
        "Create a real RigidGroup from explicit occurrences. Returns rigidGroup reference.",
      implementation: "catalog-declared",
      service: "python:assembly.rigid_group",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["occurrences"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No nested/proxy/external seed occurrences. Requires timeline end and no pending positions. Does not ground the group or copy geometry.",
      ],
    },
    searchText:
      'assembly.rigid_group assembly rigid_group cad assembly rigid_group Create a real RigidGroup from explicit occurrences. Returns rigidGroup reference. occurrences includeChildren name At least two distinct direct root occurrence references. Boolean, default false, passed explicitly to RigidGroups.add. Optional group name. occurrences {"occurrences":["Base:1","Bracket:1"],"includeChildren":false,"name":"Mount"} No nested/proxy/external seed occurrences. Requires timeline end and no pending positions. Does not ground the group or copy geometry. Create a real RigidGroup from explicit occurrences. Returns rigidGroup reference.',
    example: {
      occurrences: ["Base:1", "Bracket:1"],
      includeChildren: false,
      name: "Mount",
    },
  },
  {
    item: {
      id: "assembly.copy_bodies",
      kind: "operation",
      method: "assembly copy bodies",
      summary:
        "Copy selected source-root and occurrence BRep bodies into one root BaseFeature in the exact pinned scratch target.",
      implementation: "catalog-declared",
      service: "python:assembly.copy_bodies",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sourceDocument", "selection"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "V1 writes only to the invocation-pinned target root in an existing owned scratch parametric design. It copies BRep geometry only; no appearance, material, source history, link, or cloud save is performed.",
        "Occurrence bodies are transformed once from their exact root-context path. Hidden bodies are included. Partial BaseFeature failures are retained and reported.",
      ],
    },
    searchText:
      "assembly.copy_bodies assembly copy bodies cad Copy native root bodies and root-context occurrence bodies from an exact saved source document into the invocation-pinned root of an owned scratch parametric design. Requires exact sourceDocument and nonempty selection. Optional namePrefix defaults to empty; maxBodies defaults to 1000 and accepts 1 through 10000. Copies geometry only with an identity source-root to target-root frame; no appearance, material, source history, link, or save.",
    example: {
      sourceDocument: {
        name: "Owned source",
        creationId: "source-creation-id",
        fileId: "source-file-id",
        version: 3,
      },
      selection: [
        {
          rootBody: {
            token: "native-body-token",
            kind: "body",
            component: { kind: "component", name: "root" },
          },
        },
      ],
      namePrefix: "Snapshot - ",
      maxBodies: 1000,
    },
  },
  {
    item: {
      id: "assembly.parts",
      kind: "operation",
      method: "assembly parts",
      summary:
        "Count component instances across all root occurrence paths. Returns parts rows and explicit scope description.",
      implementation: "catalog-declared",
      service: "python:assembly.parts",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Rows include component, quantity, occurrence refs and native bodyCount. Includes subassemblies, excludes root and uninstanced definitions. Not a flattened manufacturing BOM or material/part-number aggregation. Hidden occurrences are included.",
      ],
    },
    searchText:
      "assembly.parts assembly parts cad assembly parts Count component instances across all root occurrence paths. Returns parts rows and explicit scope description. {} Rows include component, quantity, occurrence refs and native bodyCount. Includes subassemblies, excludes root and uninstanced definitions. Not a flattened manufacturing BOM or material/part-number aggregation. Hidden occurrences are included. Count component instances across all root occurrence paths. Returns parts rows and explicit scope description.",
    example: {},
  },
  {
    item: {
      id: "feature.list",
      kind: "operation",
      method: "feature list",
      summary:
        "List features in the selected component. Returns features as core inspection objects.",
      implementation: "catalog-declared",
      service: "python:feature.list",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Component.features only, not every sketch, construction datum, joint or timeline node. Does not recompute.",
      ],
    },
    searchText:
      "feature.list feature list cad feature list List features in the selected component. Returns features as core inspection objects. {} Component.features only, not every sketch, construction datum, joint or timeline node. Does not recompute. List features in the selected component. Returns features as core inspection objects.",
    example: {},
  },
  {
    item: {
      id: "feature.suppress",
      kind: "operation",
      method: "feature suppress",
      summary:
        "Suppress a parametric feature. Returns feature inspection and directly owned parameters.",
      implementation: "catalog-declared",
      service: "python:feature.suppress",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["feature"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Direct designs rejected. Dependent features may become unhealthy; use history.check afterward. No implicit deletion or suppression cascade.",
      ],
    },
    searchText:
      'feature.suppress feature suppress cad feature suppress Suppress a parametric feature. Returns feature inspection and directly owned parameters. feature Unique parametric feature reference. feature {"feature":{"token":"fillet-token"}} Direct designs rejected. Dependent features may become unhealthy; use history.check afterward. No implicit deletion or suppression cascade. Suppress a parametric feature. Returns feature inspection and directly owned parameters.',
    example: { feature: { token: "fillet-token" } },
  },
  {
    item: {
      id: "feature.unsuppress",
      kind: "operation",
      method: "feature unsuppress",
      summary:
        "Unsuppress a parametric feature. Returns feature inspection and directly owned parameters.",
      implementation: "catalog-declared",
      service: "python:feature.unsuppress",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["feature"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Direct designs rejected. Re-enabling may expose kernel errors; inspect history health. Does not unsuppress dependencies automatically.",
      ],
    },
    searchText:
      'feature.unsuppress feature unsuppress cad feature unsuppress Unsuppress a parametric feature. Returns feature inspection and directly owned parameters. feature Unique parametric feature reference. feature {"feature":{"token":"fillet-token"}} Direct designs rejected. Re-enabling may expose kernel errors; inspect history health. Does not unsuppress dependencies automatically. Unsuppress a parametric feature. Returns feature inspection and directly owned parameters.',
    example: { feature: { token: "fillet-token" } },
  },
  {
    item: {
      id: "feature.dependencies",
      kind: "operation",
      method: "feature dependencies",
      summary:
        "Report the available parameter-equation dependency graph through core param.dependencies. Returns parameters, coverage:partial and limitations.",
      implementation: "catalog-declared",
      service: "python:feature.dependencies",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Parameter graph only, not a complete feature/topology dependency DAG. Null lists mean that dependency direction is not exposed by the installed API. No inferred relationships from matching names or timeline order.",
      ],
    },
    searchText:
      'feature.dependencies feature dependencies cad feature dependencies Report the available parameter-equation dependency graph through core param.dependencies. Returns parameters, coverage:partial and limitations. name Optional exact parameter name; omitted reports all design parameters. {"name":"wall"} Parameter graph only, not a complete feature/topology dependency DAG. Null lists mean that dependency direction is not exposed by the installed API. No inferred relationships from matching names or timeline order. Report the available parameter-equation dependency graph through core param.dependencies. Returns parameters, coverage:partial and limitations.',
    example: { name: "wall" },
  },
  {
    item: {
      id: "history.check",
      kind: "operation",
      method: "history check",
      summary:
        "Recursively read timeline health without recomputing or moving the marker; supports exact root, component-owner, or timeline-group scope.",
      implementation: "catalog-declared",
      service: "python:history.check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Health reflects current computed state. Healthy is true only when every visited leaf is healthy, not rolled back, and either unsuppressed or explicitly listed in allowSuppressed.",
        "Timeline groups are recursively expanded when recursive:true. Duplicate native leaves are identified and counted once. Non-recursive group scopes are partial/unknown when children remain unvisited.",
        "No recompute, activation, marker movement, save, mutation or document.clear is performed.",
      ],
    },
    searchText:
      "history.check history check cad history check Recursively read timeline health without recomputing or moving the marker; supports exact root, component-owner, or timeline-group scope. scope recursive allowSuppressed Optional 'root' (default), {component:REF} exact owner, or {group:PATH} using current zero-based timeline indexes joined by /. Optional boolean, default true. false leaves group children unvisited and cannot report healthy:true when any exist. Optional array of explicit feature refs allowed to be suppressed; other suppressed leaves fail health. {} Health reflects current computed state. Healthy is true only when every visited leaf is healthy, not rolled back, and either unsuppressed or explicitly listed in allowSuppressed. Timeline groups are recursively expanded when recursive:true. Duplicate native leaves are identified and counted once. Non-recursive group scopes are partial/unknown when children remain unvisited. No recompute, activation, marker movement, save, mutation or document.clear is performed. Recursively read timeline health without recomputing or moving the marker; supports exact root, component-owner, or timeline-group scope.",
    example: {},
  },
  {
    item: {
      id: "history.recompute",
      kind: "operation",
      method: "history recompute",
      summary:
        "Explicitly run Design.computeAll and then report timeline health. Returns the same report as history.check with recomputed:true.",
      implementation: "catalog-declared",
      service: "python:history.recompute",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "computeAll completion does not imply healthy geometry; inspect healthy and individual messages. Does not save, activate, repair or move timeline markers. Timeline groups are not expanded.",
      ],
    },
    searchText:
      "history.recompute history recompute cad history recompute Explicitly run Design.computeAll and then report timeline health. Returns the same report as history.check with recomputed:true. {} computeAll completion does not imply healthy geometry; inspect healthy and individual messages. Does not save, activate, repair or move timeline markers. Timeline groups are not expanded. Explicitly run Design.computeAll and then report timeline health. Returns the same report as history.check with recomputed:true.",
    example: {},
  },
  {
    item: {
      id: "change.preview",
      kind: "operation",
      method: "change preview",
      summary:
        "Read-only validation/diff of a proposed feature name or owned model-parameter edit. Returns before/after parameter rows, proposedName, applied:false and scope.",
      implementation: "catalog-declared",
      service: "python:change.preview",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["feature"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Read-only scope is feature name/model parameter edits only, not arbitrary command preview. Resolves ownership and checks units without temporary parameters, mutation, recompute, activation or rollback. Does not predict geometry, collisions, cycles, dependent failures or atomicity.",
      ],
    },
    searchText:
      'change.preview change preview cad change preview Read-only validation/diff of a proposed feature name or owned model-parameter edit. Returns before/after parameter rows, proposedName, applied:false and scope. feature name parameters Unique feature reference. Optional proposed nonempty feature name. Optional object of owned model parameter names to expressions; at least name or nonempty parameters is required. feature {"feature":{"token":"extrude-token"},"parameters":{"d12":"5 mm"}} Read-only scope is feature name/model parameter edits only, not arbitrary command preview. Resolves ownership and checks units without temporary parameters, mutation, recompute, activation or rollback. Does not predict geometry, collisions, cycles, dependent failures or atomicity. Read-only validation/diff of a proposed feature name or owned model-parameter edit. Returns before/after parameter rows, proposedName, applied:false and scope.',
    example: {
      feature: { token: "extrude-token" },
      parameters: { d12: "5 mm" },
    },
  },
  {
    item: {
      id: "entity.attribute.set",
      kind: "operation",
      method: "entity attribute set",
      summary:
        "Store a namespaced string attribute (group + name + value) on an entity and return the actual owning resource identity.",
      implementation: "catalog-declared",
      service: "python:entity.attribute.set",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["ref", "group", "name", "value"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Values are strings bounded by the Fusion attribute API; larger payloads must be split. Attributes persist on the next save; this operation does not save. Reusing an existing group/name updates it in place.",
      ],
    },
    searchText:
      'entity.attribute.set entity attribute set cad entity attribute set Store a namespaced string attribute (group + name + value) on an entity and return the actual owning resource identity. ref group name value Required resolvable entity with attributes (component/body/face/occurrence/parameter). Required nonempty namespace string. Required nonempty attribute name within the group. Required string value. ref group name value {"ref":{"kind":"body","token":"body-token"},"group":"fmcad.metadata","name":"source","value":"STEP import"} Values are strings bounded by the Fusion attribute API; larger payloads must be split. Attributes persist on the next save; this operation does not save. Reusing an existing group/name updates it in place. Store a namespaced string attribute (group + name + value) on an entity and return the actual owning resource identity.',
    example: {
      ref: { kind: "body", token: "body-token" },
      group: "fmcad.metadata",
      name: "source",
      value: "STEP import",
    },
  },
  {
    item: {
      id: "entity.attribute.get",
      kind: "operation",
      method: "entity attribute get",
      summary:
        "Read a namespaced attribute (or every attribute in a group) and return the actual owning resource identity.",
      implementation: "catalog-declared",
      service: "python:entity.attribute.get",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["ref", "group"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Reads the named group only; other namespaces are not enumerated. The returned resourceIdentity is the actual owning entity reference, not a display-name guess.",
      ],
    },
    searchText:
      'entity.attribute.get entity attribute get cad entity attribute get Read a namespaced attribute (or every attribute in a group) and return the actual owning resource identity. ref group name Required resolvable entity with attributes. Required nonempty namespace string. Optional attribute name; omit to list the whole group. ref group {"ref":{"kind":"body","token":"body-token"},"group":"fmcad.metadata","name":"source"} Reads the named group only; other namespaces are not enumerated. The returned resourceIdentity is the actual owning entity reference, not a display-name guess. Read a namespaced attribute (or every attribute in a group) and return the actual owning resource identity.',
    example: {
      ref: { kind: "body", token: "body-token" },
      group: "fmcad.metadata",
      name: "source",
    },
  },
  {
    item: {
      id: "batch.validate",
      kind: "operation",
      method: "batch validate",
      summary:
        "Validate an ordered CAD batch offline without contacting Fusion; reports the effective atomic mode.",
      implementation: "catalog-declared",
      service: "local:batch",
      prerequisites: {
        backend: ["local"],
        sdk: "none",
        cloud: "none",
        requiredInputs: ["operations", "runId"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Checks structure, catalog fields, IDs, references, cycles, and parameters only; no geometric or model-state validation.",
        "Reports the effective atomic mode and atomic capability (addin only) without contacting a backend; atomic execution is supported only on the addin backend, and mcp is rejected at run time.",
      ],
    },
    searchText:
      'batch.validate batch validate cad batch validate Validate an ordered CAD batch offline without contacting Fusion; reports the effective atomic mode. timeBudgetMs formatVersion definitions inputs outputs maxExpansion recipe operations runId parameters reportPath mode atomic Positive integer scheduling budget; scoped default 180000 ms, legacy unbounded. No remote cancellation. 1 enables scoped definitions and loops. Named definition library; see definition expand. Named root input values. Named exported references. Visited node budget 1..100000; default 10000. Optional durable {id,bindings}; see docs/DEFINITIONS.md. Ordered leaf, use, repeat or forEach steps. Unique local run identity. Optional literal values substituted through sole-key {$param: name} objects. Local report directory; unused in validation. Integrator sets validate. Boolean, default true. Omitted or true selects atomic execution; only explicit false selects non-atomic. Invalid types (strings, numbers, arrays, objects) are rejected, never coerced. operations runId {"runId":"example","operations":[{"id":"section","operation":"sketch.create","data":{"name":"Section","plane":"XY"}}]} Checks structure, catalog fields, IDs, references, cycles, and parameters only; no geometric or model-state validation. Reports the effective atomic mode and atomic capability (addin only) without contacting a backend; atomic execution is supported only on the addin backend, and mcp is rejected at run time. validate Validate an ordered CAD batch offline without contacting Fusion; reports the effective atomic mode.',
    example: {
      runId: "example",
      operations: [
        {
          id: "section",
          operation: "sketch.create",
          data: { name: "Section", plane: "XY" },
        },
      ],
    },
  },
  {
    item: {
      id: "batch.preview",
      kind: "operation",
      method: "batch preview",
      summary:
        "Return the validated expanded batch without executing or writing reports; reports the effective atomic mode.",
      implementation: "catalog-declared",
      service: "local:batch",
      prerequisites: {
        backend: ["local"],
        sdk: "none",
        cloud: "none",
        requiredInputs: ["operations", "runId"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No Fusion calls, no mutation, no filesystem writes, and no output-path or geometry verification.",
        "Reports the effective atomic mode and atomic capability (addin only) without contacting a backend.",
      ],
    },
    searchText:
      'batch.preview batch preview cad batch preview Return the validated expanded batch without executing or writing reports; reports the effective atomic mode. timeBudgetMs formatVersion definitions inputs outputs maxExpansion recipe operations runId parameters reportPath mode atomic Positive integer scheduling budget; scoped default 180000 ms, legacy unbounded. No remote cancellation. 1 enables scoped definitions and loops. Named definition library; see definition expand. Named root input values. Named exported references. Visited node budget 1..100000; default 10000. Optional durable {id,bindings}; see docs/DEFINITIONS.md. Ordered leaf, use, repeat or forEach steps; references remain symbolic. Run identity. Optional literal substitutions. Unused in preview. Integrator sets preview. Boolean, default true. Omitted or true selects atomic execution; only explicit false selects non-atomic. Invalid types are rejected, never coerced. operations runId {"runId":"example","operations":[{"id":"section","operation":"sketch.create","data":{"name":"Section","plane":"XY"}}]} No Fusion calls, no mutation, no filesystem writes, and no output-path or geometry verification. Reports the effective atomic mode and atomic capability (addin only) without contacting a backend. preview Return the validated expanded batch without executing or writing reports; reports the effective atomic mode.',
    example: {
      runId: "example",
      operations: [
        {
          id: "section",
          operation: "sketch.create",
          data: { name: "Section", plane: "XY" },
        },
      ],
    },
  },
  {
    item: {
      id: "batch.run",
      kind: "operation",
      method: "batch run",
      summary:
        "Execute an ordered batch atomically by default (one native command transaction), with an explicit atomic: false opt-out to the legacy per-step execution.",
      implementation: "catalog-declared",
      service: "coordinator:batch",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["operations", "runId"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Atomic mode requires the addin backend (atomicBatch capability); the official mcp backend is rejected before any mutation with a specific reason, never silently downgraded. Save/export/document-lifecycle and local/node-only steps are rejected inside an atomic batch.",
        "Atomic reports distinguish committed/aborted/rejected/unknown and include terminationReason and rollbackVerified (distinct from the abort request). abortRequested does not imply verified revert; appearances/materials/attributes/transforms are undocumented for rollback.",
        "Explicit atomic: false preserves the legacy per-step semantics and marks the report non-atomic with no transactional protection. A timeout stays unknown with no automatic replay; a client timeout does not cancel the Fusion command.",
      ],
    },
    searchText:
      'batch.run batch run cad batch run Execute an ordered batch atomically by default (one native command transaction), with an explicit atomic: false opt-out to the legacy per-step execution. timeBudgetMs formatVersion definitions inputs outputs maxExpansion recipe operations runId reportPath parameters mode atomic Positive integer scheduling budget; scoped default 180000 ms, legacy unbounded. No remote cancellation. 1 enables scoped definitions and loops. Named definition library; see definition expand. Named root input values. Named exported references. Visited node budget 1..100000; default 10000. Optional durable {id,bindings}; saved pinned document required. See docs/DEFINITIONS.md. Ordered leaf, use, repeat or forEach steps. Leaf component overrides outer scope for this step; defaults do not inherit previous steps. onExisting error|reuse controls exact report replay only. Unique identity; defaults report directory to .fmcad-batch/runId. Local DIRECTORY containing immutable numbered JSON snapshots and an exclusive run.lock. Optional literal substitutions. Integrator sets run; context.preview always forces offline preview. Boolean, default true. Omitted or true selects the atomic command transaction; only explicit false selects non-atomic per-step execution. Invalid types are rejected, never coerced. The effective mode is part of the replay identity. operations runId {"runId":"example","reportPath":"./reports/example","operations":[{"id":"section","operation":"sketch.create","onExisting":"reuse","data":{"name":"Section","plane":"XY"}}]} Atomic mode requires the addin backend (atomicBatch capability); the official mcp backend is rejected before any mutation with a specific reason, never silently downgraded. Save/export/document-lifecycle and local/node-only steps are rejected inside an atomic batch. Atomic reports distinguish committed/aborted/rejected/unknown and include terminationReason and rollbackVerified (distinct from the abort request). abortRequested does not imply verified revert; appearances/materials/attributes/transforms are undocumented for rollback. Explicit atomic: false preserves the legacy per-step semantics and marks the report non-atomic with no transactional protection. A timeout stays unknown with no automatic replay; a client timeout does not cancel the Fusion command. run Execute an ordered batch atomically by default (one native command transaction), with an explicit atomic: false opt-out to the legacy per-step execution.',
    example: {
      runId: "example",
      reportPath: "./reports/example",
      operations: [
        {
          id: "section",
          operation: "sketch.create",
          onExisting: "reuse",
          data: { name: "Section", plane: "XY" },
        },
      ],
    },
  },
  {
    item: {
      id: "batch.summary",
      kind: "operation",
      method: "batch summary",
      summary:
        "Read historical batch outcomes from the latest local numbered report; no model validation.",
      implementation: "catalog-declared",
      service: "local:batch-summary",
      prerequisites: {
        backend: ["local"],
        sdk: "none",
        cloud: "none",
        requiredInputs: ["reportPath"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Historical reported outcomes only, never current model validation, replay or mutation. No document, config or backend access.",
        "Reads the highest numbered snapshot in contiguous history starting at 00000000.json; missing, incomplete or corrupt reports fail. Stale locks and temporary files are ignored, not removed. Running snapshots may contain pending steps.",
        "TEXT by default; --json returns the summary schema with historical:true, modelValidated:false and stored success/status. Failed history exits nonzero.",
      ],
    },
    searchText:
      'batch.summary batch summary cad batch summary Read historical batch outcomes from the latest local numbered report; no model validation. reportPath step Existing CLI-local report directory (required). Optional 1-based step number; 0 and out-of-range values fail. reportPath {"reportPath":"./reports/example","step":1} Historical reported outcomes only, never current model validation, replay or mutation. No document, config or backend access. Reads the highest numbered snapshot in contiguous history starting at 00000000.json; missing, incomplete or corrupt reports fail. Stale locks and temporary files are ignored, not removed. Running snapshots may contain pending steps. TEXT by default; --json returns the summary schema with historical:true, modelValidated:false and stored success/status. Failed history exits nonzero. Read historical batch outcomes from the latest local numbered report; no model validation. batch summary --report-path <DIR> [--step <N>] [--json]',
    example: { reportPath: "./reports/example", step: 1 },
  },
  {
    item: {
      id: "batch.reconcile",
      kind: "operation",
      method: "batch reconcile",
      summary:
        "Read-only inspection of a batch receipt and matching live holder; it never opens or activates a document.",
      implementation: "catalog-declared",
      service: "coordinator:batch-atomic",
      prerequisites: {
        backend: ["addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["reportPath"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Observation only; no report writes, lock removal, activation, open, replay or recovery mutation. Outcome remains unknown without matching durable/native evidence.",
      ],
    },
    searchText:
      'batch.reconcile batch reconcile cad batch reconcile Read-only inspection of a batch receipt and matching live holder; it never opens or activates a document. reportPath operations blockedJobId commandId sessionNonce Existing numbered atomic report directory. Optional array of at most 100 {operation,data} entries; existing read-only CAD handlers only. Optional exact needs_reconciliation job id for one broker-scoped atomic_status observation while that job blocks admission. Required with blockedJobId; exact commandId from that atomic report. Required with blockedJobId; exact session nonce from that atomic report. reportPath {"reportPath":"./reports/example","operations":[]} Observation only; no report writes, lock removal, activation, open, replay or recovery mutation. Outcome remains unknown without matching durable/native evidence. Read-only inspection of a batch receipt and matching live holder; it never opens or activates a document. batch reconcile --report-path <DIR> [--data \'{"operations":[...]}\'] [--json]',
    example: { reportPath: "./reports/example", operations: [] },
  },
  {
    item: {
      id: "batch.finalize",
      kind: "operation",
      method: "batch finalize",
      summary:
        "Clean up this batch's native command after destroy, idle, and exact receipt/holder identity checks.",
      implementation: "catalog-declared",
      service: "coordinator:batch-atomic",
      prerequisites: {
        backend: ["addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["reportPath"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Only the exact owned command can be finalized. Does not open/activate documents, restart, cancel, replay, or remove another writer's lock; unknown remains unknown.",
      ],
    },
    searchText:
      'batch.finalize batch finalize cad batch finalize Clean up this batch\'s native command after destroy, idle, and exact receipt/holder identity checks. reportPath Existing numbered atomic report directory. reportPath {"reportPath":"./reports/example"} Only the exact owned command can be finalized. Does not open/activate documents, restart, cancel, replay, or remove another writer\'s lock; unknown remains unknown. Clean up this batch\'s native command after destroy, idle, and exact receipt/holder identity checks. batch finalize --report-path <DIR> [--json]',
    example: { reportPath: "./reports/example" },
  },
  {
    item: {
      id: "definition.instantiate",
      kind: "operation",
      method: "definition instantiate",
      summary:
        "Instantiate an ordered batch using literal JSON parameter substitution, without code evaluation.",
      implementation: "catalog-declared",
      service: "coordinator:batch",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "conditional",
        cloud: "unknown",
        requiredInputs: ["operations", "runId"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Same persistence, replay, and failure limitations as batch.run (non-atomic per-step execution; the atomic default applies to batch.run/validate/preview). Definition expansion is not a CAD task planner.",
      ],
    },
    searchText:
      'definition.instantiate definition instantiate cad definition instantiate Instantiate an ordered batch using literal JSON parameter substitution, without code evaluation. timeBudgetMs formatVersion definitions inputs outputs maxExpansion recipe operations parameters runId reportPath mode Positive integer scheduling budget; scoped default 180000 ms, legacy unbounded. No remote cancellation. 1 enables scoped definitions and loops. Named definition library; see definition expand. Named root input values. Named exported references. Visited node budget 1..100000; default 10000. Optional durable {id,bindings}; saved pinned document required. See docs/DEFINITIONS.md. Same leaf/use/repeat/forEach steps as batch.run. Literal JSON values; no code evaluation or interpolation. Run identity. Local immutable snapshot directory. validate, preview, or run (default). operations runId {"runId":"definition-example","parameters":{"name":"Section"},"operations":[{"id":"section","operation":"sketch.create","data":{"name":{"$param":"name"},"plane":"XY"}}]} Same persistence, replay, and failure limitations as batch.run (non-atomic per-step execution; the atomic default applies to batch.run/validate/preview). Definition expansion is not a CAD task planner. Instantiate an ordered batch using literal JSON parameter substitution, without code evaluation.',
    example: {
      runId: "definition-example",
      parameters: { name: "Section" },
      operations: [
        {
          id: "section",
          operation: "sketch.create",
          data: { name: { $param: "name" }, plane: "XY" },
        },
      ],
    },
  },
  {
    item: {
      id: "capabilities.inspect",
      kind: "operation",
      method: "capabilities inspect",
      summary:
        "Search the registered fmcad operation catalog and cad-v1 helpers offline, with prerequisites, limitations and catalog examples.",
      implementation: "catalog-declared",
      service: "local:capabilities",
      prerequisites: {
        backend: ["local"],
        sdk: "none",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "This is an exact inventory of catalog registrations and documented cad-v1 helpers, not proof that a native SDK build or model can execute them.",
        "Native SDK probing is a separate explicit broker-port operation; inspect, help, tool listing and search never trigger it.",
        "Precision, coverage, mutation restoration and current document identity remain unknown unless a capability-specific result supplies evidence.",
      ],
    },
    searchText:
      'capabilities.inspect capabilities inspect cad capabilities inspect Search the registered fmcad operation catalog and cad-v1 helpers offline, with prerequisites, limitations and catalog examples. query limit offset Optional problem or method text. Searches registered operation names, descriptions, inputs, examples, limitations and helper metadata; accented characters are normalized. Optional page size from 1 to 100; defaults to 50. Optional zero-based result offset; defaults to 0. nextOffset is null when the search is complete. {"query":"interference","limit":10} This is an exact inventory of catalog registrations and documented cad-v1 helpers, not proof that a native SDK build or model can execute them. Native SDK probing is a separate explicit broker-port operation; inspect, help, tool listing and search never trigger it. Precision, coverage, mutation restoration and current document identity remain unknown unless a capability-specific result supplies evidence. Search the registered fmcad operation catalog and cad-v1 helpers offline, with prerequisites, limitations and catalog examples. capabilities inspect [--data \'<object>\'] [--json]',
    example: { query: "interference", limit: 10 },
  },
  {
    item: {
      id: "capabilities.probe",
      kind: "operation",
      method: "capabilities probe",
      summary:
        "Explicitly request one read-only native SDK capability probe through the broker for a catalogued SDK operation and pinned document identity.",
      implementation: "catalog-declared",
      service: "coordinator:capabilities",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["capabilityId"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The SDK probe is distinct from offline inspect and must receive the explicit broker SDK probe port; direct transport calls are rejected.",
        "A result qualifies only the requested capability, selected backend/build and pinned document identity. It does not certify geometry, cloud access or other capabilities.",
        "Unsupported, missing, stale, partial, blocked and unknown evidence remain non-passing; there is no fallback, automatic retry or replay.",
      ],
    },
    searchText:
      'capabilities.probe capabilities probe cad capabilities probe Explicitly request one read-only native SDK capability probe through the broker for a catalogued SDK operation and pinned document identity. capabilityId Required registered catalog operation ID. Unregistered IDs return missing; catalog entries that require no SDK return unsupported without a native call. capabilityId {"capabilityId":"clearance.grid"} The SDK probe is distinct from offline inspect and must receive the explicit broker SDK probe port; direct transport calls are rejected. A result qualifies only the requested capability, selected backend/build and pinned document identity. It does not certify geometry, cloud access or other capabilities. Unsupported, missing, stale, partial, blocked and unknown evidence remain non-passing; there is no fallback, automatic retry or replay. Explicitly request one read-only native SDK capability probe through the broker for a catalogued SDK operation and pinned document identity. capabilities probe --data \'<object>\' --doc <name> (--doc-id <creationId> | --doc-file-id <cloudId>) [--json]',
    example: { capabilityId: "clearance.grid" },
  },
  {
    item: {
      id: "check.set",
      kind: "operation",
      method: "check set",
      summary:
        "Evaluate a set of checks with scalar/vector/count/Boolean predicates, dependency ordering and distinct outcomes (pass/fail/error/missing/stale/skipped); scalar measurements reuse the existing check engine.",
      implementation: "catalog-declared",
      service: "python:check.set",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["checks"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Scalar predicates with a measurement reuse the existing check handler; vector/count/Boolean use declared values. An execution error stops dependent sequence and skips downstream items. A source marked ESTIMATED/OPEN is stale, not CONFIRMED.",
      ],
    },
    searchText:
      'check.set check set cad check set Evaluate a set of checks with scalar/vector/count/Boolean predicates, dependency ordering and distinct outcomes (pass/fail/error/missing/stale/skipped); scalar measurements reuse the existing check engine. schemaVersion checks frame Required integer 1. Nonempty array of check items {id, predicate:{kind, measurement?|actual?, expected?, tolerance?}, dependsOn?:[id], source?, supplierApproval?, externalResult?}. Optional frame label. checks {"schemaVersion":1,"checks":[{"id":"od","predicate":{"kind":"scalar","actual":{"value":25},"expected":{"min":24,"max":26}},"source":{"path":"drawing","status":"CONFIRMED"}}]} Scalar predicates with a measurement reuse the existing check handler; vector/count/Boolean use declared values. An execution error stops dependent sequence and skips downstream items. A source marked ESTIMATED/OPEN is stale, not CONFIRMED. Evaluate a set of checks with scalar/vector/count/Boolean predicates, dependency ordering and distinct outcomes (pass/fail/error/missing/stale/skipped); scalar measurements reuse the existing check engine.',
    example: {
      schemaVersion: 1,
      checks: [
        {
          id: "od",
          predicate: {
            kind: "scalar",
            actual: { value: 25 },
            expected: { min: 24, max: 26 },
          },
          source: { path: "drawing", status: "CONFIRMED" },
        },
      ],
    },
  },
  {
    item: {
      id: "evidence.package",
      kind: "operation",
      method: "evidence package",
      summary:
        "Build a manifest of declared model/drawing/image/film evidence with completeness, staleness and missing kinds; no files are read or written.",
      implementation: "catalog-declared",
      service: "python:evidence.package",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["evidence"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The manifest lists declared paths, revisions and gates; no files are read, written or verified.",
      ],
    },
    searchText:
      'evidence.package evidence package cad evidence package Build a manifest of declared model/drawing/image/film evidence with completeness, staleness and missing kinds; no files are read or written. schemaVersion evidence requested frame Required integer 1. Nonempty array of evidence items {id, kind:model|drawing|image|film, path, revision?, source?, supplierApproval?, gate?, hash?}. Optional array of kinds to include; defaults to all four kinds. Optional frame label. evidence {"schemaVersion":1,"evidence":[{"id":"housing-drawing","kind":"drawing","path":"drawings/housing.svg","revision":"B","source":{"path":"drawings","revision":"B","status":"CONFIRMED"}}]} The manifest lists declared paths, revisions and gates; no files are read, written or verified. Build a manifest of declared model/drawing/image/film evidence with completeness, staleness and missing kinds; no files are read or written.',
    example: {
      schemaVersion: 1,
      evidence: [
        {
          id: "housing-drawing",
          kind: "drawing",
          path: "drawings/housing.svg",
          revision: "B",
          source: { path: "drawings", revision: "B", status: "CONFIRMED" },
        },
      ],
    },
  },
  {
    item: {
      id: "evidence.check",
      kind: "operation",
      method: "evidence check",
      summary:
        "Check declared evidence for completeness (against required ids/kinds), staleness (ESTIMATED/OPEN source, revision mismatch, missing supplier approval) and missing evidence; missing is unresolved, not a failed test.",
      implementation: "catalog-declared",
      service: "python:evidence.check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["evidence"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Completeness is checked against declared ids/kinds; a missing entry is unresolved evidence, not a failed test.",
      ],
    },
    searchText:
      'evidence.check evidence check cad evidence check Check declared evidence for completeness (against required ids/kinds), staleness (ESTIMATED/OPEN source, revision mismatch, missing supplier approval) and missing evidence; missing is unresolved, not a failed test. schemaVersion evidence required frame Required integer 1. Nonempty array of evidence items (as evidence.package). Optional array of required kinds (model/drawing/image/film) and/or evidence ids. Optional frame label. evidence {"schemaVersion":1,"evidence":[{"id":"proto-film","kind":"film","path":"evidence/proto.mp4","gate":"G7","supplierApproval":{"supplier":"molder","approved":true}}],"required":["film"]} Completeness is checked against declared ids/kinds; a missing entry is unresolved evidence, not a failed test. Check declared evidence for completeness (against required ids/kinds), staleness (ESTIMATED/OPEN source, revision mismatch, missing supplier approval) and missing evidence; missing is unresolved, not a failed test.',
    example: {
      schemaVersion: 1,
      evidence: [
        {
          id: "proto-film",
          kind: "film",
          path: "evidence/proto.mp4",
          gate: "G7",
          supplierApproval: { supplier: "molder", approved: true },
        },
      ],
      required: ["film"],
    },
  },
  {
    item: {
      id: "deliver",
      kind: "operation",
      method: "deliver",
      summary:
        "Acceptance composition: run check.set and evidence checks over a required checklist and compose a manifest; any fail/blocked/unknown returns success false. An empty required checklist is an error.",
      implementation: "catalog-declared",
      service: "python:deliver",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["checks"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "deliver composes existing checks and evidence; it does not write duplicate exports or add unrequested formats. Acceptance means the declared checklist and evidence passed; it never certifies the model itself.",
      ],
    },
    searchText:
      'deliver deliver cad deliver Acceptance composition: run check.set and evidence checks over a required checklist and compose a manifest; any fail/blocked/unknown returns success false. An empty required checklist is an error. schemaVersion checks evidence gate frame Required integer 1. Nonempty required checklist (as check.set); an empty array is an error, never acceptance. Optional array of evidence items (as evidence.package). Optional release gate label. Optional frame label. checks {"schemaVersion":1,"checks":[{"id":"od","predicate":{"kind":"scalar","actual":{"value":25},"expected":{"min":24,"max":26}}}],"gate":"G7"} deliver composes existing checks and evidence; it does not write duplicate exports or add unrequested formats. Acceptance means the declared checklist and evidence passed; it never certifies the model itself. Acceptance composition: run check.set and evidence checks over a required checklist and compose a manifest; any fail/blocked/unknown returns success false. An empty required checklist is an error.',
    example: {
      schemaVersion: 1,
      checks: [
        {
          id: "od",
          predicate: {
            kind: "scalar",
            actual: { value: 25 },
            expected: { min: 24, max: 26 },
          },
        },
      ],
      gate: "G7",
    },
  },
  {
    item: {
      id: "measure.contains",
      kind: "operation",
      method: "measure contains",
      summary:
        "Classify points as inside, outside or boundary of an analytic or native containment region using an explicit signed-distance boundary tolerance.",
      implementation: "catalog-declared",
      service: "python:measure.contains",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["region", "points"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Native BRepBody.pointContainment accepts no tolerance; signed distance is refined using minimum distance to the faces of a temporary body copy. If the SDK returns an unknown state or required data is unavailable, classification is unknown with a reason. A ring keeps its open channel: the inner cylinder is an exclusion, never filled.",
        "Native checks use a temporary copy and do not create persistent test bodies.",
      ],
    },
    searchText:
      'measure.contains measure contains cad measure contains Classify points as inside, outside or boundary of an analytic or native containment region using an explicit signed-distance boundary tolerance. schemaVersion region points boundaryTolerance method samplingBudget frame units Required integer 1. Containment region object with type: cylinder {origin,direction,radius,height}, ring {origin,direction,outerRadius,innerRadius,height}, box {min,max}, sphere {center,radius}, union {regions:[...]}, or body {ref} for a native BRepBody. Nonempty array of [x,y,z] length-expression points (or {point:[...]} objects) to classify. Nonnegative length expression, default 0.01 mm; signed distance within this is boundary. analytic (default), native or sampled. Positive integer, default 10000. Optional frame label. Length units for the tolerance (mm default). region points {"schemaVersion":1,"region":{"type":"cylinder","origin":["0 mm","0 mm","0 mm"],"direction":[0,0,1],"radius":"5 mm","height":"10 mm"},"points":[["0 mm","0 mm","5 mm"],["6 mm","0 mm","5 mm"],["4.99 mm","0 mm","5 mm"]],"boundaryTolerance":"0.01 mm"} Native BRepBody.pointContainment accepts no tolerance; signed distance is refined using minimum distance to the faces of a temporary body copy. If the SDK returns an unknown state or required data is unavailable, classification is unknown with a reason. A ring keeps its open channel: the inner cylinder is an exclusion, never filled. Native checks use a temporary copy and do not create persistent test bodies. Classify points as inside, outside or boundary of an analytic or native containment region using an explicit signed-distance boundary tolerance.',
    example: {
      schemaVersion: 1,
      region: {
        type: "cylinder",
        origin: ["0 mm", "0 mm", "0 mm"],
        direction: [0, 0, 1],
        radius: "5 mm",
        height: "10 mm",
      },
      points: [
        ["0 mm", "0 mm", "5 mm"],
        ["6 mm", "0 mm", "5 mm"],
        ["4.99 mm", "0 mm", "5 mm"],
      ],
      boundaryTolerance: "0.01 mm",
    },
  },
  {
    item: {
      id: "measure.corridor",
      kind: "operation",
      method: "measure corridor",
      summary:
        "Measure swept-circle clearance of obstacles against a centerline corridor; report occupancy, intersections, normal sections and limits.",
      implementation: "catalog-declared",
      service: "python:measure.corridor",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["path", "radius"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Geometric swept-circle clearance along a polyline centerline, not CFD, not a routing guarantee, and not a continuous-motion proof. Native obstacle bodies are not supported offline.",
      ],
    },
    searchText:
      'measure.corridor measure corridor cad measure corridor Measure swept-circle clearance of obstacles against a centerline corridor; report occupancy, intersections, normal sections and limits. schemaVersion path radius obstacles minimumClearance sections frame method units Required integer 1. Nonempty array of at least two [x,y,z] waypoints defining the corridor centerline. Positive corridor radius length expression (the swept circular section). Array of {point:[x,y,z]} objects; optional. Nonnegative clearance expression, default 0 mm; obstacles closer intrude. Array of {station,clearance?} arc-length stations for normal-section reports. Optional frame label. analytic (default) or native. Length units. path radius {"schemaVersion":1,"path":[["0 mm","0 mm","0 mm"],["0 mm","10 mm","0 mm"],["0 mm","20 mm","0 mm"]],"radius":"2 mm","obstacles":[{"point":["3 mm","5 mm","0 mm"]}],"minimumClearance":"0.5 mm"} Geometric swept-circle clearance along a polyline centerline, not CFD, not a routing guarantee, and not a continuous-motion proof. Native obstacle bodies are not supported offline. Measure swept-circle clearance of obstacles against a centerline corridor; report occupancy, intersections, normal sections and limits.',
    example: {
      schemaVersion: 1,
      path: [
        ["0 mm", "0 mm", "0 mm"],
        ["0 mm", "10 mm", "0 mm"],
        ["0 mm", "20 mm", "0 mm"],
      ],
      radius: "2 mm",
      obstacles: [{ point: ["3 mm", "5 mm", "0 mm"] }],
      minimumClearance: "0.5 mm",
    },
  },
  {
    item: {
      id: "measure.region",
      kind: "operation",
      method: "measure region",
      summary:
        "Report occupancy of an analytic control region by declared occupant points, per-section occupied-union area and limits.",
      implementation: "catalog-declared",
      service: "python:measure.region",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["region", "occupants"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Occupied-union area uses a deterministic grid estimate; it is not an exact analytic union. Occupants are declared spheres/points, not native body intersections.",
      ],
    },
    searchText:
      'measure.region measure region cad measure region Report occupancy of an analytic control region by declared occupant points, per-section occupied-union area and limits. schemaVersion region occupants sections limits samplingBudget frame units Required integer 1. Region object with type cylinder/ring/box/sphere/union (same as measure.contains). Array of {point:[x,y,z],radius?} objects. Array of {z:length} planes reporting occupant count and occupied-union area. Optional bounds metadata. Positive integer for union-area estimation, default 200000. Optional frame label. Length units. region occupants {"schemaVersion":1,"region":{"type":"box","min":["0 mm","0 mm","0 mm"],"max":["10 mm","10 mm","10 mm"]},"occupants":[{"point":["5 mm","5 mm","5 mm"],"radius":"2 mm"}],"sections":[{"z":"5 mm"}]} Occupied-union area uses a deterministic grid estimate; it is not an exact analytic union. Occupants are declared spheres/points, not native body intersections. Report occupancy of an analytic control region by declared occupant points, per-section occupied-union area and limits.',
    example: {
      schemaVersion: 1,
      region: {
        type: "box",
        min: ["0 mm", "0 mm", "0 mm"],
        max: ["10 mm", "10 mm", "10 mm"],
      },
      occupants: [{ point: ["5 mm", "5 mm", "5 mm"], radius: "2 mm" }],
      sections: [{ z: "5 mm" }],
    },
  },
  {
    item: {
      id: "entity.list",
      kind: "operation",
      method: "entity list",
      summary:
        "List and describe entities in a component definition or occurrence context without activating the document.",
      implementation: "catalog-declared",
      service: "python:entity.list",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Without kind, lists bodies, sketches, features and construction geometry in the selected component, not every face/edge/profile.",
        "Component, occurrence and parameter kinds list document-wide definitions/instances/parameters.",
        "Profile indices are not generated as implicit selection references; profile area uses Fusion default low accuracy (approximately +/- 1%).",
      ],
    },
    searchText:
      'entity.list entity list cad entity list List and describe entities in a component definition or occurrence context without activating the document. kind component occurrence Optional enum: component, occurrence, body, sketch, feature, face, edge, vertex, profile, plane, axis, point, parameter. Omit for primary component entities. Optional unique component reference; default is ctx.component. References are exact names or {token,kind,name,component,occurrence}. Tokens are opaque; name is only a display hint when token exists. Origin names: root, origin, XY, XZ, YZ, X, Y, Z. Optional occurrence reference (exact name, full path, or token object). Produces assembly-context geometry proxies; must agree with component when both are supplied. Occurrence refs returned by the core also include path for nested-instance disambiguation. {"kind":"body","component":"root"} Without kind, lists bodies, sketches, features and construction geometry in the selected component, not every face/edge/profile. Component, occurrence and parameter kinds list document-wide definitions/instances/parameters. Profile indices are not generated as implicit selection references; profile area uses Fusion default low accuracy (approximately +/- 1%). List and describe entities in a component definition or occurrence context without activating the document.',
    example: { kind: "body", component: "root" },
  },
  {
    item: {
      id: "entity.inspect",
      kind: "operation",
      method: "entity inspect",
      summary:
        "Resolve one unambiguous entity and report serializable references, geometry, dimensions and available state.",
      implementation: "catalog-declared",
      service: "python:entity.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["ref"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Ambiguous names and split tokens raise errors rather than choosing the first result.",
        "A profile reference may use {kind:'profile',sketch:REF,index:INTEGER}; the zero-based index is only reported after explicit user selection. Alternatively loopCount selects exactly one profile by a positive loop count and cannot be combined with index. Omit both selectors only for a sketch with exactly one profile. Indices are not topology-stable.",
        "Analytic geometry has explicit type/coordinates; unsupported geometry types report their type without invented analytic properties. Lengths are cm and angles rad; profile bounds and centroid are in sketch space; default profile area accuracy is approximately +/- 1%.",
      ],
    },
    searchText:
      'entity.inspect entity inspect cad entity inspect Resolve one unambiguous entity and report serializable references, geometry, dimensions and available state. ref schemaVersion frame Required reference: exact name; origin root/origin/XY/XZ/YZ/X/Y/Z; {token,kind?,name?,component?,occurrence?,path?}; {kind?,name,component?,occurrence?}; or {kind:\'profile\',sketch:REF,index?:zero-based integer,loopCount?:positive integer,component?,occurrence?}. loopCount and index are exclusive; loopCount requires exactly one profile with that many loops. Accepted kind values: component, occurrence, body, sketch, feature, face, edge, vertex, profile, plane, axis, point, parameter. Named face/edge references normally use persistent aliases because Fusion topology lacks editable names. Returned occurrence refs carry path for token disambiguation. GM03 also accepts {query:Query,kind?:Kind}: the shared query-reference adapter requires exactly one result (default expect 1) and works in existing assignment/measurement/check refs. No first-match selection. See docs/ENTITY_QUERIES.md. Optional integer 1. Optional context (default), component, root, {occurrence:Ref}, {component:Ref}, {sketch:Ref}, or {datum:name,component?:Ref,occurrence?:Ref}. Native-to-root-to-output rigid transforms; lengths cm, angles rad. Root conversion of a repeated definition requires an explicit occurrence. ref {"ref":{"kind":"profile","sketch":"Section","index":1}} Ambiguous names and split tokens raise errors rather than choosing the first result. A profile reference may use {kind:\'profile\',sketch:REF,index:INTEGER}; the zero-based index is only reported after explicit user selection. Alternatively loopCount selects exactly one profile by a positive loop count and cannot be combined with index. Omit both selectors only for a sketch with exactly one profile. Indices are not topology-stable. Analytic geometry has explicit type/coordinates; unsupported geometry types report their type without invented analytic properties. Lengths are cm and angles rad; profile bounds and centroid are in sketch space; default profile area accuracy is approximately +/- 1%. Resolve one unambiguous entity and report serializable references, geometry, dimensions and available state.',
    example: { ref: { kind: "profile", sketch: "Section", index: 1 } },
  },
  {
    item: {
      id: "entity.find",
      kind: "operation",
      method: "entity find",
      summary:
        "Query current topology using analytic, interval, spatial and adjacency filters, expected counts and grouping.",
      implementation: "catalog-declared",
      service: "python:entity.find",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Position means distance to the infinite plane, distance to the cylinder/infinite-line axis, or distance to the reported center/origin/point/start point for other supported types. It is not face containment or distance to the cylinder surface.",
        "Axes are unoriented: parallel and antiparallel both match. Missing requested analytic properties exclude a candidate. No tessellation, arbitrary surface recognition, or automatic topology choice.",
        "Attribute filters compare exact namespaced string values on the explicitly requested owner: nativeObject/native definition, contextual proxy, or owning occurrence. There is no owner fallback. Missing attributes/context exclude candidates. Occurrence-owned predicates require an explicit occurrence context, kind:occurrence, or instances:true.",
        "Without unique:true this returns all matches, including an empty list.",
      ],
    },
    searchText:
      'entity.find entity find cad entity find Query current topology using analytic, interval, spatial and adjacency filters, expected counts and grouping. kind component occurrence schemaVersion scope instances frame expect groupBy filters unique Optional enum: component, occurrence, body, sketch, feature, face, edge, vertex, profile, plane, axis, point, parameter. Default face. Optional unique component name or reference; default selected component. Optional occurrence name/full path/reference for assembly-space proxies; must agree with component. Optional integer 1. Query results are snapshots; rerun after topology, pose or parameter changes. Optional {component?:Ref,occurrence?:Ref,body?:Ref,feature?:Ref}; body/feature exclusive. Cannot combine with top-level component/occurrence. Feature face/edge/vertex scope uses currently surviving feature faces, body scope uses affected bodies. Optional boolean false. True enumerates physical occurrences of the component, or the selected occurrence subtree; root includes direct root entities and all descendants. Repeated definitions retain separate full instance paths. Optional context (default native component-local, proxy root), component, root, {occurrence:Ref}, {component:Ref}, {sketch:Ref}, or {datum:name,component?:Ref,occurrence?:Ref}. Explicit native-to-root-to-output rigid transformation; reflected/scaled frames rejected. Root conversion of ambiguous native definitions requires occurrence. Optional nonnegative integer or {min?:integer,max?:integer}, inclusive. Default min 0 allows empty and multiple results; mismatch returns success:false/status:fail with all matches and ambiguity diagnostics. Exclusive with unique:true. Optional distinct array of kind, geometry, component, occurrence, body, radius, length, axis, level. Exact-value grouping; axis is unoriented and rounded to 12 decimals. Level uses filters.level axis/at, otherwise Z bbox center. Each group has entities/count/statistics; missing values group as null. Optional name, geometry (plane/cylinder/cone/sphere/torus/circle/ellipse/line/point/nurbsCurve/nurbsSurface), radius or length (length expression or inclusive {min?,max?}), axis (unitless nonzero vector), position (3 length expressions), bbox:{min:[3 expressions],max:[3 expressions],mode?:inside|intersects}, level:{axis:x|y|z,at?:min|max|center,value:expression|{min?,max?}}, adjacency:{kind:body|face|edge|vertex,filters?:nonrecursive filters,refs?:Ref[],expect?:count|{min?,max?}}, attributes:[{group,name,value,owner}]. Each attribute entry requires nonempty namespace group/name, exact string value (empty string is valid), and explicit owner: native (nativeObject/native definition, no proxy fallback), proxy (exact contextual proxy, nonmatch when no proxy context), or occurrence (candidate occurrence, or exact assemblyContext for a proxy, no native fallback). All predicates are ANDed; a missing attribute/context is a nonmatch. Proxy/occurrence owners require an occurrence scope, kind:occurrence, or instances:true; unavailable on component candidates. Adjacency has nonrecursive filters. Adjacency default min 1; same-kind adjacency shares boundary topology. tolerance defaults 0.001 mm; angleTolerance defaults 0.01 deg (0..90). Position uses analytic plane/axis/anchor distance, otherwise bbox center. AABB tests are conservative, not shape containment. All dimensional inputs use units or parameter expressions. Optional boolean; true requires exactly one result and returns its description, otherwise returns entities and count. {"kind":"body","filters":{"attributes":[{"group":"CAT_GUARD","name":"role","value":"physical","owner":"native"}]},"unique":true} Position means distance to the infinite plane, distance to the cylinder/infinite-line axis, or distance to the reported center/origin/point/start point for other supported types. It is not face containment or distance to the cylinder surface. Axes are unoriented: parallel and antiparallel both match. Missing requested analytic properties exclude a candidate. No tessellation, arbitrary surface recognition, or automatic topology choice. Attribute filters compare exact namespaced string values on the explicitly requested owner: nativeObject/native definition, contextual proxy, or owning occurrence. There is no owner fallback. Missing attributes/context exclude candidates. Occurrence-owned predicates require an explicit occurrence context, kind:occurrence, or instances:true. Without unique:true this returns all matches, including an empty list. Query current topology using analytic, interval, spatial and adjacency filters, expected counts and grouping.',
    example: {
      kind: "body",
      filters: {
        attributes: [
          {
            group: "CAT_GUARD",
            name: "role",
            value: "physical",
            owner: "native",
          },
        ],
      },
      unique: true,
    },
  },
  {
    item: {
      id: "entity.alias",
      kind: "operation",
      method: "entity alias",
      summary:
        "Persist a user-specified alias in root-component attributes, preserving the target token and assembly context.",
      implementation: "catalog-declared",
      service: "python:entity.alias",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["ref", "alias"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Aliases are document-wide user attributes, not geometry renames, and become persistent on the user's next document save. This operation does not save.",
        "Tokens can become stale or split after topology changes; aliases do not guarantee stable topology. Use confirm:true to replace a stale alias.",
        "Existing entity names can conflict with aliases and cause ambiguity; reserved origin names and the re: prefix are rejected.",
      ],
    },
    searchText:
      'entity.alias entity alias cad entity alias Persist a user-specified alias in root-component attributes, preserving the target token and assembly context. ref alias confirm Required exact name or {token,kind?,component?,occurrence?} reference to an entity with an entity token; profile references with sketch and explicit index are also accepted. Required nonempty document-wide name, excluding root, origin, XY, XZ, YZ, X, Y, Z and names starting re:. Optional boolean, must be exactly true to replace an existing different or stale alias. Reapplying an alias to the same resolved entity without confirm is a no-op. ref alias {"ref":{"kind":"body","name":"BodyA"},"alias":"mount_body"} Aliases are document-wide user attributes, not geometry renames, and become persistent on the user\'s next document save. This operation does not save. Tokens can become stale or split after topology changes; aliases do not guarantee stable topology. Use confirm:true to replace a stale alias. Existing entity names can conflict with aliases and cause ambiguity; reserved origin names and the re: prefix are rejected. Persist a user-specified alias in root-component attributes, preserving the target token and assembly context.',
    example: { ref: { kind: "body", name: "BodyA" }, alias: "mount_body" },
  },
  {
    item: {
      id: "selection.inspect",
      kind: "operation",
      method: "selection inspect",
      summary:
        "Inspect the current UI selection and selection points without changing selection or activating documents.",
      implementation: "catalog-declared",
      service: "python:selection.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The target document must already be active, otherwise an error is returned. Selection is UI-global, not a saved per-document selection set.",
        "Unsupported selected entity types can produce a serialization error instead of misleading text.",
      ],
    },
    searchText:
      "selection.inspect selection inspect cad selection inspect Inspect the current UI selection and selection points without changing selection or activating documents. {} The target document must already be active, otherwise an error is returned. Selection is UI-global, not a saved per-document selection set. Unsupported selected entity types can produce a serialization error instead of misleading text. Inspect the current UI selection and selection points without changing selection or activating documents.",
    example: {},
  },
  {
    item: {
      id: "selection.highlight",
      kind: "operation",
      method: "selection highlight",
      summary:
        "Highlight resolved entities by changing Fusion's active UI selection.",
      implementation: "catalog-declared",
      service: "python:selection.highlight",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["refs"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Mutates UI selection and must run with readOnly:false. The target document must already be active; it is never activated automatically.",
        "All references are resolved before selection changes, but an API selection failure can leave a partially changed selection. No geometry, camera, or document-save changes are performed.",
      ],
    },
    searchText:
      'selection.highlight selection highlight cad selection highlight Highlight resolved entities by changing Fusion\'s active UI selection. refs replace Required array of entity references: exact names, aliases, origin names or {token,kind?,component?,occurrence?}. Empty array clears selection when replace is true. Optional boolean, default true. True clears the selection before highlighting; false appends to the existing selection. refs {"refs":["mounting_face","XY"],"replace":true} Mutates UI selection and must run with readOnly:false. The target document must already be active; it is never activated automatically. All references are resolved before selection changes, but an API selection failure can leave a partially changed selection. No geometry, camera, or document-save changes are performed. Highlight resolved entities by changing Fusion\'s active UI selection.',
    example: { refs: ["mounting_face", "XY"], replace: true },
  },
  {
    item: {
      id: "param.apply",
      kind: "operation",
      method: "param apply",
      summary:
        "Prevalidate a numeric user-parameter batch, order forward dependencies, and create or explicitly overwrite parameters with persistent metadata.",
      implementation: "catalog-declared",
      service: "python:param.apply",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["parameters"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Batch prevalidation checks expressions, forward references, cycles, units, overwrite policy and metadata before writes; Fusion API runtime failures are not transactionally rolled back and may leave partial changes (atomic:false).",
        "No-op equality preserves expression relationships: only whitespace-insensitive identical expressions, identical comments and metadata are no-ops. Equal evaluated numbers with different expressions still require overwrite:true.",
        "Model parameters, text parameters and unit changes are not supported. New names use ASCII identifiers; Fusion may impose additional reserved-name restrictions.",
        "Protection is stored on the parameter itself, independent of its name. Updating a protected parameter, including clearing protection, requires both overwrite:true and confirm:true. Tolerance and source are descriptive metadata, not enforced modeling bounds.",
        "Dependency expansion is for ordinary numeric parameter equations; it does not cover text expressions, external designs, configurations or every downstream feature constraint.",
      ],
    },
    searchText:
      'param.apply param apply cad param apply Prevalidate a numeric user-parameter batch, order forward dependencies, and create or explicitly overwrite parameters with persistent metadata. parameters overwrite confirm Required nonempty array of objects with only name, expression, unit, comment, metadata. name is an ASCII identifier; expression is a string with units or parameter references. Unitless finite numeric values are allowed only with unit:\'\'; booleans are rejected. unit is required for new parameters (Fusion unit string such as mm, cm, in, deg, rad, kg, s, or empty for unitless) and defaults to the existing unit for updates. comment is optional text, preserved on update. metadata is an optional object containing protected (boolean), source (text), tolerance (nonnegative expression string compatible with parameter units, or null to clear it); omitted metadata keys are preserved. Forward batch references are supported in expression, not in metadata.tolerance validation; duplicate names and cycles are rejected. Optional boolean, default false. Exactly true is required for any changed existing user parameter, including comment or metadata changes. Optional boolean. Exactly true is additionally required for changes to parameters whose existing metadata.protected is true. parameters {"parameters":[{"name":"wall","expression":"3 mm","unit":"mm","comment":"Nominal wall","metadata":{"source":"Approved drawing","tolerance":"0.2 mm","protected":true}},{"name":"outside","expression":"2 * wall + 40 mm","unit":"mm"},{"name":"count","expression":4,"unit":""}],"overwrite":false} Batch prevalidation checks expressions, forward references, cycles, units, overwrite policy and metadata before writes; Fusion API runtime failures are not transactionally rolled back and may leave partial changes (atomic:false). No-op equality preserves expression relationships: only whitespace-insensitive identical expressions, identical comments and metadata are no-ops. Equal evaluated numbers with different expressions still require overwrite:true. Model parameters, text parameters and unit changes are not supported. New names use ASCII identifiers; Fusion may impose additional reserved-name restrictions. Protection is stored on the parameter itself, independent of its name. Updating a protected parameter, including clearing protection, requires both overwrite:true and confirm:true. Tolerance and source are descriptive metadata, not enforced modeling bounds. Dependency expansion is for ordinary numeric parameter equations; it does not cover text expressions, external designs, configurations or every downstream feature constraint. Prevalidate a numeric user-parameter batch, order forward dependencies, and create or explicitly overwrite parameters with persistent metadata.',
    example: {
      parameters: [
        {
          name: "wall",
          expression: "3 mm",
          unit: "mm",
          comment: "Nominal wall",
          metadata: {
            source: "Approved drawing",
            tolerance: "0.2 mm",
            protected: true,
          },
        },
        { name: "outside", expression: "2 * wall + 40 mm", unit: "mm" },
        { name: "count", expression: 4, unit: "" },
      ],
      overwrite: false,
    },
  },
  {
    item: {
      id: "param.inspect",
      kind: "operation",
      method: "param inspect",
      summary:
        "Inspect numeric or text values, expressions, units, comments and parameter-attached source/tolerance/protection metadata.",
      implementation: "catalog-declared",
      service: "python:param.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Numeric values are reported in Fusion internal units, not the displayed parameter unit. External referenced-design parameters are not included by design.allParameters.",
        "Source/tolerance/protection metadata is present only when attached by this core or compatible tooling.",
      ],
    },
    searchText:
      'param.inspect param inspect cad param inspect Inspect numeric or text values, expressions, units, comments and parameter-attached source/tolerance/protection metadata. names includeModel Optional array of exact parameter names. Omit or null for all parameters in the chosen collection; [] returns none. Unknown names raise an error; duplicate requested names produce duplicate rows. Optional boolean, default false. Exactly true includes model parameters in addition to user parameters. {"names":["wall","outside"],"includeModel":false} Numeric values are reported in Fusion internal units, not the displayed parameter unit. External referenced-design parameters are not included by design.allParameters. Source/tolerance/protection metadata is present only when attached by this core or compatible tooling. Inspect numeric or text values, expressions, units, comments and parameter-attached source/tolerance/protection metadata.',
    example: { names: ["wall", "outside"], includeModel: false },
  },
  {
    item: {
      id: "param.dependencies",
      kind: "operation",
      method: "param dependencies",
      summary:
        "Report the parameter dependency graph exposed by the installed Fusion API, explicitly labeled partial coverage.",
      implementation: "catalog-declared",
      service: "python:param.dependencies",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Coverage is always partial: this is a parameter-equation graph, not a complete feature/geometry/external-design impact analysis.",
        "Unavailable API dependency properties produce null lists, not a false claim of no dependencies. No recompute is performed.",
      ],
    },
    searchText:
      'param.dependencies param dependencies cad param dependencies Report the parameter dependency graph exposed by the installed Fusion API, explicitly labeled partial coverage. name Optional exact user or model parameter name; omit to report all design parameters, excluding external referenced designs. {"name":"wall"} Coverage is always partial: this is a parameter-equation graph, not a complete feature/geometry/external-design impact analysis. Unavailable API dependency properties produce null lists, not a false claim of no dependencies. No recompute is performed. Report the parameter dependency graph exposed by the installed Fusion API, explicitly labeled partial coverage.',
    example: { name: "wall" },
  },
  {
    item: {
      id: "datum.plane",
      kind: "operation",
      method: "datum plane",
      summary:
        "Create a named offset, mid/bisector, or angled construction plane with expression-driven dimensions.",
      implementation: "catalog-declared",
      service: "python:datum.plane",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence.",
        "Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused.",
        "Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback.",
      ],
    },
    searchText:
      'datum.plane datum plane cad datum plane Create a named offset, mid/bisector, or angled construction plane with expression-driven dimensions. name mode plane offset plane1 plane2 axis angle schemaVersion frame associativity Required nonempty new plane name. Optional enum offset (default), mid, angle. Also frame, requiring frame and associativity:snapshot. Planar entity reference: origin XY/XZ/YZ, construction plane or planar face. Offset defaults to XY; angle requires this reference as its angular baseline. Required in offset mode: signed length expression string with units or parameter reference. Required in mid mode: first planar face/construction plane reference. Required in mid mode: second planar face/construction plane reference. Required in angle mode: linear edge, axis or line reference; origin X/Y/Z are accepted. Required in angle mode: signed angle expression string, for example \'30 deg\' or an angle parameter. Optional integer 1. Version 1 frame creation defaults onExisting to error. root, component, context, or {component:REF}, {occurrence:REF,datum?:NAME}, {component:REF,datum:NAME}, {sketch:REF}. Full nested occurrence paths are supported; repeated definitions require explicit occurrence context. snapshot required for mode:frame. Creates a plane through constant helper points along frame X/Y. name {"name":"mount_plane","mode":"offset","plane":"XY","offset":"25 mm"} GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence. Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused. Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback. Create a named offset, mid/bisector, or angled construction plane with expression-driven dimensions.',
    example: {
      name: "mount_plane",
      mode: "offset",
      plane: "XY",
      offset: "25 mm",
    },
  },
  {
    item: {
      id: "datum.axis",
      kind: "operation",
      method: "datum axis",
      summary:
        "Create a named associative axis from circular geometry, two planes, two points or an edge.",
      implementation: "catalog-declared",
      service: "python:datum.axis",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "mode"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence.",
        "Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused.",
        "Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback.",
      ],
    },
    searchText:
      'datum.axis datum axis cad datum axis Create a named associative axis from circular geometry, two planes, two points or an edge. name mode face plane1 plane2 point1 point2 edge schemaVersion frame associativity Required nonempty new axis name. Required enum circularFace, twoPlanes, twoPoints, edge. Also frame, requiring frame and associativity:snapshot. Required in circularFace mode: cylindrical, conical or toroidal BRep face reference. Required in twoPlanes mode: first plane/planar face reference. Required in twoPlanes mode: second nonparallel plane/planar face reference. Required in twoPoints mode: first construction point, sketch point or BRep vertex reference. Required in twoPoints mode: second distinct construction point, sketch point or BRep vertex reference. Required in edge mode: linear/circular edge or supported sketch-curve reference. Sketch curves without a supported name lookup can be referenced by token. Optional integer 1. Version 1 frame creation defaults onExisting to error. root, component, context, or {component:REF}, {occurrence:REF,datum?:NAME}, {component:REF,datum:NAME}, {sketch:REF}. Full nested occurrence paths are supported; repeated definitions require explicit occurrence context. snapshot required for mode:frame. Creates an axis through constant helper points along frame +Z. name mode {"name":"shaft_axis","mode":"twoPlanes","plane1":"XZ","plane2":"YZ"} GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence. Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused. Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback. Create a named associative axis from circular geometry, two planes, two points or an edge.',
    example: {
      name: "shaft_axis",
      mode: "twoPlanes",
      plane1: "XZ",
      plane2: "YZ",
    },
  },
  {
    item: {
      id: "datum.point",
      kind: "operation",
      method: "datum point",
      summary:
        "Create a named construction point from signed expression coordinates, three planes or an existing point/vertex.",
      implementation: "catalog-declared",
      service: "python:datum.point",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence.",
        "Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused.",
        "Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback.",
      ],
    },
    searchText:
      'datum.point datum point cad datum point Create a named construction point from signed expression coordinates, three planes or an existing point/vertex. name mode point plane1 plane2 plane3 ref schemaVersion frame associativity Required nonempty new construction-point name; coordinate mode also reserves name__x/name__y/name__z in construction planes. Optional enum coordinates (default), threePlanes, reference. Required in coordinates mode: [x,y,z], each a signed length expression string with explicit units or parameter reference, in component-local coordinates. Required in threePlanes mode: first native planar face or construction plane reference in selected component. Required in threePlanes mode: second native planar face or construction plane reference. Required in threePlanes mode: third native planar face or construction plane reference, giving one intersection point. Required in reference mode: native sketch point or BRep vertex reference in selected component (the Fusion setByPoint API does not accept arbitrary datum-point types). Optional integer 1. Version 1 frame creation defaults onExisting to error. root, component, context, or {component:REF}, {occurrence:REF,datum?:NAME}, {component:REF,datum:NAME}, {sketch:REF}. Full nested occurrence paths are supported; repeated definitions require explicit occurrence context. snapshot required when converting coordinate inputs from another frame. name {"name":"mount_center","mode":"coordinates","point":["10 mm","-5 mm","25 mm"]} GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence. Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused. Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback. Create a named construction point from signed expression coordinates, three planes or an existing point/vertex.',
    example: {
      name: "mount_center",
      mode: "coordinates",
      point: ["10 mm", "-5 mm", "25 mm"],
    },
  },
  {
    item: {
      id: "datum.frame",
      kind: "operation",
      method: "datum frame",
      summary:
        "Store a named right-handed component-local transform as explicit persistent metadata, not a native Fusion coordinate system.",
      implementation: "catalog-declared",
      service: "python:datum.frame",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "origin", "xAxis", "yAxis"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence.",
        "Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused.",
        "Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback.",
      ],
    },
    searchText:
      'datum.frame datum frame cad datum frame Store a named right-handed component-local transform as explicit persistent metadata, not a native Fusion coordinate system. name mode origin xAxis yAxis confirm schemaVersion frame onExisting Required nonempty component-scoped frame name. Optional enum metadata (only supported value, also default); other modes raise errors. Required three component-local length expression strings [x,y,z], with explicit units or parameter references. Required three finite unitless numbers defining a nonzero X direction; normalized before storage. Required three finite unitless numbers defining a nonzero Y direction perpendicular to X within 1e-9 normalized dot product. Z is X cross Y. Optional boolean. Exactly true is required to replace different existing frame metadata; identical metadata is a no-op. Optional integer 1. Version 1 frame creation defaults onExisting to error. root, component, context, or {component:REF}, {occurrence:REF,datum?:NAME}, {component:REF,datum:NAME}, {sketch:REF}. Full nested occurrence paths are supported; repeated definitions require explicit occurrence context. error (version 1 default), reuse (identical inputs only), or update with confirm:true. Metadata snapshot only. name origin xAxis yAxis {"name":"mount_frame","mode":"metadata","origin":["0 mm","0 mm","25 mm"],"xAxis":[1,0,0],"yAxis":[0,1,0]} GM04 extended contract: see docs/GM04.md. Native acceptance pending; offline tests are not kernel evidence. Full nested rigid frames are supported. Reflections, scale, ambiguous repeated component frames and external assembly mutations are refused. Datums retain native expressions/references for legacy native modes; frame-derived helpers and placement are snapshots. No automatic save, regeneration or rollback. Store a named right-handed component-local transform as explicit persistent metadata, not a native Fusion coordinate system.',
    example: {
      name: "mount_frame",
      mode: "metadata",
      origin: ["0 mm", "0 mm", "25 mm"],
      xAxis: [1, 0, 0],
      yAxis: [0, 1, 0],
    },
  },
  {
    item: {
      id: "definition.inspect",
      kind: "operation",
      method: "definition inspect",
      summary: "Inspect and validate a definition library invocation offline.",
      implementation: "catalog-declared",
      service: "local:batch",
      prerequisites: {
        backend: ["local"],
        sdk: "none",
        cloud: "none",
        requiredInputs: ["operations"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Offline structural validation only. No entity resolution, output field validation or kernel evaluation. Display names remain explicit literals; IDs are scoped, names are not automatically prefixed.",
        "No filesystem imports inside definitions. All definitions are embedded in the CLI-local --file payload; no eval or executable code.",
      ],
    },
    searchText:
      'definition.inspect definition inspect cad definition inspect Inspect and validate a definition library invocation offline. timeBudgetMs formatVersion definitions operations parameters inputs outputs maxExpansion runId reportPath mode recipe Positive integer scheduling budget; scoped default 180000 ms. Returned in plan; not executed here. 1 for scoped format; omitted for legacy literal batches. Object keyed by definition name; values {revision?,parameters?,inputs?:[name],operations,outputs?}. Ordered leaf {id,operation,data,component?,onExisting?}, use {id,use,parameters?,inputs?,component?}, or loop {id,repeat:N|forEach:array,as?,index?,operations,outputs?,component?}. Root literal values; definition parameters are defaults overridden explicitly at use sites. Root named input values; child inputs must be explicitly bound. Named values/$ref exports. Child exports addressed as id.outputs.name; loops as id.outputs.0.name. Total visited nodes including loop iterations; integer 1..100000, default 10000. Depth capped at 128. Optional for inspection; defaults to inspection. Unused offline. validate|preview|run accepted but never executed here. Optional {id,bindings:[{parameter,input,target:{$ref:path},name?,role?}]} for native model parameter regeneration. operations {"formatVersion":1,"operations":[{"id":"list","operation":"entity.list","data":{"kind":"body"}}]} Offline structural validation only. No entity resolution, output field validation or kernel evaluation. Display names remain explicit literals; IDs are scoped, names are not automatically prefixed. No filesystem imports inside definitions. All definitions are embedded in the CLI-local --file payload; no eval or executable code. definition inspect --file <definition.json> [--json] Inspect and validate a definition library invocation offline. inspect',
    example: {
      formatVersion: 1,
      operations: [
        { id: "list", operation: "entity.list", data: { kind: "body" } },
      ],
    },
  },
  {
    item: {
      id: "definition.expand",
      kind: "operation",
      method: "definition expand",
      summary:
        "Compile scoped definitions and bounded loops to the existing ordered batch engine.",
      implementation: "catalog-declared",
      service: "local:batch",
      prerequisites: {
        backend: ["local"],
        sdk: "none",
        cloud: "none",
        requiredInputs: ["operations"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Same validation as inspect, returning all flattened operations, symbolic exports and scope/step/mutation plan. Native feasibility remains untested.",
      ],
    },
    searchText:
      'definition.expand definition expand cad definition expand Compile scoped definitions and bounded loops to the existing ordered batch engine. timeBudgetMs formatVersion definitions operations parameters inputs outputs maxExpansion runId reportPath mode recipe Positive integer scheduling budget; scoped default 180000 ms. Returned in plan; not executed here. 1 for scoped format. Named library {name:{revision?,parameters?,inputs?,operations,outputs?}}. Leaf/use/repeat/forEach nodes; see definition inspect and docs/DEFINITIONS.md. Root literal values. Root named inputs. Named exported values and references. Visited node budget 1..100000, default 10000. Optional run identity for inspection. Unused offline. Validated but never executed. Optional durable {id,bindings}. operations {"formatVersion":1,"operations":[{"id":"list","operation":"entity.list","data":{"kind":"body"}}]} Same validation as inspect, returning all flattened operations, symbolic exports and scope/step/mutation plan. Native feasibility remains untested. definition expand --file <definition.json> [--json] Compile scoped definitions and bounded loops to the existing ordered batch engine. expand',
    example: {
      formatVersion: 1,
      operations: [
        { id: "list", operation: "entity.list", data: { kind: "body" } },
      ],
    },
  },
  {
    item: {
      id: "definition.recipe",
      kind: "operation",
      method: "definition recipe",
      summary:
        "Record durable recipe ownership before and after a batch; normally called by the batch engine.",
      implementation: "catalog-declared",
      service: "python:definition.recipe",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["action", "recipe", "sourceHash"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Requires --doc-file-id, saved parametric design at history end. Persistent root attributes, no implicit document save. Existing recipe IDs are refused; this is not an adoption API.",
        "Completion owns appended timeline entities only, requires unchanged earlier feature parameters and explicit bindings. Failure leaves an incomplete recipe for inspection, never automatic replay.",
      ],
    },
    searchText:
      'definition.recipe definition recipe cad definition recipe Record durable recipe ownership before and after a batch; normally called by the batch engine. action recipe sourceHash source bindings exports created begin|complete. begin is exclusive; incomplete recipes cannot be reused. {id,bindings}; same declaration on begin and complete. SHA256 supplied by the batch engine. Required for begin: embedded full source and bindings. Required for complete: {parameter,input,target,name?,role?}; input is the leaf payload path being driven. Resolved outputs at completion. Actual batch output created refs; every adopted timeline entity must be present. action recipe sourceHash {"action":"begin","recipe":{"id":"example","bindings":[]},"sourceHash":"0000000000000000000000000000000000000000000000000000000000000000","source":{"operations":[]}} Requires --doc-file-id, saved parametric design at history end. Persistent root attributes, no implicit document save. Existing recipe IDs are refused; this is not an adoption API. Completion owns appended timeline entities only, requires unchanged earlier feature parameters and explicit bindings. Failure leaves an incomplete recipe for inspection, never automatic replay. Record durable recipe ownership before and after a batch; normally called by the batch engine.',
    example: {
      action: "begin",
      recipe: { id: "example", bindings: [] },
      sourceHash:
        "0000000000000000000000000000000000000000000000000000000000000000",
      source: { operations: [] },
    },
  },
  {
    item: {
      id: "definition.regenerate",
      kind: "operation",
      method: "definition regenerate",
      summary:
        "Preflight or update owned native model parameter bindings from the durable recipe.",
      implementation: "catalog-declared",
      service: "python:definition.regenerate",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["id", "expectedRevision", "sourceHash"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Requires --doc-file-id. In-place native model-parameter updates only: no delete/rebuild, changing counts/structure/names or unbound literals is blocked.",
        "Conservative downstream fence: changed timeline membership, foreign later features, user edits, ownership loss, unsupported snapshots or unhealthy history block. No claim of a complete SDK dependency graph.",
        "No rollback. A failed assignment/recompute/readback leaves recipe status unknown and blocks automatic retry. dryRun is read-only in the handler, but transport is conservatively mutating-capable; --preview is only outer CLI validation.",
      ],
    },
    searchText:
      'definition.regenerate definition regenerate cad definition regenerate Preflight or update owned native model parameter bindings from the durable recipe. id expectedRevision sourceHash parameters dryRun Durable recipe ID. Exact positive recipe revision. Exact stored source hash. Changed/missing source is blocked; no implicit migration. Partial map of bound root parameter names to dimensional expression strings. Boolean, default true. false explicitly applies the validated plan. id expectedRevision sourceHash {"id":"example","expectedRevision":1,"sourceHash":"0000000000000000000000000000000000000000000000000000000000000000","parameters":{"height":"15 mm"},"dryRun":true} Requires --doc-file-id. In-place native model-parameter updates only: no delete/rebuild, changing counts/structure/names or unbound literals is blocked. Conservative downstream fence: changed timeline membership, foreign later features, user edits, ownership loss, unsupported snapshots or unhealthy history block. No claim of a complete SDK dependency graph. No rollback. A failed assignment/recompute/readback leaves recipe status unknown and blocks automatic retry. dryRun is read-only in the handler, but transport is conservatively mutating-capable; --preview is only outer CLI validation. Preflight or update owned native model parameter bindings from the durable recipe.',
    example: {
      id: "example",
      expectedRevision: 1,
      sourceHash:
        "0000000000000000000000000000000000000000000000000000000000000000",
      parameters: { height: "15 mm" },
      dryRun: true,
    },
  },
  {
    item: {
      id: "document.clear",
      kind: "operation",
      method: "document clear",
      summary:
        "Clear supported test-design contents in place, retaining the cloud file; never saves.",
      implementation: "catalog-declared",
      service: "python:document.clear",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["fileId", "confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Requires explicit --doc, matching --doc-file-id/data.fileId, saved valid complete writable DataFile, root scope/edit target and supported local parametric Design. Existing unsaved modifications are allowed.",
        "Deletes the audited timeline from marker zero, then surviving canvases/custom graphics, dependent-first user parameters and all entity/Design/Document attributes (including aliases, frames and run markers). Counts span root and descendant component definitions; occurrences are counted separately.",
        "Refuses before mutation: other products including CAM, references, configurations, direct/mesh/custom/unknown history, suppressed/rolled-back timeline, empty/nested groups, flat patterns, decals, PMI, custom coordinate systems, analyses, selection/contact sets, named views or unavailable/invalid audit data. Single-level groups and standalone BRep-only base features are audited; other base contents refuse. Supported history types are listed in docs/DOCUMENT_CLEAR.md.",
        "Verifies every scoped count is zero and the same saved complete writable cloud identity remains. No autosave, cloud deletion, save-as, retry or rollback. SDK/readback failures propagate with possible partial unsaved changes; inspect before another command. Caller saves separately.",
        "Not a new-document reset: retain root/origins, cloud identity/name/location/metadata/versions, units, materials, appearances, rules and view/render/preferences. No live Fusion certification. --preview remains outer-input-only and is not a contents audit. Modeling batches disallowed.",
      ],
    },
    searchText:
      'document.clear document clear cad document clear Clear supported test-design contents in place, retaining the cloud file; never saves. fileId confirm dryRun Required exact saved DataFile.id, also required in invocation --doc-file-id; discover with document status. No version ID, name or fuzzy matching. Required strict boolean true, including dryRun. Authorizes destroying modified test-design contents without saving. Optional strict boolean, default false. true performs the same read-only preflight and returns actual contents counts without activation or edits. Unlike --preview, reads Fusion. fileId confirm {"fileId":"DISCOVER_EXACT_DATAFILE_ID","confirm":true} Requires explicit --doc, matching --doc-file-id/data.fileId, saved valid complete writable DataFile, root scope/edit target and supported local parametric Design. Existing unsaved modifications are allowed. Deletes the audited timeline from marker zero, then surviving canvases/custom graphics, dependent-first user parameters and all entity/Design/Document attributes (including aliases, frames and run markers). Counts span root and descendant component definitions; occurrences are counted separately. Refuses before mutation: other products including CAM, references, configurations, direct/mesh/custom/unknown history, suppressed/rolled-back timeline, empty/nested groups, flat patterns, decals, PMI, custom coordinate systems, analyses, selection/contact sets, named views or unavailable/invalid audit data. Single-level groups and standalone BRep-only base features are audited; other base contents refuse. Supported history types are listed in docs/DOCUMENT_CLEAR.md. Verifies every scoped count is zero and the same saved complete writable cloud identity remains. No autosave, cloud deletion, save-as, retry or rollback. SDK/readback failures propagate with possible partial unsaved changes; inspect before another command. Caller saves separately. Not a new-document reset: retain root/origins, cloud identity/name/location/metadata/versions, units, materials, appearances, rules and view/render/preferences. No live Fusion certification. --preview remains outer-input-only and is not a contents audit. Modeling batches disallowed. Clear supported test-design contents in place, retaining the cloud file; never saves. document clear --doc <exact-open-name> --doc-file-id <DataFile.id> --file-id <same-DataFile.id> --confirm true [--dry-run true] [--json]',
    example: { fileId: "DISCOVER_EXACT_DATAFILE_ID", confirm: true },
  },
  {
    item: {
      id: "document.save.once",
      kind: "operation",
      method: "document save once",
      summary:
        "Save the exact already-open saved document at most once, then observe cloud publication within a bounded budget.",
      implementation: "catalog-declared",
      service: "coordinator:document-publication",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "required",
        requiredInputs: [
          "requestId",
          "operationId",
          "projectId",
          "fileId",
          "creationId",
          "expectedVersion",
          "reportPath",
          "confirm",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Existing saved document only: no first-save, save-as, file/folder creation, activation, open, close, cold reopen, or foreign-document access. A dirty target must already be active and Fusion idle at the mutation boundary.",
        "Identity and version are checked read-only before the one save and again inside its native handler. A clean document returns status noop with unchanged version and no save call, even when the current DataFile is read-only or still cloud processing; cloudComplete reports the observed bit separately.",
        "An immutable pre-submit receipt is published before the save RPC. Timeout/lost response becomes unknown and is never replayed; use document.save.observe for the original request.",
        "status:accepted means the SDK boolean is true but no status read completed within budget; status:pending means status readback saw publication incomplete; status:complete requires the same file/project/creation lineage, a version newer than the baseline, saved and unmodified document state, and DataFile.isComplete true. Readback errors after submit remain unknown.",
        "No default cold test, refresh/save-as fallback or other specialized workflow is invoked. This operation is separate from references.refresh, component.externalize and document.save_as.",
      ],
    },
    searchText:
      'document.save.once document save once cad document save once Save the exact already-open saved document at most once, then observe cloud publication within a bounded budget. requestId operationId projectId fileId creationId expectedVersion reportPath confirm description timeBudgetMs Required stable caller request ID, 1..128 letters/digits/underscore/hyphen; repeated invocation never resubmits the same save. Required nonempty caller operation identity bound into the immutable receipt. Required exact DataFile.parentProject.id; must match --project-id and the open document\'s current project. Required exact saved DataFile.id; must match --doc-file-id and the open document\'s current lineage. Required exact open document creationId; must match --doc-id. Required positive baseline DataFile.versionNumber; any drift before submit refuses the save. Required local durable receipt directory; save and later observe must use the same path. Required strict boolean true authorizing this one save of the exact already-open document. Optional save description; defaults to an fmcad request-bound description. Optional bounded observation budget, positive integer 1..120000 ms; defaults to 30000. It never cancels the save RPC. requestId operationId projectId fileId creationId expectedVersion reportPath confirm {"requestId":"save-request-01","operationId":"authorized-save-01","projectId":"PROJECT_ID","fileId":"FILE_ID","creationId":"CREATION_ID","expectedVersion":3,"reportPath":".fmcad-document-save","confirm":true} Existing saved document only: no first-save, save-as, file/folder creation, activation, open, close, cold reopen, or foreign-document access. A dirty target must already be active and Fusion idle at the mutation boundary. Identity and version are checked read-only before the one save and again inside its native handler. A clean document returns status noop with unchanged version and no save call, even when the current DataFile is read-only or still cloud processing; cloudComplete reports the observed bit separately. An immutable pre-submit receipt is published before the save RPC. Timeout/lost response becomes unknown and is never replayed; use document.save.observe for the original request. status:accepted means the SDK boolean is true but no status read completed within budget; status:pending means status readback saw publication incomplete; status:complete requires the same file/project/creation lineage, a version newer than the baseline, saved and unmodified document state, and DataFile.isComplete true. Readback errors after submit remain unknown. No default cold test, refresh/save-as fallback or other specialized workflow is invoked. This operation is separate from references.refresh, component.externalize and document.save_as. Save the exact already-open saved document at most once, then observe cloud publication within a bounded budget. document save once --doc <exact-open-name> --doc-id <creationId> --doc-file-id <fileId> --project-id <projectId> --data \'<request>\' [--json]',
    example: {
      requestId: "save-request-01",
      operationId: "authorized-save-01",
      projectId: "PROJECT_ID",
      fileId: "FILE_ID",
      creationId: "CREATION_ID",
      expectedVersion: 3,
      reportPath: ".fmcad-document-save",
      confirm: true,
    },
  },
  {
    item: {
      id: "document.save.observe",
      kind: "operation",
      method: "document save observe",
      summary:
        "Observe the durable receipt and current status of an original document.save.once request without submitting another save.",
      implementation: "catalog-declared",
      service: "coordinator:document-publication",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "required",
        requiredInputs: [
          "requestId",
          "operationId",
          "projectId",
          "fileId",
          "creationId",
          "expectedVersion",
          "reportPath",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Never calls Document.save, saveAs, open, close, activation or cold reopen. It reads only the existing request receipt and exact currently open document status.",
        "A missing receipt or interrupted submission lock returns unknown; corrupt/mismatched receipts and changed target identity refuse reconciliation. Unknown is not success and no retry is offered.",
        "complete, pending, failed and unknown describe publication evidence only, not model geometry or application correctness.",
      ],
    },
    searchText:
      'document.save.observe document save observe cad document save observe Observe the durable receipt and current status of an original document.save.once request without submitting another save. requestId operationId projectId fileId creationId expectedVersion reportPath timeBudgetMs Required exact original request ID from document.save.once. Required exact original operation identity. Required exact original project ID; must match --project-id and the open target. Required exact original DataFile.id; must match --doc-file-id. Required exact original creationId; must match --doc-id. Required original pre-save baseline version. Required exact same local receipt directory used by document.save.once. Optional bounded read-only observation budget, positive integer 1..120000 ms; defaults to 30000. requestId operationId projectId fileId creationId expectedVersion reportPath {"requestId":"save-request-01","operationId":"authorized-save-01","projectId":"PROJECT_ID","fileId":"FILE_ID","creationId":"CREATION_ID","expectedVersion":3,"reportPath":".fmcad-document-save"} Never calls Document.save, saveAs, open, close, activation or cold reopen. It reads only the existing request receipt and exact currently open document status. A missing receipt or interrupted submission lock returns unknown; corrupt/mismatched receipts and changed target identity refuse reconciliation. Unknown is not success and no retry is offered. complete, pending, failed and unknown describe publication evidence only, not model geometry or application correctness. Observe the durable receipt and current status of an original document.save.once request without submitting another save. document save observe --doc <exact-open-name> --doc-id <creationId> --doc-file-id <fileId> --project-id <projectId> --data \'<request>\' [--json]',
    example: {
      requestId: "save-request-01",
      operationId: "authorized-save-01",
      projectId: "PROJECT_ID",
      fileId: "FILE_ID",
      creationId: "CREATION_ID",
      expectedVersion: 3,
      reportPath: ".fmcad-document-save",
    },
  },
  {
    item: {
      id: "document.status",
      kind: "operation",
      method: "document status",
      summary:
        "Read the explicitly scoped document's saved, modified and cloud processing status.",
      implementation: "catalog-declared",
      service: "python:document.status",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Snapshot only: no save, activation, refresh, polling, simulation changes or other mutations. saved means Document.isSaved, not durable cloud completion.",
        "Returns name, creationId, saved, modified, fileId, fileName, version (DataFile.versionNumber), versionId, isComplete, folderId and projectId. Unavailable file metadata is null; API read errors propagate.",
        "isComplete describes the currently observed DataFile, which can still be the original file immediately after save_as. Compare against the returned target and original IDs. creationId is not guaranteed unique across copies.",
      ],
    },
    searchText:
      "document.status document status cad document status doc status Read the explicitly scoped document's saved, modified and cloud processing status. {} Snapshot only: no save, activation, refresh, polling, simulation changes or other mutations. saved means Document.isSaved, not durable cloud completion. Returns name, creationId, saved, modified, fileId, fileName, version (DataFile.versionNumber), versionId, isComplete, folderId and projectId. Unavailable file metadata is null; API read errors propagate. isComplete describes the currently observed DataFile, which can still be the original file immediately after save_as. Compare against the returned target and original IDs. creationId is not guaranteed unique across copies. Read the explicitly scoped document's saved, modified and cloud processing status.",
    example: {},
  },
  {
    item: {
      id: "document.save_as",
      kind: "operation",
      method: "document save_as",
      summary:
        "First-save or save a copy of the scoped document to an explicit existing cloud destination.",
      implementation: "catalog-declared",
      service: "python:document.save_as",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "required",
        requiredInputs: ["name", "project", "folder", "confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "SDK saving is unsupported inside command-related events/command transactions. Invoke separately outside such a transaction; do not put save_as in an MCP command-event transaction or a modeling batch. The handler does not schedule, bypass or detect host transactions. SDK errors propagate.",
        "Only accessible projects in Data.dataProjects (active hub). Exact case-sensitive project ID/name and child-folder name matching; all ambiguous matches rejected. No fuzzy search, automatic projects/folders, hub switching or default destination.",
        "folder is a cloud-logical relative path, not a native filesystem path or folder ID. Empty string selects project root. No leading/trailing slash, empty segments, dot segments, backslashes, colons or control characters; no path normalization.",
        "Rejects existing DataFile names case-insensitively across file types. Preflight is not an atomic cloud reservation: concurrent creation or stale SDK listings remain possible. No overwrite option or automatic retry.",
        "For a saved document, confirm authorizes a new copy and the open document becoming that copy. Returns original/current identity snapshots and target IDs; does not close, reopen or separately save the original.",
        "accepted reports the SDK boolean; pending remains true until readback identifies a different file at the exact target with saved=true, modified=false and isComplete=true. status is complete, pending or failed. A true boolean alone never establishes durable cloud completion. No waiting, event pumping or invented upload percentage; inspect status later. Readback errors after acceptance propagate and can leave an uncertain save; inspect before retrying.",
      ],
    },
    searchText:
      'document.save_as document save_as cad document save_as doc save-as First-save or save a copy of the scoped document to an explicit existing cloud destination. name project folder expectedFolderId expectedProjectId confirm description tag Explicit nonempty document name, not a path. No edge whitespace, trailing dot, dot/dot-dot names, control characters or / \\ : * ? " < > |. No extension is added or removed by this operation. Exact existing project ID or name in the active hub; matching more than one project, including ID/name collisions, is rejected. Required existing relative folder path such as Designs/Parts; use the actual empty string for project root. Cloud logical, never native path-mapped. Optional exact SDK DataFolder.id pin. A different folder ID, including a replacement at the same logical path, refuses before saveAs. It does not create or discover a destination. Optional exact observed SDK DataProject.id pin in addition to the project name/ID selector. A different project refuses before saveAs. Manufacturing Data workspace IDs are not implicitly converted into SDK IDs. Required boolean true to authorize first save or a saved-document copy. Direct CLI --confirm true is parsed as boolean; JSON string true is not accepted. Optional document description string; omitted sends an empty string. Optional document tag string; omitted sends an empty string. name project folder confirm {"name":"Housing","project":"ProductProject","folder":"Designs/Parts","confirm":true} SDK saving is unsupported inside command-related events/command transactions. Invoke separately outside such a transaction; do not put save_as in an MCP command-event transaction or a modeling batch. The handler does not schedule, bypass or detect host transactions. SDK errors propagate. Only accessible projects in Data.dataProjects (active hub). Exact case-sensitive project ID/name and child-folder name matching; all ambiguous matches rejected. No fuzzy search, automatic projects/folders, hub switching or default destination. folder is a cloud-logical relative path, not a native filesystem path or folder ID. Empty string selects project root. No leading/trailing slash, empty segments, dot segments, backslashes, colons or control characters; no path normalization. Rejects existing DataFile names case-insensitively across file types. Preflight is not an atomic cloud reservation: concurrent creation or stale SDK listings remain possible. No overwrite option or automatic retry. For a saved document, confirm authorizes a new copy and the open document becoming that copy. Returns original/current identity snapshots and target IDs; does not close, reopen or separately save the original. accepted reports the SDK boolean; pending remains true until readback identifies a different file at the exact target with saved=true, modified=false and isComplete=true. status is complete, pending or failed. A true boolean alone never establishes durable cloud completion. No waiting, event pumping or invented upload percentage; inspect status later. Readback errors after acceptance propagate and can leave an uncertain save; inspect before retrying. First-save or save a copy of the scoped document to an explicit existing cloud destination.',
    example: {
      name: "Housing",
      project: "ProductProject",
      folder: "Designs/Parts",
      confirm: true,
    },
  },
  {
    item: {
      id: "entity.stats",
      kind: "operation",
      method: "entity stats",
      summary:
        "Resolve a GM03 snapshot query and report grouping, statistics, rejected candidates and expected-count diagnostics.",
      implementation: "catalog-declared",
      service: "python:entity.stats",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Snapshot only; rerun after geometry/pose/parameter changes. No native associative selection rule.",
        "Statistics report count/missing/min/max/sum/mean for radius, length, area, volume with units; unknown measurements remain null, never fabricated zero.",
        "Native live acceptance is pending. AABB bounds are conservative transformed native boxes; not exact containment or collision tests.",
      ],
    },
    searchText:
      'entity.stats entity stats cad entity stats Resolve a GM03 snapshot query and report grouping, statistics, rejected candidates and expected-count diagnostics. schemaVersion kind component occurrence scope instances frame filters expect unique groupBy Optional integer 1. Optional entity kind, default face. Same contract as entity.find. Optional component reference; exclusive with scope. Optional occurrence reference or full path; exclusive with scope. Optional {component?,occurrence?,body?,feature?} references; body/feature exclusive. Optional boolean false; enumerate repeated/nested physical instances when true. Optional context/component/root or {component:Ref}, {occurrence:Ref}, {sketch:Ref}, {datum:name,component?,occurrence?}. Same rigid frame rules as entity.find. Same filters as entity.find, including filters.attributes:[{group,name,value,owner}] exact string predicates. owner is required: native reads the nativeObject/native definition; proxy reads only the exact contextual proxy; occurrence reads the candidate occurrence or its exact context. No owner fallback. Missing attrs are nonmatches. Proxy/occurrence predicates require occurrence scope, kind:occurrence or instances:true; unavailable on component candidates. Optional count or inclusive {min?,max?}; default min 0. Failed expectation returns all matches and status fail. Optional boolean; true enforces count 1, exclusive with expect; stats always retains its aggregate result shape. Optional distinct array: kind, geometry, component, occurrence, body, radius, length, axis, level. Exact-value groups; unoriented axes canonicalized to 12 decimals. {"kind":"edge","filters":{"length":{"max":"1 mm"}},"expect":{"min":0},"groupBy":["body","geometry"]} Snapshot only; rerun after geometry/pose/parameter changes. No native associative selection rule. Statistics report count/missing/min/max/sum/mean for radius, length, area, volume with units; unknown measurements remain null, never fabricated zero. Native live acceptance is pending. AABB bounds are conservative transformed native boxes; not exact containment or collision tests. Resolve a GM03 snapshot query and report grouping, statistics, rejected candidates and expected-count diagnostics.',
    example: {
      kind: "edge",
      filters: { length: { max: "1 mm" } },
      expect: { min: 0 },
      groupBy: ["body", "geometry"],
    },
  },
  {
    item: {
      id: "explode.plan",
      kind: "operation",
      method: "explode plan",
      summary:
        "Compute a deterministic per-frame pose schedule and frame manifest from real occurrence refs, per-instance explosion axes/distances, ordered phases (cock/release/return), disconnection precedence, an easing law and timing/fps. Read-only: never mutates the document.",
      implementation: "catalog-declared",
      service: "python:explode.plan",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "occurrences", "duration", "fps"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Deterministic interpolation of occurrence transforms, not a continuous collision or service-path proof. Native storyboard action authoring is separate and never claimed. Frame count is floor(duration*fps)+1; the last sampled time is floor(duration*fps)/fps.",
      ],
    },
    searchText:
      'explode.plan explode plan cad explode plan Compute a deterministic per-frame pose schedule and frame manifest from real occurrence refs, per-instance explosion axes/distances, ordered phases (cock/release/return), disconnection precedence, an easing law and timing/fps. Read-only: never mutates the document. schemaVersion occurrences phases disconnections duration fps easing frame Required integer 1. Nonempty array of {ref, axis:[x,y,z] unitless, distance:length-expression, phase?:name, label?:text}. A parent occurrence carries its nested content natively; instances are moved, never loose body copies. Optional ordered array of phase names (equal time slices). Cock/release/return order is preserved. Unphased occurrences join the last phase. Optional array of {name?, from:occurrence-ref, to:occurrence-ref}; \'from\' must explode in an earlier phase than \'to\'. Required positive total duration in seconds (number or \'<n> s\'/\'<n> ms\'). Required positive integer frames per second. Optional one of linear, smoothstep, easeIn, easeOut, easeInOut; default linear. Optional frame label. schemaVersion occurrences duration fps {"schemaVersion":1,"occurrences":[{"ref":{"token":"occ-cover"},"axis":[0,0,1],"distance":"30 mm","phase":"release","label":"cover"},{"ref":{"token":"occ-pcb"},"axis":[0,0,1],"distance":"15 mm","phase":"return","label":"pcb"}],"phases":["cock","release","return"],"duration":"2 s","fps":30} Deterministic interpolation of occurrence transforms, not a continuous collision or service-path proof. Native storyboard action authoring is separate and never claimed. Frame count is floor(duration*fps)+1; the last sampled time is floor(duration*fps)/fps. Compute a deterministic per-frame pose schedule and frame manifest from real occurrence refs, per-instance explosion axes/distances, ordered phases (cock/release/return), disconnection precedence, an easing law and timing/fps. Read-only: never mutates the document.',
    example: {
      schemaVersion: 1,
      occurrences: [
        {
          ref: { token: "occ-cover" },
          axis: [0, 0, 1],
          distance: "30 mm",
          phase: "release",
          label: "cover",
        },
        {
          ref: { token: "occ-pcb" },
          axis: [0, 0, 1],
          distance: "15 mm",
          phase: "return",
          label: "pcb",
        },
      ],
      phases: ["cock", "release", "return"],
      duration: "2 s",
      fps: 30,
    },
  },
  {
    item: {
      id: "explode.render",
      kind: "operation",
      method: "explode render",
      summary:
        "Apply the explode.plan schedule by moving occurrence transforms (instances, not loose body copies), optionally capturing PNG frames, and restore the original transforms by default in finally. Restoration failure is reported separately and the original error is preserved.",
      implementation: "catalog-declared",
      service: "python:explode.render",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "schemaVersion",
          "occurrences",
          "duration",
          "fps",
          "confirm",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Restoration is not rollback; a restore failure is reported separately. Frame targets are native Fusion-machine paths. Completed frame exports remain on failure. No native storyboard action sequence is created.",
      ],
    },
    searchText:
      'explode.render explode render cad explode render Apply the explode.plan schedule by moving occurrence transforms (instances, not loose body copies), optionally capturing PNG frames, and restore the original transforms by default in finally. Restoration failure is reported separately and the original error is preserved. schemaVersion occurrences phases disconnections duration fps easing frame confirm restore frameFiles directory prefix width height Required integer 1. Nonempty array of {ref, axis, distance, phase?, label?} as explode.plan. Optional ordered phase names; unphased occurrences join the last phase. Optional precedence edges from->to (from earlier phase than to). Required positive total duration in seconds. Required positive integer frames per second. Optional easing law; default linear. Optional frame label. Must be true; moves occurrence transforms. Boolean, default true: restore original occurrence transforms in finally. False leaves the final exploded pose. Optional array of exactly frameCount nonexisting .png paths with existing parents; mutually exclusive with directory/prefix. Optional existing output directory (creates prefix-000.png etc.); no overwrite, no directory creation. Optional filename prefix; requires directory; default \'frame\'. Optional PNG width 32..4096, default 1280; requires frame targets. Optional PNG height 32..4096, default 720; requires frame targets. schemaVersion occurrences duration fps confirm {"schemaVersion":1,"occurrences":[{"ref":{"token":"occ-cover"},"axis":[0,0,1],"distance":"30 mm","phase":"release","label":"cover"}],"phases":["cock","release","return"],"duration":"2 s","fps":30,"confirm":true} Restoration is not rollback; a restore failure is reported separately. Frame targets are native Fusion-machine paths. Completed frame exports remain on failure. No native storyboard action sequence is created. Apply the explode.plan schedule by moving occurrence transforms (instances, not loose body copies), optionally capturing PNG frames, and restore the original transforms by default in finally. Restoration failure is reported separately and the original error is preserved.',
    example: {
      schemaVersion: 1,
      occurrences: [
        {
          ref: { token: "occ-cover" },
          axis: [0, 0, 1],
          distance: "30 mm",
          phase: "release",
          label: "cover",
        },
      ],
      phases: ["cock", "release", "return"],
      duration: "2 s",
      fps: 30,
      confirm: true,
    },
  },
  {
    item: {
      id: "component.externalize",
      kind: "operation",
      method: "component externalize",
      summary:
        "Native copy/reuse, verified linked staging or replacement, mapped retirement and cloud finalization under one immutable operation.",
      implementation: "catalog-declared",
      service: "coordinator:externalization",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "conditional",
        requiredInputs: [
          "schemaVersion",
          "operationId",
          "reportPath",
          "mode",
          "source",
          "items",
          "expectedInventory",
          "linearTolerance",
          "angularTolerance",
          "volumeTolerance",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "External effects cannot run in an atomic modeling batch. Inspect never opens/activates/saves/replays. Native copy completion is not geometry verification or migration completion.",
        "Only exact pinned reuse is authorized. Existing filename collisions never authorize overwrite or reuse. No cloud deletion, restart, cache purge, general automatic repair or arbitrary rollback.",
        "Native semantics require owned-scratch qualification on the target Fusion build; offline mocks do not prove SDK behavior or arbitrary topology support.",
      ],
    },
    searchText:
      'component.externalize component externalize cad component externalize Native copy/reuse, verified linked staging or replacement, mapped retirement and cloud finalization under one immutable operation. schemaVersion operationId reportPath mode phase verificationScope source items extractionGroups destinationDocument parameterBindings rootDatums boundaries probes callerNamespaces expectedInventory linearTolerance angularTolerance volumeTolerance save confirmRetire confirmReplace resume itemIds maxItems maxChecks timeBudgetMs Required integer 1. Immutable safe operation identifier. Local durable receipt directory. Required copyAndReplace|replaceFromExisting|composeNew|replaceExternal; no strategy fallback. run|copy|verify|stage|retire|finalize|inspect; default run. sources|assembly required for explicit verify only. Saved recovery baseline {projectId,fileId,creationId,version}; optional context:topLevel resolves a loaded editor. Stable itemId, selection or exact dataFileId/projectId/version[,creationId,context:topLevel], instancePolicy:selected|allInstances, new-copy destination, explicit occurrence/body maps, and composeNew placement. Disjoint {id,members} same-parent sibling groups with instancePolicy:selected; no implicit allInstances group expansion. Isolated native staging only. Original typed Combine input rebinding is limited to captured closed single-body provenance with distinct component attributes; no general copy-context repair. composeNew only: exact {projectId,folderId,name}; existing folder and no filename collision. Initial favorite USER parameter native DerivedParameter mappings. Optional targetItemId binds the exact owned extracted child instead of the assembly; save:true publishes that child before insertion. Existing aliases require their actual existingExpression. Never routine reselect. Finite root-origin JointOrigin descriptors and explicit expression dependency maps. Explicit rigid/revolute source joint and endpoint maps; unsupported forms block before detach. Declared continuous scalar probes with exact source pins, range, checks and .10 refresh requests; save authorization required. Assembly body measurement ref:{itemId,bodyIndex,instanceIndex?} selects the installed external child (zero-based direct body/instance indexes), not the original local definition. Optional [{itemId,scope:parent,group,keys:[...] }] stable parent-context identity tags for mapping repeated destination instances; native and contextual attributes remain separately captured. Per-item explicit {bodies,occurrences,history} counts in the selected definition scope. Explicit length expression. Explicit angle expression. Explicit volume expression. true required for run/finalize and publishing driver probes. true for local retirement in copyAndReplace/replaceFromExisting. true required for replaceExternal only. true continues the SAME manifest after known-safe checkpoints; never repeats unknown work. Optional subset of original item IDs. Positive considered-unit limit for the whole invocation. Positive completed verification-check limit. Positive forward scheduling budget, not native cancellation. schemaVersion operationId reportPath mode source items expectedInventory linearTolerance angularTolerance volumeTolerance {"schemaVersion":1,"operationId":"migration-001","reportPath":"./migration","phase":"inspect","mode":"composeNew","source":{"projectId":"PROJECT","fileId":"SOURCE","creationId":"CREATION","version":1},"destinationDocument":{"projectId":"PROJECT","folderId":"FOLDER","name":"Assembly"},"items":[{"itemId":"module","dataFileId":"CHILD","projectId":"PROJECT","version":1,"instancePolicy":"selected"}],"expectedInventory":{"module":{"bodies":1,"occurrences":0,"history":2}},"linearTolerance":"0.001 mm","angularTolerance":"0.001 deg","volumeTolerance":"0.000001 cm^3"} External effects cannot run in an atomic modeling batch. Inspect never opens/activates/saves/replays. Native copy completion is not geometry verification or migration completion. Only exact pinned reuse is authorized. Existing filename collisions never authorize overwrite or reuse. No cloud deletion, restart, cache purge, general automatic repair or arbitrary rollback. Native semantics require owned-scratch qualification on the target Fusion build; offline mocks do not prove SDK behavior or arbitrary topology support. Native copy/reuse, verified linked staging or replacement, mapped retirement and cloud finalization under one immutable operation. component externalize --data \'<manifest>\'',
    example: {
      schemaVersion: 1,
      operationId: "migration-001",
      reportPath: "./migration",
      phase: "inspect",
      mode: "composeNew",
      source: {
        projectId: "PROJECT",
        fileId: "SOURCE",
        creationId: "CREATION",
        version: 1,
      },
      destinationDocument: {
        projectId: "PROJECT",
        folderId: "FOLDER",
        name: "Assembly",
      },
      items: [
        {
          itemId: "module",
          dataFileId: "CHILD",
          projectId: "PROJECT",
          version: 1,
          instancePolicy: "selected",
        },
      ],
      expectedInventory: { module: { bodies: 1, occurrences: 0, history: 2 } },
      linearTolerance: "0.001 mm",
      angularTolerance: "0.001 deg",
      volumeTolerance: "0.000001 cm^3",
    },
  },
  {
    item: {
      id: "occurrence.insert_external",
      kind: "operation",
      method: "occurrence insert_external",
      summary:
        "Insert one exact pinned native DataFile as a linked occurrence using addByInsert, preserving declared placement context.",
      implementation: "catalog-declared",
      service: "python:occurrence.insert_external",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["source", "confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Standalone insertion deletes nothing. Wrong-version native insertion is retained and reported partial if supported pinning fails; never auto-delete/replay.",
        "Cycles, inaccessible source graphs and source-project mismatch block. No neutral import or local occurrence.add alias. Native qualification required.",
      ],
    },
    searchText:
      'occurrence.insert_external occurrence insert_external cad occurrence insert_external Insert one exact pinned native DataFile as a linked occurrence using addByInsert, preserving declared placement context. source destination placement placementSpace name sharedParentPolicy confirm {dataFileId,version}; exact accessible complete native file in the destination project. root (default) or unique local root-context occurrence reference. Optional {translation,axis,angle}; dimensional strings. root|parent required for explicit nonroot placement; forbidden without placement. Optional new occurrence name, not definition rename. reject (default) or allInstances for a repeated parent. Required true. source confirm {"source":{"dataFileId":"FILE_ID","version":1},"destination":"root","confirm":true} Standalone insertion deletes nothing. Wrong-version native insertion is retained and reported partial if supported pinning fails; never auto-delete/replay. Cycles, inaccessible source graphs and source-project mismatch block. No neutral import or local occurrence.add alias. Native qualification required. Insert one exact pinned native DataFile as a linked occurrence using addByInsert, preserving declared placement context. occurrence insert_external --doc <name> --data \'<object>\'',
    example: {
      source: { dataFileId: "FILE_ID", version: 1 },
      destination: "root",
      confirm: true,
    },
  },
  {
    item: {
      id: "feature.inspect",
      kind: "operation",
      method: "feature inspect",
      summary:
        "GM09 v1 feature inspection: actual structural roles, units and expressions, extent readback, ownership classification. Payloads without schemaVersion keep the legacy assembly contract.",
      implementation: "catalog-declared",
      service: "python:feature.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["feature"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "See docs/FEATURE.md. Role readback covers extrude/revolve/hole/sweep structures; anything unevaluable is explicit unknown. Legacy payloads without schemaVersion keep the assembly feature contract.",
      ],
    },
    searchText:
      'feature.inspect feature inspect cad feature inspect GM09 v1 feature inspection: actual structural roles, units and expressions, extent readback, ownership classification. Payloads without schemaVersion keep the legacy assembly contract. feature schemaVersion frame Unambiguous native feature ref in the selected component. Optional integer 1 selecting the GM09 v1 contract; omitted keeps the legacy assembly contract. Optional "component" (GM09 v1); features resolve in the selected component only. Omitted keeps the legacy assembly contract. feature {"schemaVersion":1,"frame":"component","feature":{"token":"extrude-feature-token"}} See docs/FEATURE.md. Role readback covers extrude/revolve/hole/sweep structures; anything unevaluable is explicit unknown. Legacy payloads without schemaVersion keep the assembly feature contract. GM09 v1 feature inspection: actual structural roles, units and expressions, extent readback, ownership classification. Payloads without schemaVersion keep the legacy assembly contract.',
    example: {
      schemaVersion: 1,
      frame: "component",
      feature: { token: "extrude-feature-token" },
    },
  },
  {
    item: {
      id: "feature.edit",
      kind: "operation",
      method: "feature edit",
      summary:
        "GM09 v1 feature edit: in-place native property edits, model parameter expressions and marker-restored extents; unsafe or unsupported properties fail explicitly. ExtrudeFeature operationChange is preserved. Legacy payloads without schemaVersion keep the legacy name/parameters contract.",
      implementation: "catalog-declared",
      service: "python:feature.edit",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["feature"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Non-atomic; failures never delete or rebuild features. Cross-component/proxy references are refused. Marker restore replays downstream history and is not rollback.",
        "Only documented current-build native setters and directly owned ModelParameters are edited. Unsafe conversion, unsupported variants/properties and cardinality changes reject. Inspect lists supported properties, exact parameter rows, and unsupported fields. Failed setters can leave partial state; no automatic undo/replay.",
      ],
    },
    searchText:
      'feature.edit feature edit cad feature edit GM09 v1 feature edit: in-place native property edits, model parameter expressions and marker-restored extents; unsafe or unsupported properties fail explicitly. ExtrudeFeature operationChange is preserved. Legacy payloads without schemaVersion keep the legacy name/parameters contract. feature schemaVersion frame name parameters entries extent operationChange nativeEdits preview confirm Unambiguous native feature ref in the selected component. Optional integer 1 selecting the GM09 v1 contract; omitted keeps the legacy assembly contract. Optional "component" (GM09 v1); features resolve in the selected component only. Omitted keeps the legacy assembly contract. Optional nonempty new feature name; collisions fail. Legacy contract only: object keyed by exact owned model parameter names to expression strings; mutually exclusive with the v1 entries/extent selectors. Array of {name?, role?, expression}. Select exact owned ModelParameters by name; known feature-structure roles are listed by feature.inspect. Other directly owned ModelParameters of supported feature types remain role:unknown but are editable by exact name. Expressions are unit-checked; negative thicken thickness expressions select the opposite side where the feature supports signed thickness. In-place extents: Extrude {mode:distance|throughAll|toEntity|symmetric|twoSides, distance?, distanceTwo?, startOffset?, taper?, taperTwo?, target?, offset?, direction:positive|negative, isFullLength?}; Revolve {mode:angle|twoSideAngle|toEntity, angle?,angleTwo?,target?,symmetric?}; Hole {mode:distance|throughAll|toEntity,distance?,target?,reverse?,matchShape?}. Modes have strict field combinations and owner-scoped native targets. Revolve two-sided to-entity extent is not exposed because the current SDK definition lacks stable readback for that mode. In-place operation changes for ExtrudeFeature (newBody/join/cut) and SDK-declared RevolveFeature, SweepFeature, LoftFeature and ThickenFeature (newBody/join/cut/intersect). Mutually exclusive with name/entries/extent/nativeEdits. {expected:<current operation>,value:<target>,expectedResultBodyCount:integer>=1,participants?:[native body refs owned by selected component]}. newBody forbids participants; other operations require them. Non-Extrude changes require confirm:true. expected==value is a measured no-op. Requires history-end marker; identity/operation/body-count/health/pose and marker readback are reported. Confirmed type-specific in-place reference/property edits; mutually exclusive with name/entries/extent/operationChange. Extrude/Revolve: profile, axis/profile. Fillet/Chamfer: existing edgeSets by index, edges and supported variant parameters/options; fullRoundFaceSets replaces face sets only on an existing full-round fillet. Hole: simple/counterbore/countersink and documented associative position modes. Circular/rectangular/path pattern: entities, axes/directions, symmetry, distance mode and path controls. Mirror: entities/plane. Shell: faces/bodies, thickness, tangent-chain/type. Sweep: profile/path/guide/orientation/direction flip. Loft: same-count sections/rails, end conditions, closed/merge/alignment. Thicken: faces/symmetry/type/chain. All selection refs are resolved and owner-checked before mutation; unsafe feature-type conversion (including sweep solidBody conversion) and cardinality changes reject. Boolean; return the resolved plan without mutation (default false). Boolean true required for nativeEdits, hole type/position edits, and non-Extrude operationChange. Missing/false confirmation returns blocked without mutation. feature {"schemaVersion":1,"frame":"component","feature":{"token":"extrude-feature-token"},"entries":[{"role":"startOffset","expression":"2 mm"},{"role":"distance","expression":"10 mm"}]} Non-atomic; failures never delete or rebuild features. Cross-component/proxy references are refused. Marker restore replays downstream history and is not rollback. Only documented current-build native setters and directly owned ModelParameters are edited. Unsafe conversion, unsupported variants/properties and cardinality changes reject. Inspect lists supported properties, exact parameter rows, and unsupported fields. Failed setters can leave partial state; no automatic undo/replay. GM09 v1 feature edit: in-place native property edits, model parameter expressions and marker-restored extents; unsafe or unsupported properties fail explicitly. ExtrudeFeature operationChange is preserved. Legacy payloads without schemaVersion keep the legacy name/parameters contract.',
    example: {
      schemaVersion: 1,
      frame: "component",
      feature: { token: "extrude-feature-token" },
      entries: [
        { role: "startOffset", expression: "2 mm" },
        { role: "distance", expression: "10 mm" },
      ],
    },
  },
  {
    item: {
      id: "fpc.fold",
      kind: "operation",
      method: "fpc fold",
      summary:
        "Fold a declared flex chain (rigid lines plus bend arcs) into 3D; neutral-axis length through each bend is radius*angle and is preserved, never scaled.",
      implementation: "catalog-declared",
      service: "python:fpc.fold",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["chain"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The whole outline is never treated as flexible; only declared bend zones bend. FPC folding is a recipe; native ECAD/flex is a separate gate. No scaling is applied to any length.",
      ],
    },
    searchText:
      'fpc.fold fpc fold cad fpc fold Fold a declared flex chain (rigid lines plus bend arcs) into 3D; neutral-axis length through each bend is radius*angle and is preserved, never scaled. schemaVersion chain outline stackup rigidIslands stiffeners bendZones frame Required integer 1. Nonempty array of {type:line,length} and {type:bend,radius,angle,axis?} objects defining the flex chain. Optional flat polygon outline; arbitrary 2D outline folding is a documented gap. Optional {neutralLayerFraction} in [0,1], default 0.5. Optional array of rigid-island descriptors. Optional array of stiffener descriptors. Optional array of declared bend-zone descriptors. Optional frame label. chain {"schemaVersion":1,"chain":[{"type":"line","length":"10 mm"},{"type":"bend","radius":"2 mm","angle":"90 deg","axis":"y"},{"type":"line","length":"10 mm"}]} The whole outline is never treated as flexible; only declared bend zones bend. FPC folding is a recipe; native ECAD/flex is a separate gate. No scaling is applied to any length. Fold a declared flex chain (rigid lines plus bend arcs) into 3D; neutral-axis length through each bend is radius*angle and is preserved, never scaled.',
    example: {
      schemaVersion: 1,
      chain: [
        { type: "line", length: "10 mm" },
        { type: "bend", radius: "2 mm", angle: "90 deg", axis: "y" },
        { type: "line", length: "10 mm" },
      ],
    },
  },
  {
    item: {
      id: "fpc.flatten",
      kind: "operation",
      method: "fpc flatten",
      summary:
        "Flatten a declared flex chain to its flat equivalent; neutral-axis length is preserved and bend arcs are straightened without scaling.",
      implementation: "catalog-declared",
      service: "python:fpc.flatten",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["chain"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Flat length equals folded neutral-axis length; the FPC is not scaled. Only declared bend zones contribute arc length.",
      ],
    },
    searchText:
      'fpc.flatten fpc flatten cad fpc flatten Flatten a declared flex chain to its flat equivalent; neutral-axis length is preserved and bend arcs are straightened without scaling. schemaVersion chain outline stackup frame Required integer 1. Nonempty array of {type:line,length} and {type:bend,radius,angle,axis?} objects. Optional folded outline; full 2D outline flattening is a gap. Optional stackup descriptor. Optional frame label. chain {"schemaVersion":1,"chain":[{"type":"line","length":"10 mm"},{"type":"bend","radius":"2 mm","angle":"90 deg","axis":"y"}]} Flat length equals folded neutral-axis length; the FPC is not scaled. Only declared bend zones contribute arc length. Flatten a declared flex chain to its flat equivalent; neutral-axis length is preserved and bend arcs are straightened without scaling.',
    example: {
      schemaVersion: 1,
      chain: [
        { type: "line", length: "10 mm" },
        { type: "bend", radius: "2 mm", angle: "90 deg", axis: "y" },
      ],
    },
  },
  {
    item: {
      id: "pcb.mechanical-exchange",
      kind: "operation",
      method: "pcb mechanical-exchange",
      summary:
        "Neutral PCB exchange reporting the explicit datum offset between a STEP center and a lens/pad datum and the outline diff, without conflating them.",
      implementation: "catalog-declared",
      service: "python:pcb.mechanical-exchange",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["source", "target"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "A STEP bounding-box center is a source of position, not a lens/pad datum; the offset is explicit and must not be silently adopted. The exchange reports a diff, not an accepted vendor STEP.",
      ],
    },
    searchText:
      'pcb.mechanical-exchange pcb mechanical-exchange cad pcb mechanical-exchange Neutral PCB exchange reporting the explicit datum offset between a STEP center and a lens/pad datum and the outline diff, without conflating them. schemaVersion source target frame Required integer 1. PCB descriptor with datum {name,type,origin}; type is mechanical, step-center, lens or pad. PCB descriptor with datum {name,type,origin}. Optional frame label. source target {"schemaVersion":1,"source":{"datum":{"name":"step-center","type":"step-center","origin":["0 mm","0 mm","0 mm"]}},"target":{"datum":{"name":"lens-datum","type":"lens","origin":["2 mm","1 mm","0 mm"]}}} A STEP bounding-box center is a source of position, not a lens/pad datum; the offset is explicit and must not be silently adopted. The exchange reports a diff, not an accepted vendor STEP. Neutral PCB exchange reporting the explicit datum offset between a STEP center and a lens/pad datum and the outline diff, without conflating them.',
    example: {
      schemaVersion: 1,
      source: {
        datum: {
          name: "step-center",
          type: "step-center",
          origin: ["0 mm", "0 mm", "0 mm"],
        },
      },
      target: {
        datum: {
          name: "lens-datum",
          type: "lens",
          origin: ["2 mm", "1 mm", "0 mm"],
        },
      },
    },
  },
  {
    item: {
      id: "pcb.check",
      kind: "operation",
      method: "pcb check",
      summary:
        "Validate PCB thickness, holes/slots, both-side height zones, courtyards and copper keepouts against a declared board outline.",
      implementation: "catalog-declared",
      service: "python:pcb.check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["board"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Validates declared geometry, not native ECAD layer stackup. Height zones must be declared for both sides (top and bottom).",
      ],
    },
    searchText:
      'pcb.check pcb check cad pcb check Validate PCB thickness, holes/slots, both-side height zones, courtyards and copper keepouts against a declared board outline. schemaVersion board frame Required integer 1. Object with thickness (positive), outline (polygon), holes (round/slot), heightZones (top/bottom), courtyards, copperKeepouts. Optional frame label. board {"schemaVersion":1,"board":{"thickness":"1.6 mm","outline":[["0 mm","0 mm"],["20 mm","0 mm"],["20 mm","20 mm"],["0 mm","20 mm"]],"holes":[{"center":["5 mm","5 mm","0 mm"],"type":"round","diameter":"2 mm"}],"heightZones":[{"side":"top"},{"side":"bottom"}]}} Validates declared geometry, not native ECAD layer stackup. Height zones must be declared for both sides (top and bottom). Validate PCB thickness, holes/slots, both-side height zones, courtyards and copper keepouts against a declared board outline.',
    example: {
      schemaVersion: 1,
      board: {
        thickness: "1.6 mm",
        outline: [
          ["0 mm", "0 mm"],
          ["20 mm", "0 mm"],
          ["20 mm", "20 mm"],
          ["0 mm", "20 mm"],
        ],
        holes: [
          { center: ["5 mm", "5 mm", "0 mm"], type: "round", diameter: "2 mm" },
        ],
        heightZones: [{ side: "top" }, { side: "bottom" }],
      },
    },
  },
  {
    item: {
      id: "port.define",
      kind: "operation",
      method: "port define",
      summary:
        "Define a connector port frame with origin, normal, pin1 and optional key, mating stroke and support zones.",
      implementation: "catalog-declared",
      service: "python:port.define",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "frame"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Metadata/recipe port definition; not a native ECAD connector feature.",
      ],
    },
    searchText:
      'port.define port define cad port define Define a connector port frame with origin, normal, pin1 and optional key, mating stroke and support zones. schemaVersion name frame key matingStroke supportZones Required integer 1. Port name. Object with origin ([x,y,z]), normal (unit direction), and optional pin1 ([x,y,z]). Optional key descriptor. Optional nonnegative mating stroke length. Optional array of support-zone descriptors. name frame {"schemaVersion":1,"name":"PWR","frame":{"origin":["0 mm","0 mm","0 mm"],"normal":[0,0,1],"pin1":["1 mm","0 mm","0 mm"]},"matingStroke":"5 mm"} Metadata/recipe port definition; not a native ECAD connector feature. Define a connector port frame with origin, normal, pin1 and optional key, mating stroke and support zones.',
    example: {
      schemaVersion: 1,
      name: "PWR",
      frame: {
        origin: ["0 mm", "0 mm", "0 mm"],
        normal: [0, 0, 1],
        pin1: ["1 mm", "0 mm", "0 mm"],
      },
      matingStroke: "5 mm",
    },
  },
  {
    item: {
      id: "connector.mate-check",
      kind: "operation",
      method: "connector mate-check",
      summary:
        "Check intended and forbidden connector pairs including poka-yoke: a forbidden pair that can reach seating position (shared key/shroud signature and pin count) is reported.",
      implementation: "catalog-declared",
      service: "python:connector.mate-check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["connectors", "intendedPairs"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Similar 4-pin power/data/encoder connectors are unsafe unless their key/shroud signatures differ; a physically possible wrong connection is detected, not assumed safe because each intended pair mates.",
      ],
    },
    searchText:
      'connector.mate-check connector mate-check cad connector mate-check Check intended and forbidden connector pairs including poka-yoke: a forbidden pair that can reach seating position (shared key/shroud signature and pin count) is reported. schemaVersion connectors intendedPairs forbiddenPairs insertionOrientations checkScope frame Required integer 1. Array of {name,gender,pinCount,key?,shroud?} descriptors. Nonempty array of [maleName, femaleName] intended mates. Array of [aName, bName] pairs that must not mate. Optional object mapping pair keys to allowed insertion orientations. declared-pairs (default) or full. Optional frame label. connectors intendedPairs {"schemaVersion":1,"connectors":[{"name":"POWER_M","gender":"male","pinCount":4,"key":"4pin-k"},{"name":"POWER_F","gender":"female","pinCount":4,"key":"4pin-k"},{"name":"DATA_F","gender":"female","pinCount":4,"key":"4pin-k"}],"intendedPairs":[["POWER_M","POWER_F"]],"forbiddenPairs":[["POWER_M","DATA_F"]]} Similar 4-pin power/data/encoder connectors are unsafe unless their key/shroud signatures differ; a physically possible wrong connection is detected, not assumed safe because each intended pair mates. Check intended and forbidden connector pairs including poka-yoke: a forbidden pair that can reach seating position (shared key/shroud signature and pin count) is reported.',
    example: {
      schemaVersion: 1,
      connectors: [
        { name: "POWER_M", gender: "male", pinCount: 4, key: "4pin-k" },
        { name: "POWER_F", gender: "female", pinCount: 4, key: "4pin-k" },
        { name: "DATA_F", gender: "female", pinCount: 4, key: "4pin-k" },
      ],
      intendedPairs: [["POWER_M", "POWER_F"]],
      forbiddenPairs: [["POWER_M", "DATA_F"]],
    },
  },
  {
    item: {
      id: "pack.cross-section",
      kind: "operation",
      method: "pack cross-section",
      summary:
        "Compute occupied-union area, free area and reserve (denominator = cavity area) with real outline shape fit, not just equal areas.",
      implementation: "catalog-declared",
      service: "python:pack.cross-section",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["cavity", "items"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Free area alone does not prove routing; occupied-union area is a grid estimate. Shape fit requires every item to lie within the cavity; equal areas with mismatched shapes do not pass.",
      ],
    },
    searchText:
      'pack.cross-section pack cross-section cad pack cross-section Compute occupied-union area, free area and reserve (denominator = cavity area) with real outline shape fit, not just equal areas. schemaVersion cavity items reserve samplingBudget frame Required integer 1. Cavity outline polygon [x,y] points. Array of {center,radius} circles or {outline:polygon} polygons. Required free-area ratio in [0,1], default 0.3; denominator is cavity area. Positive integer for union-area estimation, default 200000. Optional frame label. cavity items {"schemaVersion":1,"cavity":[["0 mm","0 mm"],["10 mm","0 mm"],["10 mm","10 mm"],["0 mm","10 mm"]],"items":[{"center":["5 mm","5 mm","0 mm"],"radius":"2 mm"}],"reserve":0.3} Free area alone does not prove routing; occupied-union area is a grid estimate. Shape fit requires every item to lie within the cavity; equal areas with mismatched shapes do not pass. Compute occupied-union area, free area and reserve (denominator = cavity area) with real outline shape fit, not just equal areas.',
    example: {
      schemaVersion: 1,
      cavity: [
        ["0 mm", "0 mm"],
        ["10 mm", "0 mm"],
        ["10 mm", "10 mm"],
        ["0 mm", "10 mm"],
      ],
      items: [{ center: ["5 mm", "5 mm", "0 mm"], radius: "2 mm" }],
      reserve: 0.3,
    },
  },
  {
    item: {
      id: "keepout.check",
      kind: "operation",
      method: "keepout check",
      summary:
        "Check copper keepouts and courtyards against a board outline and report keepout violations.",
      implementation: "catalog-declared",
      service: "python:keepout.check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["board", "keepouts"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Declared-geometry check; native ECAD keepout layers are a separate gate.",
      ],
    },
    searchText:
      'keepout.check keepout check cad keepout check Check copper keepouts and courtyards against a board outline and report keepout violations. schemaVersion board keepouts courtyards frame Required integer 1. Object with outline polygon. Array of {name?,outline,side?} copper-keepout polygons. Optional array of courtyard descriptors. Optional frame label. board keepouts {"schemaVersion":1,"board":{"outline":[["0 mm","0 mm"],["20 mm","0 mm"],["20 mm","20 mm"],["0 mm","20 mm"]]},"keepouts":[{"name":"K1","outline":[["2 mm","2 mm"],["8 mm","2 mm"],["8 mm","8 mm"],["2 mm","8 mm"]]}]} Declared-geometry check; native ECAD keepout layers are a separate gate. Check copper keepouts and courtyards against a board outline and report keepout violations.',
    example: {
      schemaVersion: 1,
      board: {
        outline: [
          ["0 mm", "0 mm"],
          ["20 mm", "0 mm"],
          ["20 mm", "20 mm"],
          ["0 mm", "20 mm"],
        ],
      },
      keepouts: [
        {
          name: "K1",
          outline: [
            ["2 mm", "2 mm"],
            ["8 mm", "2 mm"],
            ["8 mm", "8 mm"],
            ["2 mm", "8 mm"],
          ],
        },
      ],
    },
  },
  {
    item: {
      id: "shape.gear",
      kind: "operation",
      method: "shape gear",
      summary:
        "Generate a spur gear with locally computed involute flanks: a root disc, a sampled-involute tooth extruded and circular-patterned, plus optional bore/hub/key. Returns feature, bodies, healthState, message, diameters, toothCount, undercut and regeneration evidence.",
      implementation: "catalog-declared",
      service: "python:shape.gear",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "module", "teeth", "faceWidth"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The involute flank is a sampled chordal polyline (line segments whose sagitta stays below flankTolerance); tip and root radii are driving expressions but the flank is a recipeRegeneration snapshot. d=mz, db=d*cos(alpha), da=m(z+2ha+2x), df=m(z-2hf+2x) for the standard system.",
        "Undercut is detected when teeth fall below 2*(ha-x)/sin^2(alpha). The below-base-circle transition is a radial line (straight) or a reported root fillet (trochoidal), not a native trochoidal generator. Recipe is not atomic and requires component scope.",
      ],
    },
    searchText:
      'shape.gear shape gear cad shape gear Generate a spur gear with locally computed involute flanks: a root disc, a sampled-involute tooth extruded and circular-patterned, plus optional bore/hub/key. Returns feature, bodies, healthState, message, diameters, toothCount, undercut and regeneration evidence. name module teeth pressureAngle faceWidth system addendumCoefficient dedendumCoefficient profileShift rootTreatment toothThicknessReduction backlashAllocation bore hub key plane frame axis flankTolerance Required feature name; reserves root/tooth/bore/hub/key helper names. Positive module length expression; pitch d = module*teeth. Positive integer tooth count; the circular pattern quantity. Angular expression, default 20 deg; base diameter db = d*cos(pressureAngle). Positive extrusion length expression. metric (default, ha=1.0 hf=1.25) or short (ha=0.8 hf=1.0); explicit addendumCoefficient/dedendumCoefficient override. Positive numeric addendum coefficient (da = m*(z+2*ha+2x)). Positive numeric dedendum coefficient (df = m*(z-2*hf+2x)). Finite numeric profile shift coefficient x. straight or trochoidal (default); trochoidal reports a root fillet radius of 0.38*module. Nonnegative length subtracted from the pitch tooth thickness. Nonnegative circular backlash length attributed to this gear. Positive bore diameter; a native hole through the blank. Descriptor {diameter,height}; a boss extruded onto the gear. Descriptor {width,depth}; a rectangular keyway cut through the face width. Native construction plane, default XY; mutually exclusive with frame. Named datum.frame or frame descriptor orienting the gear plane. Pattern axis, default Z. Positive length controlling involute sampling density, default 0.001 mm. name module teeth faceWidth {"name":"Gear","module":"2 mm","teeth":20,"pressureAngle":"20 deg","faceWidth":"10 mm"} The involute flank is a sampled chordal polyline (line segments whose sagitta stays below flankTolerance); tip and root radii are driving expressions but the flank is a recipeRegeneration snapshot. d=mz, db=d*cos(alpha), da=m(z+2ha+2x), df=m(z-2hf+2x) for the standard system. Undercut is detected when teeth fall below 2*(ha-x)/sin^2(alpha). The below-base-circle transition is a radial line (straight) or a reported root fillet (trochoidal), not a native trochoidal generator. Recipe is not atomic and requires component scope. Generate a spur gear with locally computed involute flanks: a root disc, a sampled-involute tooth extruded and circular-patterned, plus optional bore/hub/key. Returns feature, bodies, healthState, message, diameters, toothCount, undercut and regeneration evidence.',
    example: {
      name: "Gear",
      module: "2 mm",
      teeth: 20,
      pressureAngle: "20 deg",
      faceWidth: "10 mm",
    },
  },
  {
    item: {
      id: "gear.pair-check",
      kind: "operation",
      method: "gear pair-check",
      summary:
        "Check a gear pair: signed ratio, center distance, phase, working pressure angle and total backlash over the tooth cycle. Read-only local involute model; no geometry mutation.",
      implementation: "catalog-declared",
      service: "python:gear.pair-check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["gear1", "gear2"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Ratio sign flips for internal gearing. Backlash is the sum of the two declared per-gear allocations and thickness reductions, not an unconditional split of one value. Working angle assumes involute contact at the declared center distance. Read-only; no document mutation and no native feature is created.",
      ],
    },
    searchText:
      'gear.pair-check gear pair-check cad gear pair-check Check a gear pair: signed ratio, center distance, phase, working pressure angle and total backlash over the tooth cycle. Read-only local involute model; no geometry mutation. gear1 gear2 external centerDistance phase schemaVersion Gear descriptor {module,teeth,pressureAngle?,system?,profileShift?,backlashAllocation?,toothThicknessReduction?}. Second gear descriptor sharing the same module. Boolean, default true; false models internal gearing with a signed ratio. Optional operating center distance; computes the working pressure angle from the base diameters. Finite numeric phase (radians), default 0. Required integer 1. gear1 gear2 {"gear1":{"module":"2 mm","teeth":20,"pressureAngle":"20 deg"},"gear2":{"module":"2 mm","teeth":40,"pressureAngle":"20 deg"},"external":true,"phase":0} Ratio sign flips for internal gearing. Backlash is the sum of the two declared per-gear allocations and thickness reductions, not an unconditional split of one value. Working angle assumes involute contact at the declared center distance. Read-only; no document mutation and no native feature is created. Check a gear pair: signed ratio, center distance, phase, working pressure angle and total backlash over the tooth cycle. Read-only local involute model; no geometry mutation.',
    example: {
      gear1: { module: "2 mm", teeth: 20, pressureAngle: "20 deg" },
      gear2: { module: "2 mm", teeth: 40, pressureAngle: "20 deg" },
      external: true,
      phase: 0,
    },
  },
  {
    item: {
      id: "inspect.pack",
      kind: "operation",
      method: "inspect pack",
      summary:
        "Compose bounded inspection-safe readonly services in one pinned CAD invocation, reporting partial and unsupported reads explicitly.",
      implementation: "catalog-declared",
      service: "python:inspect.pack",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["reads"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Implementation checkpoint: the current shared strict checker rejects the actual full generated runtime, even with verified SDK definitions. A positive pack admission is not yet delivered; fake composition tests do not establish a working checked execution path.",
        "Shares the canonical catalog inventory, handler registry, CadContext and prepared-artifact bundler; never runs Node coordinators, recursive packs or mutations.",
        "Bounds output, not the work of existing native inspection services. A projection is not a geometry pass. Missing fields, truncation, unsupported services and individual errors remain explicit; later reads continue.",
        "One SDK turn through the existing broker, with unchanged identity, source hashes and checker admission. No live Fusion qualification or performance guarantee.",
      ],
    },
    searchText:
      'inspect.pack inspect pack cad inspect pack Compose bounded inspection-safe readonly services in one pinned CAD invocation, reporting partial and unsupported reads explicitly. reads maxItems maxDepth maxStringBytes maxBytes 1..100 distinct {id,operation,data,fields?}. fields selects 1..32 top-level result keys. Only catalog inspectionSafe readonly Python services execute; other operations return unsupported. Maximum entries per array/object, integer 1..1000, default 100. Maximum result depth, integer 1..16, default 8. Maximum UTF-8 bytes per string, integer 16..8192, default 2048. Maximum serialized result bytes, integer 1024..1048576, default 65536. Status rows may be omitted with omittedReads under tiny budgets. reads {"reads":[{"id":"bodies","operation":"entity.list","data":{"kind":"body"},"fields":["entities"]}],"maxItems":20,"maxBytes":65536} Implementation checkpoint: the current shared strict checker rejects the actual full generated runtime, even with verified SDK definitions. A positive pack admission is not yet delivered; fake composition tests do not establish a working checked execution path. Shares the canonical catalog inventory, handler registry, CadContext and prepared-artifact bundler; never runs Node coordinators, recursive packs or mutations. Bounds output, not the work of existing native inspection services. A projection is not a geometry pass. Missing fields, truncation, unsupported services and individual errors remain explicit; later reads continue. One SDK turn through the existing broker, with unchanged identity, source hashes and checker admission. No live Fusion qualification or performance guarantee. Compose bounded inspection-safe readonly services in one pinned CAD invocation, reporting partial and unsupported reads explicitly.',
    example: {
      reads: [
        {
          id: "bodies",
          operation: "entity.list",
          data: { kind: "body" },
          fields: ["entities"],
        },
      ],
      maxItems: 20,
      maxBytes: 65536,
    },
  },
  {
    item: {
      id: "clearance.grid",
      kind: "operation",
      method: "clearance grid",
      summary:
        "Clearance/interference audit over instance or pair sets with include/exclude, expected contacts carrying a cause and allowed range, optional broad-phase pruning, optional Cartesian joint ranges and an explicit sample x pair budget. Joint sampling moves live joint positions and restores/readbacks them.",
      implementation: "catalog-declared",
      service: "python:clearance.grid",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Unsigned distance is not penetration depth; a failed Boolean is not an empty intersection.",
        "Coverage is sampled; dense grids do not prove continuous no-collision.",
        "Joint sampling moves live joint positions and restores/readbacks each original value; restore failure is reported, not silently accepted.",
        "broadPhase is rejected before measurements when joints are sampled or evaluated minimum is positive; the current AABB prune is not proven safe for those cases.",
      ],
    },
    searchText:
      'clearance.grid clearance grid cad clearance grid Clearance/interference audit over instance or pair sets with include/exclude, expected contacts carrying a cause and allowed range, optional broad-phase pruning, optional Cartesian joint ranges and an explicit sample x pair budget. Joint sampling moves live joint positions and restores/readbacks them. schemaVersion frame pairs instances include exclude expectedContacts joints samples minimum volumeTolerance budget broadPhase tolerance Required integer 1. Required component. Either an array of {a,b} solid-body refs, or instances (below). Either an array of at least two occurrence/body refs; all unordered pairs are generated. Optional array of pair ids to keep. Optional array of pair ids to drop. Optional array of {a,b,cause,clearance:{min,max}}; these carry a reason and allowed range and are never deleted wholesale. Optional array of {joint, rotation?|slide?:{from,to}} Cartesian ranges; sampled as a product, not a synchronous diagonal. Optional integer 2..10000 per joint, default 5. Optional clearance expression, default 0 mm. Optional overlap expression, default 0 mm^3. Optional {maxChecks}; the sample x pair product above the budget is reported without testing. Optional boolean; prune non-overlapping instance AABBs via measure.bounds. Rejected before any pair measurement when joints are sampled or evaluated minimum is positive. Optional tolerance for expected-contact range comparison. schemaVersion frame {"schemaVersion":1,"frame":"component","pairs":[{"a":{"token":"body-a"},"b":{"token":"body-b"}}],"minimum":"0.2 mm","expectedContacts":[{"a":{"token":"body-a"},"b":{"token":"body-b"},"cause":"seal face","clearance":{"min":"0 mm","max":"0.05 mm"}}]} Unsigned distance is not penetration depth; a failed Boolean is not an empty intersection. Coverage is sampled; dense grids do not prove continuous no-collision. Joint sampling moves live joint positions and restores/readbacks each original value; restore failure is reported, not silently accepted. broadPhase is rejected before measurements when joints are sampled or evaluated minimum is positive; the current AABB prune is not proven safe for those cases. Clearance/interference audit over instance or pair sets with include/exclude, expected contacts carrying a cause and allowed range, optional broad-phase pruning, optional Cartesian joint ranges and an explicit sample x pair budget. Joint sampling moves live joint positions and restores/readbacks them.',
    example: {
      schemaVersion: 1,
      frame: "component",
      pairs: [{ a: { token: "body-a" }, b: { token: "body-b" } }],
      minimum: "0.2 mm",
      expectedContacts: [
        {
          a: { token: "body-a" },
          b: { token: "body-b" },
          cause: "seal face",
          clearance: { min: "0 mm", max: "0.05 mm" },
        },
      ],
    },
  },
  {
    item: {
      id: "motion.envelope",
      kind: "operation",
      method: "motion envelope",
      summary:
        "Compute a motion envelope for a moving body over a translation or rotation range: sampled envelope, conservative bounded envelope, and (only with an explicit certifiedPath coverage proof) a certified path.",
      implementation: "catalog-declared",
      service: "python:motion.envelope",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "motion"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Sampled and conservative envelopes bound the swept AABB, not a collision certificate.",
        "Continuous no-collision requires the certified path coverage proof; a dense grid or sum of sampled bodies does not suffice.",
      ],
    },
    searchText:
      'motion.envelope motion envelope cad motion envelope Compute a motion envelope for a moving body over a translation or rotation range: sampled envelope, conservative bounded envelope, and (only with an explicit certifiedPath coverage proof) a certified path. schemaVersion frame motion moving bounds samples representation certifiedPath Required integer 1. Required component. Required {type:translation|rotation, axis?, from, to}. translation uses length expressions along the axis; rotation uses angle expressions about the axis. Optional body/occurrence ref; mutually exclusive with explicit bounds. Optional explicit {min:[x,y,z], max:[x,y,z]} length expressions. Optional integer 2..100000, default 16. sampled (default), conservative or certified. Optional coverage proof for certified representation; without it continuousVerified stays false. schemaVersion frame motion {"schemaVersion":1,"frame":"component","motion":{"type":"translation","axis":[1,0,0],"from":"0 mm","to":"20 mm"},"bounds":{"min":[0,0,0],"max":[10,10,10]},"representation":"conservative"} Sampled and conservative envelopes bound the swept AABB, not a collision certificate. Continuous no-collision requires the certified path coverage proof; a dense grid or sum of sampled bodies does not suffice. Compute a motion envelope for a moving body over a translation or rotation range: sampled envelope, conservative bounded envelope, and (only with an explicit certifiedPath coverage proof) a certified path.',
    example: {
      schemaVersion: 1,
      frame: "component",
      motion: {
        type: "translation",
        axis: [1, 0, 0],
        from: "0 mm",
        to: "20 mm",
      },
      bounds: { min: [0, 0, 0], max: [10, 10, 10] },
      representation: "conservative",
    },
  },
  {
    item: {
      id: "visibility.show",
      kind: "operation",
      method: "visibility show",
      summary:
        "Turn on explicitly selected entity light bulbs and return restore state.",
      implementation: "catalog-declared",
      service: "python:visibility.show",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["refs"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Hidden ancestor occurrences or browser folders can still prevent effective visibility.",
      ],
    },
    searchText:
      'visibility.show visibility show cad visibility show Turn on explicitly selected entity light bulbs and return restore state. refs Nonempty array of resolvable entities with isLightBulbOn. refs {"refs":["Housing"]} Hidden ancestor occurrences or browser folders can still prevent effective visibility. Turn on explicitly selected entity light bulbs and return restore state.',
    example: { refs: ["Housing"] },
  },
  {
    item: {
      id: "visibility.hide",
      kind: "operation",
      method: "visibility hide",
      summary: "Hide explicitly selected entities and return restore state.",
      implementation: "catalog-declared",
      service: "python:visibility.hide",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["refs"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: ["Changes only specified light bulbs."],
    },
    searchText:
      'visibility.hide visibility hide cad visibility hide Hide explicitly selected entities and return restore state. refs Nonempty array of resolvable entities with isLightBulbOn. refs {"refs":["Housing"]} Changes only specified light bulbs. Hide explicitly selected entities and return restore state.',
    example: { refs: ["Housing"] },
  },
  {
    item: {
      id: "visibility.restore",
      kind: "operation",
      method: "visibility restore",
      summary:
        "Restore the explicit light-bulb state returned by a visibility operation.",
      implementation: "catalog-declared",
      service: "python:visibility.restore",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["state"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Requires the same document identity and resolvable entities; no ancestor changes.",
      ],
    },
    searchText:
      'visibility.restore visibility restore cad visibility restore Restore the explicit light-bulb state returned by a visibility operation. state Pass restoreState from an earlier visibility operation unchanged. state {"state":{"document":{"creationId":"document-id","name":"Assembly","dataFileId":null},"items":[{"ref":"Housing","isLightBulbOn":true}]}} Requires the same document identity and resolvable entities; no ancestor changes. Restore the explicit light-bulb state returned by a visibility operation.',
    example: {
      state: {
        document: {
          creationId: "document-id",
          name: "Assembly",
          dataFileId: null,
        },
        items: [{ ref: "Housing", isLightBulbOn: true }],
      },
    },
  },
  {
    item: {
      id: "visibility.isolate",
      kind: "operation",
      method: "visibility isolate",
      summary:
        "Show selected refs and hide the remainder of an explicit visibility scope.",
      implementation: "catalog-declared",
      service: "python:visibility.isolate",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["refs", "scope"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Use sibling bodies or sibling occurrences. Does not infer hierarchy or turn on ancestor/folder visibility.",
      ],
    },
    searchText:
      'visibility.isolate visibility isolate cad visibility isolate Show selected refs and hide the remainder of an explicit visibility scope. refs scope Nonempty selected refs; each must belong to scope. Nonempty list of all refs whose light bulbs may be changed. refs scope {"refs":["Housing"],"scope":["Housing","Lid"]} Use sibling bodies or sibling occurrences. Does not infer hierarchy or turn on ancestor/folder visibility. Show selected refs and hide the remainder of an explicit visibility scope.',
    example: { refs: ["Housing"], scope: ["Housing", "Lid"] },
  },
  {
    item: {
      id: "camera.save",
      kind: "operation",
      method: "camera save",
      summary:
        "Return a serializable camera snapshot without changing the viewport or saving the document.",
      implementation: "catalog-declared",
      service: "python:camera.save",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Scoped document must already be active. Orthographic snapshots contain extents [widthCm, heightCm] from Camera.getExtents(); perspective snapshots contain perspectiveAngle in radians, not extents. No named-view persistence.",
      ],
    },
    searchText:
      "camera.save camera save cad camera save Return a serializable camera snapshot without changing the viewport or saving the document. {} Scoped document must already be active. Orthographic snapshots contain extents [widthCm, heightCm] from Camera.getExtents(); perspective snapshots contain perspectiveAngle in radians, not extents. No named-view persistence. Return a serializable camera snapshot without changing the viewport or saving the document.",
    example: {},
  },
  {
    item: {
      id: "camera.restore",
      kind: "operation",
      method: "camera restore",
      summary:
        "Apply a previously returned camera snapshot and return the replaced state.",
      implementation: "catalog-declared",
      service: "python:camera.restore",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["state"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Requires same document identity and active viewport. Projection and perspectiveAngle changes are committed before rereading and applying explicit pose and orthographic extents; settled projection/FOV values are not reassigned. A failed apply attempts rollback. Fusion may adapt orthographic width/height to viewport aspect ratio; pixel-identical framing is not guaranteed.",
      ],
    },
    searchText:
      'camera.restore camera restore cad camera restore Apply a previously returned camera snapshot and return the replaced state. state Pass state from camera.save or restoreState from a camera operation unchanged. state {"state":{"document":{"creationId":"document-id","name":"Assembly","dataFileId":null},"eye":[10,10,10],"target":[0,0,0],"up":[0,0,1],"cameraType":"OrthographicCameraType","units":"cm","extents":[20,15]}} Requires same document identity and active viewport. Projection and perspectiveAngle changes are committed before rereading and applying explicit pose and orthographic extents; settled projection/FOV values are not reassigned. A failed apply attempts rollback. Fusion may adapt orthographic width/height to viewport aspect ratio; pixel-identical framing is not guaranteed. Apply a previously returned camera snapshot and return the replaced state.',
    example: {
      state: {
        document: {
          creationId: "document-id",
          name: "Assembly",
          dataFileId: null,
        },
        eye: [10, 10, 10],
        target: [0, 0, 0],
        up: [0, 0, 1],
        cameraType: "OrthographicCameraType",
        units: "cm",
        extents: [20, 15],
      },
    },
  },
  {
    item: {
      id: "camera.set",
      kind: "operation",
      method: "camera set",
      summary:
        "Set standard orientation or explicit camera geometry, projection, and framing.",
      implementation: "catalog-declared",
      service: "python:camera.set",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Requires the scoped document to already be active. Returns restoreState. Switching to orthographic requires explicit extents; switching to perspective requires perspectiveAngle.",
      ],
    },
    searchText:
      'camera.set camera set cad camera set Set standard orientation or explicit camera geometry, projection, and framing. orientation eye target up projection extents perspectiveAngle fit front/back/top/bottom/left/right/iso-top-left/iso-top-right/iso-bottom-left/iso-bottom-right; exclusive with eye/up, combinable with target/extents/fit. Three world-space length expressions. Three world-space length expressions; when combined with orientation, fixes the look-at point while the named orientation fixes the direction. Three finite unitless direction components. orthographic or perspective. Two positive length expressions for orthographic width and height, not angles or the retired viewExtents sphere radius. Native Camera.perspectiveAngle expression, converted to radians without horizontal/vertical FOV conversion; installed API documentation does not specify its axis. Boolean; fit the model when applying the camera. At least one camera setting is required. {"orientation":"iso-top-right","fit":true} Requires the scoped document to already be active. Returns restoreState. Switching to orthographic requires explicit extents; switching to perspective requires perspectiveAngle. Set standard orientation or explicit camera geometry, projection, and framing.',
    example: { orientation: "iso-top-right", fit: true },
  },
  {
    item: {
      id: "shot.pack",
      kind: "operation",
      method: "shot pack",
      summary:
        "Render requested image files with per-shot camera, visibility, section and active-component presentation state, attempting full original-state restoration even if a shot fails.",
      implementation: "catalog-declared",
      service: "python:shot.pack",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["shots"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Paths are on the machine running Fusion, not the CLI machine; integrator handles mapping. Parent directories must exist. Files written before a later failure remain. Viewport aspect changes can affect framing. Restoration failure reports separate primaryError and cleanupErrors and preserves the primary exception as its cause; cameraRestored is returned only on success. Per-shot presentation (visibility/sections/activeComponent) is restored with the camera; restoration touches only the listed entities and their occurrence parents.",
      ],
    },
    searchText:
      'shot.pack shot pack cad shot pack Render requested image files with per-shot camera, visibility, section and active-component presentation state, attempting full original-state restoration even if a shot fails. shots overwrite confirm Nonempty array of {path, camera?, visibility?, sections?, activeComponent?, width?, height?}. camera uses nonempty camera.set inputs and is validated when its shot runs, not during path preflight. visibility is a nonempty array of {ref, isLightBulbOn:boolean}; sections is a nonempty array of {name, isLightBulbOn:boolean}; activeComponent is a component/occurrence ref to activate for the shot. Omitted camera keeps preceding view. width/height integers 0..16384, default 0 uses viewport dimension. Distinct PNG/JPEG/BMP/TIFF paths required. Boolean, default false. Existing files require true AND confirm true. Boolean, default false. Explicit permission to overwrite existing output files. shots {"shots":[{"path":"C:/cad-output/front.png","camera":{"orientation":"front","fit":true},"width":1600,"height":1200}]} Paths are on the machine running Fusion, not the CLI machine; integrator handles mapping. Parent directories must exist. Files written before a later failure remain. Viewport aspect changes can affect framing. Restoration failure reports separate primaryError and cleanupErrors and preserves the primary exception as its cause; cameraRestored is returned only on success. Per-shot presentation (visibility/sections/activeComponent) is restored with the camera; restoration touches only the listed entities and their occurrence parents. Render requested image files with per-shot camera, visibility, section and active-component presentation state, attempting full original-state restoration even if a shot fails.',
    example: {
      shots: [
        {
          path: "C:/cad-output/front.png",
          camera: { orientation: "front", fit: true },
          width: 1600,
          height: 1200,
        },
      ],
    },
  },
  {
    item: {
      id: "view.compare",
      kind: "operation",
      method: "view compare",
      summary:
        "Return an ordered left/right pair of existing image-file metadata rows for visual review only.",
      implementation: "catalog-declared",
      service: "python:view.compare",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["left", "right"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Fusion-machine paths. No overlay compositing, alignment, metric verification, or geometry equivalence claims; compose overlays externally.",
      ],
    },
    searchText:
      'view.compare view compare cad view compare Return an ordered left/right pair of existing image-file metadata rows for visual review only. left right mode Absolute path to first existing image. Absolute path to second existing image. pair only; overlay returns an actionable unsupported-mode error. left right {"left":"C:/cad-output/before.png","right":"C:/cad-output/after.png","mode":"pair"} Fusion-machine paths. No overlay compositing, alignment, metric verification, or geometry equivalence claims; compose overlays externally. Return an ordered left/right pair of existing image-file metadata rows for visual review only.',
    example: {
      left: "C:/cad-output/before.png",
      right: "C:/cad-output/after.png",
      mode: "pair",
    },
  },
  {
    item: {
      id: "section.view",
      kind: "operation",
      method: "section view",
      summary:
        "Create/show/hide a real section analysis, or explicitly create a non-clipping helper plane.",
      implementation: "catalog-declared",
      service: "python:section.view",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["mode", "name"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Real creation requires installed SectionAnalyses.createInput/add support; otherwise create via UI then show. Helper mode is not a section cut. Does not turn on the shared Analyses folder or silently replace existing sections.",
      ],
    },
    searchText:
      'section.view section view cad section view Create/show/hide a real section analysis, or explicitly create a non-clipping helper plane. mode name plane offset visible create, show, hide, or helper. helper delegates to datum.plane with no clipping. New unique name or exact existing section name. Planar face or construction plane ref, required for create/helper. Signed length expression, default 0 mm for create; required for helper. Boolean initial light bulb, default true; create mode only. mode name {"mode":"create","name":"Inspection section","plane":"XZ","offset":"5 mm"} Real creation requires installed SectionAnalyses.createInput/add support; otherwise create via UI then show. Helper mode is not a section cut. Does not turn on the shared Analyses folder or silently replace existing sections. Create/show/hide a real section analysis, or explicitly create a non-clipping helper plane.',
    example: {
      mode: "create",
      name: "Inspection section",
      plane: "XZ",
      offset: "5 mm",
    },
  },
  {
    item: {
      id: "reference.image",
      kind: "operation",
      method: "reference image",
      summary:
        "Calibrate and place an existing canvas using a known segment in current canvas-plane coordinates.",
      implementation: "catalog-declared",
      service: "python:reference.image",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["mode", "ref"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Insertion is not exposed by the documented API used here: Insert > Canvas in Fusion first, then pass its token. Segment points are caller-measured current plane coordinates, NOT image pixels. Uniform scaling and rotation only, not distortion correction or independent metrology. Returns previousTransform but no automatic rollback.",
        "GM05 inspect returns actual Canvas transform; source-aware calibration retains provenance and warns for non-confirmed sources. See docs/GM05.md.",
      ],
    },
    searchText:
      'reference.image reference image cad reference image Calibrate and place an existing canvas using a known segment in current canvas-plane coordinates. mode ref segment length anchor angle source calibrate (legacy plane-coordinate contract) or inspect (only mode/ref). Existing Canvas token reference; select the inserted canvas and reuse selection.inspect result.selections[i].entity. Core name search/entity.list do not enumerate canvases. Two points each containing two length expressions in the current canvas-plane coordinates. Positive known real length of that segment. Desired first endpoint as two canvas-plane length expressions. Desired segment direction in its plane, default 0 deg. Optional calibrate provenance {path,sha256,status,uncertainty,derivedFrom?}; records caller evidence, not pixel-to-canvas verification. mode ref {"mode":"calibrate","ref":{"token":"canvas-token"},"segment":[["0 mm","0 mm"],["25 mm","0 mm"]],"length":"100 mm","anchor":["10 mm","20 mm"],"angle":"90 deg"} Insertion is not exposed by the documented API used here: Insert > Canvas in Fusion first, then pass its token. Segment points are caller-measured current plane coordinates, NOT image pixels. Uniform scaling and rotation only, not distortion correction or independent metrology. Returns previousTransform but no automatic rollback. GM05 inspect returns actual Canvas transform; source-aware calibration retains provenance and warns for non-confirmed sources. See docs/GM05.md. Calibrate and place an existing canvas using a known segment in current canvas-plane coordinates.',
    example: {
      mode: "calibrate",
      ref: { token: "canvas-token" },
      segment: [
        ["0 mm", "0 mm"],
        ["25 mm", "0 mm"],
      ],
      length: "100 mm",
      anchor: ["10 mm", "20 mm"],
      angle: "90 deg",
    },
  },
  {
    item: {
      id: "appearance.list",
      kind: "operation",
      method: "appearance list",
      summary:
        "List visual appearances in the scoped design or an explicitly loaded library.",
      implementation: "catalog-declared",
      service: "python:appearance.list",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Lists installed/loaded libraries only; never downloads material libraries. Not a physical-material list.",
      ],
    },
    searchText:
      "appearance.list appearance list cad appearance list List visual appearances in the scoped design or an explicitly loaded library. library search Optional exact loaded library ID; omit for scoped design appearances. Response also lists library IDs. Optional case-insensitive name substring; IDs are returned unchanged. Discover loaded libraries with an unfiltered list first. {} Lists installed/loaded libraries only; never downloads material libraries. Not a physical-material list. List visual appearances in the scoped design or an explicitly loaded library.",
    example: {},
  },
  {
    item: {
      id: "appearance.assign",
      kind: "operation",
      method: "appearance assign",
      summary:
        "Assign visual overrides to native bodies/faces, occurrence instances, or an explicit component body cascade.",
      implementation: "catalog-declared",
      service: "python:appearance.assign",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["refs", "id"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Component selections expand to current direct BRepBodies, not a Component.appearance property; includeChildren opts into descendant definitions. Shared definitions affect every occurrence, but existing face/occurrence overrides remain unless selected. Native occurrence selections set per-instance overrides. Proxies are rejected; explicitly resolve the native definition or native occurrence. No physical material or coating changes. All refs and library ID/name collisions are checked before writes; collisions require explicit local selection, never assumed equivalence. Runtime failures may leave earlier assignments or a copied style; no rollback. Returns actual before/after getters, mapping, count, affectedDefinitions and requested versus actual copied ID.",
      ],
    },
    searchText:
      'appearance.assign appearance assign cad appearance assign Assign visual overrides to native bodies/faces, occurrence instances, or an explicit component body cascade. refs id library includeChildren Nonempty native Component, BRepBody, BRepFace or Occurrence refs; use token/kind/component/path disambiguation from entity discovery. Exact appearance ID from appearance.list; preserved verbatim, not a display name. Loaded library ID containing appearance; omit for design-local appearance. Copies only if neither its ID nor name collides locally; subsequent calls select the returned local ID without library. Boolean, false by default. Supplying it even as false requires at least one Component selection. True also expands descendant component definitions, deduplicating shared bodies. Does not target occurrence overrides. refs id {"refs":["Housing"],"id":"appearance-id"} Component selections expand to current direct BRepBodies, not a Component.appearance property; includeChildren opts into descendant definitions. Shared definitions affect every occurrence, but existing face/occurrence overrides remain unless selected. Native occurrence selections set per-instance overrides. Proxies are rejected; explicitly resolve the native definition or native occurrence. No physical material or coating changes. All refs and library ID/name collisions are checked before writes; collisions require explicit local selection, never assumed equivalence. Runtime failures may leave earlier assignments or a copied style; no rollback. Returns actual before/after getters, mapping, count, affectedDefinitions and requested versus actual copied ID. Assign visual overrides to native bodies/faces, occurrence instances, or an explicit component body cascade.',
    example: { refs: ["Housing"], id: "appearance-id" },
  },
  {
    item: {
      id: "appearance.inspect",
      kind: "operation",
      method: "appearance inspect",
      summary:
        "Read actual appearance IDs, API source and override status with definition/instance context.",
      implementation: "catalog-declared",
      service: "python:appearance.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["refs"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Read-only; proxies may be inspected. Components expand to direct bodies, optionally descendant definitions. Body/face appearance is the API current appearance; occurrence appearance is only its override and null means contents, not one uniform effective appearance. BodyAppearanceSource (1) means a body override on a body but inheritance on a face; FaceAppearanceSource (3) means a face override. Generic OverrideAppearanceSource (4) also means an override. Material (0) and occurrence (2) sources on body/face are inherited. appearanceOverrideScope distinguishes native definition, instance, and proxy reads of native-definition overrides; generic proxy overrides have unspecified context, not an inferred instance assignment. Unknown source and override status are null rather than inferred. Related face and occurrence overrides are reported with identical before/after states; not a rendered-color guarantee.",
      ],
    },
    searchText:
      'appearance.inspect appearance inspect cad appearance inspect Read actual appearance IDs, API source and override status with definition/instance context. refs includeChildren Nonempty Component, BRepBody, BRepFace or Occurrence refs. Boolean, default false; component body cascade only. Supplying it even as false requires at least one Component selection. refs {"refs":[{"kind":"body","token":"body-token"}]} Read-only; proxies may be inspected. Components expand to direct bodies, optionally descendant definitions. Body/face appearance is the API current appearance; occurrence appearance is only its override and null means contents, not one uniform effective appearance. BodyAppearanceSource (1) means a body override on a body but inheritance on a face; FaceAppearanceSource (3) means a face override. Generic OverrideAppearanceSource (4) also means an override. Material (0) and occurrence (2) sources on body/face are inherited. appearanceOverrideScope distinguishes native definition, instance, and proxy reads of native-definition overrides; generic proxy overrides have unspecified context, not an inferred instance assignment. Unknown source and override status are null rather than inferred. Related face and occurrence overrides are reported with identical before/after states; not a rendered-color guarantee. Read actual appearance IDs, API source and override status with definition/instance context.',
    example: { refs: [{ kind: "body", token: "body-token" }] },
  },
  {
    item: {
      id: "appearance.clear",
      kind: "operation",
      method: "appearance clear",
      summary:
        "Remove selected visual overrides with appearance=None without changing physical material.",
      implementation: "catalog-declared",
      service: "python:appearance.clear",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["refs"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Native body/face/occurrence only, or component expansion to direct native bodies. Proxies rejected. Clearing a body does not clear its faces or occurrence overrides; select those explicitly. Component changes affect shared definitions. API getters can return inherited appearance after clearing, not null. Prevalidated but not atomic: actual before/after state is returned, with no rollback promise. Physical material remains unchanged.",
      ],
    },
    searchText:
      'appearance.clear appearance clear cad appearance clear Remove selected visual overrides with appearance=None without changing physical material. refs includeChildren Nonempty native Component, BRepBody, BRepFace or Occurrence refs whose overrides may be removed. Boolean, default false; component selections additionally expand descendants when true. Supplying it even as false requires at least one Component selection. refs {"refs":[{"kind":"face","token":"face-token"}]} Native body/face/occurrence only, or component expansion to direct native bodies. Proxies rejected. Clearing a body does not clear its faces or occurrence overrides; select those explicitly. Component changes affect shared definitions. API getters can return inherited appearance after clearing, not null. Prevalidated but not atomic: actual before/after state is returned, with no rollback promise. Physical material remains unchanged. Remove selected visual overrides with appearance=None without changing physical material.',
    example: { refs: [{ kind: "face", token: "face-token" }] },
  },
  {
    item: {
      id: "material.list",
      kind: "operation",
      method: "material list",
      summary:
        "List physical materials in the scoped design or an explicitly loaded library.",
      implementation: "catalog-declared",
      service: "python:material.list",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Loaded/local materials only, no downloads. Distinct from appearance.list.",
      ],
    },
    searchText:
      "material.list material list cad material list List physical materials in the scoped design or an explicitly loaded library. library search Optional exact loaded library ID; omit for scoped design materials. Response also lists library IDs. Optional case-insensitive name substring. Discover actual loaded IDs; no built-in material names are assumed. {} Loaded/local materials only, no downloads. Distinct from appearance.list. List physical materials in the scoped design or an explicitly loaded library.",
    example: {},
  },
  {
    item: {
      id: "material.assign",
      kind: "operation",
      method: "material assign",
      summary:
        "Assign physical material to native Component definitions or BRepBodies, separately from visual overrides.",
      implementation: "catalog-declared",
      service: "python:material.assign",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["refs", "id"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Faces have no physical material assignment: use appearance.assign for visual treatment. Occurrences and proxies are rejected; select the native owning component or body explicitly. Component.material uses the native API, not a recursive body assignment. Shared definitions affect every occurrence; existing visual overrides are retained. All refs, selected IDs and library ID/name collisions are prevalidated before writes. Collision requires explicit design-local selection, not ID/name equivalence assumptions. No rollback on runtime failure. Returns affected definitions, mapping, count and actual before/after material and appearance state. No density, mass, coating or inheritance validation; measure separately.",
      ],
    },
    searchText:
      'material.assign material assign cad material assign Assign physical material to native Component definitions or BRepBodies, separately from visual overrides. refs id library Nonempty native Component or BRepBody refs. Use persistent token/kind/component refs from discovery to avoid ambiguous names. Exact physical material ID from material.list, preserved verbatim. Loaded library ID containing material; omit for design-local material. Copy only without local ID/name collision. Use returned actual local ID without library on subsequent assignments. refs id {"refs":["Housing"],"id":"material-id"} Faces have no physical material assignment: use appearance.assign for visual treatment. Occurrences and proxies are rejected; select the native owning component or body explicitly. Component.material uses the native API, not a recursive body assignment. Shared definitions affect every occurrence; existing visual overrides are retained. All refs, selected IDs and library ID/name collisions are prevalidated before writes. Collision requires explicit design-local selection, not ID/name equivalence assumptions. No rollback on runtime failure. Returns affected definitions, mapping, count and actual before/after material and appearance state. No density, mass, coating or inheritance validation; measure separately. Assign physical material to native Component definitions or BRepBodies, separately from visual overrides.',
    example: { refs: ["Housing"], id: "material-id" },
  },
  {
    item: {
      id: "material.inspect",
      kind: "operation",
      method: "material inspect",
      summary:
        "Read physical material IDs from Component.material or BRepBody.material without calculating mass.",
      implementation: "catalog-declared",
      service: "python:material.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["refs"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Face inspection reads its body's physical material; occurrence inspection reads its component definition, not an instance material. Proxies may be inspected. materialReadFrom identifies the actual getter target. API does not expose material inheritance provenance; equal body/component IDs do not establish inheritance. Reports actual before/after (identical for inspection), appearance sources where available and related overrides. Component.getPhysicalProperties is a separate measurement concern; this operation does not compute or validate mass or claim a coating.",
      ],
    },
    searchText:
      'material.inspect material inspect cad material inspect Read physical material IDs from Component.material or BRepBody.material without calculating mass. refs Nonempty Component, BRepBody, BRepFace or Occurrence refs to inspect; no writes, library copies or mass computation. refs {"refs":[{"kind":"body","token":"body-token"}]} Face inspection reads its body\'s physical material; occurrence inspection reads its component definition, not an instance material. Proxies may be inspected. materialReadFrom identifies the actual getter target. API does not expose material inheritance provenance; equal body/component IDs do not establish inheritance. Reports actual before/after (identical for inspection), appearance sources where available and related overrides. Component.getPhysicalProperties is a separate measurement concern; this operation does not compute or validate mass or claim a coating. Read physical material IDs from Component.material or BRepBody.material without calculating mass.',
    example: { refs: [{ kind: "body", token: "body-token" }] },
  },
  {
    item: {
      id: "import.file",
      kind: "operation",
      method: "import file",
      summary:
        "Import a local STEP/F3D/IGES/SAT/SMT file into a new document or the scoped native component.",
      implementation: "catalog-declared",
      service: "python:import.file",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["path", "mode"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Absolute path on machine running Fusion; integrator handles path mapping. No network downloads. F3Z requires explicit cloud upload outside this operation. No mesh-to-parametric-history fabrication. Neutral formats have no original history; F3D retains archive content. Imports cannot run within command events. New mode leaves a separate unsaved document open.",
      ],
    },
    searchText:
      'import.file import file cad import file Import a local STEP/F3D/IGES/SAT/SMT file into a new document or the scoped native component. path mode Existing absolute local .step/.stp/.f3d/.iges/.igs/.sat/.smt path. new: separate unsaved document, never replacing ctx.doc; component: import into ctx.component, no occurrence context. path mode {"path":"C:/cad-input/part.step","mode":"component"} Absolute path on machine running Fusion; integrator handles path mapping. No network downloads. F3Z requires explicit cloud upload outside this operation. No mesh-to-parametric-history fabrication. Neutral formats have no original history; F3D retains archive content. Imports cannot run within command events. New mode leaves a separate unsaved document open. Import a local STEP/F3D/IGES/SAT/SMT file into a new document or the scoped native component.',
    example: { path: "C:/cad-input/part.step", mode: "component" },
  },
  {
    item: {
      id: "checkpoint.create",
      kind: "operation",
      method: "checkpoint create",
      summary:
        "Export a self-contained whole-design F3D checkpoint without saving the user document.",
      implementation: "catalog-declared",
      service: "python:checkpoint.create",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["path"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Local Fusion-machine path with existing parent. External references are rejected; use UI F3Z export. Not a cloud version, named timeline marker, or automatic save.",
      ],
    },
    searchText:
      'checkpoint.create checkpoint create cad checkpoint create Export a self-contained whole-design F3D checkpoint without saving the user document. path overwrite confirm Explicit absolute .f3d filename on Fusion machine. Existing output requires true AND confirm true. Explicit overwrite permission. path {"path":"C:/cad-output/checkpoint-01.f3d"} Local Fusion-machine path with existing parent. External references are rejected; use UI F3Z export. Not a cloud version, named timeline marker, or automatic save. Export a self-contained whole-design F3D checkpoint without saving the user document.',
    example: { path: "C:/cad-output/checkpoint-01.f3d" },
  },
  {
    item: {
      id: "checkpoint.list",
      kind: "operation",
      method: "checkpoint list",
      summary: "List local F3D checkpoint candidates in an explicit directory.",
      implementation: "catalog-declared",
      service: "python:checkpoint.list",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["directory"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Nonrecursive filesystem listing on Fusion machine. Does not authenticate checkpoint provenance or list cloud versions.",
      ],
    },
    searchText:
      'checkpoint.list checkpoint list cad checkpoint list List local F3D checkpoint candidates in an explicit directory. directory Existing absolute directory on machine running Fusion. directory {"directory":"C:/cad-output"} Nonrecursive filesystem listing on Fusion machine. Does not authenticate checkpoint provenance or list cloud versions. List local F3D checkpoint candidates in an explicit directory.',
    example: { directory: "C:/cad-output" },
  },
  {
    item: {
      id: "checkpoint.inspect",
      kind: "operation",
      method: "checkpoint inspect",
      summary:
        "Inspect local checkpoint file existence, size, and modification time.",
      implementation: "catalog-declared",
      service: "python:checkpoint.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["path"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Fusion-machine file metadata only, not archive integrity or geometry validation.",
      ],
    },
    searchText:
      'checkpoint.inspect checkpoint inspect cad checkpoint inspect Inspect local checkpoint file existence, size, and modification time. path Existing absolute .f3d path on machine running Fusion. path {"path":"C:/cad-output/checkpoint-01.f3d"} Fusion-machine file metadata only, not archive integrity or geometry validation. Inspect local checkpoint file existence, size, and modification time.',
    example: { path: "C:/cad-output/checkpoint-01.f3d" },
  },
  {
    item: {
      id: "checkpoint.open",
      kind: "operation",
      method: "checkpoint open",
      summary: "Import an F3D checkpoint into a separate new unsaved document.",
      implementation: "catalog-declared",
      service: "python:checkpoint.open",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["path"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Never closes, saves, or replaces the scoped user document, including unsaved changes. New document may become active. Not available in command event transactions.",
      ],
    },
    searchText:
      'checkpoint.open checkpoint open cad checkpoint open Import an F3D checkpoint into a separate new unsaved document. path Existing absolute .f3d path on machine running Fusion. path {"path":"C:/cad-output/checkpoint-01.f3d"} Never closes, saves, or replaces the scoped user document, including unsaved changes. New document may become active. Not available in command event transactions. Import an F3D checkpoint into a separate new unsaved document.',
    example: { path: "C:/cad-output/checkpoint-01.f3d" },
  },
  {
    item: {
      id: "export.native",
      kind: "operation",
      method: "export native",
      summary:
        "Export a self-contained whole-design F3D archive without silently losing external references.",
      implementation: "catalog-declared",
      service: "python:export.native",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["path"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Requires root geometry and no external document/occurrence references. F3Z packaging not exposed by ExportManager: use Fusion UI for referenced assemblies. Paths are on Fusion machine. File existence is not geometric verification.",
      ],
    },
    searchText:
      'export.native export native cad export native Export a self-contained whole-design F3D archive without silently losing external references. path ref overwrite confirm Absolute .f3d output; existing parent required. Root component ref; defaults to ctx.component, which must be root. Existing file requires true AND confirm true. Explicit permission to overwrite. path {"path":"C:/cad-output/assembly.f3d","ref":"root"} Requires root geometry and no external document/occurrence references. F3Z packaging not exposed by ExportManager: use Fusion UI for referenced assemblies. Paths are on Fusion machine. File existence is not geometric verification. Export a self-contained whole-design F3D archive without silently losing external references.',
    example: { path: "C:/cad-output/assembly.f3d", ref: "root" },
  },
  {
    item: {
      id: "export.step",
      kind: "operation",
      method: "export step",
      summary: "Export the scoped or explicit component to STEP.",
      implementation: "catalog-declared",
      service: "python:export.step",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["path"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Component geometry only, component-local coordinates. No original feature history in STEP. Fusion-machine path with existing parent. No implicit reimport verification.",
      ],
    },
    searchText:
      'export.step export step cad export step Export the scoped or explicit component to STEP. path ref overwrite confirm Absolute .step or .stp output. Component ref; defaults to ctx.component. Existing file requires true AND confirm true. Explicit permission to overwrite. path {"path":"C:/cad-output/part.step","ref":"Part"} Component geometry only, component-local coordinates. No original feature history in STEP. Fusion-machine path with existing parent. No implicit reimport verification. Export the scoped or explicit component to STEP.',
    example: { path: "C:/cad-output/part.step", ref: "Part" },
  },
  {
    item: {
      id: "export.mesh",
      kind: "operation",
      method: "export mesh",
      summary:
        "Export one STL or 3MF file from a body, occurrence, or component.",
      implementation: "catalog-declared",
      service: "python:export.mesh",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["path"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Fusion-machine path with existing parent. STL requires explicit units but does not encode them; 3MF embeds units and uses API defaults. Default tessellation unchanged unless STL surfaceDeviation is supplied; no metric verification. No automatic print utility or one-file-per-body filenames.",
      ],
    },
    searchText:
      'export.mesh export mesh cad export mesh Export one STL or 3MF file from a body, occurrence, or component. path ref units surfaceDeviation overwrite confirm Absolute .stl or .3mf output. Body, occurrence, or component ref; defaults to ctx.component. Required for STL: mm, cm, or in; omit for 3MF. Optional STL-only positive length expression with units or a dimensional parameter reference, e.g. 0.005 mm. Evaluated in cm independently of output units; SDK setter selects custom refinement. Forbidden for 3MF and export.parts. Existing file requires true AND confirm true. Explicit permission to overwrite. path {"path":"C:/cad-output/part.stl","ref":"Housing","units":"mm"} Fusion-machine path with existing parent. STL requires explicit units but does not encode them; 3MF embeds units and uses API defaults. Default tessellation unchanged unless STL surfaceDeviation is supplied; no metric verification. No automatic print utility or one-file-per-body filenames. Export one STL or 3MF file from a body, occurrence, or component.',
    example: { path: "C:/cad-output/part.stl", ref: "Housing", units: "mm" },
  },
  {
    item: {
      id: "export.parts",
      kind: "operation",
      method: "export parts",
      summary:
        "Export an explicit list of part refs to caller-specified unique filenames.",
      implementation: "catalog-declared",
      service: "python:export.parts",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["parts"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Prevalidates plans and filenames; batch is not atomic. Earlier files remain on later failure. STEP requires components; mesh accepts bodies/occurrences/components. All paths are Fusion-machine local.",
      ],
    },
    searchText:
      'export.parts export parts cad export parts Export an explicit list of part refs to caller-specified unique filenames. parts overwrite confirm Nonempty array of {ref, format: step|mesh, path, units?}; no generated filenames. Existing files require true AND confirm true. Explicit permission to overwrite. parts {"parts":[{"ref":"Part","format":"step","path":"C:/cad-output/part.step"},{"ref":"Housing","format":"mesh","path":"C:/cad-output/housing.stl","units":"mm"}]} Prevalidates plans and filenames; batch is not atomic. Earlier files remain on later failure. STEP requires components; mesh accepts bodies/occurrences/components. All paths are Fusion-machine local. Export an explicit list of part refs to caller-specified unique filenames.',
    example: {
      parts: [
        { ref: "Part", format: "step", path: "C:/cad-output/part.step" },
        {
          ref: "Housing",
          format: "mesh",
          path: "C:/cad-output/housing.stl",
          units: "mm",
        },
      ],
    },
  },
  {
    item: {
      id: "export.verify",
      kind: "operation",
      method: "export verify",
      summary:
        "Report file existence separately from an explicitly requested reimport bounding-box comparison.",
      implementation: "catalog-declared",
      service: "python:export.verify",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["path"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Conservatively non-readOnly because reimport opens/closes a temporary document and restores activation. Without reimport, only filesystem existence/size is checked. Reimport supports STEP/F3D/IGES/SAT/SMT, not mesh/F3Z. Both AABBs union direct BRepBodies and recursive occurrence body proxies using preciseBoundingBox in component-local frames; hidden bodies included, graphics/construction/sketches/meshes excluded. Empty or invalid geometric bounds are refused. Bounding box alone does not verify shape, topology, volume, mass, history, or metric equivalence. Only the newly imported verification document is closed; user documents are not saved/closed.",
      ],
    },
    searchText:
      'export.verify export verify cad export verify Report file existence separately from an explicitly requested reimport bounding-box comparison. path reimport ref lengthTolerance volumeTolerance Absolute file path on the machine running Fusion. Boolean, default false; true explicitly requests an actual temporary reimport comparison. Inspect result.comparison.withinTolerance explicitly; false does not itself fail the command wrapper. Source component ref for comparison, default ctx.component; only with reimport true. Nonnegative length expression for six bounding-box coordinate deltas, default 0.01 mm; only with reimport true. Unsupported specific comparison mode; omit and use bounding-box comparison or external volume validation. path {"path":"C:/cad-output/part.step","reimport":true,"ref":"Part","lengthTolerance":"0.01 mm"} Conservatively non-readOnly because reimport opens/closes a temporary document and restores activation. Without reimport, only filesystem existence/size is checked. Reimport supports STEP/F3D/IGES/SAT/SMT, not mesh/F3Z. Both AABBs union direct BRepBodies and recursive occurrence body proxies using preciseBoundingBox in component-local frames; hidden bodies included, graphics/construction/sketches/meshes excluded. Empty or invalid geometric bounds are refused. Bounding box alone does not verify shape, topology, volume, mass, history, or metric equivalence. Only the newly imported verification document is closed; user documents are not saved/closed. Report file existence separately from an explicitly requested reimport bounding-box comparison.',
    example: {
      path: "C:/cad-output/part.step",
      reimport: true,
      ref: "Part",
      lengthTolerance: "0.01 mm",
    },
  },
  {
    item: {
      id: "measure.draft",
      kind: "operation",
      method: "measure draft",
      summary:
        "Compute a signed draft map from declared face samples (point + normal) under each pull direction; a pull wall (normal near-perpendicular to pull) must meet minDraft. Positive draft alone never proves demoldability.",
      implementation: "catalog-declared",
      service: "python:measure.draft",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["faces", "pullDirections"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Computed from declared face samples, not native B-Rep rays. Positive draft alone never proves demoldability; parting lines, slides and mold flow are not solved.",
      ],
    },
    searchText:
      'measure.draft measure draft cad measure draft Compute a signed draft map from declared face samples (point + normal) under each pull direction; a pull wall (normal near-perpendicular to pull) must meet minDraft. Positive draft alone never proves demoldability. schemaVersion faces pullDirections minDraft pullWallWindow draftTolerance method frame Required integer 1. Nonempty array of {name?, point:[x,y,z], normal:[nx,ny,nz]} declared face samples (unit outward normal). Nonempty array of {name?, axis:[x,y,z]} or bare [x,y,z] unit pull/ejection directions. Nonnegative angle, default 0 deg; pull walls must meet this magnitude. Nonnegative angle, default 30 deg; faces with |signedDraft| within this of parallel are pull walls. Nonnegative angle, default 0.1 deg. analytic (default); native B-Rep ray sampling is gated and rejected. Optional frame label. faces pullDirections {"schemaVersion":1,"faces":[{"name":"wall","point":["0 mm","0 mm","10 mm"],"normal":[1,0,0]}],"pullDirections":[{"name":"eject","axis":[0,0,1]}],"minDraft":"1 deg"} Computed from declared face samples, not native B-Rep rays. Positive draft alone never proves demoldability; parting lines, slides and mold flow are not solved. Compute a signed draft map from declared face samples (point + normal) under each pull direction; a pull wall (normal near-perpendicular to pull) must meet minDraft. Positive draft alone never proves demoldability.',
    example: {
      schemaVersion: 1,
      faces: [
        { name: "wall", point: ["0 mm", "0 mm", "10 mm"], normal: [1, 0, 0] },
      ],
      pullDirections: [{ name: "eject", axis: [0, 0, 1] }],
      minDraft: "1 deg",
    },
  },
  {
    item: {
      id: "measure.wall-map",
      kind: "operation",
      method: "measure wall-map",
      summary:
        "Map wall thickness from declared wall samples with explicit material continuity; an opposite point behind a void is void-backed and never reported as material thickness.",
      implementation: "catalog-declared",
      service: "python:measure.wall-map",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["samples"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Declared-sample wall thickness; native B-Rep ray sampling is gated. A void-backed opposite point is reported, not treated as material thickness. No mold-flow or CAE result is claimed.",
      ],
    },
    searchText:
      'measure.wall-map measure wall-map cad measure wall-map Map wall thickness from declared wall samples with explicit material continuity; an opposite point behind a void is void-backed and never reported as material thickness. schemaVersion samples minThickness maxThickness method frame Required integer 1. Nonempty array of {name?, point:[x,y,z], opposite?:[x,y,z] | thickness?:length, continuity?:solid|void} wall samples. Nonnegative length, default 0 mm; solid samples thinner than this violate. Optional length; solid samples thicker than this violate. declared (default); native body ray sampling is gated and rejected. Optional frame label. samples {"schemaVersion":1,"samples":[{"name":"shell","point":["0 mm","0 mm","0 mm"],"opposite":["2 mm","0 mm","0 mm"],"continuity":"solid"}]} Declared-sample wall thickness; native B-Rep ray sampling is gated. A void-backed opposite point is reported, not treated as material thickness. No mold-flow or CAE result is claimed. Map wall thickness from declared wall samples with explicit material continuity; an opposite point behind a void is void-backed and never reported as material thickness.',
    example: {
      schemaVersion: 1,
      samples: [
        {
          name: "shell",
          point: ["0 mm", "0 mm", "0 mm"],
          opposite: ["2 mm", "0 mm", "0 mm"],
          continuity: "solid",
        },
      ],
    },
  },
  {
    item: {
      id: "undercut.check",
      kind: "operation",
      method: "undercut check",
      summary:
        "Detect directional undercuts: a face whose signed draft is more negative than the threshold locks the part in that pull direction.",
      implementation: "catalog-declared",
      service: "python:undercut.check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["faces", "pullDirections"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Directional undercut from declared face normals only; slides, side actions and multi-axis molds are not solved. Positive draft alone never proves demoldability.",
      ],
    },
    searchText:
      'undercut.check undercut check cad undercut check Detect directional undercuts: a face whose signed draft is more negative than the threshold locks the part in that pull direction. schemaVersion faces pullDirections undercutThreshold frame Required integer 1. Nonempty array of {name?, point:[x,y,z], normal:[nx,ny,nz]} declared face samples. Nonempty array of {name?, axis:[x,y,z]} or bare [x,y,z] unit pull directions. Nonnegative angle, default 3 deg; signed draft below -threshold is an undercut. Optional frame label. faces pullDirections {"schemaVersion":1,"faces":[{"name":"lip","point":["0 mm","0 mm","5 mm"],"normal":[0,0,-1]}],"pullDirections":[{"name":"eject","axis":[0,0,1]}]} Directional undercut from declared face normals only; slides, side actions and multi-axis molds are not solved. Positive draft alone never proves demoldability. Detect directional undercuts: a face whose signed draft is more negative than the threshold locks the part in that pull direction.',
    example: {
      schemaVersion: 1,
      faces: [
        { name: "lip", point: ["0 mm", "0 mm", "5 mm"], normal: [0, 0, -1] },
      ],
      pullDirections: [{ name: "eject", axis: [0, 0, 1] }],
    },
  },
  {
    item: {
      id: "manufacturing.zone",
      kind: "operation",
      method: "manufacturing zone",
      summary:
        "Define and validate manufacturing zones (a-surface, fit, seal, optical, parting, gate, ejector, weld, custom) with protection defaults and process/material/sampling metadata.",
      implementation: "catalog-declared",
      service: "python:manufacturing.zone",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["zones"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Recipe zone metadata only; no native Fusion manufacturing feature is created. a-surface/seal/optical zones default to protected.",
      ],
    },
    searchText:
      'manufacturing.zone manufacturing zone cad manufacturing zone Define and validate manufacturing zones (a-surface, fit, seal, optical, parting, gate, ejector, weld, custom) with protection defaults and process/material/sampling metadata. schemaVersion zones process material sampling frame Required integer 1. Nonempty array of {name, kind, protected?, pullDirections?, minThickness?, maxThickness?, minDraft?} zone descriptors. Optional process label (e.g. injection). Optional material label; absence produces a warning. Optional {method: declared|uniform|adaptive, tolerance?:length}; uniform/adaptive native sampling is gated. Optional frame label. zones {"schemaVersion":1,"zones":[{"name":"seal-groove","kind":"seal"},{"name":"a-panel","kind":"a-surface"}]} Recipe zone metadata only; no native Fusion manufacturing feature is created. a-surface/seal/optical zones default to protected. Define and validate manufacturing zones (a-surface, fit, seal, optical, parting, gate, ejector, weld, custom) with protection defaults and process/material/sampling metadata.',
    example: {
      schemaVersion: 1,
      zones: [
        { name: "seal-groove", kind: "seal" },
        { name: "a-panel", kind: "a-surface" },
      ],
    },
  },
  {
    item: {
      id: "manufacturing.check",
      kind: "operation",
      method: "manufacturing check",
      summary:
        "Aggregate draft, wall-thickness and undercut checks against declared zones, and reject any global operation that touches a protected zone (seal, a-surface, optical).",
      implementation: "catalog-declared",
      service: "python:manufacturing.check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["zones", "faces", "walls", "pullDirections"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Aggregates declared-sample checks only. No CAE/mold-flow claim. Declared face refs are snapshots and must be revalidated after topology change.",
      ],
    },
    searchText:
      'manufacturing.check manufacturing check cad manufacturing check Aggregate draft, wall-thickness and undercut checks against declared zones, and reject any global operation that touches a protected zone (seal, a-surface, optical). schemaVersion zones faces walls pullDirections operations minDraft minThickness maxThickness undercutThreshold process material sampling frame Required integer 1. Nonempty array of zone descriptors (as manufacturing.zone). Nonempty array of declared face samples. Nonempty array of declared wall samples. Nonempty array of pull directions. Optional array of {name?, touches:[zoneName,...]} global operations; touching a protected zone violates. Optional minDraft for the draft check. Optional minThickness for the wall check. Optional maxThickness for the wall check. Optional undercut threshold. Optional process label. Optional material label. Optional sampling descriptor. Optional frame label. zones faces walls pullDirections {"schemaVersion":1,"zones":[{"name":"seal","kind":"seal"}],"faces":[{"name":"wall","point":["0 mm","0 mm","10 mm"],"normal":[1,0,0]}],"walls":[{"name":"shell","point":["0 mm","0 mm","0 mm"],"opposite":["2 mm","0 mm","0 mm"],"continuity":"solid"}],"pullDirections":[{"name":"eject","axis":[0,0,1]}]} Aggregates declared-sample checks only. No CAE/mold-flow claim. Declared face refs are snapshots and must be revalidated after topology change. Aggregate draft, wall-thickness and undercut checks against declared zones, and reject any global operation that touches a protected zone (seal, a-surface, optical).',
    example: {
      schemaVersion: 1,
      zones: [{ name: "seal", kind: "seal" }],
      faces: [
        { name: "wall", point: ["0 mm", "0 mm", "10 mm"], normal: [1, 0, 0] },
      ],
      walls: [
        {
          name: "shell",
          point: ["0 mm", "0 mm", "0 mm"],
          opposite: ["2 mm", "0 mm", "0 mm"],
          continuity: "solid",
        },
      ],
      pullDirections: [{ name: "eject", axis: [0, 0, 1] }],
    },
  },
  {
    item: {
      id: "marking.create",
      kind: "operation",
      method: "marking create",
      summary:
        "Evaluate marking descriptors (text/symbol/arrow) as annotation descriptors or gated emboss/engrave geometry recipes with source association, occupancy bounds and feasibility/position warnings; user content is preserved verbatim.",
      implementation: "catalog-declared",
      service: "python:marking.create",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["marks"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "User text/symbol content is preserved verbatim; no translation is applied.",
        "Native emboss/engrave geometry authoring is gated and reported as notEvaluated, never silently replaced by an image.",
        "Occupancy is an axis-aligned box from declared dimensions; real glyph extents are not measured.",
      ],
    },
    searchText:
      'marking.create marking create cad marking create Evaluate marking descriptors (text/symbol/arrow) as annotation descriptors or gated emboss/engrave geometry recipes with source association, occupancy bounds and feasibility/position warnings; user content is preserved verbatim. schemaVersion marks zones keepouts frame Required integer 1. Nonempty array of marking descriptors {id, kind:text|symbol|arrow, representation:annotation|emboss|engrave, position:[x,y,z], dimensions:{height,width?,stroke?}, content?, direction?, depth?, font?, source?, reference?, levelValue?, resolvedRepresentation?}. Optional array of {name?, kind?, region:{min:[x,y,z],max:[x,y,z]}} zones; optical/seal/a-surface are protected no-mark zones. Optional array of {name?, region:{min,max}} keepout regions. Optional frame label. marks {"schemaVersion":1,"marks":[{"id":"level-max","kind":"text","representation":"annotation","content":"MAX","position":["0 mm","20 mm","0 mm"],"dimensions":{"height":"3 mm","width":"8 mm"},"font":"ISO3098","source":{"item":"tank","level":"max","status":"CONFIRMED"}}]} User text/symbol content is preserved verbatim; no translation is applied. Native emboss/engrave geometry authoring is gated and reported as notEvaluated, never silently replaced by an image. Occupancy is an axis-aligned box from declared dimensions; real glyph extents are not measured. Evaluate marking descriptors (text/symbol/arrow) as annotation descriptors or gated emboss/engrave geometry recipes with source association, occupancy bounds and feasibility/position warnings; user content is preserved verbatim.',
    example: {
      schemaVersion: 1,
      marks: [
        {
          id: "level-max",
          kind: "text",
          representation: "annotation",
          content: "MAX",
          position: ["0 mm", "20 mm", "0 mm"],
          dimensions: { height: "3 mm", width: "8 mm" },
          font: "ISO3098",
          source: { item: "tank", level: "max", status: "CONFIRMED" },
        },
      ],
    },
  },
  {
    item: {
      id: "marking.check",
      kind: "operation",
      method: "marking check",
      summary:
        "Verify markings: MIN/MAX derive from the computed liquid level, arrow directions from a defined flow, no mark in an optical/seal protected zone, and no implicit geometry-to-image substitution.",
      implementation: "catalog-declared",
      service: "python:marking.check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["marks"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "MIN/MAX derivation is verified against declared level values, not recomputed fluid geometry.",
        "Zone containment uses axis-aligned occupancy bounds, not native glyph outlines.",
      ],
    },
    searchText:
      'marking.check marking check cad marking check Verify markings: MIN/MAX derive from the computed liquid level, arrow directions from a defined flow, no mark in an optical/seal protected zone, and no implicit geometry-to-image substitution. schemaVersion marks levels flows zones keepouts tolerance frame Required integer 1. Nonempty array of marking descriptors (as marking.create). Optional {min, max, source?} computed liquid level; omitted levels make level-reference marks unevaluable. Optional array of {id?, direction:[x,y,z]} defined flows for arrow direction matching. Optional array of zone descriptors; optical/seal/a-surface are protected no-mark zones. Optional array of keepout region descriptors. Nonnegative length, default 0 mm, for MIN/MAX level matching. Optional frame label. marks {"schemaVersion":1,"marks":[{"id":"level-max","kind":"text","representation":"annotation","content":"MAX","position":["0 mm","20 mm","0 mm"],"dimensions":{"height":"3 mm"},"reference":{"kind":"liquid-level","bound":"max"},"levelValue":"20 mm"}],"levels":{"min":"0 mm","max":"20 mm"}} MIN/MAX derivation is verified against declared level values, not recomputed fluid geometry. Zone containment uses axis-aligned occupancy bounds, not native glyph outlines. Verify markings: MIN/MAX derive from the computed liquid level, arrow directions from a defined flow, no mark in an optical/seal protected zone, and no implicit geometry-to-image substitution.',
    example: {
      schemaVersion: 1,
      marks: [
        {
          id: "level-max",
          kind: "text",
          representation: "annotation",
          content: "MAX",
          position: ["0 mm", "20 mm", "0 mm"],
          dimensions: { height: "3 mm" },
          reference: { kind: "liquid-level", bound: "max" },
          levelValue: "20 mm",
        },
      ],
      levels: { min: "0 mm", max: "20 mm" },
    },
  },
  {
    item: {
      id: "measure.diameter",
      kind: "operation",
      method: "measure diameter",
      summary: "Measure exact analytic diameter, never bounding-box width.",
      implementation: "catalog-declared",
      service: "python:measure.diameter",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["ref"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Only analytic cylinder, circle, arc, or sphere geometry; not cones, ellipses, or arbitrary bodies.",
        "Refs support core component/occurrence qualification; proxies retain assembly context. All assembly measurements require root-context occurrences; use full paths rather than nested native occurrence tokens.",
      ],
    },
    searchText:
      'measure.diameter measure diameter cad measure diameter Measure exact analytic diameter, never bounding-box width. ref units Core entity reference to analytic geometry. Length output: mm (default), cm, m, in. ref {"ref":{"kind":"face","name":"cylinder_face"}} Only analytic cylinder, circle, arc, or sphere geometry; not cones, ellipses, or arbitrary bodies. Refs support core component/occurrence qualification; proxies retain assembly context. All assembly measurements require root-context occurrences; use full paths rather than nested native occurrence tokens. Measure exact analytic diameter, never bounding-box width.',
    example: { ref: { kind: "face", name: "cylinder_face" } },
  },
  {
    item: {
      id: "measure.radius",
      kind: "operation",
      method: "measure radius",
      summary: "Measure analytic cylinder, circle, arc, or sphere radius.",
      implementation: "catalog-declared",
      service: "python:measure.radius",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["ref"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Does not infer radius from an envelope or fit arbitrary geometry; occurrence-qualified proxy refs are supported.",
      ],
    },
    searchText:
      'measure.radius measure radius cad measure radius Measure analytic cylinder, circle, arc, or sphere radius. ref units Core entity reference. mm (default), cm, m, in. ref {"ref":{"kind":"face","name":"cylinder_face"},"units":"cm"} Does not infer radius from an envelope or fit arbitrary geometry; occurrence-qualified proxy refs are supported. Measure analytic cylinder, circle, arc, or sphere radius.',
    example: { ref: { kind: "face", name: "cylinder_face" }, units: "cm" },
  },
  {
    item: {
      id: "measure.distance",
      kind: "operation",
      method: "measure distance",
      summary:
        "Measure minimum geometry distance or signed/unsigned directional point separation.",
      implementation: "catalog-declared",
      service: "python:measure.distance",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["a", "b"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Minimum distance is unsigned and is not a penetration depth or guaranteed nominal wall thickness.",
        "Mixed native component frames are rejected; use occurrence-qualified proxies. Minimum mode converts native child-component entities to proxies only when their component has exactly one root-context occurrence. Zero or multiple matches require occurrence-qualified refs with full paths. The scalar and closest points remain in the original reported frame; automatically proxied closest points are transformed back to component local. Explicit proxies retain assembly coordinates.",
        "projected/axial accept point refs or expression coordinate arrays only, not surfaces or cylinder axis gaps.",
      ],
    },
    searchText:
      'measure.distance measure distance cad measure distance Measure minimum geometry distance or signed/unsigned directional point separation. a b mode direction space units First entity ref; projected/axial also allow [x,y,z] length expressions. Second entity ref or projection point. minimum (default): closest geometry; projected: absolute dot product; axial: signed b-a dot direction. Required unitless nonzero 3-vector for projected/axial; forbidden for minimum. Required for projected/axial: assembly or component local; forbidden for minimum. Must match resolved refs. Arrays use this frame (selected component for local). mm (default), cm, m, in; also applies to closest-point coordinates. a b {"a":"BodyA","b":"BodyB","mode":"minimum"} Minimum distance is unsigned and is not a penetration depth or guaranteed nominal wall thickness. Mixed native component frames are rejected; use occurrence-qualified proxies. Minimum mode converts native child-component entities to proxies only when their component has exactly one root-context occurrence. Zero or multiple matches require occurrence-qualified refs with full paths. The scalar and closest points remain in the original reported frame; automatically proxied closest points are transformed back to component local. Explicit proxies retain assembly coordinates. projected/axial accept point refs or expression coordinate arrays only, not surfaces or cylinder axis gaps. Measure minimum geometry distance or signed/unsigned directional point separation.',
    example: { a: "BodyA", b: "BodyB", mode: "minimum" },
  },
  {
    item: {
      id: "measure.angle",
      kind: "operation",
      method: "measure angle",
      summary:
        "Measure angle between lines/planes or three points using Fusion MeasureManager.",
      implementation: "catalog-declared",
      service: "python:measure.angle",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["a", "b"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Only point, linear, and planar entities supported by measureAngle; second point is apex in three-point mode.",
        "Refs must share a component-local frame or use assembly proxies; no implicit cross-component transforms. Native child-component entities are passed to MeasureManager as proxies in the same unique root-context occurrence. Zero or multiple matching occurrences require explicit occurrence-qualified refs with full paths. The angle and reported input context are unchanged by this rigid placement.",
      ],
    },
    searchText:
      'measure.angle measure angle cad measure angle Measure angle between lines/planes or three points using Fusion MeasureManager. a b c units First core entity ref. Second core entity ref (apex if points). Third point ref for three-point angles. deg (default) or rad. a b {"a":"X","b":"Y","units":"deg"} Only point, linear, and planar entities supported by measureAngle; second point is apex in three-point mode. Refs must share a component-local frame or use assembly proxies; no implicit cross-component transforms. Native child-component entities are passed to MeasureManager as proxies in the same unique root-context occurrence. Zero or multiple matching occurrences require explicit occurrence-qualified refs with full paths. The angle and reported input context are unchanged by this rigid placement. Measure angle between lines/planes or three points using Fusion MeasureManager.',
    example: { a: "X", b: "Y", units: "deg" },
  },
  {
    item: {
      id: "measure.length",
      kind: "operation",
      method: "measure length",
      summary: "Measure finite edge or sketch curve arc length.",
      implementation: "catalog-declared",
      service: "python:measure.length",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["ref"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "One BRepEdge or finite sketch curve with an API length property; not a path aggregate or infinite axis.",
      ],
    },
    searchText:
      'measure.length measure length cad measure length Measure finite edge or sketch curve arc length. ref units Core ref, including proxy refs; sketch curves can be selected by token. mm (default), cm, m, in. ref {"ref":{"kind":"edge","name":"straight_edge"}} One BRepEdge or finite sketch curve with an API length property; not a path aggregate or infinite axis. Measure finite edge or sketch curve arc length.',
    example: { ref: { kind: "edge", name: "straight_edge" } },
  },
  {
    item: {
      id: "measure.area",
      kind: "operation",
      method: "measure area",
      summary:
        "Measure face/profile area or body/component/occurrence surface area.",
      implementation: "catalog-declared",
      service: "python:measure.area",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["ref"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Body/component area is total surface area, not cross-section area. Profiles and physical properties request HighCalculationAccuracy; not an exactness guarantee.",
      ],
    },
    searchText:
      'measure.area measure area cad measure area Measure face/profile area or body/component/occurrence surface area. ref units Face, profile, body, component, or occurrence core ref. mm2 (default), cm2, m2. ref {"ref":"BodyA","units":"mm2"} Body/component area is total surface area, not cross-section area. Profiles and physical properties request HighCalculationAccuracy; not an exactness guarantee. Measure face/profile area or body/component/occurrence surface area.',
    example: { ref: "BodyA", units: "mm2" },
  },
  {
    item: {
      id: "measure.volume",
      kind: "operation",
      method: "measure volume",
      summary: "Measure body/component/occurrence volume in explicit units.",
      implementation: "catalog-declared",
      service: "python:measure.volume",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["ref"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Uses high-accuracy Fusion physical properties, converting internal cm3. Surface bodies may have zero volume. Component definitions differ from occurrence instances.",
      ],
    },
    searchText:
      'measure.volume measure volume cad measure volume Measure body/component/occurrence volume in explicit units. ref units Body, component, or occurrence core ref. mm3 (default), cm3, m3. ref {"ref":"BodyA"} Uses high-accuracy Fusion physical properties, converting internal cm3. Surface bodies may have zero volume. Component definitions differ from occurrence instances. Measure body/component/occurrence volume in explicit units.',
    example: { ref: "BodyA" },
  },
  {
    item: {
      id: "measure.mass",
      kind: "operation",
      method: "measure mass",
      summary: "Measure physical-property mass from assigned Fusion materials.",
      implementation: "catalog-declared",
      service: "python:measure.mass",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["ref"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Uses assigned densities including default materials; does not independently verify density, manufacturing process, or material suitability.",
      ],
    },
    searchText:
      'measure.mass measure mass cad measure mass Measure physical-property mass from assigned Fusion materials. ref units Body, component, or occurrence core ref. kg (default) or g. ref {"ref":"BodyA","units":"kg"} Uses assigned densities including default materials; does not independently verify density, manufacturing process, or material suitability. Measure physical-property mass from assigned Fusion materials.',
    example: { ref: "BodyA", units: "kg" },
  },
  {
    item: {
      id: "measure.bounds",
      kind: "operation",
      method: "measure bounds",
      summary:
        "Return geometric B-Rep axis-aligned bounds with min, max, size, and coordinate context.",
      implementation: "catalog-declared",
      service: "python:measure.bounds",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["ref"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Body bounds use preciseBoundingBox. Component bounds include direct bodies and recursive occurrence body proxies in the component frame; occurrence bounds include its recursive body proxies in assembly context. Root bounds count placed instances, not additional component definitions. Graphics, sketches, construction geometry, and meshes are excluded; hidden B-Rep bodies are included. Empty B-Rep geometry or invalid extents fail rather than returning infinite bounds.",
        "Face/edge refs use their B-Rep API boundingBox. AABB is orientation-dependent, not an analytic diameter or tight oriented envelope. Sketch-local bounds are deliberately excluded.",
      ],
    },
    searchText:
      'measure.bounds measure bounds cad measure bounds Return geometric B-Rep axis-aligned bounds with min, max, size, and coordinate context. ref units B-Rep body/face/edge, component, or occurrence core ref; occurrence qualification selects assembly context. mm (default), cm, m, in. ref {"ref":"BodyA"} Body bounds use preciseBoundingBox. Component bounds include direct bodies and recursive occurrence body proxies in the component frame; occurrence bounds include its recursive body proxies in assembly context. Root bounds count placed instances, not additional component definitions. Graphics, sketches, construction geometry, and meshes are excluded; hidden B-Rep bodies are included. Empty B-Rep geometry or invalid extents fail rather than returning infinite bounds. Face/edge refs use their B-Rep API boundingBox. AABB is orientation-dependent, not an analytic diameter or tight oriented envelope. Sketch-local bounds are deliberately excluded. Return geometric B-Rep axis-aligned bounds with min, max, size, and coordinate context.',
    example: { ref: "BodyA" },
  },
  {
    item: {
      id: "measure.section",
      kind: "operation",
      method: "measure section",
      summary:
        "Compute real body-plane intersection curves using temporary B-Rep geometry.",
      implementation: "catalog-declared",
      service: "python:measure.section",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["body", "plane"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Only curves mode; no filled area, UI section feature, transparency manipulation, or persistent geometry.",
        "Null kernel result is reported as failure/no intersection ambiguity, never silently treated as a verified empty section.",
        "Curve serialization contains analytic descriptors where exposed, not complete NURBS control data. Coordinates/radii are labeled cm and angles rad; total lengths use requested units.",
      ],
    },
    searchText:
      'measure.section measure section cad measure section Compute real body-plane intersection curves using temporary B-Rep geometry. body plane mode units Explicit body ref, native or occurrence-qualified proxy. Construction plane or planar face ref in the same coordinate context. curves only (default). Intersection edge/total length: mm (default), cm, m, in. body plane {"body":"BodyA","plane":"XY","mode":"curves"} Only curves mode; no filled area, UI section feature, transparency manipulation, or persistent geometry. Null kernel result is reported as failure/no intersection ambiguity, never silently treated as a verified empty section. Curve serialization contains analytic descriptors where exposed, not complete NURBS control data. Coordinates/radii are labeled cm and angles rad; total lengths use requested units. Compute real body-plane intersection curves using temporary B-Rep geometry.',
    example: { body: "BodyA", plane: "XY", mode: "curves" },
  },
  {
    item: {
      id: "measure.section-series",
      kind: "operation",
      method: "measure section-series",
      summary:
        "Compute closed-loop areas and diameters at explicit body-plane stations.",
      implementation: "catalog-declared",
      service: "python:measure.section-series",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["body", "frame", "origin", "normal", "stations"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Coverage is only the requested discrete stations, not the continuous body or interval between stations. A series never independently certifies a pass.",
        "Each station needs native closed non-overlapping planar loops. Null/missing wires, open curves, invalid loops, incomplete loop coverage or kernel failures are unknown, never verified empty.",
        "Uses private temporary BRep copies in one explicitly declared frame and does not mutate document geometry. Precision is SDK-controlled and not certified exact; section area/equivalent-area diameter do not prove minimum wall or bore clearance.",
        "A synchronous kernel call cannot be interrupted by the best-effort time budget; no live Fusion qualification is implied.",
      ],
    },
    searchText:
      'measure.section-series measure section-series cad measure section-series Compute closed-loop areas and diameters at explicit body-plane stations. body frame origin normal stations limits Explicit solid body reference in the declared frame. Exactly {space:\'assembly\'|\'component local\',component:componentRef}; must match the body coordinate context. Three explicit length expressions locating station zero in the declared frame. Three finite unitless numbers; normalized by the geometry API. Nonempty array of signed length expressions; each is an independent offset along normal. Optional limits object: stations<=256 (default 64), edges per station<=16384 (default 4096), kernelCalls<=4096 (default 512), bytes<=4194304 (default 1048576), timeMs<=120000 (default 30000). All are positive integers and the response fails closed when exceeded. body frame origin normal stations {"body":"BodyA","frame":{"space":"assembly","component":"root"},"origin":["0 mm","0 mm","0 mm"],"normal":[0,0,1],"stations":["2 mm","5 mm"]} Coverage is only the requested discrete stations, not the continuous body or interval between stations. A series never independently certifies a pass. Each station needs native closed non-overlapping planar loops. Null/missing wires, open curves, invalid loops, incomplete loop coverage or kernel failures are unknown, never verified empty. Uses private temporary BRep copies in one explicitly declared frame and does not mutate document geometry. Precision is SDK-controlled and not certified exact; section area/equivalent-area diameter do not prove minimum wall or bore clearance. A synchronous kernel call cannot be interrupted by the best-effort time budget; no live Fusion qualification is implied. Compute closed-loop areas and diameters at explicit body-plane stations.',
    example: {
      body: "BodyA",
      frame: { space: "assembly", component: "root" },
      origin: ["0 mm", "0 mm", "0 mm"],
      normal: [0, 0, 1],
      stations: ["2 mm", "5 mm"],
    },
  },
  {
    item: {
      id: "measure.witness-check",
      kind: "operation",
      method: "measure witness-check",
      summary:
        "Check a finite solid material or void witness with native Boolean volume evidence.",
      implementation: "catalog-declared",
      service: "python:measure.witness-check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "body",
          "witness",
          "frame",
          "expect",
          "volumeTolerance",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Uses finite-solid Boolean evidence, never point samples. A set of contained sample points is not a witness proof.",
        "Material checks witness minus body; void checks witness intersect body. Only residual volume within the explicit tolerance passes; this is not a boundary/contact-clearance or topology proof.",
        "Invalid/failed Boolean results, nonfinite residuals and kernel failures are unknown, not empty or pass. Private temporary copies only; no document mutation.",
        "SDK kernel precision is not mathematically certified exact, and native Fusion qualification remains pending separate explicit consent.",
      ],
    },
    searchText:
      'measure.witness-check measure witness-check cad measure witness-check Check a finite solid material or void witness with native Boolean volume evidence. body witness frame expect volumeTolerance limits Explicit solid body whose material/void is being checked. Explicit finite positive-volume solid BRep region to check. Exactly {space:\'assembly\'|\'component local\',component:componentRef}; both bodies must resolve in this same frame. material: witness must be inside body; void: witness must be outside body. Required nonnegative explicit volume expression; maximum allowed residual volume. Optional limits object: kernelCalls<=4096 (default 512), bytes<=4194304 (default 1048576), timeMs<=120000 (default 30000). All are positive integers; active SDK turns cannot be interrupted. body witness frame expect volumeTolerance {"body":"BodyA","witness":"RequiredMaterial","frame":{"space":"assembly","component":"root"},"expect":"material","volumeTolerance":"0.001 mm^3"} Uses finite-solid Boolean evidence, never point samples. A set of contained sample points is not a witness proof. Material checks witness minus body; void checks witness intersect body. Only residual volume within the explicit tolerance passes; this is not a boundary/contact-clearance or topology proof. Invalid/failed Boolean results, nonfinite residuals and kernel failures are unknown, not empty or pass. Private temporary copies only; no document mutation. SDK kernel precision is not mathematically certified exact, and native Fusion qualification remains pending separate explicit consent. Check a finite solid material or void witness with native Boolean volume evidence.',
    example: {
      body: "BodyA",
      witness: "RequiredMaterial",
      frame: { space: "assembly", component: "root" },
      expect: "material",
      volumeTolerance: "0.001 mm^3",
    },
  },
  {
    item: {
      id: "measure.thickness",
      kind: "operation",
      method: "measure thickness",
      summary:
        "Measure analytic parallel-plane separation from normalized normals and origins, checking finite-face normal overlap.",
      implementation: "catalog-declared",
      service: "python:measure.thickness",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["a", "b"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Faces must belong to the same body instance, be planar/parallel and have normal overlap. Does not prove solid material continuity between them. The finite-face overlap check uses assembly proxies for native child-component faces only when there is exactly one matching root-context occurrence; zero or multiple matches require explicit occurrence-qualified refs with full paths. Analytic plane distance and original input context are preserved; finite-face minimum distance is only the overlap guard.",
        "Global minimum wall, curved walls, and ray-sampled thickness are unsupported.",
      ],
    },
    searchText:
      'measure.thickness measure thickness cad measure thickness Measure analytic parallel-plane separation from normalized normals and origins, checking finite-face normal overlap. a b mode tolerance angleTolerance units First face core ref. Second face core ref in same body/context. parallelPlanes only (default). Nonnegative length expression for overlap/coincidence checks; default 0.001 mm. Nonnegative angular expression below 90 deg; default 0.001 deg. mm (default), cm, m, in. a b {"a":{"kind":"face","name":"front_face"},"b":{"kind":"face","name":"back_face"}} Faces must belong to the same body instance, be planar/parallel and have normal overlap. Does not prove solid material continuity between them. The finite-face overlap check uses assembly proxies for native child-component faces only when there is exactly one matching root-context occurrence; zero or multiple matches require explicit occurrence-qualified refs with full paths. Analytic plane distance and original input context are preserved; finite-face minimum distance is only the overlap guard. Global minimum wall, curved walls, and ray-sampled thickness are unsupported. Measure analytic parallel-plane separation from normalized normals and origins, checking finite-face normal overlap.',
    example: {
      a: { kind: "face", name: "front_face" },
      b: { kind: "face", name: "back_face" },
    },
  },
  {
    item: {
      id: "measure.baseline.capture",
      kind: "operation",
      method: "measure baseline capture",
      summary:
        "Capture a durable, owned baseline of exact solid BRep bodies by role.",
      implementation: "catalog-declared",
      service: "coordinator:brep-baseline",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["bodies", "frame", "scope"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Exact temporary-BRep export/import is SDK-dependent; unavailable serializers return unsupported and never fall back to mesh.",
        "Requires the trusted broker-owned exact artifact staging binder and a saved, versioned DataFile. This captures geometry evidence; it does not prove native roundtrip until qualified in Fusion.",
        "Uses exact BRep booleans within explicit tolerances, not a proof of topology identity or physical/manufacturing acceptance.",
      ],
    },
    searchText:
      'measure.baseline.capture measure baseline capture cad measure baseline capture Capture a durable, owned baseline of exact solid BRep bodies by role. bodies frame scope workBudgetMs Nonempty array of {role,body} solid BRep refs; roles must be unique and explicit. Occurrence refs must pin a root-context occurrence/full path. Explicit coordinate frame string or {space,component} declaration matching all refs. Must be durable. Session-only object handles are not returned across SDK invocations. Optional positive integer budget in milliseconds, at most 300000; cannot interrupt an active synchronous kernel operation. bodies frame scope {"bodies":[{"role":"housing","body":{"kind":"body","name":"Housing"}}],"frame":"component local","scope":"durable"} Exact temporary-BRep export/import is SDK-dependent; unavailable serializers return unsupported and never fall back to mesh. Requires the trusted broker-owned exact artifact staging binder and a saved, versioned DataFile. This captures geometry evidence; it does not prove native roundtrip until qualified in Fusion. Uses exact BRep booleans within explicit tolerances, not a proof of topology identity or physical/manufacturing acceptance. Capture a durable, owned baseline of exact solid BRep bodies by role.',
    example: {
      bodies: [{ role: "housing", body: { kind: "body", name: "Housing" } }],
      frame: "component local",
      scope: "durable",
    },
  },
  {
    item: {
      id: "measure.baseline.inspect",
      kind: "operation",
      method: "measure baseline inspect",
      summary:
        "Inspect an owned durable exact BRep baseline manifest and verify every payload checksum.",
      implementation: "catalog-declared",
      service: "local:brep-baseline",
      prerequisites: {
        backend: ["local"],
        sdk: "none",
        cloud: "none",
        requiredInputs: ["baseline"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Requires the trusted broker-owned artifact binder and exact SDK serializer. Does not compare against current geometry or establish native roundtrip correctness.",
      ],
    },
    searchText:
      'measure.baseline.inspect measure baseline inspect cad measure baseline inspect Inspect an owned durable exact BRep baseline manifest and verify every payload checksum. baseline workBudgetMs Opaque durable baseline reference returned by measure.baseline.capture; do not edit or construct it manually. Optional positive integer budget in milliseconds, at most 300000. baseline {"baseline":{"version":1,"scope":"durable","owner":"0000000000000000000000000000000000000000000000000000000000000000","id":"example-baseline","sha256":"0000000000000000000000000000000000000000000000000000000000000000"}} Requires the trusted broker-owned artifact binder and exact SDK serializer. Does not compare against current geometry or establish native roundtrip correctness. Inspect an owned durable exact BRep baseline manifest and verify every payload checksum.',
    example: {
      baseline: {
        version: 1,
        scope: "durable",
        owner:
          "0000000000000000000000000000000000000000000000000000000000000000",
        id: "example-baseline",
        sha256:
          "0000000000000000000000000000000000000000000000000000000000000000",
      },
    },
  },
  {
    item: {
      id: "measure.baseline.compare",
      kind: "operation",
      method: "measure baseline compare",
      summary:
        "Compare many current solid BRep bodies against an owned durable exact baseline.",
      implementation: "catalog-declared",
      service: "coordinator:brep-baseline",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["baseline", "bodies", "tolerances"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Requires the trusted broker-owned exact artifact staging binder and a saved, versioned matching DataFile.",
        "Checks both A−B and B−A temporary solid differences and pose independently. Equal scalar volume is not equivalence. Kernel failures are unknown, not pass; tolerances are explicit.",
        "Exact method within tolerance is not a mathematical topology proof or native qualification.",
      ],
    },
    searchText:
      'measure.baseline.compare measure baseline compare cad measure baseline compare Compare many current solid BRep bodies against an owned durable exact baseline. baseline bodies tolerances workBudgetMs Opaque durable baseline reference from capture. Current nonempty array of {role,body} solid refs; role and body/instance identity must match the baseline. Exactly {volume,length,angle}, each a nonnegative dimensional expression. Optional positive integer budget in milliseconds, at most 300000; an active synchronous SDK call cannot be interrupted. baseline bodies tolerances {"baseline":{"version":1,"scope":"durable","owner":"0000000000000000000000000000000000000000000000000000000000000000","id":"example-baseline","sha256":"0000000000000000000000000000000000000000000000000000000000000000"},"bodies":[{"role":"housing","body":{"kind":"body","name":"Housing"}}],"tolerances":{"volume":"0.001 mm^3","length":"0.001 mm","angle":"0.001 deg"}} Requires the trusted broker-owned exact artifact staging binder and a saved, versioned matching DataFile. Checks both A−B and B−A temporary solid differences and pose independently. Equal scalar volume is not equivalence. Kernel failures are unknown, not pass; tolerances are explicit. Exact method within tolerance is not a mathematical topology proof or native qualification. Compare many current solid BRep bodies against an owned durable exact baseline.',
    example: {
      baseline: {
        version: 1,
        scope: "durable",
        owner:
          "0000000000000000000000000000000000000000000000000000000000000000",
        id: "example-baseline",
        sha256:
          "0000000000000000000000000000000000000000000000000000000000000000",
      },
      bodies: [{ role: "housing", body: { kind: "body", name: "Housing" } }],
      tolerances: {
        volume: "0.001 mm^3",
        length: "0.001 mm",
        angle: "0.001 deg",
      },
    },
  },
  {
    item: {
      id: "geometry.delta",
      kind: "operation",
      method: "geometry delta",
      summary:
        "Compute finite added and removed solid geometry and test it against allowed/protected regions.",
      implementation: "catalog-declared",
      service: "python:geometry.delta",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["before", "after", "frame"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Uses temporary solid BRep Boolean A−B and B−A; added and removed sets never cancel by scalar volume.",
        "Masks are actual finite solid unions with excluded solids; overlapping solids count once, holes/gaps remain uncovered, and protected regions fail even when they overlap allowed regions.",
        "Only positive-volume finite solid coverage is established. Zero-thickness face/edge changes, topology identity, manufacturability, and native Fusion qualification are not established.",
        "Kernel failure, stale/incomplete refs, invalid BReps, inconsistent partitions, or budget exhaustion are unknown, never an exact pass. SDK calls are indivisible and cannot be remotely cancelled.",
      ],
    },
    searchText:
      'geometry.delta geometry delta cad geometry delta Compute finite added and removed solid geometry and test it against allowed/protected regions. before after frame allowed protected operationBudget timeBudgetMs Explicit solid BRep body reference for the earlier state. Explicit solid BRep body reference for the later state. Required {space:\'assembly\'|\'component local\',component:Ref}; every reference must resolve in this exact frame. Use occurrence-qualified proxies for placed instances. Optional finite union mask {include:[solid refs],exclude?:[solid refs]}. Missing means empty; changes outside it fail. geometry.delta reports both differences regardless of control outcome. Optional finite union mask of forbidden solids, with optional exclusions. Any positive-volume added or removed overlap fails; protected takes precedence over allowed. Optional positive port-turn budget, default 256, maximum 10000. Optional deadline, default 10000 ms, maximum 300000 ms; checked between indivisible SDK turns. before after frame {"before":"BodyBefore","after":"BodyAfter","frame":{"space":"assembly","component":"root"},"allowed":{"include":["AllowedRegion"],"exclude":["Hole"]}} Uses temporary solid BRep Boolean A−B and B−A; added and removed sets never cancel by scalar volume. Masks are actual finite solid unions with excluded solids; overlapping solids count once, holes/gaps remain uncovered, and protected regions fail even when they overlap allowed regions. Only positive-volume finite solid coverage is established. Zero-thickness face/edge changes, topology identity, manufacturability, and native Fusion qualification are not established. Kernel failure, stale/incomplete refs, invalid BReps, inconsistent partitions, or budget exhaustion are unknown, never an exact pass. SDK calls are indivisible and cannot be remotely cancelled. Compute finite added and removed solid geometry and test it against allowed/protected regions.',
    example: {
      before: "BodyBefore",
      after: "BodyAfter",
      frame: { space: "assembly", component: "root" },
      allowed: { include: ["AllowedRegion"], exclude: ["Hole"] },
    },
  },
  {
    item: {
      id: "geometry.compare-region",
      kind: "operation",
      method: "geometry compare-region",
      summary:
        "Require all finite solid changes to remain inside an allowed region and outside protected regions.",
      implementation: "catalog-declared",
      service: "python:geometry.compare-region",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["before", "after", "frame", "allowed"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Uses exact temporary solid BRep Booleans for added/removed finite sets and actual finite union masks; no points/rays/samples infer coverage.",
        "A positive finite change outside allowed or inside protected fails even if opposite-direction volume cancels. Zero-thickness changes, topology identity, and physical acceptance are outside this proof.",
        "Kernel failure, stale/incomplete refs, invalid BReps, inconsistent partitions, or budget exhaustion are unknown, never a sampled/exact pass. Native Fusion qualification remains separate.",
      ],
    },
    searchText:
      'geometry.compare-region geometry compare-region cad geometry compare-region Require all finite solid changes to remain inside an allowed region and outside protected regions. before after frame allowed protected operationBudget timeBudgetMs Explicit solid BRep body reference for the earlier state. Explicit solid BRep body reference for the later state. Required {space:\'assembly\'|\'component local\',component:Ref}; all operands and masks must share it. Use occurrence-qualified proxies for exact placed instances. Required finite mask {include:[solid refs],exclude?:[solid refs]}; interpreted as Union(include) − Union(exclude). Empty include allows no changes. Optional finite forbidden mask, interpreted independently as Union(include) − Union(exclude); protected wins over overlap with allowed. Optional positive port-turn budget, default 256, maximum 10000. Optional deadline, default 10000 ms, maximum 300000 ms; kernel turns cannot be interrupted. before after frame allowed {"before":"BodyBefore","after":"BodyAfter","frame":{"space":"assembly","component":"root"},"allowed":{"include":["AllowedRegion"],"exclude":["Hole"]},"protected":{"include":["KeepOut"]}} Uses exact temporary solid BRep Booleans for added/removed finite sets and actual finite union masks; no points/rays/samples infer coverage. A positive finite change outside allowed or inside protected fails even if opposite-direction volume cancels. Zero-thickness changes, topology identity, and physical acceptance are outside this proof. Kernel failure, stale/incomplete refs, invalid BReps, inconsistent partitions, or budget exhaustion are unknown, never a sampled/exact pass. Native Fusion qualification remains separate. Require all finite solid changes to remain inside an allowed region and outside protected regions.',
    example: {
      before: "BodyBefore",
      after: "BodyAfter",
      frame: { space: "assembly", component: "root" },
      allowed: { include: ["AllowedRegion"], exclude: ["Hole"] },
      protected: { include: ["KeepOut"] },
    },
  },
  {
    item: {
      id: "check",
      kind: "operation",
      method: "check",
      summary:
        "Evaluate a scalar measurement against independently supplied dimensional acceptance bounds.",
      implementation: "catalog-declared",
      service: "python:check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["measurement"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Scalar measure operations only, excluding section/bounds. Requires min and/or max OR expected with optional tolerance (default zero); no implicit manufacturing tolerance. A passing check is not overall design acceptance.",
      ],
    },
    searchText:
      'check check cad check Evaluate a scalar measurement against independently supplied dimensional acceptance bounds. measurement min max expected tolerance id source Object {operation, data}; operation is measure.diameter/radius/distance/angle/length/area/volume/mass/thickness. Inclusive lower-bound expression with units or parameter reference. Inclusive upper-bound expression. Target expression; mutually exclusive with min/max. Nonnegative expression in matching dimensions; default zero with expected. User requirement identifier, returned as supplied. User evidence/source label, not independently verified. measurement {"id":"OD","source":"drawing","measurement":{"operation":"measure.diameter","data":{"ref":{"kind":"face","name":"cylinder_face"}}},"expected":"25 mm","tolerance":"0.1 mm"} Scalar measure operations only, excluding section/bounds. Requires min and/or max OR expected with optional tolerance (default zero); no implicit manufacturing tolerance. A passing check is not overall design acceptance. Evaluate a scalar measurement against independently supplied dimensional acceptance bounds.',
    example: {
      id: "OD",
      source: "drawing",
      measurement: {
        operation: "measure.diameter",
        data: { ref: { kind: "face", name: "cylinder_face" } },
      },
      expected: "25 mm",
      tolerance: "0.1 mm",
    },
  },
  {
    item: {
      id: "parameter.test",
      kind: "operation",
      method: "parameter test",
      summary:
        "Confirmed parameter perturbation with recompute, checks, timeline health, and finally restoration.",
      implementation: "catalog-declared",
      service: "python:parameter.test",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Legacy {parameter,expressions,checks} and v2 {cases} forms are mutually exclusive. V2 prevalidates every assignment and check before the first setter, then restores every assigned expression, recomputes, and compares timeline health after each case.",
        "V2 cases start from the original baseline. Restore failure stops later cases; primaryError and restoreErrors are separate. Budget exhaustion with required cases skipped is partial and never passed:true.",
        "timeBudgetMs schedules forward work only; the internal best-effort reserve is 1000 ms per case plus 250 ms per assignment, charged within that budget. A synchronous SDK call may return after its deadline; local finally still runs and reports budgetExceeded/actualElapsedMs. This estimate is not a transport-time guarantee.",
        "Mutates only local parameters synchronously; no save, upload, publication or asynchronous compensation. Not a transaction rollback; document may remain modified. Warnings fail sample health; text parameters are unsupported.",
      ],
    },
    searchText:
      'parameter.test parameter test cad parameter test Confirmed parameter perturbation with recompute, checks, timeline health, and finally restoration. parameter expressions cases timeBudgetMs confirm checks Legacy form: existing numeric user/model parameter core ref. Legacy form: nonempty array of compatible expression strings; dimensioned expressions require explicit units or parameter refs. V2 form: 1..1000 {id,assign:[{parameter,expression}],checks?} cases, total assignments <=10000. Each case returns to the original baseline. V2 scheduling budget, positive integer; default 180000 ms. Restoration reserve is internal, not caller-configurable. Must be true; required before any mutation in either form. Existing scalar check payloads, legacy at the top level or per v2 case; default empty. confirm {"parameter":"width","expressions":["20 mm","25 mm"],"confirm":true,"checks":[]} Legacy {parameter,expressions,checks} and v2 {cases} forms are mutually exclusive. V2 prevalidates every assignment and check before the first setter, then restores every assigned expression, recomputes, and compares timeline health after each case. V2 cases start from the original baseline. Restore failure stops later cases; primaryError and restoreErrors are separate. Budget exhaustion with required cases skipped is partial and never passed:true. timeBudgetMs schedules forward work only; the internal best-effort reserve is 1000 ms per case plus 250 ms per assignment, charged within that budget. A synchronous SDK call may return after its deadline; local finally still runs and reports budgetExceeded/actualElapsedMs. This estimate is not a transport-time guarantee. Mutates only local parameters synchronously; no save, upload, publication or asynchronous compensation. Not a transaction rollback; document may remain modified. Warnings fail sample health; text parameters are unsupported. Confirmed parameter perturbation with recompute, checks, timeline health, and finally restoration.',
    example: {
      parameter: "width",
      expressions: ["20 mm", "25 mm"],
      confirm: true,
      checks: [],
    },
  },
  {
    item: {
      id: "assembly.interference",
      kind: "operation",
      method: "assembly interference",
      summary:
        "Compute solid overlap volume using temporary-body Boolean intersection.",
      implementation: "catalog-declared",
      service: "python:assembly.interference",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["a", "b"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Two explicit solid body instances only; qualify refs with root-context occurrences (full paths for nested instances) for assembly placement. Nested native occurrence contexts are rejected. No live bodies added.",
        "Contact is zero clearance, not positive-volume interference. Kernel Boolean failure is an error, not a no-interference result. Volume mm3 and distance mm.",
      ],
    },
    searchText:
      'assembly.interference assembly interference cad assembly interference Compute solid overlap volume using temporary-body Boolean intersection. a b volumeTolerance First body core ref. Second distinct body instance core ref. Nonnegative overlap volume expression, default 0 mm^3. Does not classify intentional fits. a b {"a":{"name":"Body","occurrence":"PartA:1"},"b":{"name":"Body","occurrence":"PartB:1"}} Two explicit solid body instances only; qualify refs with root-context occurrences (full paths for nested instances) for assembly placement. Nested native occurrence contexts are rejected. No live bodies added. Contact is zero clearance, not positive-volume interference. Kernel Boolean failure is an error, not a no-interference result. Volume mm3 and distance mm. Compute solid overlap volume using temporary-body Boolean intersection.',
    example: {
      a: { name: "Body", occurrence: "PartA:1" },
      b: { name: "Body", occurrence: "PartB:1" },
    },
  },
  {
    item: {
      id: "assembly.clearance",
      kind: "operation",
      method: "assembly clearance",
      summary:
        "Check solid overlap and minimum separation against a required clearance.",
      implementation: "catalog-declared",
      service: "python:assembly.clearance",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["a", "b"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Unsigned separation, not penetration depth or axial clearance; containment is checked by Boolean overlap first.",
        "Two solid body refs only in compatible contexts. Outputs distance mm, volume mm3. Contact passes only when minimum is zero and overlap is within volumeTolerance.",
      ],
    },
    searchText:
      'assembly.clearance assembly clearance cad assembly clearance Check solid overlap and minimum separation against a required clearance. a b minimum volumeTolerance First body core ref, occurrence qualification supported. Second distinct body core ref. Nonnegative length expression; default 0 mm. Nonnegative allowed overlap volume expression; default 0 mm^3. a b {"a":"BodyA","b":"BodyB","minimum":"0.5 mm"} Unsigned separation, not penetration depth or axial clearance; containment is checked by Boolean overlap first. Two solid body refs only in compatible contexts. Outputs distance mm, volume mm3. Contact passes only when minimum is zero and overlap is within volumeTolerance. Check solid overlap and minimum separation against a required clearance.',
    example: { a: "BodyA", b: "BodyB", minimum: "0.5 mm" },
  },
  {
    item: {
      id: "assembly.motion_check",
      kind: "operation",
      method: "assembly motion_check",
      summary:
        "Check sampled translations of temporary solid geometry against explicit obstacles.",
      implementation: "catalog-declared",
      service: "python:assembly.motion_check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["moving", "obstacles", "translations"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Only sampledTranslation: independent offsets from the original pose in reported component-local or proxy assembly context.",
        "No live transforms, joint solver, rotations, contact dynamics, or continuous collision proof; collisions between samples can be missed.",
        "Bodies must be solid. Outputs translation/distance mm and overlap volume mm3.",
      ],
    },
    searchText:
      'assembly.motion_check assembly motion_check cad assembly motion_check Check sampled translations of temporary solid geometry against explicit obstacles. moving obstacles translations minimum volumeTolerance mode Explicit solid body core ref, occurrence qualification supported. Nonempty array of other solid body refs in compatible contexts. Nonempty array of [x,y,z] length expression offsets from original pose. Optional nonnegative clearance expression, default 0 mm. Allowed nonnegative overlap expression, default 0 mm^3. sampledTranslation only (default). moving obstacles translations {"moving":"BodyA","obstacles":["BodyB"],"translations":[["0 mm","0 mm","0 mm"],["0 mm","0 mm","10 mm"]],"minimum":"0.5 mm"} Only sampledTranslation: independent offsets from the original pose in reported component-local or proxy assembly context. No live transforms, joint solver, rotations, contact dynamics, or continuous collision proof; collisions between samples can be missed. Bodies must be solid. Outputs translation/distance mm and overlap volume mm3. Check sampled translations of temporary solid geometry against explicit obstacles.',
    example: {
      moving: "BodyA",
      obstacles: ["BodyB"],
      translations: [
        ["0 mm", "0 mm", "0 mm"],
        ["0 mm", "0 mm", "10 mm"],
      ],
      minimum: "0.5 mm",
    },
  },
  {
    item: {
      id: "audit",
      kind: "operation",
      method: "audit",
      summary:
        "Read full design counts, parameters, body envelopes, occurrences, and timeline health without activation.",
      implementation: "catalog-declared",
      service: "python:audit",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Same payload as snapshot. Pure read: no recompute, document activation, camera change, tags, or files. Cached state may be stale.",
        "Counts distinguish definitions from occurrences; not full topology or an acceptance certification. Body volume mm3, bounds mm; transforms and parameter values explicitly label internal units.",
      ],
    },
    searchText:
      "audit audit cad audit Read full design counts, parameters, body envelopes, occurrences, and timeline health without activation. {} Same payload as snapshot. Pure read: no recompute, document activation, camera change, tags, or files. Cached state may be stale. Counts distinguish definitions from occurrences; not full topology or an acceptance certification. Body volume mm3, bounds mm; transforms and parameter values explicitly label internal units. Read full design counts, parameters, body envelopes, occurrences, and timeline health without activation.",
    example: {},
  },
  {
    item: {
      id: "snapshot",
      kind: "operation",
      method: "snapshot",
      summary:
        "Return serializable versioned observed design evidence for a later in-memory diff.",
      implementation: "catalog-declared",
      service: "python:snapshot",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Not a saved document, transaction checkpoint, or full B-Rep geometry snapshot; no files written.",
        "Full-design scope includes definition counts, all parameters, occurrence transforms, body envelope/volume/topology counts, and timeline warnings; no activation/recompute. Units are explicit per measured field.",
      ],
    },
    searchText:
      "snapshot snapshot cad snapshot Return serializable versioned observed design evidence for a later in-memory diff. {} Not a saved document, transaction checkpoint, or full B-Rep geometry snapshot; no files written. Full-design scope includes definition counts, all parameters, occurrence transforms, body envelope/volume/topology counts, and timeline warnings; no activation/recompute. Units are explicit per measured field. Return serializable versioned observed design evidence for a later in-memory diff.",
    example: {},
  },
  {
    item: {
      id: "diff",
      kind: "operation",
      method: "diff",
      summary:
        "Compare prior snapshot JSON data with another snapshot or current observed state.",
      implementation: "catalog-declared",
      service: "python:diff",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["before"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Exact structural comparison, array order significant; unstable entity tokens ignored. Not topology equivalence or tolerant geometric comparison.",
        "Accepts data, not filenames. Example shows minimal schema-tagged data; normally pass the complete snapshot result. No files read or written.",
      ],
    },
    searchText:
      'diff diff cad diff Compare prior snapshot JSON data with another snapshot or current observed state. before after Prior snapshot object with schema fmcad.measure.snapshot.v1; pass snapshot.result, not its executor envelope. Optional snapshot object; omitted or null means current snapshot. Differences retain original field units. before {"before":{"schema":"fmcad.measure.snapshot.v1","document":{"name":"Example"}},"after":{"schema":"fmcad.measure.snapshot.v1","document":{"name":"Example"}}} Exact structural comparison, array order significant; unstable entity tokens ignored. Not topology equivalence or tolerant geometric comparison. Accepts data, not filenames. Example shows minimal schema-tagged data; normally pass the complete snapshot result. No files read or written. Compare prior snapshot JSON data with another snapshot or current observed state.',
    example: {
      before: {
        schema: "fmcad.measure.snapshot.v1",
        document: { name: "Example" },
      },
      after: {
        schema: "fmcad.measure.snapshot.v1",
        document: { name: "Example" },
      },
    },
  },
  {
    item: {
      id: "status",
      kind: "operation",
      method: "status",
      summary:
        "Return observed document modification state, counts, and timeline issues without claiming acceptance.",
      implementation: "catalog-declared",
      service: "python:status",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "acceptance is always notEvaluated. noReportedIssues means cached timeline health only, not a verified design. No metadata writes or independent accepted status.",
      ],
    },
    searchText:
      "status status cad status Return observed document modification state, counts, and timeline issues without claiming acceptance. {} acceptance is always notEvaluated. noReportedIssues means cached timeline health only, not a verified design. No metadata writes or independent accepted status. Return observed document modification state, counts, and timeline issues without claiming acceptance.",
    example: {},
  },
  {
    item: {
      id: "report",
      kind: "operation",
      method: "report",
      summary:
        "Combine observed status with newly evaluated checks and explicitly unverified user metadata.",
      implementation: "catalog-declared",
      service: "python:report",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "checkOutcome covers only supplied checks; no checks means notEvaluated. Metadata remains unverified and cannot set independent acceptance status. No files, activation, or recompute.",
      ],
    },
    searchText:
      'report report cad report Combine observed status with newly evaluated checks and explicitly unverified user metadata. checks metadata Array of check input objects, evaluated now; default empty. JSON object (not an array, scalar, or null), default {}, returned under userMetadata with metadataVerified:false, never treated as evidence of acceptance. {"checks":[{"measurement":{"operation":"measure.volume","data":{"ref":"BodyA"}},"min":"1 mm^3"}],"metadata":{"source":"user review"}} checkOutcome covers only supplied checks; no checks means notEvaluated. Metadata remains unverified and cannot set independent acceptance status. No files, activation, or recompute. Combine observed status with newly evaluated checks and explicitly unverified user metadata.',
    example: {
      checks: [
        {
          measurement: { operation: "measure.volume", data: { ref: "BodyA" } },
          min: "1 mm^3",
        },
      ],
      metadata: { source: "user review" },
    },
  },
  {
    item: {
      id: "mechanism.couple",
      kind: "operation",
      method: "mechanism couple",
      summary:
        "Evaluate a mechanism coupling (signed rotational ratio or screw lead plus zero phase) into an explicit unwrapped track; angles may exceed 360 degrees. Does not create or infer a native MotionLink.",
      implementation: "catalog-declared",
      service: "python:mechanism.couple",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "coupling", "driverRange"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Gear ratio and screw lead are distinct relationships; a disconnected follower is independent and engagement is never assumed.",
        "This operation returns mathematical expectations only; it never creates or infers a native MotionLink.",
      ],
    },
    searchText:
      'mechanism.couple mechanism couple cad mechanism couple Evaluate a mechanism coupling (signed rotational ratio or screw lead plus zero phase) into an explicit unwrapped track; angles may exceed 360 degrees. Does not create or infer a native MotionLink. schemaVersion frame coupling driverRange samples drivenMeasured tolerance representation Required integer 1. Required component. Coupling descriptor {type:rotation|screw, ratio? or driverTeeth/drivenTeeth/external?, lead?, zeroPhase?, drivenZero?}. rotation: signed ratio or gear teeth (external flips sign). screw: lead length per revolution. Required {from,to} angle expressions for the evaluated driver track; may span more than 360 deg. Optional integer 2..100000, default 16. Optional array of driven values, one per sample, to compute residuals. Optional coupling tolerance (angle for rotation, length for screw). explicit (default); native is refused because this operation only evaluates mathematics. Use mechanism.motion-link.create for native authoring. schemaVersion frame coupling driverRange {"schemaVersion":1,"frame":"component","coupling":{"type":"rotation","driverTeeth":20,"drivenTeeth":40,"external":true,"zeroPhase":"0 deg"},"driverRange":{"from":"0 deg","to":"720 deg"},"samples":16} Gear ratio and screw lead are distinct relationships; a disconnected follower is independent and engagement is never assumed. This operation returns mathematical expectations only; it never creates or infers a native MotionLink. Evaluate a mechanism coupling (signed rotational ratio or screw lead plus zero phase) into an explicit unwrapped track; angles may exceed 360 degrees. Does not create or infer a native MotionLink.',
    example: {
      schemaVersion: 1,
      frame: "component",
      coupling: {
        type: "rotation",
        driverTeeth: 20,
        drivenTeeth: 40,
        external: true,
        zeroPhase: "0 deg",
      },
      driverRange: { from: "0 deg", to: "720 deg" },
      samples: 16,
    },
  },
  {
    item: {
      id: "mechanism.inspect",
      kind: "operation",
      method: "mechanism inspect",
      summary:
        "Inspect a coupling against actual driver/driven values and report the residual and engagement.",
      implementation: "catalog-declared",
      service: "python:mechanism.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "schemaVersion",
          "frame",
          "coupling",
          "driverValue",
          "drivenValue",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Actual values are caller-supplied; read joint values through joint.inspect and pass them in for a full native check.",
      ],
    },
    searchText:
      'mechanism.inspect mechanism inspect cad mechanism inspect Inspect a coupling against actual driver/driven values and report the residual and engagement. schemaVersion frame coupling driverValue drivenValue tolerance Required integer 1. Required component. Coupling descriptor as mechanism.couple. Actual driver value angle expression. Actual driven value (angle for rotation, length for screw). Optional engagement tolerance. schemaVersion frame coupling driverValue drivenValue {"schemaVersion":1,"frame":"component","coupling":{"type":"rotation","ratio":-0.5,"zeroPhase":"0 deg"},"driverValue":"90 deg","drivenValue":"-45 deg","tolerance":"0.01 deg"} Actual values are caller-supplied; read joint values through joint.inspect and pass them in for a full native check. Inspect a coupling against actual driver/driven values and report the residual and engagement.',
    example: {
      schemaVersion: 1,
      frame: "component",
      coupling: { type: "rotation", ratio: -0.5, zeroPhase: "0 deg" },
      driverValue: "90 deg",
      drivenValue: "-45 deg",
      tolerance: "0.01 deg",
    },
  },
  {
    item: {
      id: "mechanism.stop-check",
      kind: "operation",
      method: "mechanism stop-check",
      summary:
        "Check mechanism stops: program limit versus physical stop, engagement through the hard stop, stop-surface margins and sensor window placement.",
      implementation: "catalog-declared",
      service: "python:mechanism.stop-check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "coupling"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Program limit is a distinct limit, never a substitute for a physical stop; missing declared limits are unknown, not pass.",
      ],
    },
    searchText:
      'mechanism.stop-check mechanism stop-check cad mechanism stop-check Check mechanism stops: program limit versus physical stop, engagement through the hard stop, stop-surface margins and sensor window placement. schemaVersion frame coupling limits stopSurfaces sensorWindow engagement tolerance lengthTolerance driverValue drivenValue Required integer 1. Required component. Coupling descriptor as mechanism.couple. Optional {working?:{min,max}, hard?:{max}, program?:{max}} angle expressions. Optional array of {ref?, clearance} physical stop evidence. Optional {from,to} angle expressions. Optional engagement descriptor; a mechanical counter keeps engagement through the hard stop. Optional coupling tolerance (angle for rotation, length for screw), default 0.01. Optional length tolerance for stop-surface margins, default 0 mm. Optional driver value at the hard stop. Optional driven value at the hard stop. schemaVersion frame coupling {"schemaVersion":1,"frame":"component","coupling":{"type":"rotation","ratio":-0.5},"limits":{"working":{"min":"0 deg","max":"200 deg"},"program":{"max":"180 deg"},"hard":{"max":"200 deg"}},"stopSurfaces":[{"clearance":"0.2 mm"}],"sensorWindow":{"from":"0 deg","to":"170 deg"},"tolerance":"0.01 deg","driverValue":"200 deg","drivenValue":"-100 deg"} Program limit is a distinct limit, never a substitute for a physical stop; missing declared limits are unknown, not pass. Check mechanism stops: program limit versus physical stop, engagement through the hard stop, stop-surface margins and sensor window placement.',
    example: {
      schemaVersion: 1,
      frame: "component",
      coupling: { type: "rotation", ratio: -0.5 },
      limits: {
        working: { min: "0 deg", max: "200 deg" },
        program: { max: "180 deg" },
        hard: { max: "200 deg" },
      },
      stopSurfaces: [{ clearance: "0.2 mm" }],
      sensorWindow: { from: "0 deg", to: "170 deg" },
      tolerance: "0.01 deg",
      driverValue: "200 deg",
      drivenValue: "-100 deg",
    },
  },
  {
    item: {
      id: "mechanism.motion-link.create",
      kind: "operation",
      method: "mechanism motion-link create",
      summary:
        "Create and read back a real revolute-to-revolute MotionLink between explicitly referenced native joints; this mutation does not qualify solver behavior.",
      implementation: "catalog-declared",
      service: "python:mechanism.motion-link.create",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "schemaVersion",
          "frame",
          "confirm",
          "jointOne",
          "jointTwo",
          "valueOne",
          "valueTwo",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Uses Autodesk's documented MotionLinks.createInput/add API. Only native revolute-to-revolute links are supported by this operation.",
        "Does not move joints or occurrences, set followers, calculate a ratio/phase, or claim actual solver behavior. Run mechanism.drive-test separately against the created link.",
        "Creation is a model mutation and is not rolled back if post-create readback fails. Do not blindly retry an uncertain result; inspect the pinned document first.",
      ],
    },
    searchText:
      'mechanism.motion-link.create mechanism motion-link create cad mechanism motion-link create Create and read back a real revolute-to-revolute MotionLink between explicitly referenced native joints; this mutation does not qualify solver behavior. schemaVersion frame confirm jointOne jointTwo valueOne valueTwo isReversed Required integer 1. Required component. Required true; this operation creates and modifies a native MotionLink in the exact pinned document. Exact unsuppressed native Joint/AsBuiltJoint reference; must expose revolute rotation motion and belong to the pinned design. A distinct exact unsuppressed native Joint/AsBuiltJoint reference; must expose revolute rotation motion and belong to the pinned design. Required positive finite angle expression for MotionLinkInput.valueOne. Required positive finite angle expression for MotionLinkInput.valueTwo. Optional strict boolean, default false, passed to the native MotionLinkInput. schemaVersion frame confirm jointOne jointTwo valueOne valueTwo {"schemaVersion":1,"frame":"component","confirm":true,"jointOne":{"kind":"joint","name":"Driver"},"jointTwo":{"kind":"joint","name":"Follower"},"valueOne":"1 rad","valueTwo":"1 rad","isReversed":false} Uses Autodesk\'s documented MotionLinks.createInput/add API. Only native revolute-to-revolute links are supported by this operation. Does not move joints or occurrences, set followers, calculate a ratio/phase, or claim actual solver behavior. Run mechanism.drive-test separately against the created link. Creation is a model mutation and is not rolled back if post-create readback fails. Do not blindly retry an uncertain result; inspect the pinned document first. Create and read back a real revolute-to-revolute MotionLink between explicitly referenced native joints; this mutation does not qualify solver behavior.',
    example: {
      schemaVersion: 1,
      frame: "component",
      confirm: true,
      jointOne: { kind: "joint", name: "Driver" },
      jointTwo: { kind: "joint", name: "Follower" },
      valueOne: "1 rad",
      valueTwo: "1 rad",
      isReversed: false,
    },
  },
  {
    item: {
      id: "mechanism.drive-test",
      kind: "operation",
      method: "mechanism drive-test",
      summary:
        "Measure follower response while driving only one native driver over bounded waypoints; mathematical tracks are expectations, not solver or native-capability proof.",
      implementation: "catalog-declared",
      service: "python:mechanism.drive-test",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "schemaVersion",
          "confirm",
          "driver",
          "waypoints",
          "followers",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The commanded mathematical track, sampled actual joint/transform readback, and native capability are separate evidence. Passing samples do not qualify a native MotionLink or solver relationship; nativeCapability remains unknown and qualified:false.",
        "Only the driver is commanded, including restore. Followers and transforms are observed only. Capture is independently read back after the restore attempt; failure or unavailable readback is explicit.",
        "Angular phase is locally unwrapped from consecutive measured values, never fitted to expected phase. Whole turns aliased between samples cannot be detected; increments at or above pi/2 are rejected.",
        "Sampling is bounded and kinematic only; it does not prove continuous motion, contact, collision, dynamics, or physical performance. Cancellation is cooperative; synchronous native calls cannot be remotely interrupted.",
        "Offline fake-solver tests are not native Fusion qualification. Real positive/negative synthetic-document tests and restore-failure qualification require separate explicit approval.",
      ],
    },
    searchText:
      'mechanism.drive-test mechanism drive-test cad mechanism drive-test Measure follower response while driving only one native driver over bounded waypoints; mathematical tracks are expectations, not solver or native-capability proof. schemaVersion confirm driver waypoints followers budgetSeconds driverTolerance restoreTolerance Required integer 1. Required true; this operation commands the driver joint and requires explicit confirmation. Existing native rotational Joint/AsBuiltJoint reference. It is the only joint that may be commanded. Required 2..240 absolute driver angles in radians. Adjacent steps must be < pi/2; the captured starting angle must be near the first point. The driver and expected follower excursions must exceed their tolerances. Required 1..32 distinct unsuppressed Joint/AsBuiltJoint observations [{joint,coordinate:rotation|slide,ratio,phase,tolerance}]. Rotation is radians with ratio rad/rad; slide is cm with ratio cm/rad. Followers are read only and never set to expected values. Optional cooperative sampling budget, default 10 and maximum 30 seconds. Synchronous SDK work cannot be hard-interrupted; cleanup has a separate bounded operation count. Optional positive radian tolerance, default 1e-7 and maximum 0.01. Optional positive tolerance for pose readback, default 1e-7 and maximum 0.001 (native units). schemaVersion confirm driver waypoints followers {"schemaVersion":1,"confirm":true,"driver":{"kind":"joint","name":"Driver"},"waypoints":[0.02,0.04,0.06],"followers":[{"joint":{"kind":"joint","name":"Follower"},"coordinate":"rotation","ratio":-2,"phase":0.3,"tolerance":0.000001}],"budgetSeconds":10,"driverTolerance":1e-7,"restoreTolerance":1e-7} The commanded mathematical track, sampled actual joint/transform readback, and native capability are separate evidence. Passing samples do not qualify a native MotionLink or solver relationship; nativeCapability remains unknown and qualified:false. Only the driver is commanded, including restore. Followers and transforms are observed only. Capture is independently read back after the restore attempt; failure or unavailable readback is explicit. Angular phase is locally unwrapped from consecutive measured values, never fitted to expected phase. Whole turns aliased between samples cannot be detected; increments at or above pi/2 are rejected. Sampling is bounded and kinematic only; it does not prove continuous motion, contact, collision, dynamics, or physical performance. Cancellation is cooperative; synchronous native calls cannot be remotely interrupted. Offline fake-solver tests are not native Fusion qualification. Real positive/negative synthetic-document tests and restore-failure qualification require separate explicit approval. Measure follower response while driving only one native driver over bounded waypoints; mathematical tracks are expectations, not solver or native-capability proof.',
    example: {
      schemaVersion: 1,
      confirm: true,
      driver: { kind: "joint", name: "Driver" },
      waypoints: [0.02, 0.04, 0.06],
      followers: [
        {
          joint: { kind: "joint", name: "Follower" },
          coordinate: "rotation",
          ratio: -2,
          phase: 0.3,
          tolerance: 0.000001,
        },
      ],
      budgetSeconds: 10,
      driverTolerance: 1e-7,
      restoreTolerance: 1e-7,
    },
  },
  {
    item: {
      id: "sketch.create",
      kind: "operation",
      method: "sketch create",
      summary:
        "Create an empty sketch on an explicit plane or planar face in the selected component.",
      implementation: "catalog-declared",
      service: "python:sketch.create",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "plane"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Uses Sketches.addWithoutEdges; face edges are not automatically projected. No base-feature sketches.",
      ],
    },
    searchText:
      'sketch.create sketch create cad sketch create Create an empty sketch on an explicit plane or planar face in the selected component. name plane occurrence Sketch name. Origin XY/XZ/YZ or plane/planar face reference. Optional creation occurrence for a plane in another component. name plane {"name":"Section","plane":"XY"} Uses Sketches.addWithoutEdges; face edges are not automatically projected. No base-feature sketches. Create an empty sketch on an explicit plane or planar face in the selected component.',
    example: { name: "Section", plane: "XY" },
  },
  {
    item: {
      id: "sketch.inspect",
      kind: "operation",
      method: "sketch inspect",
      summary:
        "Inspect sketch geometry, dimensions, constraints, and explicit profile selectors.",
      implementation: "catalog-declared",
      service: "python:sketch.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sketch"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Profile indices are zero-based and topology-dependent; inspect again after edits. No solver recompute or document activation.",
      ],
    },
    searchText:
      'sketch.inspect sketch inspect cad sketch inspect Inspect sketch geometry, dimensions, constraints, and explicit profile selectors. sketch Unique sketch name or reference. sketch {"sketch":"Section"} Profile indices are zero-based and topology-dependent; inspect again after edits. No solver recompute or document activation. Inspect sketch geometry, dimensions, constraints, and explicit profile selectors.',
    example: { sketch: "Section" },
  },
  {
    item: {
      id: "sketch.edit",
      kind: "operation",
      method: "sketch edit",
      summary:
        "Rename/show a sketch, set construction/fixed geometry, or delete selected sketch entities.",
      implementation: "catalog-declared",
      service: "python:sketch.edit",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sketch"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No arbitrary property assignment, trim, extend, or sketch-plane replacement. Edits honor the Fusion constraint solver; deletion can remove dependent constraints.",
      ],
    },
    searchText:
      'sketch.edit sketch edit cad sketch edit Rename/show a sketch, set construction/fixed geometry, or delete selected sketch entities. sketch name visible entities construction fixed delete confirm movePoints dimensions frame Sketch reference. New sketch name. Boolean visibility. Nonempty array of sketch entity references for geometry edits. Boolean; curves only. Boolean fix/unfix geometry. Boolean; deletes selected entities, cannot combine with fixed/construction. Must be true for deletion. GM06 [{point: reference or endpoint selector,to: [x,y,0]}], expression coordinates; respects solver, rejects fixed/reference/fully constrained points. Returns before/after and conflicts. Cannot combine with legacy edit fields. GM06 [{dimension: native driving dimension ref,expression}]; supports both ellipse radii. Cannot combine with legacy edit fields. GM06 edits: sketch (default), including sketches on XZ/YZ. sketch {"sketch":"Section","entities":[{"token":"curve-token"}],"construction":true} No arbitrary property assignment, trim, extend, or sketch-plane replacement. Edits honor the Fusion constraint solver; deletion can remove dependent constraints. Rename/show a sketch, set construction/fixed geometry, or delete selected sketch entities.',
    example: {
      sketch: "Section",
      entities: [{ token: "curve-token" }],
      construction: true,
    },
  },
  {
    item: {
      id: "sketch.geometry",
      kind: "operation",
      method: "sketch geometry",
      summary:
        "Add points, lines, circles, arcs, rectangles, fitted splines, or exact cubic Bezier curves from expression coordinates.",
      implementation: "catalog-declared",
      service: "python:sketch.geometry",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sketch", "geometry"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Geometry coordinates/radii are evaluated at creation; use explicit driving dimensions for editable bindings. Bezier imports an exact nonrational degree-3 curve with knots [0,0,0,0,1,1,1,1] as an intrinsically fixed SketchFixedSpline. No generalized NURBS, conics, editable control-point splines or slots. See docs/GM06.md for ellipse API evidence and open native checks.",
        "Returns entities plus refs keyed by supplied names; rectangle names map to four refs, bezier names to one ref. Names are response labels, not persistent aliases. Batch operations are not atomic.",
      ],
    },
    searchText:
      'sketch.geometry sketch geometry cad sketch geometry Add points, lines, circles, arcs, rectangles, fitted splines, or exact cubic Bezier curves from expression coordinates. sketch geometry frame inferencePolicy Sketch reference. Nonempty array: point {point}; line/rectangle {start,end}; circle {center,radius}; ellipse {center,majorRadius,minorRadius,angle?} or {center,majorAxisPoint,minorAxisPoint}; arc {center,start,sweep}; arc3 {start,through,end}; spline {points} (at least two); bezier {controlPoints} (four). Requires type; optional name, construction, fixed. Points are three length expressions. Ellipse endpoints must be perpendicular with major radius > minor radius > 0; radii are not full axis lengths. Bezier is intrinsically fixed; fixed:false is rejected before any add. sketch (default): local coordinates; GM06 ellipses are planar XY, support plane may be XZ/YZ. explicit (default) or native. Preserve native primitive constraints, add no guessed relations, never alter global preferences. Review extra relations using dimension-plan. sketch geometry {"sketch":"Section","geometry":[{"type":"circle","name":"rim","center":["0 mm","0 mm","0 mm"],"radius":"20 mm"}]} Geometry coordinates/radii are evaluated at creation; use explicit driving dimensions for editable bindings. Bezier imports an exact nonrational degree-3 curve with knots [0,0,0,0,1,1,1,1] as an intrinsically fixed SketchFixedSpline. No generalized NURBS, conics, editable control-point splines or slots. See docs/GM06.md for ellipse API evidence and open native checks. Returns entities plus refs keyed by supplied names; rectangle names map to four refs, bezier names to one ref. Names are response labels, not persistent aliases. Batch operations are not atomic. Add points, lines, circles, arcs, rectangles, fitted splines, or exact cubic Bezier curves from expression coordinates.',
    example: {
      sketch: "Section",
      geometry: [
        {
          type: "circle",
          name: "rim",
          center: ["0 mm", "0 mm", "0 mm"],
          radius: "20 mm",
        },
      ],
    },
  },
  {
    item: {
      id: "sketch.constrain",
      kind: "operation",
      method: "sketch constrain",
      summary:
        "Apply an explicit geometric constraint to selected sketch entities.",
      implementation: "catalog-declared",
      service: "python:sketch.constrain",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sketch", "type", "entities"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Entities must belong to the selected sketch. Fixed geometry uses sketch.edit. Solver conflicts propagate as errors; no automatic constraint removal.",
      ],
    },
    searchText:
      'sketch.constrain sketch constrain cad sketch constrain Apply an explicit geometric constraint to selected sketch entities. sketch type entities Sketch reference. coincident, collinear, concentric, midpoint, parallel, perpendicular, horizontal, vertical, horizontalPoints, verticalPoints, tangent, smooth, equal, symmetry. Ordered refs. Horizontal/vertical: one line; symmetry: two like entities then axis line; midpoint: point then line; perpendicular: line then curve; coincident: point then point/curve; other constraints: two compatible entities. Point endpoints can be {entity: curveRef, point: start|end|center}. sketch type entities {"sketch":"Section","type":"horizontal","entities":[{"token":"line-token"}]} Entities must belong to the selected sketch. Fixed geometry uses sketch.edit. Solver conflicts propagate as errors; no automatic constraint removal. Apply an explicit geometric constraint to selected sketch entities.',
    example: {
      sketch: "Section",
      type: "horizontal",
      entities: [{ token: "line-token" }],
    },
  },
  {
    item: {
      id: "sketch.dimension",
      kind: "operation",
      method: "sketch dimension",
      summary:
        "Create driving or driven linear, angular, radial, or diameter dimensions.",
      implementation: "catalog-declared",
      service: "python:sketch.dimension",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sketch", "type", "entities", "text"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Uses separate native ellipse major/minor radius dimension classes, not circle diameter dimensions. No offset-curve or spline dimensions. Fusion solver failures propagate; no constraint deletion. dimension-plan/apply supplies reviewed proposals.",
      ],
    },
    searchText:
      'sketch.dimension sketch dimension cad sketch dimension Create driving or driven linear, angular, radial, or diameter dimensions. sketch type entities text expression driving orientation Sketch reference. distance, angle, radius, diameter, majorRadius, minorRadius. distance: two points; angle: two lines; radius/diameter: one arc/circle; majorRadius/minorRadius: one ellipse. Endpoint selectors {entity: ref,point: start|end|center}. Build returns ellipse.majorAxis/minorAxis line refs for orientation dimensions. Three length expressions in sketch coordinates; angular text location selects the quadrant. Required length/angle expression for driving dimensions; prohibited for driven dimensions. Linear distances are positive unsigned values; use sketch.build positions for signed coordinates through zero. Boolean, default true. Distance only: aligned (default), horizontal, vertical. sketch type entities text {"sketch":"Section","type":"diameter","entities":[{"token":"circle-token"}],"text":["25 mm","25 mm","0 mm"],"expression":"40 mm"} Uses separate native ellipse major/minor radius dimension classes, not circle diameter dimensions. No offset-curve or spline dimensions. Fusion solver failures propagate; no constraint deletion. dimension-plan/apply supplies reviewed proposals. Create driving or driven linear, angular, radial, or diameter dimensions.',
    example: {
      sketch: "Section",
      type: "diameter",
      entities: [{ token: "circle-token" }],
      text: ["25 mm", "25 mm", "0 mm"],
      expression: "40 mm",
    },
  },
  {
    item: {
      id: "sketch.project",
      kind: "operation",
      method: "sketch project",
      summary:
        "Project selected geometry to a sketch with optional parametric linkage.",
      implementation: "catalog-declared",
      service: "python:sketch.project",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sketch", "entities"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Uses Sketch.project2; no intersection, project-to-surface, or closest-point projection modes. Requires a Fusion version exposing project2.",
      ],
    },
    searchText:
      'sketch.project sketch project cad sketch project Project selected geometry to a sketch with optional parametric linkage. sketch entities linked Target sketch reference. Refs to supported curves, points, edges, vertices, faces, bodies, or construction geometry. Boolean, default true; false creates independent projected geometry. sketch entities {"sketch":"Section","entities":[{"token":"edge-token"}],"linked":true} Uses Sketch.project2; no intersection, project-to-surface, or closest-point projection modes. Requires a Fusion version exposing project2. Project selected geometry to a sketch with optional parametric linkage.',
    example: {
      sketch: "Section",
      entities: [{ token: "edge-token" }],
      linked: true,
    },
  },
  {
    item: {
      id: "sketch.offset",
      kind: "operation",
      method: "sketch offset",
      summary:
        "Create an expression-driven offset constraint and return its child curves.",
      implementation: "catalog-declared",
      service: "python:sketch.offset",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sketch", "entities", "distance"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Uses createOffsetInput/addOffset2, not retired Sketch.offset. Single-sided offsets only; no end-cap selection or automatic chain discovery. Requires the current offset-constraint API.",
      ],
    },
    searchText:
      'sketch.offset sketch offset cad sketch offset Create an expression-driven offset constraint and return its child curves. sketch entities distance Sketch reference. Ordered end-connected sketch curve references. Signed length expression. Positive is right of curve flow; circles flow counterclockwise, positive offsets outward. sketch entities distance {"sketch":"Section","entities":[{"token":"circle-token"}],"distance":"2 mm"} Uses createOffsetInput/addOffset2, not retired Sketch.offset. Single-sided offsets only; no end-cap selection or automatic chain discovery. Requires the current offset-constraint API. Create an expression-driven offset constraint and return its child curves.',
    example: {
      sketch: "Section",
      entities: [{ token: "circle-token" }],
      distance: "2 mm",
    },
  },
  {
    item: {
      id: "sketch.mirror",
      kind: "operation",
      method: "sketch mirror",
      summary:
        "Reflect planar sketch primitives about a sketch line and add symmetry constraints.",
      implementation: "catalog-declared",
      service: "python:sketch.mirror",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sketch", "entities", "line"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Only sketch-XY primitives; no spline/ellipse or 3D mirror. Construction status is preserved; source dimensions and other constraints are not copied. Reflection creates primitives plus native symmetry constraints, not a mirror-pattern object.",
      ],
    },
    searchText:
      'sketch.mirror sketch mirror cad sketch mirror Reflect planar sketch primitives about a sketch line and add symmetry constraints. sketch entities line Sketch reference. Points, lines, circles, or arcs to mirror. Nonzero sketch line defining the symmetry axis. sketch entities line {"sketch":"Section","entities":[{"token":"circle-token"}],"line":{"token":"axis-line-token"}} Only sketch-XY primitives; no spline/ellipse or 3D mirror. Construction status is preserved; source dimensions and other constraints are not copied. Reflection creates primitives plus native symmetry constraints, not a mirror-pattern object. Reflect planar sketch primitives about a sketch line and add symmetry constraints.',
    example: {
      sketch: "Section",
      entities: [{ token: "circle-token" }],
      line: { token: "axis-line-token" },
    },
  },
  {
    item: {
      id: "sketch.pattern",
      kind: "operation",
      method: "sketch pattern",
      summary:
        "Create a native circular or rectangular sketch pattern constraint.",
      implementation: "catalog-declared",
      service: "python:sketch.pattern",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sketch", "type", "entities", "quantity"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No instance suppression or symmetric sketch patterns. Requires native sketch pattern-constraint API. Return is the pattern constraint; sketch.inspect lists generated geometry.",
      ],
    },
    searchText:
      'sketch.pattern sketch pattern cad sketch pattern Create a native circular or rectangular sketch pattern constraint. sketch type entities quantity center angle direction distance distanceType quantityTwo distanceTwo directionTwo Sketch reference. circular or rectangular. Sketch point/curve refs from this sketch. Positive integer or unitless parameter expression, including the seed. Required sketch point ref for circular patterns. Circular total angle expression, default 360 deg. Rectangular first direction sketch line; omitted uses sketch X. Required rectangular length expression. spacing (default) or extent; rectangular only. Optional second-direction quantity, requires distanceTwo. Second-direction length expression. Optional second sketch line; omitted is perpendicular to first direction. sketch type entities quantity {"sketch":"Section","type":"rectangular","entities":[{"token":"circle-token"}],"quantity":4,"distance":"15 mm"} No instance suppression or symmetric sketch patterns. Requires native sketch pattern-constraint API. Return is the pattern constraint; sketch.inspect lists generated geometry. Create a native circular or rectangular sketch pattern constraint.',
    example: {
      sketch: "Section",
      type: "rectangular",
      entities: [{ token: "circle-token" }],
      quantity: 4,
      distance: "15 mm",
    },
  },
  {
    item: {
      id: "sketch.check",
      kind: "operation",
      method: "sketch check",
      summary:
        "Report sketch constraint completeness, profile count, and native feature health.",
      implementation: "catalog-declared",
      service: "python:sketch.check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sketch"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Reads existing solver state only. Underconstrained lists curves, not a DOF count. Profile count is not a proof of no gaps, duplicates, self-intersections, or manufacturability.",
      ],
    },
    searchText:
      'sketch.check sketch check cad sketch check Report sketch constraint completeness, profile count, and native feature health. sketch Sketch reference. sketch {"sketch":"Section"} Reads existing solver state only. Underconstrained lists curves, not a DOF count. Profile count is not a proof of no gaps, duplicates, self-intersections, or manufacturability. Report sketch constraint completeness, profile count, and native feature health.',
    example: { sketch: "Section" },
  },
  {
    item: {
      id: "path.create",
      kind: "operation",
      method: "path create",
      summary:
        "Validate connected curves as a Fusion Path and return a reusable curve-reference descriptor.",
      implementation: "catalog-declared",
      service: "python:path.create",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["curves"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Fusion Path is transient, not a timeline feature. No model mutation, activation, or created-list entry. Native curves use their owning component's Features.createPath; returned refs remain native and component-local even if Fusion contextualizes path entries. Explicit proxy requests retain their exact occurrence context. The descriptor frame is carried by each curve ref's component and optional occurrence. All curves must share one component and occurrence context; mixed native/proxy or cross-occurrence paths are rejected. Pass the returned path object into sweep/path-pattern or path.inspect; names alone do not resolve paths. No disconnected or branched paths. connected chaining is sketch-curves only; edges support explicit lists or tangent chaining.",
      ],
    },
    searchText:
      'path.create path create cad path create Validate connected curves as a Fusion Path and return a reusable curve-reference descriptor. curves chain name kind Nonempty curve/edge reference array. none (default), connected, or tangent. Automatic chaining requires one seed. Optional descriptor label, not a persistent entity alias. Optional path marker when reusing a returned descriptor. curves {"name":"SweepPath","curves":[{"token":"path-curve-token"}],"chain":"connected"} Fusion Path is transient, not a timeline feature. No model mutation, activation, or created-list entry. Native curves use their owning component\'s Features.createPath; returned refs remain native and component-local even if Fusion contextualizes path entries. Explicit proxy requests retain their exact occurrence context. The descriptor frame is carried by each curve ref\'s component and optional occurrence. All curves must share one component and occurrence context; mixed native/proxy or cross-occurrence paths are rejected. Pass the returned path object into sweep/path-pattern or path.inspect; names alone do not resolve paths. No disconnected or branched paths. connected chaining is sketch-curves only; edges support explicit lists or tangent chaining. Validate connected curves as a Fusion Path and return a reusable curve-reference descriptor.',
    example: {
      name: "SweepPath",
      curves: [{ token: "path-curve-token" }],
      chain: "connected",
    },
  },
  {
    item: {
      id: "path.inspect",
      kind: "operation",
      method: "path inspect",
      summary:
        "Resolve a curve-based path descriptor and report ordered curves, closure, and count.",
      implementation: "catalog-declared",
      service: "python:path.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["curves"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Reconstructs a transient Path without model mutation or activation, using the native owning component or exact explicit proxy context. Returned curve refs preserve that frame: native requests remain component-local; explicit proxy requests retain their occurrence. Curves must share one component and occurrence context; no occurrence is inferred for native curves. Does not inspect partial paths from an existing sweep feature. connected chaining is sketch-curves only; edges support explicit lists or tangent chaining.",
      ],
    },
    searchText:
      'path.inspect path inspect cad path inspect Resolve a curve-based path descriptor and report ordered curves, closure, and count. curves chain name kind Curve/edge refs, or fields of the path descriptor from path.create. none, connected, tangent; chaining requires one seed. Optional descriptor label. Optional path marker. curves {"curves":[{"token":"path-curve-token"}],"chain":"none"} Reconstructs a transient Path without model mutation or activation, using the native owning component or exact explicit proxy context. Returned curve refs preserve that frame: native requests remain component-local; explicit proxy requests retain their occurrence. Curves must share one component and occurrence context; no occurrence is inferred for native curves. Does not inspect partial paths from an existing sweep feature. connected chaining is sketch-curves only; edges support explicit lists or tangent chaining. Resolve a curve-based path descriptor and report ordered curves, closure, and count.',
    example: { curves: [{ token: "path-curve-token" }], chain: "none" },
  },
  {
    item: {
      id: "model.extrude",
      kind: "operation",
      method: "model extrude",
      summary:
        "Extrude one profile or a native co-planar profile collection by distance, through all, or to a referenced target.",
      implementation: "catalog-declared",
      service: "python:model.extrude",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No independent two-sided extents or thin extrudes. toEntity constructor scope is construction planes and faces; no body/vertex target or ambiguous-target direction hint. Through-all is one-sided; Fusion validates finite geometry and operation compatibility. Profiles must be re-inspected after topology changes. Native input geometry in the selected component only; cross-occurrence creation is not exposed. Multi-profile inputs require exact coplanarity. With profiles input, result.profileRefs follows caller input order, profileCount and bodyCount report observed cardinalities, bodies contains native body identity refs, and profileBodyMapping.status is unavailable because Fusion exposes no stable per-profile body association. Do not infer profile identity from bodies array positions. Kernel failures after add may leave partial changes; inspect before retry. Does not delete source inputs.",
      ],
    },
    searchText:
      'model.extrude model extrude cad model extrude extrude Extrude one profile or a native co-planar profile collection by distance, through all, or to a referenced target. profile profiles extent distance target offset startOffset direction symmetric taper operation solid participants name Single Profile, planar BRepFace, or SDK-supported SketchText ref; exactly one of profile/profiles is required. Profile selector: {kind:profile,sketch:SketchRef,index:nonnegative integer}; alternatively loopCount:positive integer selects one matching profile and is exclusive with index. Omitting both requires exactly one profile. Alternative to profile: nonempty ordered array of Profile, planar BRepFace, or SDK-supported SketchText refs. Each selector uses index or loopCount. Every ref must resolve in the selected native component; all definitions must be co-planar. Duplicates, proxies, mixed owners/contexts, and unsupported profile types are rejected before feature input creation. distance (default), throughAll, or toEntity. Length expression required only for distance extent; symmetric mode uses the full length. Unit strings or dimensional parameter expressions are accepted. ConstructionPlane or planar BRepFace ref required only for toEntity. Connected-face chaining is disabled. Signed toEntity target offset length expression, default 0 mm; prohibited for other extents. Signed profile-plane offset length expression, one-sided only; positive follows profile-plane Z, independently of direction. positive (default) or negative relative to profile normal; one-sided only, not an entity ref. Boolean, default false; distance extent only, cannot combine with direction or startOffset. Angle expression, default 0 deg. newBody (default), join, cut, intersect. Boolean, default true. Optional explicit native body refs for cut/intersect only; otherwise Fusion infers participants. Supplied bodies must be owned by the selected component and contain no occurrence proxies. Optional feature name. {"name":"Base","profile":{"kind":"profile","sketch":"Section","index":0},"distance":"10 mm","operation":"newBody"} No independent two-sided extents or thin extrudes. toEntity constructor scope is construction planes and faces; no body/vertex target or ambiguous-target direction hint. Through-all is one-sided; Fusion validates finite geometry and operation compatibility. Profiles must be re-inspected after topology changes. Native input geometry in the selected component only; cross-occurrence creation is not exposed. Multi-profile inputs require exact coplanarity. With profiles input, result.profileRefs follows caller input order, profileCount and bodyCount report observed cardinalities, bodies contains native body identity refs, and profileBodyMapping.status is unavailable because Fusion exposes no stable per-profile body association. Do not infer profile identity from bodies array positions. Kernel failures after add may leave partial changes; inspect before retry. Does not delete source inputs. Extrude one profile or a native co-planar profile collection by distance, through all, or to a referenced target.',
    example: {
      name: "Base",
      profile: { kind: "profile", sketch: "Section", index: 0 },
      distance: "10 mm",
      operation: "newBody",
    },
  },
  {
    item: {
      id: "model.revolve",
      kind: "operation",
      method: "model revolve",
      summary:
        "Revolve a selected profile about a selected axis by an angle expression.",
      implementation: "catalog-declared",
      service: "python:model.revolve",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["profile", "axis", "angle"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Angle extents only; no to-entity, two-angle, or thin revolve. Native selected-component geometry only; no cross-occurrence creation.",
      ],
    },
    searchText:
      'model.revolve model revolve cad model revolve revolve Revolve a selected profile about a selected axis by an angle expression. profile axis angle symmetric operation solid participants name schemaVersion frame representation onExisting protected Profile/planar face ref; indexed sketch profile selectors accepted; index omission requires uniqueness. Surface variant also accepts {kind:openProfile,curves:[refs]} using Component.createOpenProfile/createBRepEdgeProfile; loft may use existing path descriptors. Construction axis, sketch line, or linear edge ref. Signed angle expression. Symmetric mode applies this angle on EACH side. Boolean, default false. newBody, join, cut, intersect; default newBody. Boolean, default true. Optional cut/intersect body refs. Optional feature name. Surface variant format 1; default 1 for legacy solid:false. Surface variant component frame. Surface variant native only. Surface variant error only. Optional body/face/edge refs. Conservative whole-body exclusion for modifying operations. profile axis angle {"profile":{"kind":"profile","sketch":"Section","index":0},"axis":"Y","angle":"360 deg"} Angle extents only; no to-entity, two-angle, or thin revolve. Native selected-component geometry only; no cross-occurrence creation. Revolve a selected profile about a selected axis by an angle expression.',
    example: {
      profile: { kind: "profile", sketch: "Section", index: 0 },
      axis: "Y",
      angle: "360 deg",
    },
  },
  {
    item: {
      id: "model.sweep",
      kind: "operation",
      method: "model sweep",
      summary:
        "Sweep an explicit section along a connected curve-reference path.",
      implementation: "catalog-declared",
      service: "python:model.sweep",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["profile", "path"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No solid-body sweeps, guide surface, profile-scaling selection, or guide-rail direction-flip controls. Rail uses Fusion default scaling. Paths use owner-scoped native curves; only native selected-component inputs. Fusion validates connectivity/intersections. Returns feature/body refs and health/message without deleting source inputs.",
      ],
    },
    searchText:
      'model.sweep model sweep cad model sweep sweep Sweep an explicit section along a connected curve-reference path. profile path orientation guideRail twist taper operation solid participants name schemaVersion frame representation onExisting protected Profile/planar face ref; indexed sketch profile selectors accepted; index omission requires uniqueness. Surface variant also accepts {kind:openProfile,curves:[refs]} using Component.createOpenProfile/createBRepEdgeProfile; loft may use existing path descriptors. Path descriptor {curves: [refs], chain?: none|connected|tangent}. perpendicular (Fusion default) or parallel; prohibited with guideRail. Optional native Path descriptor, same format as path. Cannot combine with orientation, twist, or taper because Fusion ignores them with a rail. Optional twist angle expression; no guideRail. Optional taper angle expression; no guideRail. newBody, join, cut, intersect; default newBody. Boolean solid/surface output, default true; not a solid-body sweep. Optional cut/intersect body refs only. Optional feature name. Surface variant format 1; default 1 for legacy solid:false. Surface variant component frame. Surface variant native only. Surface variant error only. Optional body/face/edge refs. Conservative whole-body exclusion for modifying operations. profile path {"profile":{"kind":"profile","sketch":"Section","index":0},"path":{"curves":[{"token":"path-token"}]}} No solid-body sweeps, guide surface, profile-scaling selection, or guide-rail direction-flip controls. Rail uses Fusion default scaling. Paths use owner-scoped native curves; only native selected-component inputs. Fusion validates connectivity/intersections. Returns feature/body refs and health/message without deleting source inputs. Sweep an explicit section along a connected curve-reference path.',
    example: {
      profile: { kind: "profile", sketch: "Section", index: 0 },
      path: { curves: [{ token: "path-token" }] },
    },
  },
  {
    item: {
      id: "model.loft",
      kind: "operation",
      method: "model loft",
      summary: "Loft through two or more explicitly selected sections.",
      implementation: "catalog-declared",
      service: "python:model.loft",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["profiles"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Uses public LoftFeatureInput.centerLineOrRails.addRail/addCenterLine with native curves or owner-scoped Paths; no sampled/numeric fallback. No section mapping, rail edge-condition controls, or tangency/curvature end conditions. Rails must intersect every section; Fusion validates guide compatibility. Native selected-component geometry only. Returns feature/body refs and health/message without deleting source inputs.",
      ],
    },
    searchText:
      'model.loft model loft cad model loft loft Loft through two or more explicitly selected sections. profiles rails centerLine closed operation solid participants name schemaVersion frame representation onExisting protected endConditions Ordered profile/planar-face section refs; indexed sketch selectors accepted; index omission requires uniqueness. Surface variant also accepts {kind:openProfile,curves:[refs]} using Component.createOpenProfile/createBRepEdgeProfile; loft may use existing path descriptors. Nonempty array of sketch-curve/edge refs or Path descriptors {curves: [refs], chain?: none|connected|tangent}. Mutually exclusive with centerLine. One sketch-curve/edge ref or Path descriptor; mutually exclusive with rails. Boolean; close the loft back to its first section, default false. newBody, join, cut, intersect; default newBody. Boolean, default true. Optional cut/intersect body refs only. Optional feature name. Surface variant format 1; default 1 for legacy solid:false. Surface variant component frame. Surface variant native only. Surface variant error only. Optional body/face/edge refs. Conservative whole-body exclusion for modifying operations. solid:false only: {start?,end?}, each {type:free|direction|tangent|smooth,angle?,weight?}. Tangent/smooth require edge-based section; direction requires sketch section. profiles {"profiles":[{"kind":"profile","sketch":"Bottom","index":0},{"kind":"profile","sketch":"Top","index":0}]} Uses public LoftFeatureInput.centerLineOrRails.addRail/addCenterLine with native curves or owner-scoped Paths; no sampled/numeric fallback. No section mapping, rail edge-condition controls, or tangency/curvature end conditions. Rails must intersect every section; Fusion validates guide compatibility. Native selected-component geometry only. Returns feature/body refs and health/message without deleting source inputs. Loft through two or more explicitly selected sections.',
    example: {
      profiles: [
        { kind: "profile", sketch: "Bottom", index: 0 },
        { kind: "profile", sketch: "Top", index: 0 },
      ],
    },
  },
  {
    item: {
      id: "model.hole",
      kind: "operation",
      method: "model hole",
      summary:
        "Create simple, counterbore, or countersink holes at explicit sketch points.",
      implementation: "catalog-declared",
      service: "python:model.hole",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["points", "diameter"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Sketch-point positioning only. No tapped holes, clearance database, custom tip angle, toEntity/start offsets, match-shape control, or ambiguous-target vector direction hint. Hole extents use public setDistanceExtent/setAllExtent/setOneSideToExtent, not extrusion extent objects. Through-all explicitly sets isDefaultDirection after setAllExtent to preserve the same natural/reverse convention as blind holes. Native selected-component geometry only. Returns feature/body refs and health/message without deleting source inputs.",
        "Live verification caveat (Fusion 2705.1.11): reversed throughAll counterbore had one post-regeneration volume mismatch. An isolated diagnostic passed without a modeling fix; repeatability of that case remains inconclusive. Raw evidence is retained in tests/live-feature-modes-report.json.",
      ],
    },
    searchText:
      'model.hole model hole cad model hole hole Create simple, counterbore, or countersink holes at explicit sketch points. points diameter extent depth target type boreDiameter boreDepth sinkDiameter sinkAngle reverse participants name Coplanar sketch point refs; natural hole direction is opposite the sketch normal. Fusion validates coplanarity. Hole diameter length expression. distance (default), throughAll, or toEntity. Blind depth length expression required only for distance extent. Required only for toEntity: BRepBody, BRepFace, BRepVertex, ConstructionPlane, or ConstructionPoint ref. Uses setOneSideToExtent with matchShape=false and automatic target direction. simple (default), counterbore, countersink. Counterbore only; required length expression. Counterbore only; required length expression. Countersink only; required length expression. Countersink only; required angle expression. Boolean, default false; distance/throughAll only. Through-all false is negative sketch-normal direction, true is positive. Prohibited for toEntity, which infers direction. Optional explicit native body refs; otherwise Fusion infers participants. Optional feature name. points diameter {"points":[{"token":"point-token"}],"diameter":"5 mm","depth":"12 mm","participants":["Base"]} Sketch-point positioning only. No tapped holes, clearance database, custom tip angle, toEntity/start offsets, match-shape control, or ambiguous-target vector direction hint. Hole extents use public setDistanceExtent/setAllExtent/setOneSideToExtent, not extrusion extent objects. Through-all explicitly sets isDefaultDirection after setAllExtent to preserve the same natural/reverse convention as blind holes. Native selected-component geometry only. Returns feature/body refs and health/message without deleting source inputs. Live verification caveat (Fusion 2705.1.11): reversed throughAll counterbore had one post-regeneration volume mismatch. An isolated diagnostic passed without a modeling fix; repeatability of that case remains inconclusive. Raw evidence is retained in tests/live-feature-modes-report.json. Create simple, counterbore, or countersink holes at explicit sketch points.',
    example: {
      points: [{ token: "point-token" }],
      diameter: "5 mm",
      depth: "12 mm",
      participants: ["Base"],
    },
  },
  {
    item: {
      id: "model.shell",
      kind: "operation",
      method: "model shell",
      summary:
        "Shell bodies or remove selected faces with explicit wall thickness.",
      implementation: "catalog-declared",
      service: "python:model.shell",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["entities", "thickness"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Uniform shell only; no per-face thickness or sharp/rounded offset selection. Native selected-component geometry only.",
      ],
    },
    searchText:
      'model.shell model shell cad model shell shell Shell bodies or remove selected faces with explicit wall thickness. entities thickness outsideThickness tangentChain name Body refs for closed shells or face refs to remove; never both a face and its owning body. Inside thickness length expression. Optional outside thickness expression. Boolean, default true. Optional feature name. entities thickness {"entities":[{"token":"top-face-token"}],"thickness":"2 mm"} Uniform shell only; no per-face thickness or sharp/rounded offset selection. Native selected-component geometry only. Shell bodies or remove selected faces with explicit wall thickness.',
    example: { entities: [{ token: "top-face-token" }], thickness: "2 mm" },
  },
  {
    item: {
      id: "model.thicken",
      kind: "operation",
      method: "model thicken",
      summary: "Thicken selected surface faces or patch bodies into solids.",
      implementation: "catalog-declared",
      service: "python:model.thicken",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["entities", "thickness"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Uniform face/surface thickening only; no per-face wall values or explicit participant selection. Native selected-component geometry only.",
      ],
    },
    searchText:
      'model.thicken model thicken cad model thicken thicken Thicken selected surface faces or patch bodies into solids. entities thickness symmetric operation tangentChain name Face or patch-body refs. Signed thickness length expression. Boolean, default false. newBody (default), join, cut, intersect. Boolean, default true. Optional feature name. entities thickness {"entities":["Surface"],"thickness":"2 mm","operation":"newBody"} Uniform face/surface thickening only; no per-face wall values or explicit participant selection. Native selected-component geometry only. Thicken selected surface faces or patch bodies into solids.',
    example: { entities: ["Surface"], thickness: "2 mm", operation: "newBody" },
  },
  {
    item: {
      id: "model.combine",
      kind: "operation",
      method: "model combine",
      summary:
        "Boolean join, cut, or intersect an explicit target body with tool bodies.",
      implementation: "catalog-declared",
      service: "python:model.combine",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["target", "tools", "operation"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Single target body; no new-component result option. Fusion validates body intersections. Native selected-component geometry only.",
      ],
    },
    searchText:
      'model.combine model combine cad model combine combine Boolean join, cut, or intersect an explicit target body with tool bodies. target tools operation keepTools name Target body ref. Nonempty tool body ref array. join, cut, or intersect. Boolean, default true; false consumes tool bodies in the feature history. Optional feature name. target tools operation {"target":"Base","tools":["Cutter"],"operation":"cut","keepTools":true} Single target body; no new-component result option. Fusion validates body intersections. Native selected-component geometry only. Boolean join, cut, or intersect an explicit target body with tool bodies.',
    example: {
      target: "Base",
      tools: ["Cutter"],
      operation: "cut",
      keepTools: true,
    },
  },
  {
    item: {
      id: "model.split",
      kind: "operation",
      method: "model split",
      summary:
        "Split selected bodies with an explicit plane, face, profile, or body tool.",
      implementation: "catalog-declared",
      service: "python:model.split",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["bodies", "tool"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Split-body mode only; no split-face or explicit projection direction. Native selected-component geometry only.",
      ],
    },
    searchText:
      'model.split model split cad model split split Split selected bodies with an explicit plane, face, profile, or body tool. bodies tool extend name Body reference array. Single body, construction plane, profile, or face ref. Boolean automatic tool extension, default true. Optional feature name. bodies tool {"bodies":["Base"],"tool":"XZ","extend":true} Split-body mode only; no split-face or explicit projection direction. Native selected-component geometry only. Split selected bodies with an explicit plane, face, profile, or body tool.',
    example: { bodies: ["Base"], tool: "XZ", extend: true },
  },
  {
    item: {
      id: "model.fillet",
      kind: "operation",
      method: "model fillet",
      summary: "Apply a constant-radius edge fillet.",
      implementation: "catalog-declared",
      service: "python:model.fillet",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["radius"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "One constant-radius edge set; no variable-radius, full-round, or face fillet modes. Native selected-component geometry only.",
      ],
    },
    searchText:
      'model.fillet model fillet cad model fillet fillet Apply a constant-radius edge fillet. edges query radius tangentChain name Nonempty refs; exclusive with query. Face/feature refs select associated edges as supported by Fusion. GM03 entity.find query object, default kind edge; requires expect or unique:true and an accepted nonempty native edge set in the selected component. Returns result.resolvedQuery with pre-mutation refs/descriptions/statistics. Selection associativity is snapshot, not a future native topology rule. Re-query after changes. TangentChain may expand the seed set in Fusion. Positive radius length expression. Boolean, default true. Optional feature name. radius {"edges":[{"token":"edge-token"}],"radius":"1 mm"} One constant-radius edge set; no variable-radius, full-round, or face fillet modes. Native selected-component geometry only. Apply a constant-radius edge fillet.',
    example: { edges: [{ token: "edge-token" }], radius: "1 mm" },
  },
  {
    item: {
      id: "model.chamfer",
      kind: "operation",
      method: "model chamfer",
      summary:
        "Apply an equal-distance chamfer using the current edge-set API.",
      implementation: "catalog-declared",
      service: "python:model.chamfer",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["distance"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "One equal-distance edge set; no two-distance, distance-angle, or corner-type options. Requires ChamferFeatures.createInput2. Native selected-component geometry only.",
      ],
    },
    searchText:
      'model.chamfer model chamfer cad model chamfer chamfer Apply an equal-distance chamfer using the current edge-set API. edges query distance tangentChain name Nonempty refs; exclusive with query. Face/feature refs select associated edges. GM03 entity.find query object, default kind edge; requires expect or unique:true and accepted nonempty native edges in the selected component. Returns result.resolvedQuery captured before mutation and selectionAssociativity:snapshot. Not a native future selection rule. TangentChain may expand seeds. Positive equal offset length expression. Boolean, default true. Optional feature name. distance {"edges":[{"token":"edge-token"}],"distance":"1 mm"} One equal-distance edge set; no two-distance, distance-angle, or corner-type options. Requires ChamferFeatures.createInput2. Native selected-component geometry only. Apply an equal-distance chamfer using the current edge-set API.',
    example: { edges: [{ token: "edge-token" }], distance: "1 mm" },
  },
  {
    item: {
      id: "model.draft",
      kind: "operation",
      method: "model draft",
      summary:
        "Draft selected faces relative to a fixed plane with a single angle.",
      implementation: "catalog-declared",
      service: "python:model.draft",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["faces", "plane", "angle"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Single-angle fixed-plane mode; no two-angle or preview parting-line APIs. Native selected-component geometry only.",
      ],
    },
    searchText:
      'model.draft model draft cad model draft draft Draft selected faces relative to a fixed plane with a single angle. faces plane angle symmetric reverse tangentChain name BRep face refs. Construction plane or planar face ref. Signed draft angle expression. Boolean split and draft symmetrically, default false. Boolean flip direction, default false. Boolean, default true. Optional feature name. faces plane angle {"faces":[{"token":"side-face-token"}],"plane":"XY","angle":"3 deg"} Single-angle fixed-plane mode; no two-angle or preview parting-line APIs. Native selected-component geometry only. Draft selected faces relative to a fixed plane with a single angle.',
    example: {
      faces: [{ token: "side-face-token" }],
      plane: "XY",
      angle: "3 deg",
    },
  },
  {
    item: {
      id: "model.thread",
      kind: "operation",
      method: "model thread",
      summary:
        "Create cosmetic/modeled tabular threads or a custom-profile BRep recipe thread; lead = starts * pitch.",
      implementation: "catalog-declared",
      service: "python:model.thread",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["faces", "internal"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Straight cylindrical threads only; no tapered threads or table discovery. Exact available identifiers depend on the installed Fusion thread tables; example identifiers must be checked there. Partial threads use Fusion's default cylinder end. Requires ThreadInfo.create for tabular mode. Custom profiles use a computed BRep recipe (profile metrics: lead = starts * pitch, major/pitch/minor diameters, depth, flank angle); the modeled helical tooth is a declared native gap (no persistent Coil/helical-path API), so no geometry is created. Never a cosmetic texture. Native selected-component geometry only.",
      ],
    },
    searchText:
      'model.thread model thread cad model thread Create cosmetic/modeled tabular threads or a custom-profile BRep recipe thread; lead = starts * pitch. faces internal threadType designation class modeled rightHanded length offset name profile representation starts hand Cylindrical face refs, all internal or all external. Required boolean internal/external thread selection. Exact installed thread-table type identifier (tabular mode). Exact thread designation from that table (tabular mode). Exact thread class from that table (tabular mode). Boolean, default false (cosmetic). Tabular mode only. Boolean, default true. Tabular mode. Optional partial thread length expression; omitted means full length. Partial thread offset expression, default 0 mm; requires length. Tabular mode. Optional feature name. Custom non-tabular profile {majorDiameter,pitch,minorDiameter?|pitchDiameter?,starts?,hand?,flankAngle?,rootShape?,runout?,clearance?}; selects the BRep recipe representation, never a texture. cosmetic, modeled or recipe; recipe is forced by profile and is never substituted with a texture. Custom profile: positive integer number of starts; lead = starts * pitch. Custom profile: right or left. faces internal {"faces":[{"token":"cylinder-face-token"}],"internal":false,"threadType":"ISO Metric profile","designation":"M10x1.5","class":"6g","modeled":true} Straight cylindrical threads only; no tapered threads or table discovery. Exact available identifiers depend on the installed Fusion thread tables; example identifiers must be checked there. Partial threads use Fusion\'s default cylinder end. Requires ThreadInfo.create for tabular mode. Custom profiles use a computed BRep recipe (profile metrics: lead = starts * pitch, major/pitch/minor diameters, depth, flank angle); the modeled helical tooth is a declared native gap (no persistent Coil/helical-path API), so no geometry is created. Never a cosmetic texture. Native selected-component geometry only. Create cosmetic/modeled tabular threads or a custom-profile BRep recipe thread; lead = starts * pitch.',
    example: {
      faces: [{ token: "cylinder-face-token" }],
      internal: false,
      threadType: "ISO Metric profile",
      designation: "M10x1.5",
      class: "6g",
      modeled: true,
    },
  },
  {
    item: {
      id: "model.mirror",
      kind: "operation",
      method: "model mirror",
      summary:
        "Mirror a homogeneous selection of bodies, faces, features, occurrences, or construction geometry.",
      implementation: "catalog-declared",
      service: "python:model.mirror",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["entities", "plane"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Uses Fusion default result/compute options; no stitch/combine or compute-mode controls. Native selected-component input geometry; no cross-occurrence creation.",
      ],
    },
    searchText:
      'model.mirror model mirror cad model mirror mirror Mirror a homogeneous selection of bodies, faces, features, occurrences, or construction geometry. entities plane name Nonempty homogeneous entity refs; construction geometry supports one entity only. Construction plane or planar face ref. Optional feature name. entities plane {"entities":["Base"],"plane":"YZ"} Uses Fusion default result/compute options; no stitch/combine or compute-mode controls. Native selected-component input geometry; no cross-occurrence creation. Mirror a homogeneous selection of bodies, faces, features, occurrences, or construction geometry.',
    example: { entities: ["Base"], plane: "YZ" },
  },
  {
    item: {
      id: "pattern.circular",
      kind: "operation",
      method: "pattern circular",
      summary: "Create a circular modeling pattern around an explicit axis.",
      implementation: "catalog-declared",
      service: "python:pattern.circular",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["entities", "axis", "quantity"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No suppression or compute-mode controls. Native selected-component geometry; no cross-occurrence creation.",
      ],
    },
    searchText:
      'pattern.circular pattern circular cad pattern circular Create a circular modeling pattern around an explicit axis. entities axis quantity angle symmetric name Homogeneous body, face, feature, or occurrence refs; construction geometry supports one entity. Construction axis, linear edge, sketch line, or supported circular axis source. Positive integer or unitless parameter expression, including seed. Total angle expression, default 360 deg. Boolean, default false. Optional feature name. entities axis quantity {"entities":["Base"],"axis":"Z","quantity":6,"angle":"360 deg"} No suppression or compute-mode controls. Native selected-component geometry; no cross-occurrence creation. Create a circular modeling pattern around an explicit axis.',
    example: { entities: ["Base"], axis: "Z", quantity: 6, angle: "360 deg" },
  },
  {
    item: {
      id: "pattern.rectangular",
      kind: "operation",
      method: "pattern rectangular",
      summary: "Create a one- or two-direction rectangular modeling pattern.",
      implementation: "catalog-declared",
      service: "python:pattern.rectangular",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["entities", "direction", "quantity", "distance"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No suppression, symmetric directions, or compute-mode controls. Native selected-component geometry only.",
      ],
    },
    searchText:
      'pattern.rectangular pattern rectangular cad pattern rectangular Create a one- or two-direction rectangular modeling pattern. entities direction quantity distance distanceType directionTwo quantityTwo distanceTwo name Homogeneous body, face, feature, or occurrence refs; construction geometry supports one entity. Linear edge, construction axis, or sketch line ref. Positive integer or unitless parameter expression, including seed. Signed length expression. spacing (default) or extent. Second direction ref; requires quantityTwo and distanceTwo. Second direction positive integer or unitless parameter expression. Second signed length expression; all three second-direction fields required together. Optional feature name. entities direction quantity distance {"entities":["Base"],"direction":"X","quantity":3,"distance":"25 mm","directionTwo":"Y","quantityTwo":2,"distanceTwo":"30 mm"} No suppression, symmetric directions, or compute-mode controls. Native selected-component geometry only. Create a one- or two-direction rectangular modeling pattern.',
    example: {
      entities: ["Base"],
      direction: "X",
      quantity: 3,
      distance: "25 mm",
      directionTwo: "Y",
      quantityTwo: 2,
      distanceTwo: "30 mm",
    },
  },
  {
    item: {
      id: "pattern.path",
      kind: "operation",
      method: "pattern path",
      summary: "Pattern a homogeneous selection along a connected path.",
      implementation: "catalog-declared",
      service: "python:pattern.path",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["entities", "path", "quantity", "distance"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "One-direction path patterns with Fusion default orientation/start point. No suppression, second direction, orientation, or compute-mode controls. Native selected-component geometry only.",
      ],
    },
    searchText:
      'pattern.path pattern path cad pattern path Pattern a homogeneous selection along a connected path. entities path quantity distance distanceType name Homogeneous body, face, feature, or occurrence refs; construction geometry supports one entity. Path descriptor from path.create or {curves: [refs], chain?: none|connected|tangent}. Positive integer or unitless parameter expression, including seed. Signed length expression. spacing (default) or extent. Optional feature name. entities path quantity distance {"entities":["Base"],"path":{"curves":[{"token":"curve-token"}]},"quantity":5,"distance":"10 mm"} One-direction path patterns with Fusion default orientation/start point. No suppression, second direction, orientation, or compute-mode controls. Native selected-component geometry only. Pattern a homogeneous selection along a connected path.',
    example: {
      entities: ["Base"],
      path: { curves: [{ token: "curve-token" }] },
      quantity: 5,
      distance: "10 mm",
    },
  },
  {
    item: {
      id: "optics.frustum",
      kind: "operation",
      method: "optics frustum",
      summary:
        "Build a rectangular pyramidal frustum from an optical pupil/datum, full HFOV/VFOV, roll and near/far ranges, and clip it against a declared window whose edge limits the cone.",
      implementation: "catalog-declared",
      service: "python:optics.frustum",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["pupil", "fov", "ranges"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The frustum is a rectangular pyramid; it is not a lens prescription and no focus, flare or image-quality property is computed. Roll beyond the declared up vector is not inferred.",
      ],
    },
    searchText:
      'optics.frustum optics frustum cad optics frustum Build a rectangular pyramidal frustum from an optical pupil/datum, full HFOV/VFOV, roll and near/far ranges, and clip it against a declared window whose edge limits the cone. schemaVersion pupil fov ranges window frame Required integer 1. Object {origin, direction, up?}: optical pupil/datum; direction is the optical axis, up sets roll (horizontal axis). Object {horizontal, vertical} full HFOV/VFOV angle expressions. Object {near, far} clip distances along the optical axis; 0 < near < far. Optional {distance, width, height} rectangular aperture centered on the axis; an edge smaller than the FOV cross-section limits the cone. Optional frame label. pupil fov ranges {"schemaVersion":1,"pupil":{"origin":["0 mm","0 mm","0 mm"],"direction":[0,0,1],"up":[0,1,0]},"fov":{"horizontal":"60 deg","vertical":"40 deg"},"ranges":{"near":"10 mm","far":"100 mm"},"window":{"distance":"50 mm","width":"20 mm","height":"20 mm"}} The frustum is a rectangular pyramid; it is not a lens prescription and no focus, flare or image-quality property is computed. Roll beyond the declared up vector is not inferred. Build a rectangular pyramidal frustum from an optical pupil/datum, full HFOV/VFOV, roll and near/far ranges, and clip it against a declared window whose edge limits the cone.',
    example: {
      schemaVersion: 1,
      pupil: {
        origin: ["0 mm", "0 mm", "0 mm"],
        direction: [0, 0, 1],
        up: [0, 1, 0],
      },
      fov: { horizontal: "60 deg", vertical: "40 deg" },
      ranges: { near: "10 mm", far: "100 mm" },
      window: { distance: "50 mm", width: "20 mm", height: "20 mm" },
    },
  },
  {
    item: {
      id: "optics.coverage",
      kind: "operation",
      method: "optics coverage",
      summary:
        "Compute the geometric union of several sensor frusta over a planar target and report dead zones and near-field gaps; FOV angle sums are not treated as no-dead-zone evidence.",
      implementation: "catalog-declared",
      service: "python:optics.coverage",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sensors", "targets"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Coverage is a deterministic grid estimate of the geometric union, not an exact analytic union and not a photometric/MTF result. A surface that is transparent in a render has no physical optical property unless a transparency policy declares it.",
      ],
    },
    searchText:
      'optics.coverage optics coverage cad optics coverage Compute the geometric union of several sensor frusta over a planar target and report dead zones and near-field gaps; FOV angle sums are not treated as no-dead-zone evidence. schemaVersion sensors targets samplingBudget frame Required integer 1. Nonempty array of {name?, pupil:{origin,direction,up?}, fov:{horizontal,vertical}, ranges:{near?,far?}}. Nonempty array of {name?, origin, normal, u, outline:[[x,y],...]}; outline is a polygon in the target plane (basis u, v = normal x u). Positive integer grid budget for union-area estimation, default 100000. Optional frame label. sensors targets {"schemaVersion":1,"sensors":[{"name":"camA","pupil":{"origin":["-20 mm","0 mm","30 mm"],"direction":[0.5,0,-0.866],"up":[0,1,0]},"fov":{"horizontal":"40 deg","vertical":"30 deg"},"ranges":{"near":"1 mm","far":"100 mm"}},{"name":"camB","pupil":{"origin":["20 mm","0 mm","30 mm"],"direction":[-0.5,0,-0.866],"up":[0,1,0]},"fov":{"horizontal":"40 deg","vertical":"30 deg"},"ranges":{"near":"1 mm","far":"100 mm"}}],"targets":[{"name":"board","origin":["0 mm","0 mm","0 mm"],"normal":[0,0,1],"u":[1,0,0],"outline":[["-30 mm","-30 mm"],["30 mm","-30 mm"],["30 mm","30 mm"],["-30 mm","30 mm"]]}]} Coverage is a deterministic grid estimate of the geometric union, not an exact analytic union and not a photometric/MTF result. A surface that is transparent in a render has no physical optical property unless a transparency policy declares it. Compute the geometric union of several sensor frusta over a planar target and report dead zones and near-field gaps; FOV angle sums are not treated as no-dead-zone evidence.',
    example: {
      schemaVersion: 1,
      sensors: [
        {
          name: "camA",
          pupil: {
            origin: ["-20 mm", "0 mm", "30 mm"],
            direction: [0.5, 0, -0.866],
            up: [0, 1, 0],
          },
          fov: { horizontal: "40 deg", vertical: "30 deg" },
          ranges: { near: "1 mm", far: "100 mm" },
        },
        {
          name: "camB",
          pupil: {
            origin: ["20 mm", "0 mm", "30 mm"],
            direction: [-0.5, 0, -0.866],
            up: [0, 1, 0],
          },
          fov: { horizontal: "40 deg", vertical: "30 deg" },
          ranges: { near: "1 mm", far: "100 mm" },
        },
      ],
      targets: [
        {
          name: "board",
          origin: ["0 mm", "0 mm", "0 mm"],
          normal: [0, 0, 1],
          u: [1, 0, 0],
          outline: [
            ["-30 mm", "-30 mm"],
            ["30 mm", "-30 mm"],
            ["30 mm", "30 mm"],
            ["-30 mm", "30 mm"],
          ],
        },
      ],
    },
  },
  {
    item: {
      id: "optics.occlusion",
      kind: "operation",
      method: "optics occlusion",
      summary:
        "Trace rays from a pupil against opaque obstacles, transparent windows (only when a transparency policy declares them) and line-of-sight baffles.",
      implementation: "catalog-declared",
      service: "python:optics.occlusion",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["pupil", "rays"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Line-of-sight is geometric ray casting; it is not a flare/stray-light simulation and makes no focus or imaging claim. Transparent windows pass rays only when their transparency is explicitly declared.",
      ],
    },
    searchText:
      'optics.occlusion optics occlusion cad optics occlusion Trace rays from a pupil against opaque obstacles, transparent windows (only when a transparency policy declares them) and line-of-sight baffles. schemaVersion pupil rays obstacles policy frame Required integer 1. Object {origin} ray origin (the optical pupil). Nonempty array of {direction:[unit]} (infinite ray) or {target:[x,y,z]} (ray to a point) descriptors. Array of {name?, kind:opaque|baffle|window, shape:{type:box|disk|polygon,...}, transmittance?}; window without transmittance is opaque unless policy.transparentByDefault. Object {transparentByDefault?:false}: a render-transparent surface has no physical optical property unless declared. Optional frame label. pupil rays {"schemaVersion":1,"pupil":{"origin":["0 mm","0 mm","0 mm"]},"rays":[{"target":["0 mm","0 mm","50 mm"]},{"target":["20 mm","0 mm","50 mm"]}],"obstacles":[{"name":"baffle","kind":"baffle","shape":{"type":"disk","origin":["0 mm","0 mm","25 mm"],"normal":[0,0,1],"radius":"4 mm"}},{"name":"window","kind":"window","transmittance":0.9,"shape":{"type":"disk","origin":["20 mm","0 mm","25 mm"],"normal":[0,0,1],"radius":"8 mm"}}]} Line-of-sight is geometric ray casting; it is not a flare/stray-light simulation and makes no focus or imaging claim. Transparent windows pass rays only when their transparency is explicitly declared. Trace rays from a pupil against opaque obstacles, transparent windows (only when a transparency policy declares them) and line-of-sight baffles.',
    example: {
      schemaVersion: 1,
      pupil: { origin: ["0 mm", "0 mm", "0 mm"] },
      rays: [
        { target: ["0 mm", "0 mm", "50 mm"] },
        { target: ["20 mm", "0 mm", "50 mm"] },
      ],
      obstacles: [
        {
          name: "baffle",
          kind: "baffle",
          shape: {
            type: "disk",
            origin: ["0 mm", "0 mm", "25 mm"],
            normal: [0, 0, 1],
            radius: "4 mm",
          },
        },
        {
          name: "window",
          kind: "window",
          transmittance: 0.9,
          shape: {
            type: "disk",
            origin: ["20 mm", "0 mm", "25 mm"],
            normal: [0, 0, 1],
            radius: "8 mm",
          },
        },
      ],
    },
  },
  {
    item: {
      id: "sensor.alignment-check",
      kind: "operation",
      method: "sensor alignment-check",
      summary:
        "Compare a sensor axis to a reference axis with gap/offset/angle limits and forbidden-material zones; a geometric axis, never a magnetic-field claim.",
      implementation: "catalog-declared",
      service: "python:sensor.alignment-check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sensor", "reference", "limits"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Alignment is a geometric axis comparison; no magnetic-field, RF or electrical property is computed or claimed.",
      ],
    },
    searchText:
      'sensor.alignment-check sensor alignment-check cad sensor alignment-check Compare a sensor axis to a reference axis with gap/offset/angle limits and forbidden-material zones; a geometric axis, never a magnetic-field claim. schemaVersion sensor reference limits forbiddenZones frame Required integer 1. Object {name?, origin, axis}: sensor position and optical/mechanical axis. Object {name?, origin, axis}: reference axis (a magnet axis is a geometric axis, not a field claim). Object {angle, offset, gap?:{min?,max?}}: angle and offset limits plus optional axial gap bounds. Array of {name?, type:box, min, max} forbidden-material zones the sensor axis must not enter. Optional frame label. sensor reference limits {"schemaVersion":1,"sensor":{"name":"ir","origin":["0 mm","0 mm","0 mm"],"axis":[0,0,1]},"reference":{"name":"magnet","origin":["0 mm","0 mm","0 mm"],"axis":[0,0,1]},"limits":{"angle":"5 deg","offset":"0.5 mm","gap":{"min":"0 mm","max":"2 mm"}}} Alignment is a geometric axis comparison; no magnetic-field, RF or electrical property is computed or claimed. Compare a sensor axis to a reference axis with gap/offset/angle limits and forbidden-material zones; a geometric axis, never a magnetic-field claim.',
    example: {
      schemaVersion: 1,
      sensor: { name: "ir", origin: ["0 mm", "0 mm", "0 mm"], axis: [0, 0, 1] },
      reference: {
        name: "magnet",
        origin: ["0 mm", "0 mm", "0 mm"],
        axis: [0, 0, 1],
      },
      limits: {
        angle: "5 deg",
        offset: "0.5 mm",
        gap: { min: "0 mm", max: "2 mm" },
      },
    },
  },
  {
    item: {
      id: "pose.save",
      kind: "operation",
      method: "pose save",
      summary:
        "Save a named product state as a local attribute manifest: identity/revision, joint values, parameter values, visibility, fill state, spring state, route variant and service/disconnection flags. Explicitly not a native ConfigurationTable.",
      implementation: "catalog-declared",
      service: "python:pose.save",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "name"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Local attribute manifest, not a native Fusion ConfigurationTable.",
      ],
    },
    searchText:
      'pose.save pose save cad pose save Save a named product state as a local attribute manifest: identity/revision, joint values, parameter values, visibility, fill state, spring state, route variant and service/disconnection flags. Explicitly not a native ConfigurationTable. schemaVersion frame name revision joints parameters visibility fillState springState routeVariant service onExisting confirm Required integer 1. Required component. Required nonempty pose name. Optional positive integer, default 1; bumped automatically on update. Optional array of {joint, rotation?|slide?} value expressions. Optional array of {name, expression}. Optional array of {ref, visible} boolean. Optional FULL or EMPTY; the liquid-mass effect is resolved by GM23, not recomputed here. Optional FREE, COCKED or COMPRESSED; the force effect is resolved by GM12. Optional route variant name. Optional {disconnections: string[]}. error (default) or update; update requires confirm. Required true for update. schemaVersion frame name {"schemaVersion":1,"frame":"component","name":"Service","revision":1,"fillState":"EMPTY","springState":"COCKED","service":{"disconnections":["tank-dock"]}} Local attribute manifest, not a native Fusion ConfigurationTable. Save a named product state as a local attribute manifest: identity/revision, joint values, parameter values, visibility, fill state, spring state, route variant and service/disconnection flags. Explicitly not a native ConfigurationTable.',
    example: {
      schemaVersion: 1,
      frame: "component",
      name: "Service",
      revision: 1,
      fillState: "EMPTY",
      springState: "COCKED",
      service: { disconnections: ["tank-dock"] },
    },
  },
  {
    item: {
      id: "pose.apply",
      kind: "operation",
      method: "pose apply",
      summary:
        "Apply a saved pose and leave the requested state in place: drives joints (joint.drive), applies parameters (param.apply) and visibility; fill/spring/route/service states are manifest-carried.",
      implementation: "catalog-declared",
      service: "python:pose.apply",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "name"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "apply leaves the requested state; there is no automatic restoration. Incompatible documents and stale refs are rejected before mutation.",
      ],
    },
    searchText:
      'pose.apply pose apply cad pose apply Apply a saved pose and leave the requested state in place: drives joints (joint.drive), applies parameters (param.apply) and visibility; fill/spring/route/service states are manifest-carried. schemaVersion frame name Required integer 1. Required component. Required saved pose name. schemaVersion frame name {"schemaVersion":1,"frame":"component","name":"Service"} apply leaves the requested state; there is no automatic restoration. Incompatible documents and stale refs are rejected before mutation. Apply a saved pose and leave the requested state in place: drives joints (joint.drive), applies parameters (param.apply) and visibility; fill/spring/route/service states are manifest-carried.',
    example: { schemaVersion: 1, frame: "component", name: "Service" },
  },
  {
    item: {
      id: "pose.list",
      kind: "operation",
      method: "pose list",
      summary:
        "List saved poses with name, revision, savedAt and document identity.",
      implementation: "catalog-declared",
      service: "python:pose.list",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: ["Read-only enumeration of the local manifest index."],
    },
    searchText:
      'pose.list pose list cad pose list List saved poses with name, revision, savedAt and document identity. schemaVersion frame Required integer 1. Required component. schemaVersion frame {"schemaVersion":1,"frame":"component"} Read-only enumeration of the local manifest index. List saved poses with name, revision, savedAt and document identity.',
    example: { schemaVersion: 1, frame: "component" },
  },
  {
    item: {
      id: "pose.delete",
      kind: "operation",
      method: "pose delete",
      summary: "Delete a saved pose from the local manifest.",
      implementation: "catalog-declared",
      service: "python:pose.delete",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "name", "confirm"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Deletes only the manifest record; no geometry is touched.",
      ],
    },
    searchText:
      'pose.delete pose delete cad pose delete Delete a saved pose from the local manifest. schemaVersion frame name confirm Required integer 1. Required component. Required saved pose name. Required true. schemaVersion frame name confirm {"schemaVersion":1,"frame":"component","name":"Service","confirm":true} Deletes only the manifest record; no geometry is touched. Delete a saved pose from the local manifest.',
    example: {
      schemaVersion: 1,
      frame: "component",
      name: "Service",
      confirm: true,
    },
  },
  {
    item: {
      id: "pose.evaluate",
      kind: "operation",
      method: "pose evaluate",
      summary:
        "Apply a pose temporarily and restore the previous state, reporting before/after/restoration; restoration failure is a separate error.",
      implementation: "catalog-declared",
      service: "python:pose.evaluate",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "frame", "name"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "evaluate applies temporarily and restores; restoration failure is reported separately and does not guarantee the previous state was re-established.",
      ],
    },
    searchText:
      'pose.evaluate pose evaluate cad pose evaluate Apply a pose temporarily and restore the previous state, reporting before/after/restoration; restoration failure is a separate error. schemaVersion frame name Required integer 1. Required component. Required saved pose name. schemaVersion frame name {"schemaVersion":1,"frame":"component","name":"Service"} evaluate applies temporarily and restores; restoration failure is reported separately and does not guarantee the previous state was re-established. Apply a pose temporarily and restore the previous state, reporting before/after/restoration; restoration failure is a separate error.',
    example: { schemaVersion: 1, frame: "component", name: "Service" },
  },
  {
    item: {
      id: "section.inspect",
      kind: "operation",
      method: "section inspect",
      summary:
        "Read a real section analysis: transform, absolute orientation (cut direction), hatch, section color and visibility.",
      implementation: "catalog-declared",
      service: "python:section.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Requires installed SectionAnalyses API. The transform is read in cm component space; cut direction is the transform Z axis (flip() flips it). No section is created or mutated.",
      ],
    },
    searchText:
      'section.inspect section inspect cad section inspect Read a real section analysis: transform, absolute orientation (cut direction), hatch, section color and visibility. name Required exact existing section analysis name. name {"name":"Inspection section"} Requires installed SectionAnalyses API. The transform is read in cm component space; cut direction is the transform Z axis (flip() flips it). No section is created or mutated. Read a real section analysis: transform, absolute orientation (cut direction), hatch, section color and visibility.',
    example: { name: "Inspection section" },
  },
  {
    item: {
      id: "section.edit",
      kind: "operation",
      method: "section edit",
      summary:
        "Edit a real section analysis: absolute transform/orientation, section color, hatch and cut-direction flip. Reports the actual orientation compared to the documented frame.",
      implementation: "catalog-declared",
      service: "python:section.edit",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "flip() is an operation that mutates the transform Z axis, not a boolean property to assign. The applied transform is compared to the documented getAsCoordinateSystem frame and reported. Requires installed SectionAnalyses API.",
      ],
    },
    searchText:
      'section.edit section edit cad section edit Edit a real section analysis: absolute transform/orientation, section color, hatch and cut-direction flip. Reports the actual orientation compared to the documented frame. name transform sectionColor hatch flip Required exact existing section name. Optional 16-number row-major Matrix3D array or {origin,xAxis,yAxis,zAxis} descriptor. Optional null or [r,g,b]/[r,g,b,a] integers 0..255; null resets to component color. Optional boolean hatch visibility. Optional boolean; true calls flip() to invert the cut direction. name {"name":"Inspection section","transform":{"origin":["0 mm","0 mm","5 mm"],"xAxis":[1,0,0],"yAxis":[0,1,0],"zAxis":[0,0,1]},"hatch":true} flip() is an operation that mutates the transform Z axis, not a boolean property to assign. The applied transform is compared to the documented getAsCoordinateSystem frame and reported. Requires installed SectionAnalyses API. Edit a real section analysis: absolute transform/orientation, section color, hatch and cut-direction flip. Reports the actual orientation compared to the documented frame.',
    example: {
      name: "Inspection section",
      transform: {
        origin: ["0 mm", "0 mm", "5 mm"],
        xAxis: [1, 0, 0],
        yAxis: [0, 1, 0],
        zAxis: [0, 0, 1],
      },
      hatch: true,
    },
  },
  {
    item: {
      id: "visibility.finalize",
      kind: "operation",
      method: "visibility finalize",
      summary:
        "Compose hide/show of presentation geometry, an explicit recompute and a timeline health check. Leaves the requested presentation state on success; restores its temporary changes and reports restore errors separately on failure.",
      implementation: "catalog-declared",
      service: "python:visibility.finalize",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Recompute/checkHealth is a real mutation, not a read-only inspection. checkHealth:true with an unhealthy timeline fails the control. Restore undoes only presentation changes, never recompute or geometry.",
      ],
    },
    searchText:
      'visibility.finalize visibility finalize cad visibility finalize Compose hide/show of presentation geometry, an explicit recompute and a timeline health check. Leaves the requested presentation state on success; restores its temporary changes and reports restore errors separately on failure. hide show recompute checkHealth Optional nonempty array of refs to hide (sketches/construction/root). Optional nonempty array of refs to show. Boolean, default true; computeAll(). Boolean, default true; unhealthy history fails. {"hide":["Sketch1"],"show":["Housing"],"recompute":true,"checkHealth":true} Recompute/checkHealth is a real mutation, not a read-only inspection. checkHealth:true with an unhealthy timeline fails the control. Restore undoes only presentation changes, never recompute or geometry. Compose hide/show of presentation geometry, an explicit recompute and a timeline health check. Leaves the requested presentation state on success; restores its temporary changes and reports restore errors separately on failure.',
    example: {
      hide: ["Sketch1"],
      show: ["Housing"],
      recompute: true,
      checkHealth: true,
    },
  },
  {
    item: {
      id: "references.refresh",
      kind: "operation",
      method: "references refresh",
      summary:
        "Audit, plan, apply or inspect one pinned reachable reference graph with version, native Derive and cold-durability evidence.",
      implementation: "catalog-declared",
      service: "coordinator:references-refresh",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "conditional",
        cloud: "conditional",
        requiredInputs: ["schemaVersion", "root", "requestId", "reportPath"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Non-atomic cross-file effects. Uses Document.documentReferences plus unsuppressed owned Derive features; childReferences is supplemental version evidence only after a proven forward edge. No reachability is inferred from cloud childReferences alone.",
        "Dirty, old, duplicate, uneditable, unresolved, incomplete-cloud, conflicting-pin, cycle or unhealthy-history nodes block dependent parents and report independent work. Broken copied-feature context returns blocked repairRequired; equal cached BRep does not authorize reselect, repair or refresh. An explicitly mapped DerivedParameter value mismatch at an already-current target version is blocked as currentVersionBindingMismatch/repairRequired, not scheduled as another Update All. Diagnose it separately; neither current version flags nor successful computeAll prove correct derived values.",
        "Document.updateAllReferences, DocumentReference.getLatestVersion, GetLatestCmd, GetAllLatestCmd and UpdateAllLatestCmd are distinct. Routine mixed-parent native escalation uses the shipped .11 one-shot watcher and only a request-bound lease; modal acceptance is not domain PASS. No selection/reselect or mass update across conflicting pins/out-of-scope edges.",
        "Audit/plan are non-model-writing. Only explicitly openOwned may open/activate owned clean editors. Inspect has no Fusion calls/lifecycle. Apply rechecks identity, versions, command/UI, history, writability and health per action; saves changed same-lineage files only. Unknown submit/save remains unknown, with no replay, restore-save or retry until reconciled.",
        "Getter errors such as InternalValidationError : doc remain diagnostics; they are neither corruption proof nor success. Bindings, internal/display parameter values and units, health, physical response, cloud completion and cold persistence are separate evidence. A green status/getter/current flag alone is insufficient.",
        "No setSourceEntities, reselect, promote, alias freeze, Derive recreation, lineage replacement, source publication, repair algorithm, F3Z or same-name upload. Those are outside ordinary refresh; same-name upload creates a new file ID. DataFile.promote is only a separate explicit repair possibility after equivalence review, never automatic.",
        "Native qualification is environment-specific. The historical SDK-only mixed-parent update left an owned Derive stale; actual UpdateAllLatestCmd worked in one qualified environment, while .11 later recorded UI-submitted attempts whose native poststate remained stale. Neither universal SDK failure nor universal UI success is claimed.",
      ],
    },
    searchText:
      'references.refresh references refresh cad references refresh Audit, plan, apply or inspect one pinned reachable reference graph with version, native Derive and cold-durability evidence. schemaVersion phase root scopeFileId policy pins allowedProjectIds lifecycle nativeFallback durability parameterBindings callerNamespaces maxFiles maxUpdates timeBudgetMs requestId planId reportPath confirm uiLeases Required integer 1. audit (default), plan, apply or inspect. inspect reads only the local receipt/plan and never contacts Fusion. Required exact saved baseline {projectId,fileId,version}; never a name selector. Optional file ID that must be proven reachable from the pinned root; work is limited to its reachable dependency subgraph. audit defaults to preserve; plan requires preserve or latest explicitly. preserve retains the declared edge version and pins, not rewind/promote. latest snapshots exact per-edge targets at plan time. apply inherits the immutable plan. Optional [{edgeId,sourceFileId,version}] for intentional per-edge version bindings. IDs must match proven forward edges; older-than-current targets are preserved or blocked, never restored by updater. Optional unique exact project IDs; defaults to the pinned root project only. existingOnly (default) or openOwned. inspect always has zero lifecycle effects. audit/plan open/activate/close only request-owned clean editors when explicitly openOwned. never (default) or qualifiedOnce. qualifiedOnce permits the immutable plan to select UpdateAllLatestCmd directly for a structurally qualified mixed owned-Derive/linked parent. A planned SDK-to-native escalation requires a known settled stale SDK result; unknown attempts never escalate. cold (default for apply) or cloud. cloud requires cloud completion but returns coldVerified:false; cold requires openOwned and owned clean editors before any model mutation. Optional explicit [{edgeId,sourceParameter,consumerAlias?,nativeDerivedParameter?}] map. Names are exact observations/caller mappings, not prefix/suffix rules. Optional opaque caller mapping to distinguish component, body, native occurrence and proxy metadata contexts; names and :n occurrence suffixes are not identity. Optional positive bounded reachable-document limit; omitted documents are reported, never silently dropped. Optional positive bounded changed-document limit; settled continuations do not resave confirmed-current files. Optional positive scheduling budget; limits starting further work and never cancels a running SDK call. Required immutable request/journal identity; a new request does not replay an earlier unknown apply. Required for apply and optional for inspect; apply executes only this write-once local plan. Required CLI-local journal directory; numbered write-once receipts are request-bound and must not be on a network filesystem. Apply only; strict true authorizes this one immutable plan. No per-file confirmations. Optional map keyed by exact fileId, supplying the existing .11 request-bound lease/target for a planned direct native route or qualified fallback. No lease is minted or widened here. schemaVersion root requestId reportPath {"schemaVersion":1,"phase":"audit","root":{"projectId":"PROJECT_ID","fileId":"ROOT_FILE_ID","version":7},"requestId":"audit-001","reportPath":"./references-audit"} Non-atomic cross-file effects. Uses Document.documentReferences plus unsuppressed owned Derive features; childReferences is supplemental version evidence only after a proven forward edge. No reachability is inferred from cloud childReferences alone. Dirty, old, duplicate, uneditable, unresolved, incomplete-cloud, conflicting-pin, cycle or unhealthy-history nodes block dependent parents and report independent work. Broken copied-feature context returns blocked repairRequired; equal cached BRep does not authorize reselect, repair or refresh. An explicitly mapped DerivedParameter value mismatch at an already-current target version is blocked as currentVersionBindingMismatch/repairRequired, not scheduled as another Update All. Diagnose it separately; neither current version flags nor successful computeAll prove correct derived values. Document.updateAllReferences, DocumentReference.getLatestVersion, GetLatestCmd, GetAllLatestCmd and UpdateAllLatestCmd are distinct. Routine mixed-parent native escalation uses the shipped .11 one-shot watcher and only a request-bound lease; modal acceptance is not domain PASS. No selection/reselect or mass update across conflicting pins/out-of-scope edges. Audit/plan are non-model-writing. Only explicitly openOwned may open/activate owned clean editors. Inspect has no Fusion calls/lifecycle. Apply rechecks identity, versions, command/UI, history, writability and health per action; saves changed same-lineage files only. Unknown submit/save remains unknown, with no replay, restore-save or retry until reconciled. Getter errors such as InternalValidationError : doc remain diagnostics; they are neither corruption proof nor success. Bindings, internal/display parameter values and units, health, physical response, cloud completion and cold persistence are separate evidence. A green status/getter/current flag alone is insufficient. No setSourceEntities, reselect, promote, alias freeze, Derive recreation, lineage replacement, source publication, repair algorithm, F3Z or same-name upload. Those are outside ordinary refresh; same-name upload creates a new file ID. DataFile.promote is only a separate explicit repair possibility after equivalence review, never automatic. Native qualification is environment-specific. The historical SDK-only mixed-parent update left an owned Derive stale; actual UpdateAllLatestCmd worked in one qualified environment, while .11 later recorded UI-submitted attempts whose native poststate remained stale. Neither universal SDK failure nor universal UI success is claimed. Audit, plan, apply or inspect one pinned reachable reference graph with version, native Derive and cold-durability evidence. references refresh --data \'<object>\' [--json]',
    example: {
      schemaVersion: 1,
      phase: "audit",
      root: { projectId: "PROJECT_ID", fileId: "ROOT_FILE_ID", version: 7 },
      requestId: "audit-001",
      reportPath: "./references-audit",
    },
  },
  {
    item: {
      id: "route.create3d",
      kind: "operation",
      method: "route create3d",
      summary:
        "Numerically solve a 3D centerline through waypoints with end tangents and a transport frame; report arc length, min bend radius, self-contact and clearances.",
      implementation: "catalog-declared",
      service: "python:route.create3d",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["waypoints"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "No unstable Frenet frame; bend radius is the local circumradius of sample triples and inflections are handled. AWG does not define insulation diameter; declare the section/envelope explicitly.",
        "Endpoints alone do not define a flexible route; waypoints/constraints are explicit. Native 3D sweep generation reuses shape.route existing-path mode and is not created here.",
      ],
    },
    searchText:
      'route.create3d route create3d cad route create3d Numerically solve a 3D centerline through waypoints with end tangents and a transport frame; report arc length, min bend radius, self-contact and clearances. schemaVersion waypoints interpolation endTangents up bendConstraints twist obstacles minimumClearance normalSections section frame representation Required integer 1. Array of at least two [x,y,z] length-expression waypoints. spline (default, Catmull-Rom through all waypoints) or polyline. Optional {start:[dx,dy,dz],end:[dx,dy,dz]} requested end tangents; reported against the computed tangent. Transport-frame up direction, default [0,0,1]; stable through inflections. Optional {minRadius:length} declared bend limit. Optional total twist angle. Optional array of {point:[x,y,z]} clearance obstacles. Nonnegative clearance expression, default 0 mm. Optional array of {station:length} stations for normal-section reports. Optional native profile ref for a sweep (existing shape.route path mode; not generated here). Optional frame label. recipe (default); native persistent 3D path is a declared gap. waypoints {"schemaVersion":1,"waypoints":[["0 mm","0 mm","0 mm"],["0 mm","10 mm","10 mm"],["0 mm","0 mm","20 mm"]],"up":[0,0,1]} No unstable Frenet frame; bend radius is the local circumradius of sample triples and inflections are handled. AWG does not define insulation diameter; declare the section/envelope explicitly. Endpoints alone do not define a flexible route; waypoints/constraints are explicit. Native 3D sweep generation reuses shape.route existing-path mode and is not created here. Numerically solve a 3D centerline through waypoints with end tangents and a transport frame; report arc length, min bend radius, self-contact and clearances.',
    example: {
      schemaVersion: 1,
      waypoints: [
        ["0 mm", "0 mm", "0 mm"],
        ["0 mm", "10 mm", "10 mm"],
        ["0 mm", "0 mm", "20 mm"],
      ],
      up: [0, 0, 1],
    },
  },
  {
    item: {
      id: "route.inspect",
      kind: "operation",
      method: "route inspect",
      summary:
        "Inspect a route from waypoints or an explicit centerline: arc length, min neutral-axis bend radius, transport frames, self-contact and clearances.",
      implementation: "catalog-declared",
      service: "python:route.inspect",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Bend radius is numerically sampled, not an analytic exactness guarantee; the centerline is a recipe/numerical model, not a native parametric path.",
      ],
    },
    searchText:
      'route.inspect route inspect cad route inspect Inspect a route from waypoints or an explicit centerline: arc length, min neutral-axis bend radius, transport frames, self-contact and clearances. schemaVersion waypoints centerline interpolation up obstacles minimumClearance normalSections frame Required integer 1. Array of [x,y,z] waypoints (exclusive with centerline). Explicit array of [x,y,z] sample points (exclusive with waypoints). spline (default) or polyline when waypoints are supplied. Transport-frame up direction, default [0,0,1]. Optional array of {point:[x,y,z]} obstacles. Nonnegative clearance expression, default 0 mm. Optional array of {station:length} stations. Optional frame label. {"schemaVersion":1,"waypoints":[["0 mm","0 mm","0 mm"],["0 mm","10 mm","0 mm"],["10 mm","10 mm","0 mm"]]} Bend radius is numerically sampled, not an analytic exactness guarantee; the centerline is a recipe/numerical model, not a native parametric path. Inspect a route from waypoints or an explicit centerline: arc length, min neutral-axis bend radius, transport frames, self-contact and clearances.',
    example: {
      schemaVersion: 1,
      waypoints: [
        ["0 mm", "0 mm", "0 mm"],
        ["0 mm", "10 mm", "0 mm"],
        ["10 mm", "10 mm", "0 mm"],
      ],
    },
  },
  {
    item: {
      id: "route.cut-list",
      kind: "operation",
      method: "route cut-list",
      summary:
        "Compute cut lengths under the explicit interpretation cutLength = L * allowanceFactor + 2 * serviceTail (1.1*L + 2*15 mm default), never double-adding a modeled tail.",
      implementation: "catalog-declared",
      service: "python:route.cut-list",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["length"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Cut length is a declared interpretation, not a durability or cycle-life claim. Service tail is added exactly once; set serviceTailModeled:true when it is already modeled.",
      ],
    },
    searchText:
      'route.cut-list route cut-list cad route cut-list Compute cut lengths under the explicit interpretation cutLength = L * allowanceFactor + 2 * serviceTail (1.1*L + 2*15 mm default), never double-adding a modeled tail. schemaVersion length allowanceFactor serviceTail serviceTailModeled pieces frame Required integer 1. Positive neutral-axis length expression L. Finite factor >= 1.0, default 1.1. Nonnegative per-end service tail length, default 15 mm. Boolean, default false; true means the tail is already in L and is not added again. Positive integer piece count, default 1. Optional frame label. length {"schemaVersion":1,"length":"100 mm","allowanceFactor":1.1,"serviceTail":"15 mm"} Cut length is a declared interpretation, not a durability or cycle-life claim. Service tail is added exactly once; set serviceTailModeled:true when it is already modeled. Compute cut lengths under the explicit interpretation cutLength = L * allowanceFactor + 2 * serviceTail (1.1*L + 2*15 mm default), never double-adding a modeled tail.',
    example: {
      schemaVersion: 1,
      length: "100 mm",
      allowanceFactor: 1.1,
      serviceTail: "15 mm",
    },
  },
  {
    item: {
      id: "route.motion-states",
      kind: "operation",
      method: "route motion-states",
      summary:
        "Report route state at the cartesian product of PAN/TILT extremes, preserving neutral-axis length and classifying each state as set, numerically-solved or native-dependent.",
      implementation: "catalog-declared",
      service: "python:route.motion-states",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["length"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The PAN x TILT product is evaluated at extremes, not a synchronous diagonal track. Required bend radius is a numerical upper-bound model of the swept articulation; no cycle-life or durability claim is made without a cycle test.",
      ],
    },
    searchText:
      'route.motion-states route motion-states cad route motion-states Report route state at the cartesian product of PAN/TILT extremes, preserving neutral-axis length and classifying each state as set, numerically-solved or native-dependent. schemaVersion length pan tilt poses minBendRadius state representation frame Required integer 1. Positive neutral-axis length L, preserved across every pose. {min,max} angular range expressions. {min,max} angular range expressions. Explicit array of {pan,tilt,bendRadius?} poses (exclusive with pan/tilt ranges). Optional declared tightest bend radius the route can achieve. set, numerically-solved (default) or native-dependent. recipe (default). Optional frame label. length {"schemaVersion":1,"length":"100 mm","pan":{"min":"-45 deg","max":"45 deg"},"tilt":{"min":"-30 deg","max":"30 deg"},"minBendRadius":"5 mm"} The PAN x TILT product is evaluated at extremes, not a synchronous diagonal track. Required bend radius is a numerical upper-bound model of the swept articulation; no cycle-life or durability claim is made without a cycle test. Report route state at the cartesian product of PAN/TILT extremes, preserving neutral-axis length and classifying each state as set, numerically-solved or native-dependent.',
    example: {
      schemaVersion: 1,
      length: "100 mm",
      pan: { min: "-45 deg", max: "45 deg" },
      tilt: { min: "-30 deg", max: "30 deg" },
      minBendRadius: "5 mm",
    },
  },
  {
    item: {
      id: "selection.rule.define",
      kind: "operation",
      method: "selection rule define",
      summary:
        "Define a versioned, project/document-owned native entity selection rule and persist its manifest in the shared artifact store.",
      implementation: "catalog-declared",
      service: "coordinator:selection-rules",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["ruleId", "query"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "A definition is accepted only when the current native query and exclusions satisfy expected cardinality.",
        "The result includes an opaque ArtifactStore reference; retain it for later inspect/resolve/check calls.",
        "Native Fusion qualification has not been performed. Offline fake-backend tests do not establish native topology or restore behavior.",
      ],
    },
    searchText:
      'selection.rule.define selection rule define cad selection rule define Define a versioned, project/document-owned native entity selection rule and persist its manifest in the shared artifact store. schemaVersion ruleId query exclude Optional integer 1. Stable caller-chosen identifier, 1..128 printable characters. Existing entity.find query filters with explicit kind, expected cardinality, and explicit component/occurrence/body/feature or instances:true scope. unique is not supported. The manifest pins project, saved document version and instance scope. Optional array of at most 64 entity.find filter objects, evaluated in the same kind/frame/instance scope before checking final expected cardinality. ruleId query {"ruleId":"outer-cylinder-faces","query":{"kind":"face","scope":{"body":{"name":"Housing"}},"filters":{"geometry":"cylinder","radius":"12 mm"},"expect":1},"exclude":[{"name":"InspectionOnly"}]} A definition is accepted only when the current native query and exclusions satisfy expected cardinality. The result includes an opaque ArtifactStore reference; retain it for later inspect/resolve/check calls. Native Fusion qualification has not been performed. Offline fake-backend tests do not establish native topology or restore behavior. Define a versioned, project/document-owned native entity selection rule and persist its manifest in the shared artifact store.',
    example: {
      ruleId: "outer-cylinder-faces",
      query: {
        kind: "face",
        scope: { body: { name: "Housing" } },
        filters: { geometry: "cylinder", radius: "12 mm" },
        expect: 1,
      },
      exclude: [{ name: "InspectionOnly" }],
    },
  },
  {
    item: {
      id: "selection.rule.inspect",
      kind: "operation",
      method: "selection rule inspect",
      summary:
        "Load an owned selection rule artifact and inspect its version, scope and resolver provenance without querying current topology.",
      implementation: "catalog-declared",
      service: "coordinator:selection-rules",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["artifact"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The exact --doc-file-id pin must match the stored DataFile; project/document ownership and artifact hash are checked before return.",
        "Inspection does not re-run predicates or validate current topology.",
      ],
    },
    searchText:
      'selection.rule.inspect selection rule inspect cad selection rule inspect Load an owned selection rule artifact and inspect its version, scope and resolver provenance without querying current topology. artifact Opaque version-1 artifact reference returned by selection.rule.define or a successful resolve/check; it is bound to the exact project and DataFile ID. artifact {"artifact":{"version":1,"artifactId":"selection_artifact_1","projectId":"project_selection_1","documentFileId":"file_selection_1","documentCreationId":"creation_selection_1","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}} The exact --doc-file-id pin must match the stored DataFile; project/document ownership and artifact hash are checked before return. Inspection does not re-run predicates or validate current topology. Load an owned selection rule artifact and inspect its version, scope and resolver provenance without querying current topology.',
    example: {
      artifact: {
        version: 1,
        artifactId: "selection_artifact_1",
        projectId: "project_selection_1",
        documentFileId: "file_selection_1",
        documentCreationId: "creation_selection_1",
        sha256:
          "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      },
    },
  },
  {
    item: {
      id: "selection.rule.resolve",
      kind: "operation",
      method: "selection rule resolve",
      summary:
        "Re-run a persisted selection rule against current native topology and report resolved, split, merge, missing, stale or ambiguous status.",
      implementation: "catalog-declared",
      service: "coordinator:selection-rules",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["artifact"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "A changed saved source version is stale even if predicates still match; failed or changed-topology results do not advance the stored baseline.",
        "Historical native references are provenance only. The operation re-runs entity.find and never chooses a first result or repairs a stale reference.",
        "The exact --doc-file-id pin, stored project/document owner, and artifact hash are checked before native dispatch.",
      ],
    },
    searchText:
      'selection.rule.resolve selection rule resolve cad selection rule resolve Re-run a persisted selection rule against current native topology and report resolved, split, merge, missing, stale or ambiguous status. artifact Opaque version-1 artifact reference returned by selection.rule.define or a successful resolve/check. artifact {"artifact":{"version":1,"artifactId":"selection_artifact_1","projectId":"project_selection_1","documentFileId":"file_selection_1","documentCreationId":"creation_selection_1","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}} A changed saved source version is stale even if predicates still match; failed or changed-topology results do not advance the stored baseline. Historical native references are provenance only. The operation re-runs entity.find and never chooses a first result or repairs a stale reference. The exact --doc-file-id pin, stored project/document owner, and artifact hash are checked before native dispatch. Re-run a persisted selection rule against current native topology and report resolved, split, merge, missing, stale or ambiguous status.',
    example: {
      artifact: {
        version: 1,
        artifactId: "selection_artifact_1",
        projectId: "project_selection_1",
        documentFileId: "file_selection_1",
        documentCreationId: "creation_selection_1",
        sha256:
          "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      },
    },
  },
  {
    item: {
      id: "selection.rule.check",
      kind: "operation",
      method: "selection rule check",
      summary:
        "Require a persisted selection rule to resolve unambiguously with its expected cardinality and unchanged saved source version.",
      implementation: "catalog-declared",
      service: "coordinator:selection-rules",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["artifact"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Only resolved status with the full expected cardinality passes. Split, merge, missing, stale and ambiguous remain failures.",
        "No native Fusion qualification or physical CAD acceptance is implied.",
      ],
    },
    searchText:
      'selection.rule.check selection rule check cad selection rule check Require a persisted selection rule to resolve unambiguously with its expected cardinality and unchanged saved source version. artifact Opaque version-1 artifact reference returned by selection.rule.define or a successful resolve/check. artifact {"artifact":{"version":1,"artifactId":"selection_artifact_1","projectId":"project_selection_1","documentFileId":"file_selection_1","documentCreationId":"creation_selection_1","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}} Only resolved status with the full expected cardinality passes. Split, merge, missing, stale and ambiguous remain failures. No native Fusion qualification or physical CAD acceptance is implied. Require a persisted selection rule to resolve unambiguously with its expected cardinality and unchanged saved source version.',
    example: {
      artifact: {
        version: 1,
        artifactId: "selection_artifact_1",
        projectId: "project_selection_1",
        documentFileId: "file_selection_1",
        documentCreationId: "creation_selection_1",
        sha256:
          "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      },
    },
  },
  {
    item: {
      id: "frame.context_audit",
      kind: "operation",
      method: "frame context_audit",
      summary:
        "Independently audit datum, native occurrence chain, root-qualified proxy transform2, sampled BRep points, provenance and visibility.",
      implementation: "catalog-declared",
      service: "python:frame.context_audit",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "ref",
          "sourceId",
          "instance",
          "datumToRoot",
          "datumSource",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The occurrence proxy transform2 is already root-qualified and is not multiplied by parent transforms again; nativeObject local transforms are observed separately.",
        "BRep validation compares at most 16 independent vertex witnesses. A pass is sampled evidence, not exact BRep equivalence.",
        "The caller must supply datumToRoot independently of the frame under audit; roundtrip consistency alone is not evidence.",
        "Native Fusion qualification and scratch restoration have not been performed.",
      ],
    },
    searchText:
      'frame.context_audit frame context_audit cad frame context_audit Independently audit datum, native occurrence chain, root-qualified proxy transform2, sampled BRep points, provenance and visibility. ref sourceId instance datumToRoot datumSource lengthToleranceCm matrixTolerance Body reference resolved in the pinned document. Stable caller-owned identity of the source definition. Full root-qualified occurrence path as string segments; [] is valid only for a root body. Independent row-major 4x4 transform; column vectors, translation in cm. Do not copy the proxy transform under audit. Independent observation provenance: {kind, version}. Optional positive translation/BRep point tolerance in cm (default 1e-7). Optional positive dimensionless matrix tolerance (default 1e-9). ref sourceId instance datumToRoot datumSource {"ref":{"kind":"body","name":"Housing"},"sourceId":"housing-definition-v3","instance":["Root:1","Housing:2"],"datumToRoot":[1,0,0,10,0,1,0,20,0,0,1,30,0,0,0,1],"datumSource":{"kind":"fixture-analytic-placement","version":1}} The occurrence proxy transform2 is already root-qualified and is not multiplied by parent transforms again; nativeObject local transforms are observed separately. BRep validation compares at most 16 independent vertex witnesses. A pass is sampled evidence, not exact BRep equivalence. The caller must supply datumToRoot independently of the frame under audit; roundtrip consistency alone is not evidence. Native Fusion qualification and scratch restoration have not been performed. Independently audit datum, native occurrence chain, root-qualified proxy transform2, sampled BRep points, provenance and visibility.',
    example: {
      ref: { kind: "body", name: "Housing" },
      sourceId: "housing-definition-v3",
      instance: ["Root:1", "Housing:2"],
      datumToRoot: [1, 0, 0, 10, 0, 1, 0, 20, 0, 0, 1, 30, 0, 0, 0, 1],
      datumSource: { kind: "fixture-analytic-placement", version: 1 },
    },
  },
  {
    item: {
      id: "snapshot.capture_v2",
      kind: "operation",
      method: "snapshot capture_v2",
      summary:
        "Capture an inline semantic snapshot v2 for explicit role/source/instance bindings without writing a snapshot store.",
      implementation: "catalog-declared",
      service: "python:snapshot.capture_v2",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["scope", "bindings"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Snapshot values are returned to the caller; no global or durable snapshot store is created.",
        "Geometry summaries, topology counts and sampled observations do not prove exact BRep equivalence.",
        "V1 snapshot behavior and output remain unchanged.",
      ],
    },
    searchText:
      'snapshot.capture_v2 snapshot capture_v2 cad snapshot capture_v2 Capture an inline semantic snapshot v2 for explicit role/source/instance bindings without writing a snapshot store. scope bindings {kind:\'explicit-bindings\', document:{creationId,fileId,version}} for the exactly pinned saved document. Up to 256 {role,sourceId,ref,instance} entries. Use complete root-qualified instance paths; [] selects a root body. scope bindings {"scope":{"kind":"explicit-bindings","document":{"creationId":"creation-1","fileId":"file-1","version":3}},"bindings":[{"role":"drive-body","sourceId":"motor-definition","ref":{"kind":"body","name":"Drive"},"instance":["Root:1","Motor:2"]},{"role":"root-bracket","sourceId":"root-definition","ref":{"kind":"body","name":"Bracket"},"instance":[]}]} Snapshot values are returned to the caller; no global or durable snapshot store is created. Geometry summaries, topology counts and sampled observations do not prove exact BRep equivalence. V1 snapshot behavior and output remain unchanged. Capture an inline semantic snapshot v2 for explicit role/source/instance bindings without writing a snapshot store.',
    example: {
      scope: {
        kind: "explicit-bindings",
        document: { creationId: "creation-1", fileId: "file-1", version: 3 },
      },
      bindings: [
        {
          role: "drive-body",
          sourceId: "motor-definition",
          ref: { kind: "body", name: "Drive" },
          instance: ["Root:1", "Motor:2"],
        },
        {
          role: "root-bracket",
          sourceId: "root-definition",
          ref: { kind: "body", name: "Bracket" },
          instance: [],
        },
      ],
    },
  },
  {
    item: {
      id: "snapshot.diff_v2",
      kind: "operation",
      method: "snapshot diff_v2",
      summary:
        "Compare two inline semantic snapshots v2 by role/source/instance and geometry, pose, attributes, topology and visibility.",
      implementation: "catalog-declared",
      service: "python:snapshot.diff_v2",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["before", "after"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Order-independent identity is (role, complete instance path); source changes, missing roles and duplicates remain observable even if native tokens change.",
        "Allowed movement applies only to pose, not identity, geometry, attributes, topology or visibility.",
        "Results are observational and do not claim exact BRep equivalence or a specific authorized delta.",
      ],
    },
    searchText:
      'snapshot.diff_v2 snapshot diff_v2 cad snapshot diff_v2 Compare two inline semantic snapshots v2 by role/source/instance and geometry, pose, attributes, topology and visibility. before after allowedMovedSubtrees tolerances Semantic snapshot v2 with explicit observational precision, scope and entity observations. Semantic snapshot v2 with the same document/scope identity. Optional list of nonempty root-qualified occurrence paths; permits pose changes only for each exact subtree and descendants. Optional positive finite absolute per-channel tolerances for geometry, pose, attributes, topology and visibility (default 1e-7). before after {"before":{"schemaVersion":2,"status":"partial","coverage":"partial","precision":"observational","exactBRepEquivalence":false,"scope":{"kind":"explicit-bindings","document":{"creationId":"creation-1","fileId":"file-1","version":3}},"entities":[]},"after":{"schemaVersion":2,"status":"partial","coverage":"partial","precision":"observational","exactBRepEquivalence":false,"scope":{"kind":"explicit-bindings","document":{"creationId":"creation-1","fileId":"file-1","version":3}},"entities":[]},"allowedMovedSubtrees":[["Root:1","Motor:2"]],"tolerances":{"geometry":1e-7,"pose":1e-7}} Order-independent identity is (role, complete instance path); source changes, missing roles and duplicates remain observable even if native tokens change. Allowed movement applies only to pose, not identity, geometry, attributes, topology or visibility. Results are observational and do not claim exact BRep equivalence or a specific authorized delta. Compare two inline semantic snapshots v2 by role/source/instance and geometry, pose, attributes, topology and visibility.',
    example: {
      before: {
        schemaVersion: 2,
        status: "partial",
        coverage: "partial",
        precision: "observational",
        exactBRepEquivalence: false,
        scope: {
          kind: "explicit-bindings",
          document: { creationId: "creation-1", fileId: "file-1", version: 3 },
        },
        entities: [],
      },
      after: {
        schemaVersion: 2,
        status: "partial",
        coverage: "partial",
        precision: "observational",
        exactBRepEquivalence: false,
        scope: {
          kind: "explicit-bindings",
          document: { creationId: "creation-1", fileId: "file-1", version: 3 },
        },
        entities: [],
      },
      allowedMovedSubtrees: [["Root:1", "Motor:2"]],
      tolerances: { geometry: 1e-7, pose: 1e-7 },
    },
  },
  {
    item: {
      id: "assembly.sequence",
      kind: "operation",
      method: "assembly sequence",
      summary:
        "Order parts from a rigid dependency graph with phases, removed parts and disconnected media; flexible media are disconnection prerequisites, never assembly joints.",
      implementation: "catalog-declared",
      service: "python:assembly.sequence",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["parts"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Flexible media (wires/hoses) are never rigidized into assembly joints; they only require disconnection. An exploded endpoint is not a feasible insertion path; swept-access feasibility belongs to service.path-check, not the dependency graph.",
      ],
    },
    searchText:
      'assembly.sequence assembly sequence cad assembly sequence Order parts from a rigid dependency graph with phases, removed parts and disconnected media; flexible media are disconnection prerequisites, never assembly joints. schemaVersion parts dependencies removedParts disconnectedMedia serviceStates phases frame Required integer 1. Nonempty array of unique part names. Array of [prerequisite, dependent] pairs: prerequisite is assembled before dependent. Array of part names to disassemble/service; removal order is reverse of assembly order. Array of {name, connects:[a,b], rigid?:bool}; media are disconnection prerequisites, never rigid joints (rigid defaults false). Array of {part, requires:[{state}|{media,state}|{part,action}]} real disconnection/service states. Array of {name, parts:[...]} grouping parts into assembly phases; each part in at most one phase. Optional frame label. parts {"schemaVersion":1,"parts":["base","connector","shaft","housing"],"dependencies":[["base","connector"],["connector","shaft"],["shaft","housing"]],"removedParts":["connector"],"disconnectedMedia":[{"name":"PWR-cable","connects":["connector","shaft"]}]} Flexible media (wires/hoses) are never rigidized into assembly joints; they only require disconnection. An exploded endpoint is not a feasible insertion path; swept-access feasibility belongs to service.path-check, not the dependency graph. Order parts from a rigid dependency graph with phases, removed parts and disconnected media; flexible media are disconnection prerequisites, never assembly joints.',
    example: {
      schemaVersion: 1,
      parts: ["base", "connector", "shaft", "housing"],
      dependencies: [
        ["base", "connector"],
        ["connector", "shaft"],
        ["shaft", "housing"],
      ],
      removedParts: ["connector"],
      disconnectedMedia: [
        { name: "PWR-cable", connects: ["connector", "shaft"] },
      ],
    },
  },
  {
    item: {
      id: "service.path-check",
      kind: "operation",
      method: "service path-check",
      summary:
        "Sample a swept withdrawal of a part outline in a declared plane and report clearances and blockers; an exploded endpoint is not a feasible insertion path.",
      implementation: "catalog-declared",
      service: "python:service.path-check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["part", "direction", "distance"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Swept access is sampled along a straight withdrawal in a declared plane; it is bounds, not a continuous collision proof. A full 3D rigid-body swept check against native bodies is a separate gate.",
      ],
    },
    searchText:
      'service.path-check service path-check cad service path-check Sample a swept withdrawal of a part outline in a declared plane and report clearances and blockers; an exploded endpoint is not a feasible insertion path. schemaVersion part direction distance obstacles minimumClearance samples frame Required integer 1. Object {name?, outline:[[x,y],...]} cross-section polygon in the withdrawal plane. Two finite unitless numbers [dx,dy] giving the withdrawal direction in the plane. Positive withdrawal length expression. Array of {name?, outline:[[x,y],...], span?:[start,end]} obstacle polygons; span limits where along the withdrawal the obstacle is present. Nonnegative clearance expression, default 0 mm. Positive integer number of swept-access stations, default 20. Optional frame label. part direction distance {"schemaVersion":1,"part":{"name":"tank","outline":[["-10 mm","0 mm"],["10 mm","0 mm"],["10 mm","20 mm"],["-10 mm","20 mm"]]},"direction":[0,1],"distance":"30 mm","obstacles":[{"name":"wall","outline":[["15 mm","0 mm"],["30 mm","0 mm"],["30 mm","50 mm"],["15 mm","50 mm"]]}]} Swept access is sampled along a straight withdrawal in a declared plane; it is bounds, not a continuous collision proof. A full 3D rigid-body swept check against native bodies is a separate gate. Sample a swept withdrawal of a part outline in a declared plane and report clearances and blockers; an exploded endpoint is not a feasible insertion path.',
    example: {
      schemaVersion: 1,
      part: {
        name: "tank",
        outline: [
          ["-10 mm", "0 mm"],
          ["10 mm", "0 mm"],
          ["10 mm", "20 mm"],
          ["-10 mm", "20 mm"],
        ],
      },
      direction: [0, 1],
      distance: "30 mm",
      obstacles: [
        {
          name: "wall",
          outline: [
            ["15 mm", "0 mm"],
            ["30 mm", "0 mm"],
            ["30 mm", "50 mm"],
            ["15 mm", "50 mm"],
          ],
        },
      ],
    },
  },
  {
    item: {
      id: "tool.access",
      kind: "operation",
      method: "tool access",
      summary:
        "Sweep a cylindrical tool envelope along an approach axis to a fastener and report reach, engagement and blockers; the cylinder is a simplification, not a fingers/grip model.",
      implementation: "catalog-declared",
      service: "python:tool.access",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["tool", "target", "entry"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "A cylindrical tool envelope is a simplification, not a full fingers/grip model. Reach and engagement are geometric; torque, grip and seating forces are not computed.",
      ],
    },
    searchText:
      'tool.access tool access cad tool access Sweep a cylindrical tool envelope along an approach axis to a fastener and report reach, engagement and blockers; the cylinder is a simplification, not a fingers/grip model. schemaVersion tool target entry obstacles minimumClearance samples frame Required integer 1. Object {diameter, length} cylindrical envelope; length must reach the engagement point. Object {origin, axis, engagementDepth?} fastener seat; the tool tip must reach origin + axis*engagementDepth. Object {origin, direction} tool access point and approach direction. Array of {name?, point:[x,y,z], radius?} or {name?, box:{min,max}} obstacles near the tool path. Nonnegative clearance expression, default 0 mm. Positive integer number of swept-access stations, default 20. Optional frame label. tool target entry {"schemaVersion":1,"tool":{"diameter":"6 mm","length":"40 mm"},"target":{"origin":["0 mm","0 mm","0 mm"],"axis":[0,0,1],"engagementDepth":"4 mm"},"entry":{"origin":["0 mm","0 mm","30 mm"],"direction":[0,0,-1]},"obstacles":[{"name":"rib","point":["6 mm","0 mm","15 mm"],"radius":"2 mm"}]} A cylindrical tool envelope is a simplification, not a full fingers/grip model. Reach and engagement are geometric; torque, grip and seating forces are not computed. Sweep a cylindrical tool envelope along an approach axis to a fastener and report reach, engagement and blockers; the cylinder is a simplification, not a fingers/grip model.',
    example: {
      schemaVersion: 1,
      tool: { diameter: "6 mm", length: "40 mm" },
      target: {
        origin: ["0 mm", "0 mm", "0 mm"],
        axis: [0, 0, 1],
        engagementDepth: "4 mm",
      },
      entry: { origin: ["0 mm", "0 mm", "30 mm"], direction: [0, 0, -1] },
      obstacles: [
        { name: "rib", point: ["6 mm", "0 mm", "15 mm"], radius: "2 mm" },
      ],
    },
  },
  {
    item: {
      id: "fixture.access",
      kind: "operation",
      method: "fixture access",
      summary:
        "Check that a part can seat onto fixture datums: pin/hole diameter fit, datum coincidence and approach reach with explicit prerequisites and blockers.",
      implementation: "catalog-declared",
      service: "python:fixture.access",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["part", "fixture", "pairs"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Seating is a declared-datum geometric check, not a native fixture/part collision solve. Prerequisites (missing features, undeclared diameters) are reported as blockers, not silently filled.",
      ],
    },
    searchText:
      'fixture.access fixture access cad fixture access Check that a part can seat onto fixture datums: pin/hole diameter fit, datum coincidence and approach reach with explicit prerequisites and blockers. schemaVersion part fixture pairs tolerance angleTolerance clearance frame Required integer 1. Object {name?, features:[{name,kind,origin,direction?,diameter?}]}; kind is pin, hole or datum. Object {name?, approach:{direction}, features:[...]}; approach is the seating direction. Nonempty array of [partFeature, fixtureFeature] mating pairs. Nonnegative length expression for datum coincidence, default 0.01 mm. Nonnegative angle expression for axis/datum alignment, default 1 deg. Nonnegative radial clearance required for a pin-in-hole fit, default 0 mm. Optional frame label. part fixture pairs {"schemaVersion":1,"part":{"name":"pcb","features":[{"name":"pinA","kind":"pin","origin":["0 mm","0 mm","0 mm"],"diameter":"2 mm"},{"name":"datA","kind":"datum","origin":["10 mm","0 mm","0 mm"],"direction":[0,0,1]}]},"fixture":{"approach":{"direction":[0,0,1]},"features":[{"name":"holeA","kind":"hole","origin":["0 mm","0 mm","0 mm"],"diameter":"2.1 mm"},{"name":"datA","kind":"datum","origin":["10 mm","0 mm","0 mm"],"direction":[0,0,1]}]},"pairs":[["pinA","holeA"],["datA","datA"]]} Seating is a declared-datum geometric check, not a native fixture/part collision solve. Prerequisites (missing features, undeclared diameters) are reported as blockers, not silently filled. Check that a part can seat onto fixture datums: pin/hole diameter fit, datum coincidence and approach reach with explicit prerequisites and blockers.',
    example: {
      schemaVersion: 1,
      part: {
        name: "pcb",
        features: [
          {
            name: "pinA",
            kind: "pin",
            origin: ["0 mm", "0 mm", "0 mm"],
            diameter: "2 mm",
          },
          {
            name: "datA",
            kind: "datum",
            origin: ["10 mm", "0 mm", "0 mm"],
            direction: [0, 0, 1],
          },
        ],
      },
      fixture: {
        approach: { direction: [0, 0, 1] },
        features: [
          {
            name: "holeA",
            kind: "hole",
            origin: ["0 mm", "0 mm", "0 mm"],
            diameter: "2.1 mm",
          },
          {
            name: "datA",
            kind: "datum",
            origin: ["10 mm", "0 mm", "0 mm"],
            direction: [0, 0, 1],
          },
        ],
      },
      pairs: [
        ["pinA", "holeA"],
        ["datA", "datA"],
      ],
    },
  },
  {
    item: {
      id: "shape.annular_segment",
      kind: "operation",
      method: "shape annular_segment",
      summary:
        "Extrude an expression-driven annular sector between inner and outer radii across a start/sweep span. Returns feature, bodies, healthState, message, helpers, local refs and dependency scope.",
      implementation: "catalog-declared",
      service: "python:shape.annular_segment",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "innerRadius", "outerRadius", "height"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Inner and outer radii are driving radial dimensions; start/sweep expressions initialize arc geometry only. Center is sketch-local and planar. Raw coordinates are initial values, not parameter links.",
        "Multi-operation recipe is not atomic; solver/kernel failures can leave helpers. Component scope only. Frame-derived plane geometry is constant and must be regenerated after source frame changes.",
      ],
    },
    searchText:
      'shape.annular_segment shape annular_segment cad shape annular_segment Extrude an expression-driven annular sector between inner and outer radii across a start/sweep span. Returns feature, bodies, healthState, message, helpers, local refs and dependency scope. name innerRadius outerRadius height center start sweep plane frame operation participants Required feature name; reserves name and name__section (plus name__plane when a frame is declared). Positive inner radius expression, strictly less than outerRadius. Positive outer radius expression. Positive extrusion length expression along the sketch normal. Three sketch-local length expressions for the arc center, default [0 mm,0 mm,0 mm]; z must evaluate to zero. Use plane/frame for 3D orientation. Angular expression measured from sketch +X, default 0 deg. Angular expression with magnitude in (0,360 deg), default 180 deg; use shape.ring for a full annulus. Native construction plane reference, default XY; mutually exclusive with frame. Named datum.frame or frame descriptor; creates a native plane aligned to the frame. newBody (default), join, cut or intersect. Optional nonempty native body ref array for cut/intersect extrusion. name innerRadius outerRadius height {"name":"Annulus","innerRadius":"10 mm","outerRadius":"20 mm","start":"0 deg","sweep":"120 deg","height":"5 mm"} Inner and outer radii are driving radial dimensions; start/sweep expressions initialize arc geometry only. Center is sketch-local and planar. Raw coordinates are initial values, not parameter links. Multi-operation recipe is not atomic; solver/kernel failures can leave helpers. Component scope only. Frame-derived plane geometry is constant and must be regenerated after source frame changes. Extrude an expression-driven annular sector between inner and outer radii across a start/sweep span. Returns feature, bodies, healthState, message, helpers, local refs and dependency scope.',
    example: {
      name: "Annulus",
      innerRadius: "10 mm",
      outerRadius: "20 mm",
      start: "0 deg",
      sweep: "120 deg",
      height: "5 mm",
    },
  },
  {
    item: {
      id: "shape.arc_strip",
      kind: "operation",
      method: "shape arc_strip",
      summary:
        "Extrude a curved strip built from a centerline arc or three-point circle with normal thickness. The blade center is explicit, never assumed at the global origin. Returns feature, bodies, healthState, message, helpers, refs and dependency scope.",
      implementation: "catalog-declared",
      service: "python:shape.arc_strip",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "thickness", "height"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Offset radii encode thickness as native expressions; centerline start/sweep and through-points are initial values only. Three-point centers are computed locally and are numeric snapshots. Off-origin centers require the explicit center/centerline input.",
        "Recipe is not atomic; kernel failures can leave helpers. Component scope only. Normal thickness is exact only for circular centerlines.",
      ],
    },
    searchText:
      'shape.arc_strip shape arc_strip cad shape arc_strip Extrude a curved strip built from a centerline arc or three-point circle with normal thickness. The blade center is explicit, never assumed at the global origin. Returns feature, bodies, healthState, message, helpers, refs and dependency scope. name thickness height centerline radius start sweep center plane frame operation participants Required feature name; reserves name and name__section (plus name__plane when a frame is declared). Positive normal (radial) thickness expression retained inside both offset-radius driving dimensions. Positive extrusion length expression. Arc descriptor {radius,start?,sweep?,center?} or three-point descriptor {start,through,end}; mutually exclusive with a top-level radius. Top-level centerline radius when centerline is omitted; combines with top-level start/sweep/center. Angular expression, default 0 deg. Angular expression with magnitude in (0,360 deg], default 90 deg. Three sketch-local length expressions for the strip center, default [0 mm,0 mm,0 mm]. Native construction plane, default XY; mutually exclusive with frame. Named datum.frame or frame descriptor; creates a native aligned plane. newBody (default), join, cut or intersect. Optional nonempty native body ref array for cut/intersect extrusion. name thickness height {"name":"Blade","centerline":{"radius":"30 mm","start":"10 deg","sweep":"80 deg"},"thickness":"2 mm","height":"20 mm"} Offset radii encode thickness as native expressions; centerline start/sweep and through-points are initial values only. Three-point centers are computed locally and are numeric snapshots. Off-origin centers require the explicit center/centerline input. Recipe is not atomic; kernel failures can leave helpers. Component scope only. Normal thickness is exact only for circular centerlines. Extrude a curved strip built from a centerline arc or three-point circle with normal thickness. The blade center is explicit, never assumed at the global origin. Returns feature, bodies, healthState, message, helpers, refs and dependency scope.',
    example: {
      name: "Blade",
      centerline: { radius: "30 mm", start: "10 deg", sweep: "80 deg" },
      thickness: "2 mm",
      height: "20 mm",
    },
  },
  {
    item: {
      id: "shape.can",
      kind: "operation",
      method: "shape can",
      summary:
        "Compose a revolved blank, an opening shell and optional edge fillets into a can. Reuses model.revolve/shell/fillet. Returns blank/shell/fillets plus feature wiring and helpers.",
      implementation: "catalog-declared",
      service: "python:shape.can",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "height", "wallThickness"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Blank revolve, shell and fillets are distinct native features; no atomic rollback. Opening-face and fillet-edge discovery uses centroid/center extremes along an X/Y/Z axis only. Wall thickness is uniform inside; a distinct bottom thickness is not modeled by the shell recipe.",
        "Native face/edge discovery requires the blank body to expose topology; the recipe reports helpers but does not verify shell feasibility.",
      ],
    },
    searchText:
      'shape.can shape can cad shape can Compose a revolved blank, an opening shell and optional edge fillets into a can. Reuses model.revolve/shell/fillet. Returns blank/shell/fillets plus feature wiring and helpers. name height wallThickness diameter profileData profile axis plane frame opening radii operation Required feature name; reserves name and name__section. Positive height expression retained as a driving dimension. Positive shell inside thickness expression. Positive blank diameter; exclusive with profileData/profile. Revolves a dimensioned rectangle about the axis. Structured revolve profile {plane?,geometry,constraints?,dimensions?}; exclusive with diameter/profile. Existing native closed profile; exclusive with diameter/profileData. Revolve axis, default Y; only X/Y/Z support automatic opening-face and fillet-edge discovery. Native construction plane, default XY; mutually exclusive with frame. Named datum.frame or frame descriptor. top (default), bottom or none; shell removes the extreme cap face. Array of positive fillet radius expressions applied to circular edges from the axis-extreme outward. newBody (default), join, cut or intersect for the blank revolve. name height wallThickness {"name":"Can","diameter":"40 mm","height":"60 mm","wallThickness":"1.5 mm","opening":"top","radii":["2 mm","1 mm"]} Blank revolve, shell and fillets are distinct native features; no atomic rollback. Opening-face and fillet-edge discovery uses centroid/center extremes along an X/Y/Z axis only. Wall thickness is uniform inside; a distinct bottom thickness is not modeled by the shell recipe. Native face/edge discovery requires the blank body to expose topology; the recipe reports helpers but does not verify shell feasibility. Compose a revolved blank, an opening shell and optional edge fillets into a can. Reuses model.revolve/shell/fillet. Returns blank/shell/fillets plus feature wiring and helpers.',
    example: {
      name: "Can",
      diameter: "40 mm",
      height: "60 mm",
      wallThickness: "1.5 mm",
      opening: "top",
      radii: ["2 mm", "1 mm"],
    },
  },
  {
    item: {
      id: "shape.impeller",
      kind: "operation",
      method: "shape impeller",
      summary:
        "Generate a hub cylinder, a seed blade arc-strip joined to it, an optional shroud/disk revolve and a circular blade pattern. Geometry generator, not aerodynamic design. Returns hub/blade/pattern and helpers with feature dependencies.",
      implementation: "catalog-declared",
      service: "python:shape.impeller",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "hub", "blade", "count"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The seed blade extrudes joined to the hub body; the circular pattern depends on the blade feature. Shroud/disk are revolved profiles, not swept aerodynamic surfaces. Geometry generator only: no flow, blade-count or structural design.",
        "Recipe is not atomic; kernel failures can leave hub/blade/pattern features. Blade centerline/arc inputs are initial values; radii remain driving dimensions.",
      ],
    },
    searchText:
      'shape.impeller shape impeller cad shape impeller Generate a hub cylinder, a seed blade arc-strip joined to it, an optional shroud/disk revolve and a circular blade pattern. Geometry generator, not aerodynamic design. Returns hub/blade/pattern and helpers with feature dependencies. name hub blade count shroud disk phase axis plane frame trim participants Required pattern name; reserves name plus hub/blade helper names. Descriptor {diameter,height,bore?}; positive diameter and height. Descriptor {thickness,radius?|innerRadius?|outerRadius?,start?,sweep?,height?,centerline?}; a seed arc-strip joined to the hub body. radius is the centerline; outerRadius/innerRadius are reduced to centerline radius plus strip thickness. The seed blade is extruded with a join that targets the hub implicitly: the blade must reach the hub (supply innerRadius equal to the hub radius, or a radius/thickness whose inner edge is no greater than the hub radius); an outerRadius-only blade with an inner edge beyond the hub radius joins no body and produces a detached blade. Integer >=2 or unitless parameter expression; includes the seed blade. Optional {profileData,thickness?}; revolved shroud profile joined to the hub. Optional {profileData,thickness?}; revolved disk profile joined to the hub. Angular expression, default 0 deg (recorded). Pattern axis, default Z. Native construction plane, default XY; mutually exclusive with frame. Named datum.frame or frame descriptor. Optional participant body refs trimming the blade. Optional native body refs limiting the blade extrusion. name hub blade count {"name":"Impeller","hub":{"diameter":"20 mm","height":"15 mm"},"blade":{"innerRadius":"10 mm","outerRadius":"40 mm","sweep":"60 deg","height":"15 mm"},"count":6} The seed blade extrudes joined to the hub body; the circular pattern depends on the blade feature. Shroud/disk are revolved profiles, not swept aerodynamic surfaces. Geometry generator only: no flow, blade-count or structural design. Recipe is not atomic; kernel failures can leave hub/blade/pattern features. Blade centerline/arc inputs are initial values; radii remain driving dimensions. Generate a hub cylinder, a seed blade arc-strip joined to it, an optional shroud/disk revolve and a circular blade pattern. Geometry generator, not aerodynamic design. Returns hub/blade/pattern and helpers with feature dependencies.',
    example: {
      name: "Impeller",
      hub: { diameter: "20 mm", height: "15 mm" },
      blade: {
        innerRadius: "10 mm",
        outerRadius: "40 mm",
        sweep: "60 deg",
        height: "15 mm",
      },
      count: 6,
    },
  },
  {
    item: {
      id: "shape.boss_pattern",
      kind: "operation",
      method: "shape boss_pattern",
      summary:
        "Generate a seed boss cylinder with an optional coaxial hole/insert, then repeat it in a rectangular, circular or explicit-list layout. Returns boss/hole/pattern with real helper and feature dependencies.",
      implementation: "catalog-declared",
      service: "python:shape.boss_pattern",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "boss", "layout"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The hole (when present) depends on the boss body; the pattern depends on the seed feature(s). List layouts emit per-position seed copies rather than a native pattern feature.",
        "Recipe is not atomic. insert and hole share the same recess recipe and are not distinct insert geometry.",
      ],
    },
    searchText:
      'shape.boss_pattern shape boss_pattern cad shape boss_pattern Generate a seed boss cylinder with an optional coaxial hole/insert, then repeat it in a rectangular, circular or explicit-list layout. Returns boss/hole/pattern with real helper and feature dependencies. name boss hole insert layout frame plane phase extent participants operation Required pattern name; reserves boss and hole helper names. Descriptor {diameter,height}; positive diameter and height. Seed is a dimension-driven cylinder. Optional {diameter,depth}; a native hole whose participants are the boss body. Optional {diameter,depth}; treated as a hole-sized insert recess. Descriptor {type:rectangular|circular|list}. rectangular: {direction,quantity,distance,directionTwo?,quantityTwo?,distanceTwo?,distanceType?}. circular: {axis,quantity,angle?,phase?}. list: {positions:[[x,y,z],...]}. Named datum.frame or frame descriptor orienting the seed plane. Native construction plane, default XY; mutually exclusive with frame. Angular expression, default 0 deg (recorded). Recorded extent descriptor; the seed boss/cylinder retains its own height. Optional native body refs limiting the boss extrusion. newBody (default), join, cut or intersect for the seed boss. name boss layout {"name":"Bosses","boss":{"diameter":"8 mm","height":"5 mm"},"hole":{"diameter":"3 mm","depth":"5 mm"},"layout":{"type":"circular","axis":"Z","quantity":6,"angle":"360 deg"}} The hole (when present) depends on the boss body; the pattern depends on the seed feature(s). List layouts emit per-position seed copies rather than a native pattern feature. Recipe is not atomic. insert and hole share the same recess recipe and are not distinct insert geometry. Generate a seed boss cylinder with an optional coaxial hole/insert, then repeat it in a rectangular, circular or explicit-list layout. Returns boss/hole/pattern with real helper and feature dependencies.',
    example: {
      name: "Bosses",
      boss: { diameter: "8 mm", height: "5 mm" },
      hole: { diameter: "3 mm", depth: "5 mm" },
      layout: { type: "circular", axis: "Z", quantity: 6, angle: "360 deg" },
    },
  },
  {
    item: {
      id: "shape.box",
      kind: "operation",
      method: "shape box",
      summary:
        "Create an origin-anchored, dimension-driven rectangular prism. Returns feature, bodies, healthState, message, helpers and recipe.",
      implementation: "catalog-declared",
      service: "python:shape.box",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "width", "depth", "height"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "New body only, local origin corner; use datums for placement. Component scope only. Dimensions retain expressions, not fixed geometry. Helper name collisions rejected. Multi-operation recipe is not atomic; kernel failures can leave helpers.",
      ],
    },
    searchText:
      'shape.box shape box cad shape box Create an origin-anchored, dimension-driven rectangular prism. Returns feature, bodies, healthState, message, helpers and recipe. name width depth height plane Feature name; helper sketch is name__section. Positive sketch-X length expression. Positive sketch-Y length expression. Positive extrusion length expression along plane normal. Native construction plane reference, default XY. name width depth height {"name":"Block","width":"40 mm","depth":"20 mm","height":"10 mm"} New body only, local origin corner; use datums for placement. Component scope only. Dimensions retain expressions, not fixed geometry. Helper name collisions rejected. Multi-operation recipe is not atomic; kernel failures can leave helpers. Create an origin-anchored, dimension-driven rectangular prism. Returns feature, bodies, healthState, message, helpers and recipe.',
    example: { name: "Block", width: "40 mm", depth: "20 mm", height: "10 mm" },
  },
  {
    item: {
      id: "shape.cylinder",
      kind: "operation",
      method: "shape cylinder",
      summary:
        "Create an origin-centered radius-dimensioned cylinder. Returns model feature result plus helpers and recipe.",
      implementation: "catalog-declared",
      service: "python:shape.cylinder",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "radius", "height"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "New body only, centered at sketch origin. Component scope only. Recipe is not atomic. Plane faces and arbitrary center coordinates are unsupported; use datums.",
      ],
    },
    searchText:
      'shape.cylinder shape cylinder cad shape cylinder Create an origin-centered radius-dimensioned cylinder. Returns model feature result plus helpers and recipe. name radius height plane Feature name; reserves name__section. Positive length expression retained as a driving radius dimension. Positive extrusion length expression. Native construction plane reference, default XY. name radius height {"name":"Shaft","radius":"shaft_diameter / 2","height":"50 mm"} New body only, centered at sketch origin. Component scope only. Recipe is not atomic. Plane faces and arbitrary center coordinates are unsupported; use datums. Create an origin-centered radius-dimensioned cylinder. Returns model feature result plus helpers and recipe.',
    example: { name: "Shaft", radius: "shaft_diameter / 2", height: "50 mm" },
  },
  {
    item: {
      id: "shape.tube",
      kind: "operation",
      method: "shape tube",
      summary:
        "Extrude an expression-driven concentric annulus. Returns feature, bodies, healthState, message, helpers and recipe.",
      implementation: "catalog-declared",
      service: "python:shape.tube",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "outerRadius", "innerRadius", "height"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "New body only; circular tube centered on sketch origin. Selects the unique two-loop annular profile, never assumes a profile index. Component scope only; recipe is not atomic.",
      ],
    },
    searchText:
      'shape.tube shape tube cad shape tube Extrude an expression-driven concentric annulus. Returns feature, bodies, healthState, message, helpers and recipe. name outerRadius innerRadius height plane Feature name; reserves name__section. Positive outer radius expression. Positive inner radius expression, strictly less than outerRadius. Positive extrusion expression. Native construction plane reference, default XY. name outerRadius innerRadius height {"name":"Tube","outerRadius":"25 mm","innerRadius":"25 mm - wall","height":"100 mm"} New body only; circular tube centered on sketch origin. Selects the unique two-loop annular profile, never assumes a profile index. Component scope only; recipe is not atomic. Extrude an expression-driven concentric annulus. Returns feature, bodies, healthState, message, helpers and recipe.',
    example: {
      name: "Tube",
      outerRadius: "25 mm",
      innerRadius: "25 mm - wall",
      height: "100 mm",
    },
  },
  {
    item: {
      id: "shape.ring",
      kind: "operation",
      method: "shape ring",
      summary:
        "Create a flat annular ring using two driving radii and an extrusion. Returns model result plus helpers and recipe.",
      implementation: "catalog-declared",
      service: "python:shape.ring",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "outerRadius", "innerRadius", "height"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Same annular extrusion recipe as tube, not a torus. New body, component scope, origin-centered. Non-atomic.",
      ],
    },
    searchText:
      'shape.ring shape ring cad shape ring Create a flat annular ring using two driving radii and an extrusion. Returns model result plus helpers and recipe. name outerRadius innerRadius height plane Feature name; reserves name__section. Positive outer radius expression. Positive radius less than outerRadius. Positive axial thickness expression. Native construction plane reference, default XY. name outerRadius innerRadius height {"name":"Washer","outerRadius":"12 mm","innerRadius":"5 mm","height":"2 mm"} Same annular extrusion recipe as tube, not a torus. New body, component scope, origin-centered. Non-atomic. Create a flat annular ring using two driving radii and an extrusion. Returns model result plus helpers and recipe.',
    example: {
      name: "Washer",
      outerRadius: "12 mm",
      innerRadius: "5 mm",
      height: "2 mm",
    },
  },
  {
    item: {
      id: "shape.cone",
      kind: "operation",
      method: "shape cone",
      summary:
        "Loft two coaxial dimensioned circular sections on expression-offset planes. Returns feature result and three helper references.",
      implementation: "catalog-declared",
      service: "python:shape.cone",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "baseRadius", "topRadius", "height"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Truncated cone only; zero-radius apex rejected. Solid new body, not a hollow reducer. Local origin, component scope. Loft and helpers preserve parameter equations but recipe is not atomic.",
      ],
    },
    searchText:
      'shape.cone shape cone cad shape cone Loft two coaxial dimensioned circular sections on expression-offset planes. Returns feature result and three helper references. name baseRadius topRadius height plane Feature name; reserves name__section, name__top and name__topPlane. Positive base radius expression. Positive top radius expression. Positive offset-plane expression. Native construction plane reference, default XY. name baseRadius topRadius height {"name":"Reducer","baseRadius":"30 mm","topRadius":"15 mm","height":"40 mm"} Truncated cone only; zero-radius apex rejected. Solid new body, not a hollow reducer. Local origin, component scope. Loft and helpers preserve parameter equations but recipe is not atomic. Loft two coaxial dimensioned circular sections on expression-offset planes. Returns feature result and three helper references.',
    example: {
      name: "Reducer",
      baseRadius: "30 mm",
      topRadius: "15 mm",
      height: "40 mm",
    },
  },
  {
    item: {
      id: "shape.revolved_profile",
      kind: "operation",
      method: "shape revolved_profile",
      summary:
        "Revolve a supplied profile OR create a sketch from structured profileData with explicit driving dimensions/constraints and revolve it. Returns model result; generated mode also returns helpers, local refs, dependency scope and isFullyConstrained.",
      implementation: "catalog-declared",
      service: "python:shape.revolved_profile",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["axis"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Only generated geometry explicitly bound by dimensions/constraints remains dependent; input coordinates alone are not parameter links. Returns the actual sketch constraint state, never assumes full constraint. No automatic constraint inference or profile repair.",
        "Generated sketches require native construction planes and component scope. Geometry and solver-list schemas, expressions, local selector types and all generated names are prevalidated. Name collisions reject the request with no changes, never reuse a sketch or overwrite geometry.",
        "Solver inconsistency, closed-profile topology, self-intersection and kernel feasibility cannot be guaranteed before creation. Recipes are not atomic; failures can leave named helpers. Explicit profileIndex range is checked after sketch creation.",
      ],
    },
    searchText:
      'shape.revolved_profile shape revolved_profile cad shape revolved_profile Revolve a supplied profile OR create a sketch from structured profileData with explicit driving dimensions/constraints and revolve it. Returns model result; generated mode also returns helpers, local refs, dependency scope and isFullyConstrained. profile profileData axis angle name operation Existing native closed profile reference, exclusive with profileData. Existing profile mode requires profile and axis, with optional name/angle/operation; previous usage remains supported. Generated mode requires name and profileData:{geometry:[...],plane?:XY,constraints?:[],dimensions?:[],profileIndex?:integer}. geometry entries require unique ASCII identifier name (origin reserved), type, and fields: line {start,end}; arc {center,start,sweep}; arc3 {start,through,end}; circle {center,radius}; spline {points:[...]}; point {point}. Every point is three length-expression strings in sketch-local XY (z must evaluate to zero). Optional construction boolean except on points. No fixed flag. Coordinates/radius/sweep initialize geometry only; use dimensions for retained equations. Names label returned refs, not aliases. Local selectors: name, name.start/end for lines/arcs, name.center for arcs/circles, name.fit0/fit1/... for spline fit points, origin. constraints entries {type,entities:[selectors]} support coincident, collinear, concentric, midpoint, parallel, perpendicular, horizontal, vertical, horizontalPoints, verticalPoints, tangent, smooth, equal, symmetry, using sketch.constrain ordering. dimensions entries {type,entities:[selectors],expression,text?:[three length expressions],orientation?:aligned|horizontal|vertical}. Supported driving dimensions: distance (two points), angle (two lines), radius/diameter (one arc/circle); orientation only for distance, default aligned; text defaults to [10 mm,10 mm,0 mm]. profileIndex is optional: omission requires exactly one resulting profile; explicit indices are topology-dependent. Native existing axis or suitable line/edge reference in the selected component; not a local generated label. Expression in (0,360 deg], default 360 deg, retained by the revolve feature. Required in profileData mode; reserves the feature name and name__section before any mutation. Optional in existing profile mode. newBody (default), join, cut or intersect. axis {"name":"TurnedPart","axis":"X","angle":"360 deg","profileData":{"plane":"XY","geometry":[{"name":"cap","type":"arc","center":["0 mm","0 mm","0 mm"],"start":["10 mm","0 mm","0 mm"],"sweep":"180 deg"},{"name":"base","type":"line","start":["-10 mm","0 mm","0 mm"],"end":["10 mm","0 mm","0 mm"]}],"constraints":[{"type":"coincident","entities":["cap.center","origin"]},{"type":"coincident","entities":["base.start","cap.end"]},{"type":"coincident","entities":["base.end","cap.start"]},{"type":"horizontal","entities":["base"]}],"dimensions":[{"type":"radius","entities":["cap"],"expression":"10 mm"}]}} Only generated geometry explicitly bound by dimensions/constraints remains dependent; input coordinates alone are not parameter links. Returns the actual sketch constraint state, never assumes full constraint. No automatic constraint inference or profile repair. Generated sketches require native construction planes and component scope. Geometry and solver-list schemas, expressions, local selector types and all generated names are prevalidated. Name collisions reject the request with no changes, never reuse a sketch or overwrite geometry. Solver inconsistency, closed-profile topology, self-intersection and kernel feasibility cannot be guaranteed before creation. Recipes are not atomic; failures can leave named helpers. Explicit profileIndex range is checked after sketch creation. Revolve a supplied profile OR create a sketch from structured profileData with explicit driving dimensions/constraints and revolve it. Returns model result; generated mode also returns helpers, local refs, dependency scope and isFullyConstrained.',
    example: {
      name: "TurnedPart",
      axis: "X",
      angle: "360 deg",
      profileData: {
        plane: "XY",
        geometry: [
          {
            name: "cap",
            type: "arc",
            center: ["0 mm", "0 mm", "0 mm"],
            start: ["10 mm", "0 mm", "0 mm"],
            sweep: "180 deg",
          },
          {
            name: "base",
            type: "line",
            start: ["-10 mm", "0 mm", "0 mm"],
            end: ["10 mm", "0 mm", "0 mm"],
          },
        ],
        constraints: [
          { type: "coincident", entities: ["cap.center", "origin"] },
          { type: "coincident", entities: ["base.start", "cap.end"] },
          { type: "coincident", entities: ["base.end", "cap.start"] },
          { type: "horizontal", entities: ["base"] },
        ],
        dimensions: [
          { type: "radius", entities: ["cap"], expression: "10 mm" },
        ],
      },
    },
  },
  {
    item: {
      id: "shape.bolt_circle",
      kind: "operation",
      method: "shape bolt_circle",
      summary:
        "Generate a parametric seed hole from pitch diameter and phase, then a native circular feature pattern; alternatively pattern explicit existing seed features. Returns model pattern result; generated mode adds seed result and helpers.",
      implementation: "catalog-declared",
      service: "python:shape.bolt_circle",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["quantity"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Generated mode is centered at component origin on XY, patterned around Z, and requires parametric history. Seed position comes from a linked projected coordinate datum, not evaluated fixed sketch coordinates; pitch, phase, diameter, depth and count dependencies are retained.",
        "Requires existing material for the hole to cut. Overlapping holes, material intersection and kernel feasibility are not predicted. No counterbore/countersink generation in this recipe; existing seed-feature mode can pattern such features.",
        "All reserved-name collisions and invalid inputs caught by preflight produce no changes. Multi-operation recipes are not atomic; kernel failures can leave helpers or a seed hole. No automatic overwrite or reuse.",
      ],
    },
    searchText:
      'shape.bolt_circle shape bolt_circle cad shape bolt_circle Generate a parametric seed hole from pitch diameter and phase, then a native circular feature pattern; alternatively pattern explicit existing seed features. Returns model pattern result; generated mode adds seed result and helpers. name pitchDiameter quantity phase diameter depth reverse participants entities axis angle Required generated-mode pattern name. Reserves name, name__seed, name__section, name__center and name__center__x/y/z. Optional existing-feature pattern name. Generated mode: positive length expression. Requires name, pitchDiameter, quantity, diameter and depth; excludes entities, axis and angle. Seed lies at [pitchDiameter/2*cos(phase),pitchDiameter/2*sin(phase),0] in component coordinates, with those expressions stored in coordinate-datum plane parameters. Integer >=2 or existing unitless parameter expression evaluating to an integer >=2; includes the seed. Retained as a native pattern quantity expression when supplied as a parameter expression. Generated mode only: angular expression measured counterclockwise from component +X, default 0 deg. Retained in seed-position equations; arbitrary signed angles allowed. Generated mode only: positive hole diameter expression passed to the native simple Hole feature. Generated mode only: positive native hole-depth expression. Generated mode only: boolean, default false, reverses the native hole\'s default cut direction. Generated mode only: optional nonempty array of native body refs limiting hole participants; resolved before creating helpers. Alternative existing-seed mode: nonempty native feature reference array. Requires entities, axis and quantity; supports optional angle and name. Mutually exclusive with generated hole inputs. Existing-seed mode only: native rotation axis reference. Generated mode always uses component Z through the origin. Existing-seed mode only: positive total pattern angle <=360 deg, default 360 deg. Generated mode always uses a full 360 deg pattern. quantity {"name":"BoltCircle","pitchDiameter":"60 mm","quantity":6,"phase":"30 deg","diameter":"5 mm","depth":"10 mm"} Generated mode is centered at component origin on XY, patterned around Z, and requires parametric history. Seed position comes from a linked projected coordinate datum, not evaluated fixed sketch coordinates; pitch, phase, diameter, depth and count dependencies are retained. Requires existing material for the hole to cut. Overlapping holes, material intersection and kernel feasibility are not predicted. No counterbore/countersink generation in this recipe; existing seed-feature mode can pattern such features. All reserved-name collisions and invalid inputs caught by preflight produce no changes. Multi-operation recipes are not atomic; kernel failures can leave helpers or a seed hole. No automatic overwrite or reuse. Generate a parametric seed hole from pitch diameter and phase, then a native circular feature pattern; alternatively pattern explicit existing seed features. Returns model pattern result; generated mode adds seed result and helpers.',
    example: {
      name: "BoltCircle",
      pitchDiameter: "60 mm",
      quantity: 6,
      phase: "30 deg",
      diameter: "5 mm",
      depth: "10 mm",
    },
  },
  {
    item: {
      id: "shape.slot",
      kind: "operation",
      method: "shape slot",
      summary:
        "Generate a constrained closed stadium from overall length, width, center position and angle, then extrude it; alternatively extrude an existing profile. Returns model.extrude result; generated mode adds slotGeometry, helpers and dependency scope.",
      implementation: "catalog-declared",
      service: "python:shape.slot",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["thickness"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Generated mode requires parametric history and a Fusion version exposing Sketch.addCenterToCenterSlot. The native builder seeds two cap arcs, two sides and a construction centerline without its optional width dimension. Explicit cap-center coincidence constraints link both arcs to projected coordinate datums, retaining length, position and angle equations; an explicit driving cap radius retains width/2. Seed coordinates are initial values only, not fixed geometry or regeneration by rescaling. Offline dependency tests do not certify Fusion solver regeneration or timeline health.",
        "Generated plane defaults to component XY with a signed parametric Z offset; a caller-selected native plane or an oriented frame plane is also supported. Degenerate length==width circles and width<=0 are rejected. No through-all extent.",
        "All generated names are reserved by preflight across native sketches, datums, features and bodies; collisions reject without changes. No overwrite/reuse. Multi-step kernel/solver failures and deferred participant/operation conflicts propagate and can leave partial helpers.",
      ],
    },
    searchText:
      'shape.slot shape slot cad shape slot Generate a constrained closed stadium from overall length, width, center position and angle, then extrude it; alternatively extrude an existing profile. Returns model.extrude result; generated mode adds slotGeometry, helpers and dependency scope. name length width position angle profile thickness operation symmetric participants plane frame Required generated-mode name; optional for the existing profile alternative. Generated mode reserves name, name__section, name__plane, name__start, name__end and each point\'s __x/__y/__z helper planes. Generated mode: overall stadium end-to-end length expression, strictly greater than width. Generated mode requires name, length, width and thickness, and excludes profile. Generated mode: positive diameter of both semicircular caps. A driving radial dimension on the start cap retains (width)/2; native stadium constraints maintain equal caps and tangent side lines. Generated mode only: three signed component-coordinate length expressions for stadium midpoint, default [0 mm,0 mm,0 mm]. Plane remains parallel to component XY; its Z offset is driven by position[2]. Generated mode only: signed angular expression from component +X toward +Y; default 0 deg. Cap centers are position +/- (length-width)/2*[cos(angle),sin(angle),0], retained as coordinate-datum equations, including zero and negative angle/coordinate cases. Alternative existing-profile mode: native profile reference; requires profile and thickness, with optional name, operation and symmetric. Exclusive with length/width/position/angle. Existing arbitrary outlines are accepted as before. Positive extrusion length expression, retained by the native feature. cut (default), newBody, join or intersect. Boolean, default false; true means total symmetric thickness. False extrudes in the sketch\'s positive normal direction. Generated mode only: optional nonempty native body-reference array for cut/intersect extrusion participantBodies. Do not combine with newBody/join: this conflict is rejected only after helpers and slot geometry have been created. Generated mode only: native construction plane reference, default XY. A non-XY plane orients the generated slot section. Mutually exclusive with frame. Generated mode only: named datum.frame or frame descriptor. Creates a native plane aligned to the frame and records cap-center coordinate datums in the frame-local plane. Mutually exclusive with a non-XY plane. thickness {"name":"MountSlot","length":"30 mm","width":"6 mm","position":["10 mm","-5 mm","0 mm"],"angle":"30 deg","thickness":"3 mm","symmetric":true} Generated mode requires parametric history and a Fusion version exposing Sketch.addCenterToCenterSlot. The native builder seeds two cap arcs, two sides and a construction centerline without its optional width dimension. Explicit cap-center coincidence constraints link both arcs to projected coordinate datums, retaining length, position and angle equations; an explicit driving cap radius retains width/2. Seed coordinates are initial values only, not fixed geometry or regeneration by rescaling. Offline dependency tests do not certify Fusion solver regeneration or timeline health. Generated plane defaults to component XY with a signed parametric Z offset; a caller-selected native plane or an oriented frame plane is also supported. Degenerate length==width circles and width<=0 are rejected. No through-all extent. All generated names are reserved by preflight across native sketches, datums, features and bodies; collisions reject without changes. No overwrite/reuse. Multi-step kernel/solver failures and deferred participant/operation conflicts propagate and can leave partial helpers. Generate a constrained closed stadium from overall length, width, center position and angle, then extrude it; alternatively extrude an existing profile. Returns model.extrude result; generated mode adds slotGeometry, helpers and dependency scope.',
    example: {
      name: "MountSlot",
      length: "30 mm",
      width: "6 mm",
      position: ["10 mm", "-5 mm", "0 mm"],
      angle: "30 deg",
      thickness: "3 mm",
      symmetric: true,
    },
  },
  {
    item: {
      id: "shape.slot_pattern",
      kind: "operation",
      method: "shape slot_pattern",
      summary:
        "Rectangularly pattern explicit slot seed features with expression-driven count and spacing. Returns pattern.rectangular result.",
      implementation: "catalog-declared",
      service: "python:shape.slot_pattern",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["entities", "direction", "quantity", "distance"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "One direction only. Create/dimension the seed slot first. No baked coordinate repetitions or automatic seed-outline generation.",
      ],
    },
    searchText:
      'shape.slot_pattern shape slot_pattern cad shape slot_pattern Rectangularly pattern explicit slot seed features with expression-driven count and spacing. Returns pattern.rectangular result. entities direction quantity distance distanceType name Nonempty native seed feature array. Native axis or linear geometry reference. Integer >=2 or unitless parameter expression; includes seed. Positive length expression. spacing (default) or extent. Optional pattern name. entities direction quantity distance {"entities":[{"token":"slot-cut-token"}],"direction":"X","quantity":4,"distance":"15 mm"} One direction only. Create/dimension the seed slot first. No baked coordinate repetitions or automatic seed-outline generation. Rectangularly pattern explicit slot seed features with expression-driven count and spacing. Returns pattern.rectangular result.',
    example: {
      entities: [{ token: "slot-cut-token" }],
      direction: "X",
      quantity: 4,
      distance: "15 mm",
    },
  },
  {
    item: {
      id: "shape.rib",
      kind: "operation",
      method: "shape rib",
      summary:
        "Create a profile-based prismatic rib by joining an expression-depth extrusion. Returns model.extrude result.",
      implementation: "catalog-declared",
      service: "python:shape.rib",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["profile", "thickness"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Closed-profile extrusion, not Fusion's open-curve Rib UI command. Does not auto-extend to surrounding faces. Seed sketch remains responsible for shape and position dependencies.",
      ],
    },
    searchText:
      'shape.rib shape rib cad shape rib Create a profile-based prismatic rib by joining an expression-depth extrusion. Returns model.extrude result. profile thickness symmetric operation name Native closed rib cross-section reference. Positive extrusion length expression. Boolean; default false, true means total symmetric thickness. join (default), newBody, cut or intersect. Optional feature name. profile thickness {"profile":{"kind":"profile","sketch":"RibSection","index":0},"thickness":"3 mm","symmetric":true} Closed-profile extrusion, not Fusion\'s open-curve Rib UI command. Does not auto-extend to surrounding faces. Seed sketch remains responsible for shape and position dependencies. Create a profile-based prismatic rib by joining an expression-depth extrusion. Returns model.extrude result.',
    example: {
      profile: { kind: "profile", sketch: "RibSection", index: 0 },
      thickness: "3 mm",
      symmetric: true,
    },
  },
  {
    item: {
      id: "shape.web",
      kind: "operation",
      method: "shape web",
      summary:
        "Create a profile-based planar web by joining a thickness-driven extrusion. Returns model.extrude result.",
      implementation: "catalog-declared",
      service: "python:shape.web",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["profile", "thickness"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Closed-profile web, not automatic face-to-face/open-curve web generation. Requires a suitably constrained seed sketch. Native selected-component inputs only.",
      ],
    },
    searchText:
      'shape.web shape web cad shape web Create a profile-based planar web by joining a thickness-driven extrusion. Returns model.extrude result. profile thickness symmetric operation name Native closed web cross-section reference. Positive extrusion expression. Boolean; default false, true uses total thickness. join (default), newBody, cut or intersect. Optional feature name. profile thickness {"profile":{"kind":"profile","sketch":"WebSection","index":0},"thickness":"2 mm","symmetric":true} Closed-profile web, not automatic face-to-face/open-curve web generation. Requires a suitably constrained seed sketch. Native selected-component inputs only. Create a profile-based planar web by joining a thickness-driven extrusion. Returns model.extrude result.',
    example: {
      profile: { kind: "profile", sketch: "WebSection", index: 0 },
      thickness: "2 mm",
      symmetric: true,
    },
  },
  {
    item: {
      id: "shape.route",
      kind: "operation",
      method: "shape route",
      summary:
        "Generate a line/arc or fitted-spline route from structured waypoints and explicit dimensions/constraints, then sweep an existing section; alternatively use an existing path. Generated result includes path, helpers, local refs and actual constraint state.",
      implementation: "catalog-declared",
      service: "python:shape.route",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["profile"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Generated route geometry is planar in a caller-selected construction plane. No general 3D waypoint solver, automatic fillets/elbows, bend-radius optimizer, collision avoidance or automatic profile positioning. Fitted splines are genuine SketchFittedSplines, not claimed to be automatically parameterized by their input point expressions.",
        "Returns isFullyConstrained from Fusion and an explicit partial-dependency description. Raw waypoint coordinates are initialization data only unless the user binds fit points/endpoints with dimensions and constraints. Name collisions are no-op errors, never implicit reuse or overwrite.",
        "Schemas, local selectors, dimensional expression validity, nonzero lines, noncollinear arc points and generated names are checked before mutation. Solver conflicts, path self-intersections and sweep feasibility remain kernel checks. Multi-step recipes are not atomic.",
      ],
    },
    searchText:
      'shape.route shape route cad shape route Generate a line/arc or fitted-spline route from structured waypoints and explicit dimensions/constraints, then sweep an existing section; alternatively use an existing path. Generated result includes path, helpers, local refs and actual constraint state. profile name waypoints plane interpolation segments constraints dimensions path twist taper operation Existing native section profile reference in the selected component. Orient/place the section appropriately for the generated route; no section-placement inference. Required waypoint-mode name; reserves name and name__route before mutation. Optional with an existing path. Generated mode: array of at least two [x,y,z] length-expression arrays in sketch-local XY; z must evaluate to zero. Requires name/profile/waypoints and excludes path. Initial coordinates alone do NOT create persistent equations. Use dimensions and constraints to drive route geometry. Waypoint mode only: native construction plane reference, default XY; controls the sketch-local frame. Waypoint mode only: segments (default) or spline. segments creates one named curve route0, route1, ... per pair of waypoints. spline creates one fitted spline named route0 through all waypoints and excludes segments. Waypoint/segments mode only: optional array with exactly waypoints.length-1 entries. Each is {type:line} or {type:arc,through:[three length expressions]}; arc uses a real three-point arc between adjacent waypoints through the supplied point. Omitted means all lines. Consecutive curve endpoints receive coincident constraints automatically; do not duplicate these connections in constraints. Arc points must be noncollinear. Waypoint mode only: array of {type,entities:[local selectors]}. Same supported constraint types and ordering as shape.revolved_profile profileData.constraints. Selectors: routeN, routeN.start/end/center for appropriate line/arc points, origin, or route0.fit0/fit1/... for spline fit points. Curves are not fixed. Constraints can anchor, orient and connect geometry; no automatic tangent/elbow constraints are inferred. Waypoint mode only: array of driving {type,entities:[local selectors],expression,text?:[length expressions],orientation?:aligned|horizontal|vertical}. distance needs two points, angle two lines, radius/diameter one arc. orientation is distance-only. Spline fit-point distances are supported, not spline curvature dimensions. Text defaults to [10 mm,10 mm,0 mm]. Only these explicit dimensions preserve parameter expressions from the input; raw waypoint and arc-through expressions only initialize geometry. Alternative existing-path mode: {curves:[refs],chain:none|connected|tangent}; automatic chaining takes one seed. Requires profile/path and excludes waypoint-mode fields. Existing path dependencies are preserved. Optional native sweep twist expression. Optional native sweep taper expression. newBody (default), join, cut or intersect. profile {"name":"Duct","profile":{"kind":"profile","sketch":"DuctSection","index":0},"plane":"XZ","waypoints":[["0 mm","0 mm","0 mm"],["0 mm","40 mm","0 mm"]],"constraints":[{"type":"coincident","entities":["route0.start","origin"]},{"type":"vertical","entities":["route0"]}],"dimensions":[{"type":"distance","entities":["route0.start","route0.end"],"expression":"40 mm"}]} Generated route geometry is planar in a caller-selected construction plane. No general 3D waypoint solver, automatic fillets/elbows, bend-radius optimizer, collision avoidance or automatic profile positioning. Fitted splines are genuine SketchFittedSplines, not claimed to be automatically parameterized by their input point expressions. Returns isFullyConstrained from Fusion and an explicit partial-dependency description. Raw waypoint coordinates are initialization data only unless the user binds fit points/endpoints with dimensions and constraints. Name collisions are no-op errors, never implicit reuse or overwrite. Schemas, local selectors, dimensional expression validity, nonzero lines, noncollinear arc points and generated names are checked before mutation. Solver conflicts, path self-intersections and sweep feasibility remain kernel checks. Multi-step recipes are not atomic. Generate a line/arc or fitted-spline route from structured waypoints and explicit dimensions/constraints, then sweep an existing section; alternatively use an existing path. Generated result includes path, helpers, local refs and actual constraint state.',
    example: {
      name: "Duct",
      profile: { kind: "profile", sketch: "DuctSection", index: 0 },
      plane: "XZ",
      waypoints: [
        ["0 mm", "0 mm", "0 mm"],
        ["0 mm", "40 mm", "0 mm"],
      ],
      constraints: [
        { type: "coincident", entities: ["route0.start", "origin"] },
        { type: "vertical", entities: ["route0"] },
      ],
      dimensions: [
        {
          type: "distance",
          entities: ["route0.start", "route0.end"],
          expression: "40 mm",
        },
      ],
    },
  },
  {
    item: {
      id: "shape.helix",
      kind: "operation",
      method: "shape helix",
      summary:
        "Generate a real helical centerline (BRep recipe, never native Coil) with optional section sweep, or sweep a caller-supplied existing helical path.",
      implementation: "catalog-declared",
      service: "python:shape.helix",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Generated mode returns a sampled helix plus fitted NURBS recipe, not a native Coil; native persistent 3D helical path insertion is a declared gap. The documented CoilFeatures collection exposes no add/createInput.",
        "Pitch and height are contradictory; supply pitch, or turns+height. Existing-path sweep remains implemented but does not certify a helical path. Recipes are not atomic.",
      ],
    },
    searchText:
      'shape.helix shape helix cad shape helix Generate a real helical centerline (BRep recipe, never native Coil) with optional section sweep, or sweep a caller-supplied existing helical path. schemaVersion frame radius axis pitch turns height hand startPhase tolerance maxSamples representation section profile path twist taper operation name Required 1 in generated mode. Required component in generated mode. Generated mode: positive helix radius length expression. Requires schemaVersion/frame and excludes path/profile. Generated mode: optional axis {origin:[x,y,z],direction:[x,y,z]} or native axis/edge ref; default +Z at origin. Generated mode: positive length expression; exclusive with height (height = pitch * turns). Generated mode: positive number of turns; required with height when pitch is omitted. Generated mode: positive total axial length expression; exclusive with pitch. right (default) or left. Angular expression, default 0 deg. Positive curve tolerance length, default 0.01 mm. Integer 4..100000, default 10000. recipe (default) or native (blocked without persistent helix API). Generated mode: optional profile ref to sweep along the generated helix. Existing-path mode: native section profile reference; exclusive with generated inputs. Existing-path mode: existing helical path descriptor {curves:[refs],chain?:none|connected|tangent}. Source geometry owns pitch/radius dependencies; the handler does not certify the path is helical. Existing-path mode: optional section twist expression, NOT helix turns or pitch. Existing-path mode: optional section taper expression. newBody (default), join, cut or intersect. Optional feature name. {"schemaVersion":1,"frame":"component","radius":"4 mm","pitch":"5.75 mm","turns":8,"hand":"right","startPhase":"0 deg","tolerance":"0.01 mm"} Generated mode returns a sampled helix plus fitted NURBS recipe, not a native Coil; native persistent 3D helical path insertion is a declared gap. The documented CoilFeatures collection exposes no add/createInput. Pitch and height are contradictory; supply pitch, or turns+height. Existing-path sweep remains implemented but does not certify a helical path. Recipes are not atomic. Generate a real helical centerline (BRep recipe, never native Coil) with optional section sweep, or sweep a caller-supplied existing helical path.',
    example: {
      schemaVersion: 1,
      frame: "component",
      radius: "4 mm",
      pitch: "5.75 mm",
      turns: 8,
      hand: "right",
      startPhase: "0 deg",
      tolerance: "0.01 mm",
    },
  },
  {
    item: {
      id: "sheet.bends",
      kind: "operation",
      method: "sheet bends",
      summary:
        "Compute a sheet-metal bend table: neutral radius and developed length per bend from an explicit K-factor or bend allowance, plus bend directions and process metadata. Bend allowance is never guessed.",
      implementation: "catalog-declared",
      service: "python:sheet.bends",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["thickness", "segments"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Bend allowance is never guessed: a bend missing both K and allowance is rejected. This is an external recipe; the native flat-pattern API is gated and not faked.",
      ],
    },
    searchText:
      'sheet.bends sheet bends cad sheet bends Compute a sheet-metal bend table: neutral radius and developed length per bend from an explicit K-factor or bend allowance, plus bend directions and process metadata. Bend allowance is never guessed. schemaVersion thickness segments fixedFace reliefs grain process representation frame Required integer 1. Positive material thickness. Nonempty array of {type:flat,length} and {type:bend,radius,angle,axis?,K?|allowance?} segments; every bend declares exactly one of K or allowance. Optional fixed-face label (folding reference). Optional array of relief descriptors. Optional grain direction label. Optional process metadata object. external (default) or native; native flat-pattern API is a gated availability. Optional frame label. thickness segments {"schemaVersion":1,"thickness":"1 mm","segments":[{"type":"flat","length":"20 mm"},{"type":"bend","radius":"2 mm","angle":"90 deg","axis":"y","K":0.5},{"type":"flat","length":"20 mm"}]} Bend allowance is never guessed: a bend missing both K and allowance is rejected. This is an external recipe; the native flat-pattern API is gated and not faked. Compute a sheet-metal bend table: neutral radius and developed length per bend from an explicit K-factor or bend allowance, plus bend directions and process metadata. Bend allowance is never guessed.',
    example: {
      schemaVersion: 1,
      thickness: "1 mm",
      segments: [
        { type: "flat", length: "20 mm" },
        { type: "bend", radius: "2 mm", angle: "90 deg", axis: "y", K: 0.5 },
        { type: "flat", length: "20 mm" },
      ],
    },
  },
  {
    item: {
      id: "sheet.form",
      kind: "operation",
      method: "sheet form",
      summary:
        "Form declared sheet segments into 3D neutral-axis geometry and produce the flat layout, bend table and flat-to-formed correspondence using an explicit external representation.",
      implementation: "catalog-declared",
      service: "python:sheet.form",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["thickness", "segments"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "External recipe geometry only; the public native flat-pattern API is gated and reported blocked when requested. An arbitrary solid body is not unfolded; FPC is not sheet metal.",
      ],
    },
    searchText:
      'sheet.form sheet form cad sheet form Form declared sheet segments into 3D neutral-axis geometry and produce the flat layout, bend table and flat-to-formed correspondence using an explicit external representation. schemaVersion thickness segments fixedFace representation reliefs grain process frame Required integer 1. Positive material thickness. Nonempty array of flat/bend segments (as sheet.bends). Optional fixed-face label. external (default) or native; native is reported blocked, never faked. Optional array of relief descriptors. Optional grain direction label. Optional process metadata object. Optional frame label. thickness segments {"schemaVersion":1,"thickness":"1 mm","segments":[{"type":"flat","length":"20 mm"},{"type":"bend","radius":"2 mm","angle":"90 deg","axis":"y","K":0.5},{"type":"flat","length":"20 mm"}],"representation":"external"} External recipe geometry only; the public native flat-pattern API is gated and reported blocked when requested. An arbitrary solid body is not unfolded; FPC is not sheet metal. Form declared sheet segments into 3D neutral-axis geometry and produce the flat layout, bend table and flat-to-formed correspondence using an explicit external representation.',
    example: {
      schemaVersion: 1,
      thickness: "1 mm",
      segments: [
        { type: "flat", length: "20 mm" },
        { type: "bend", radius: "2 mm", angle: "90 deg", axis: "y", K: 0.5 },
        { type: "flat", length: "20 mm" },
      ],
      representation: "external",
    },
  },
  {
    item: {
      id: "sheet.flat",
      kind: "operation",
      method: "sheet flat",
      summary:
        "Produce the flat layout and developed length of declared sheet segments; developed length equals formed neutral length with no scaling, and bend directions are reported.",
      implementation: "catalog-declared",
      service: "python:sheet.flat",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["thickness", "segments"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "External flat layout only; no DXF/SVG export and no native flat-pattern associativity. Developed length equals formed neutral length and is never scaled.",
      ],
    },
    searchText:
      'sheet.flat sheet flat cad sheet flat Produce the flat layout and developed length of declared sheet segments; developed length equals formed neutral length with no scaling, and bend directions are reported. schemaVersion thickness segments fixedFace representation reliefs grain process frame Required integer 1. Positive material thickness. Nonempty array of flat/bend segments (as sheet.bends). Optional fixed-face label. external (default) or native; native is reported blocked, never faked. Optional array of relief descriptors. Optional grain direction label. Optional process metadata object. Optional frame label. thickness segments {"schemaVersion":1,"thickness":"1 mm","segments":[{"type":"flat","length":"20 mm"},{"type":"bend","radius":"2 mm","angle":"90 deg","axis":"y","allowance":"3.9269908169872414 mm"}]} External flat layout only; no DXF/SVG export and no native flat-pattern associativity. Developed length equals formed neutral length and is never scaled. Produce the flat layout and developed length of declared sheet segments; developed length equals formed neutral length with no scaling, and bend directions are reported.',
    example: {
      schemaVersion: 1,
      thickness: "1 mm",
      segments: [
        { type: "flat", length: "20 mm" },
        {
          type: "bend",
          radius: "2 mm",
          angle: "90 deg",
          axis: "y",
          allowance: "3.9269908169872414 mm",
        },
      ],
    },
  },
  {
    item: {
      id: "simulation.capabilities",
      kind: "operation",
      method: "simulation capabilities",
      summary:
        "Read-only module/class metadata discovery. Reports module availability, preview evidence, stable FEAsolve unavailable in the supported profile, and entitlement notChecked.",
      implementation: "catalog-declared",
      service: "python:simulation.capabilities",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Imports adsk.sim but never instantiates or invokes Simulation/Study objects. Runtime class docs supplement the known September 2026 SDK preview specification; missing docs never imply stability.",
        "No Simulations.get: it can create a product. No study writes, mesh, solve, results, workspace activation or licensing checks.",
        "Simulation/Study preview APIs are documented as unsuitable for distributed programs. Module presence is not solver support. Native command examples are returned, not executed.",
      ],
    },
    searchText:
      "simulation.capabilities simulation capabilities cad simulation capabilities Read-only module/class metadata discovery. Reports module availability, preview evidence, stable FEAsolve unavailable in the supported profile, and entitlement notChecked. {} Imports adsk.sim but never instantiates or invokes Simulation/Study objects. Runtime class docs supplement the known September 2026 SDK preview specification; missing docs never imply stability. No Simulations.get: it can create a product. No study writes, mesh, solve, results, workspace activation or licensing checks. Simulation/Study preview APIs are documented as unsuitable for distributed programs. Module presence is not solver support. Native command examples are returned, not executed. Read-only module/class metadata discovery. Reports module availability, preview evidence, stable FEAsolve unavailable in the supported profile, and entitlement notChecked.",
    example: {},
  },
  {
    item: {
      id: "sketch.coordinate-check",
      kind: "operation",
      method: "sketch coordinate-check",
      summary:
        "Compare explicit sketch-local, model, and world coordinates with native sketch geometry and optionally read back a feature-owned BRep.",
      implementation: "catalog-declared",
      service: "python:sketch.coordinate-check",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "sketch", "expectations"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Read-only snapshot; no solve, recompute, activation, repair, or model mutation.",
        "Sketch/model roundtrip and native worldGeometry are separate evidence. Without an explicit occurrence, only a root-native sketch can be checked in root-world coordinates.",
        "Feature-body membership is not proof of generating-profile provenance.",
        "Unsupported requested native properties return unknown. This offline implementation is not native Fusion qualification.",
      ],
    },
    searchText:
      'sketch.coordinate-check sketch coordinate-check cad sketch coordinate-check Compare explicit sketch-local, model, and world coordinates with native sketch geometry and optionally read back a feature-owned BRep. schemaVersion sketch expectations tolerance occurrence featureBRep Integer 1. Native sketch reference in the selected component. Nonempty array of {entity, frame?, point?, center?, start?, end?, radius?, diameter?}. Entity is an explicit sketch point/curve reference. Point asserts SketchPoint.geometry; center asserts the analytic curve center; start/end assert defining SketchPoints. Coordinates and dimensions are unit-bearing expressions. frame is sketch(default), model, or world. Positive length expression for coordinate and dimension comparisons; default 0.001 mm. Optional explicit occurrence instancing the sketch component; required for root-world checks of a non-root sketch. Optional {feature, expectations} containing explicit BRep edge/face/vertex refs. Every entity must belong to one of the named feature\'s result bodies. BRep expectations use model frame only. schemaVersion sketch expectations {"schemaVersion":1,"sketch":"Section","expectations":[{"entity":{"token":"discovered-curve-token"},"center":["0 cm","0 cm","0 cm"],"diameter":"2 cm"}]} Read-only snapshot; no solve, recompute, activation, repair, or model mutation. Sketch/model roundtrip and native worldGeometry are separate evidence. Without an explicit occurrence, only a root-native sketch can be checked in root-world coordinates. Feature-body membership is not proof of generating-profile provenance. Unsupported requested native properties return unknown. This offline implementation is not native Fusion qualification. Compare explicit sketch-local, model, and world coordinates with native sketch geometry and optionally read back a feature-owned BRep.',
    example: {
      schemaVersion: 1,
      sketch: "Section",
      expectations: [
        {
          entity: { token: "discovered-curve-token" },
          center: ["0 cm", "0 cm", "0 cm"],
          diameter: "2 cm",
        },
      ],
    },
  },
  {
    item: {
      id: "sketch.profile-query",
      kind: "operation",
      method: "sketch profile-query",
      summary:
        "Query native profile integrals, loop topology, and hole-aware containment; select only one complete, unique profile.",
      implementation: "catalog-declared",
      service: "python:sketch.profile-query",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["schemaVersion", "sketch"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Native high-accuracy area/centroid and loop enumeration are separate from sampled connectivity and containment.",
        "Containment uses native profile loops, including holes. Points in the stroke-tolerance band are unknown.",
        "Sampled branches, degeneracies, duplicate strokes, open loops, and intersections fail sampled topology but do not provide a continuous analytic certificate.",
        "No profiles.item(0) fallback: ambiguity, no match, or incomplete topology yields no profile selector.",
        "Offline doubles do not qualify native Fusion or model-kernel behavior.",
      ],
    },
    searchText:
      'sketch.profile-query sketch profile-query cad sketch profile-query Query native profile integrals, loop topology, and hole-aware containment; select only one complete, unique profile. schemaVersion sketch query expected tolerance areaTolerance maxSamples budgetMs Integer 1. Native sketch reference in the selected component. Optional conjunctive criteria: index (nonnegative integer), area (positive finite cm^2 number), centroid/contains (three length expressions), outerLoops, innerLoops (nonnegative integers). Optional exact nonnegative counts for profiles, loops, outerLoops, and innerLoops. Missing topology is unknown, not zero. Positive length expression for sampled topology and containment; default 0.001 mm. Positive finite number in cm^2 for native integral comparisons; default 0.000001. Shared evaluator-stroke cap across sketch curves and profile boundaries; integer 2..10000, default 2000. Shared monotonic work budget in milliseconds; integer 1..120000, default 10000. schemaVersion sketch {"schemaVersion":1,"sketch":"Section","query":{"area":15,"centroid":["2 cm","2 cm","0 cm"],"contains":["3 cm","3 cm","0 cm"],"outerLoops":1,"innerLoops":1},"expected":{"profiles":1,"loops":2}} Native high-accuracy area/centroid and loop enumeration are separate from sampled connectivity and containment. Containment uses native profile loops, including holes. Points in the stroke-tolerance band are unknown. Sampled branches, degeneracies, duplicate strokes, open loops, and intersections fail sampled topology but do not provide a continuous analytic certificate. No profiles.item(0) fallback: ambiguity, no match, or incomplete topology yields no profile selector. Offline doubles do not qualify native Fusion or model-kernel behavior. Query native profile integrals, loop topology, and hole-aware containment; select only one complete, unique profile.',
    example: {
      schemaVersion: 1,
      sketch: "Section",
      query: {
        area: 15,
        centroid: ["2 cm", "2 cm", "0 cm"],
        contains: ["3 cm", "3 cm", "0 cm"],
        outerLoops: 1,
        innerLoops: 1,
      },
      expected: { profiles: 1, loops: 2 },
    },
  },
  {
    item: {
      id: "sketch.build",
      kind: "operation",
      method: "sketch build",
      summary:
        "Build a named sketch using the existing shapes geometry/constraint/dimension schema (GM06 v1).",
      implementation: "catalog-declared",
      service: "python:sketch.build",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "geometry"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Extends shapes.py, not a second DSL. Primitive input expressions seed geometry; explicit dimensions/constraints provide persistent bindings. Position frame coefficients are sampled at creation: rebuild/review bindings after changing the support-plane frame. Native solver/ellipse-to-loft acceptance remains open; see docs/GM06.md. No global rollback.",
      ],
    },
    searchText:
      'sketch.build sketch build cad sketch build Build a named sketch using the existing shapes geometry/constraint/dimension schema (GM06 v1). name geometry plane frame schemaVersion constraints dimensions positions inferencePolicy profileIndex Unique sketch name; collisions fail before creation. Named existing primitives plus ellipse {center,majorRadius,minorRadius,angle?} or {center,majorAxisPoint,minorAxisPoint}. Radii are not full axis lengths. All coordinates are three length expressions. Native construction plane reference; default XY, supports XZ/YZ. sketch (default): local XY coordinates independent of selected plane. 1 (default). Existing type/entities commands using local labels and .start/.end/.center/.fitN selectors. Ellipses expose .majorAxis/.minorAxis lines; rectangles expose .edge0..edge3 and their endpoints. Existing type/entities/expression/text?/orientation? commands plus majorRadius/minorRadius. Use angle between ellipse.majorAxis and an explicit reference line for native orientation. Signed through-zero native bindings: [{name,point: local selector,coordinates: [x,y,0]}]. Creates expression-driven component datum planes, point and linked projection. Requires parametric history; helper names must be unique. explicit (default): only requested agent constraints; native: accept native primitive constraints. Both preserve SDK-created constraints and neither changes global UI inference preferences. Use dimension-plan to review further proposals. Optional nonnegative selection hint for downstream shapes recipes. name geometry {"name":"Oval","plane":"XZ","inferencePolicy":"explicit","geometry":[{"type":"ellipse","name":"oval","center":["-10 mm","0 mm","0 mm"],"majorRadius":"20 mm","minorRadius":"10 mm","angle":"30 deg"}],"dimensions":[{"type":"majorRadius","entities":["oval"],"expression":"20 mm"},{"type":"minorRadius","entities":["oval"],"expression":"10 mm"}]} Extends shapes.py, not a second DSL. Primitive input expressions seed geometry; explicit dimensions/constraints provide persistent bindings. Position frame coefficients are sampled at creation: rebuild/review bindings after changing the support-plane frame. Native solver/ellipse-to-loft acceptance remains open; see docs/GM06.md. No global rollback. Build a named sketch using the existing shapes geometry/constraint/dimension schema (GM06 v1).',
    example: {
      name: "Oval",
      plane: "XZ",
      inferencePolicy: "explicit",
      geometry: [
        {
          type: "ellipse",
          name: "oval",
          center: ["-10 mm", "0 mm", "0 mm"],
          majorRadius: "20 mm",
          minorRadius: "10 mm",
          angle: "30 deg",
        },
      ],
      dimensions: [
        { type: "majorRadius", entities: ["oval"], expression: "20 mm" },
        { type: "minorRadius", entities: ["oval"], expression: "10 mm" },
      ],
    },
  },
  {
    item: {
      id: "sketch.transform",
      kind: "operation",
      method: "sketch transform",
      summary:
        "Translate/rotate selected current sketch entities with solver-respecting native Sketch.move.",
      implementation: "catalog-declared",
      service: "python:sketch.transform",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sketch", "entities", "frame"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Snapshot edit, not a persistent transformation equation. No scaling/reflection, constraint deletion or automatic retries. Returns whole-sketch before/after and solver conflicts; partial changes may remain. Native XZ/YZ frame acceptance is pending.",
      ],
    },
    searchText:
      'sketch.transform sketch transform cad sketch transform Translate/rotate selected current sketch entities with solver-respecting native Sketch.move. sketch entities frame translate rotate Native sketch in selected component. Unique point/line/arc/circle/ellipse/fitted spline refs. Required sketch; local XY on any support plane including XZ/YZ. Three length expressions, local z must be zero. {angle: angle expression,center?: three length expressions}; default center is sketch origin. Right-handed about sketch +Z, rotate first then translate. sketch entities frame {"sketch":"Oval","entities":[{"token":"ellipse-token"}],"frame":"sketch","translate":["-5 mm","0 mm","0 mm"],"rotate":{"angle":"90 deg"}} Snapshot edit, not a persistent transformation equation. No scaling/reflection, constraint deletion or automatic retries. Returns whole-sketch before/after and solver conflicts; partial changes may remain. Native XZ/YZ frame acceptance is pending. Translate/rotate selected current sketch entities with solver-respecting native Sketch.move.',
    example: {
      sketch: "Oval",
      entities: [{ token: "ellipse-token" }],
      frame: "sketch",
      translate: ["-5 mm", "0 mm", "0 mm"],
      rotate: { angle: "90 deg" },
    },
  },
  {
    item: {
      id: "sketch.dimension-plan",
      kind: "operation",
      method: "sketch dimension-plan",
      summary:
        "Read-only reviewable dimension proposals for circles, ellipses, rectangles and explicit relations, recognizing existing constraint identities.",
      implementation: "catalog-declared",
      service: "python:sketch.dimension-plan",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sketch"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Does not create geometry, dimensions, attributes or constraints. Proposals are snapshots, not a solver feasibility guarantee. Recognizes analytic circles/ellipses and isolated closed four-line rectangles, including rotated rectangles. Reports unrecognized constraint types. Existing radius/diameter and opposite rectangle-side dimensions prevent duplicates. Plan stores document identity and a conservative state fingerprint; edits invalidate it.",
      ],
    },
    searchText:
      'sketch.dimension-plan sketch dimension-plan cad sketch dimension-plan Read-only reviewable dimension proposals for circles, ellipses, rectangles and explicit relations, recognizing existing constraint identities. sketch schemaVersion entities relations tolerance maxEntities maxSeconds Native sketch reference. 1 (default). Optional selected sketch refs; omitted uses sketch curves. Optional explicit requested type/entities constraints: horizontal, vertical, parallel, perpendicular, concentric, equal, coincident, horizontalPoints, verticalPoints. Count is bounded by maxEntities. Recognition length expression, default 0.000001 cm; positive, at most 0.01 cm. Integer work budget 1..1000, default 200. Positive numeric recognition budget in seconds, at most 120, default 10. Checked between SDK reads and inside recognition loops; cannot interrupt a single blocking SDK read. sketch {"sketch":"Oval","maxEntities":200} Does not create geometry, dimensions, attributes or constraints. Proposals are snapshots, not a solver feasibility guarantee. Recognizes analytic circles/ellipses and isolated closed four-line rectangles, including rotated rectangles. Reports unrecognized constraint types. Existing radius/diameter and opposite rectangle-side dimensions prevent duplicates. Plan stores document identity and a conservative state fingerprint; edits invalidate it. Read-only reviewable dimension proposals for circles, ellipses, rectangles and explicit relations, recognizing existing constraint identities.',
    example: { sketch: "Oval", maxEntities: 200 },
  },
  {
    item: {
      id: "sketch.dimension-apply",
      kind: "operation",
      method: "sketch dimension-apply",
      summary:
        "Apply explicitly accepted proposal IDs from an unchanged reviewed GM06 dimension plan.",
      implementation: "catalog-declared",
      service: "python:sketch.dimension-apply",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["sketch", "plan", "accept"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Use the actual returned plan, not the illustrative example placeholder. Stops on first solver conflict and reports completed/notApplied/before/after; no constraint deletion, rollback or retry. Re-plan after application; new plans recognize existing dimensions.",
      ],
    },
    searchText:
      'sketch.dimension-apply sketch dimension-apply cad sketch dimension-apply Apply explicitly accepted proposal IDs from an unchanged reviewed GM06 dimension plan. sketch plan accept Same native sketch as the plan. Exact result.plan returned by sketch.dimension-plan; identity, fingerprint and regenerated proposals are checked before mutation. Nonempty unique proposal ID array, e.g. [p1,p2]; no implicit accept-all. sketch plan accept {"sketch":"Oval","plan":{"schemaVersion":1,"documentIdentity":{},"sketch":"Oval","fingerprint":"replace-with-returned-fingerprint","options":{},"proposals":[]},"accept":["p1"]} Use the actual returned plan, not the illustrative example placeholder. Stops on first solver conflict and reports completed/notApplied/before/after; no constraint deletion, rollback or retry. Re-plan after application; new plans recognize existing dimensions. Apply explicitly accepted proposal IDs from an unchanged reviewed GM06 dimension plan.',
    example: {
      sketch: "Oval",
      plan: {
        schemaVersion: 1,
        documentIdentity: {},
        sketch: "Oval",
        fingerprint: "replace-with-returned-fingerprint",
        options: {},
        proposals: [],
      },
      accept: ["p1"],
    },
  },
  {
    item: {
      id: "texture.heightmap",
      kind: "operation",
      method: "texture heightmap",
      summary:
        "Generate a deterministic, tileable PNG heightmap (strips, grooves, waves or value noise) with no product hardcoding and no third-party imaging dependency.",
      implementation: "catalog-declared",
      service: "python:texture.heightmap",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["path"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "8-bit single-channel grayscale PNG. The PNG is written to the Fusion host. The same parameters reproduce byte-identical pixels (deterministic hash). Value noise is a fixed hash, not a physics-based height field.",
      ],
    },
    searchText:
      'texture.heightmap texture heightmap cad texture heightmap Generate a deterministic, tileable PNG heightmap (strips, grooves, waves or value noise) with no product hardcoding and no third-party imaging dependency. path width height seed amplitude period pattern tileable overwrite confirm Required absolute .png output path on the Fusion host; existing parent required. Integer 1..16384, default 256. Integer 1..16384, default 256. Integer seed, default 0. Finite number 0..1, default 1.0. Positive pixel period, default 16. strips, grooves, waves, or noise; default waves. Boolean, default true; wraps the field for seamless tiling. Existing output requires true AND confirm true. Explicit overwrite permission. path {"path":"C:/textures/height.png","width":256,"height":256,"seed":7,"amplitude":1,"period":16,"pattern":"waves","tileable":true} 8-bit single-channel grayscale PNG. The PNG is written to the Fusion host. The same parameters reproduce byte-identical pixels (deterministic hash). Value noise is a fixed hash, not a physics-based height field. Generate a deterministic, tileable PNG heightmap (strips, grooves, waves or value noise) with no product hardcoding and no third-party imaging dependency.',
    example: {
      path: "C:/textures/height.png",
      width: 256,
      height: 256,
      seed: 7,
      amplitude: 1,
      period: 16,
      pattern: "waves",
      tileable: true,
    },
  },
  {
    item: {
      id: "ui.inspect",
      kind: "operation",
      method: "ui inspect",
      summary:
        "Read a bounded UIAutomation snapshot for the pinned Fusion process/document; no activation, focus change or UI action.",
      implementation: "catalog-declared",
      service: "coordinator:ui",
      prerequisites: {
        backend: ["addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["requestId", "lease", "target"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Same-host Windows UIAutomation only through the addin backend. No automatic fallback; non-Windows/non-WSL host or missing process/window/document evidence returns unsupported/partial.",
        "Search is bounded to the PID-pinned Fusion main window and owned/dialog descendants. Captions corroborate only; no focus, activation, viewport screenshot, desktop-wide search, model mutation or password value capture. activeCommand identity alone is not a modal inspection; a Fusion viewport screenshot is not a native-window image.",
        "Returns actual Unicode Name, ControlType, AutomationId/runtime ID, ancestry, visibility/enabled and Invoke capability with one-use expiring observationId/controlRefs. An observation is not model acceptance. Source-derived AutomationIds are candidates, not guarantees: scope by container/ancestry, class, ControlType, Invoke and intent; titles/captions never identify the target alone.",
        "Profile candidates without an exact native build/OS/locale qualification are reported but cannot be invoked. The observed Polish profile is not universal; unknown locales remain inspectable and block only when a required localized fallback is unavailable. Report actual matching method, qualification and operationOutcome:notEvaluated.",
      ],
    },
    searchText:
      'ui.inspect ui inspect cad ui inspect Read a bounded UIAutomation snapshot for the pinned Fusion process/document; no activation, focus change or UI action. requestId lease target intent maxControls Caller request identity (1..128 letters/digits/_/-). Coordinator capability {id,requestId,operationId,expiresAt,target}; must bind this request, authorized operation and target; not a global lock manager. {name,creationId?,fileId?,commandId?}; must match --doc and any identity pins. A missing creationId/fileId yields inspect-only partial/unverified state. Optional confirmRequestedUpdate|confirmRequestedSave|cancelUncommittedCommand|dismissKnownInfo. Optional bounded UI control count, integer 1..512; truncation makes action unavailable. requestId lease target {"requestId":"request-001","lease":{"id":"LEASE_TOKEN","requestId":"request-001","operationId":"authorized-operation-1","expiresAt":1893456000000,"target":{"name":"Model","creationId":"CREATION_ID","fileId":"FILE_ID"}},"target":{"name":"Model","creationId":"CREATION_ID","fileId":"FILE_ID"},"intent":"confirmRequestedUpdate"} Same-host Windows UIAutomation only through the addin backend. No automatic fallback; non-Windows/non-WSL host or missing process/window/document evidence returns unsupported/partial. Search is bounded to the PID-pinned Fusion main window and owned/dialog descendants. Captions corroborate only; no focus, activation, viewport screenshot, desktop-wide search, model mutation or password value capture. activeCommand identity alone is not a modal inspection; a Fusion viewport screenshot is not a native-window image. Returns actual Unicode Name, ControlType, AutomationId/runtime ID, ancestry, visibility/enabled and Invoke capability with one-use expiring observationId/controlRefs. An observation is not model acceptance. Source-derived AutomationIds are candidates, not guarantees: scope by container/ancestry, class, ControlType, Invoke and intent; titles/captions never identify the target alone. Profile candidates without an exact native build/OS/locale qualification are reported but cannot be invoked. The observed Polish profile is not universal; unknown locales remain inspectable and block only when a required localized fallback is unavailable. Report actual matching method, qualification and operationOutcome:notEvaluated. Read a bounded UIAutomation snapshot for the pinned Fusion process/document; no activation, focus change or UI action. ui inspect --doc <open-name> --doc-id <creationId> --doc-file-id <fileId> --data \'<request>\' [--json]',
    example: {
      requestId: "request-001",
      lease: {
        id: "LEASE_TOKEN",
        requestId: "request-001",
        operationId: "authorized-operation-1",
        expiresAt: 1893456000000,
        target: { name: "Model", creationId: "CREATION_ID", fileId: "FILE_ID" },
      },
      target: { name: "Model", creationId: "CREATION_ID", fileId: "FILE_ID" },
      intent: "confirmRequestedUpdate",
    },
  },
  {
    item: {
      id: "ui.respond",
      kind: "operation",
      method: "ui respond",
      summary:
        "Perform one authorized, freshly revalidated UIA action or qualified top-level native-command cancellation.",
      implementation: "catalog-declared",
      service: "coordinator:ui",
      prerequisites: {
        backend: ["addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: [
          "requestId",
          "lease",
          "target",
          "intent",
          "action",
          "observationId",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Only one UIA InvokePattern or a qualified top-level UserInterface.terminateActiveCommand call. The dedicated cancellation route is not ordinary run and is not --readonly; ordinary run's active-command guard remains unchanged. Native termination is never issued from command event handlers or an atomic batch. Official API references: https://help.autodesk.com/view/NINVFUS/ENU/?guid=GUID-C0BE3D55-1C70-48B1-AE1A-8116518F12F9 and https://help.autodesk.com/view/NINVFUS/ENU/?guid=GUID-a8b3de5d-a667-444d-9518-f21bda0a9395.",
        "Observed control text is not action semantics. Unknown/unqualified dialogs, stale process/window/document/lease/request/observation/control, duplicate controls, or role contradictions block with zero action. Exact-name selection is scoped to an observed dialog and returns ambiguous for duplicates; a caller-selected controlRef does not widen intent or authorization. Matching priority: native command ID, then structurally unique scoped AutomationId + ancestry/ControlType/available role/pattern/context, then exact qualified localized fallback. AutomationId is optional, sibling-scoped and not guaranteed stable between builds. See https://learn.microsoft.com/en-us/dotnet/api/system.windows.automation.automationelement.automationidproperty?view=windowsdesktop-10.0 and https://learn.microsoft.com/en-us/dotnet/framework/ui-automation/use-the-automationid-property.",
        "No raw keys, SendKeys, coordinates, mouse clicks, focus changes, discard, close-app, restart or retry. actionSubmitted, dialogClosed and operationOutcome:notEvaluated are separate; disappearance or a true API boolean is not CAD PASS. Unknown original operations are never replayed because a new script was rejected before mutation.",
        "Source identifiers/localized strings are not universal profiles. Native cancellation matching is qualified only for Fusion 2705.1.25 / Windows 10.0.26200.0 / pl-PL: Move uses the runtime-discovered FusionMoveCommand and face Offset uses FusionOffsetFacesCommand. Generic sketch Offset (runtime ID Offset) observed CompletedTerminationReason (1) on the owned trial and is NOT qualified. CancelledTerminationReason (2), idle SelectCommand and unchanged BRep/pose/history were recorded for the advertised two profiles; no other builds, locales, command IDs or Derive cancellation are claimed.",
      ],
    },
    searchText:
      'ui.respond ui respond cad ui respond Perform one authorized, freshly revalidated UIA action or qualified top-level native-command cancellation. requestId lease target intent action observationId selectionMode profileId controlRef containerRef controlName controlType observedAutomationId expectedCommandId Same request ID and lease-bound operation as ui.inspect. Same live coordinator capability; rechecked immediately before the single action. Exact target identity, matching --doc and creationId/fileId pins. confirmRequestedUpdate|confirmRequestedSave|cancelUncommittedCommand|dismissKnownInfo. Intent-bound confirm|cancel|dismiss; contradictory action/intent is refused. Fresh, unexpired inspection token; each accepted action attempt is single-use. profile (default) or observedControl. Required for profile mode; a qualified build/OS/locale profile only. Preferred opaque ref from this observation for observedControl mode. Required with exact-name selection; scopes to one observed dialog. Exact observed Unicode Name; never translated or searched globally. Must be Button for exact-name selection. Optional exact value previously observed; never guessed. Optional exact active command ID, checked before a native cancel. requestId lease target intent action observationId {"requestId":"request-001","lease":{"id":"LEASE_TOKEN","requestId":"request-001","operationId":"authorized-operation-1","expiresAt":1893456000000,"target":{"name":"Model","creationId":"CREATION_ID","fileId":"FILE_ID"}},"target":{"name":"Model","creationId":"CREATION_ID","fileId":"FILE_ID"},"intent":"confirmRequestedUpdate","action":"confirm","observationId":"00000000-0000-4000-8000-000000000001","selectionMode":"profile","profileId":"update-all-latest"} Only one UIA InvokePattern or a qualified top-level UserInterface.terminateActiveCommand call. The dedicated cancellation route is not ordinary run and is not --readonly; ordinary run\'s active-command guard remains unchanged. Native termination is never issued from command event handlers or an atomic batch. Official API references: https://help.autodesk.com/view/NINVFUS/ENU/?guid=GUID-C0BE3D55-1C70-48B1-AE1A-8116518F12F9 and https://help.autodesk.com/view/NINVFUS/ENU/?guid=GUID-a8b3de5d-a667-444d-9518-f21bda0a9395. Observed control text is not action semantics. Unknown/unqualified dialogs, stale process/window/document/lease/request/observation/control, duplicate controls, or role contradictions block with zero action. Exact-name selection is scoped to an observed dialog and returns ambiguous for duplicates; a caller-selected controlRef does not widen intent or authorization. Matching priority: native command ID, then structurally unique scoped AutomationId + ancestry/ControlType/available role/pattern/context, then exact qualified localized fallback. AutomationId is optional, sibling-scoped and not guaranteed stable between builds. See https://learn.microsoft.com/en-us/dotnet/api/system.windows.automation.automationelement.automationidproperty?view=windowsdesktop-10.0 and https://learn.microsoft.com/en-us/dotnet/framework/ui-automation/use-the-automationid-property. No raw keys, SendKeys, coordinates, mouse clicks, focus changes, discard, close-app, restart or retry. actionSubmitted, dialogClosed and operationOutcome:notEvaluated are separate; disappearance or a true API boolean is not CAD PASS. Unknown original operations are never replayed because a new script was rejected before mutation. Source identifiers/localized strings are not universal profiles. Native cancellation matching is qualified only for Fusion 2705.1.25 / Windows 10.0.26200.0 / pl-PL: Move uses the runtime-discovered FusionMoveCommand and face Offset uses FusionOffsetFacesCommand. Generic sketch Offset (runtime ID Offset) observed CompletedTerminationReason (1) on the owned trial and is NOT qualified. CancelledTerminationReason (2), idle SelectCommand and unchanged BRep/pose/history were recorded for the advertised two profiles; no other builds, locales, command IDs or Derive cancellation are claimed. Perform one authorized, freshly revalidated UIA action or qualified top-level native-command cancellation. ui respond --doc <open-name> --doc-id <creationId> --doc-file-id <fileId> --data \'<request>\' [--json]',
    example: {
      requestId: "request-001",
      lease: {
        id: "LEASE_TOKEN",
        requestId: "request-001",
        operationId: "authorized-operation-1",
        expiresAt: 1893456000000,
        target: { name: "Model", creationId: "CREATION_ID", fileId: "FILE_ID" },
      },
      target: { name: "Model", creationId: "CREATION_ID", fileId: "FILE_ID" },
      intent: "confirmRequestedUpdate",
      action: "confirm",
      observationId: "00000000-0000-4000-8000-000000000001",
      selectionMode: "profile",
      profileId: "update-all-latest",
    },
  },
  {
    item: {
      id: "ui.resolve",
      kind: "operation",
      method: "ui resolve",
      summary:
        "Bounded inspect → one qualified authorized action → reinspect using ui.inspect/ui.respond primitives.",
      implementation: "catalog-declared",
      service: "coordinator:ui",
      prerequisites: {
        backend: ["addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["requestId", "lease", "target", "intent"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Composition only; every step obtains a fresh observation and revalidates process start/window/document/request/lease/profile/control before action. Defaults to at most three actions and a bounded time budget; action exhaustion returns partial, not success.",
        "Returns resolutionStatus resolved|nothingToDo|partial|blocked|unknown, action receipts and remainingUI. When automatic profile selection is unavailable it returns bounded candidates for ui.respond observedControl under the same authorization; it does not demand routine user clicks.",
        "No retry of pending/unknown original operations, no action on unknown dialog/intent, no document activation/open, and no implication that UI resolution equals operation success; operationOutcome remains notEvaluated until the caller completes domain checks.",
        "The private one-shot watcher is an internal prearmed host helper only. It has no SDK thread and can be stopped only by its owner; helper stop does not cancel Fusion. Watcher disarm/timeout is not proof that an underlying SDK operation was cancelled.",
      ],
    },
    searchText:
      'ui.resolve ui resolve cad ui resolve Bounded inspect → one qualified authorized action → reinspect using ui.inspect/ui.respond primitives. requestId lease target intent allowedProfiles maxActions timeBudgetMs Stable identity; repeated calls return the recorded receipt and do not retry an unknown action. Same live coordinator capability, request, operation and target. Exact document name plus optional creationId/fileId/commandId; native action requires a verified identity pin. confirmRequestedUpdate|confirmRequestedSave|cancelUncommittedCommand|dismissKnownInfo. Optional subset of locally qualified profile IDs. Positive integer 1..10, default 3. Positive scheduling budget 1..120000 ms; it does not cancel an underlying Fusion operation. requestId lease target intent {"requestId":"request-001","lease":{"id":"LEASE_TOKEN","requestId":"request-001","operationId":"authorized-operation-1","expiresAt":1893456000000,"target":{"name":"Model","creationId":"CREATION_ID","fileId":"FILE_ID"}},"target":{"name":"Model","creationId":"CREATION_ID","fileId":"FILE_ID"},"intent":"confirmRequestedUpdate","allowedProfiles":["update-all-latest"],"maxActions":3,"timeBudgetMs":10000} Composition only; every step obtains a fresh observation and revalidates process start/window/document/request/lease/profile/control before action. Defaults to at most three actions and a bounded time budget; action exhaustion returns partial, not success. Returns resolutionStatus resolved|nothingToDo|partial|blocked|unknown, action receipts and remainingUI. When automatic profile selection is unavailable it returns bounded candidates for ui.respond observedControl under the same authorization; it does not demand routine user clicks. No retry of pending/unknown original operations, no action on unknown dialog/intent, no document activation/open, and no implication that UI resolution equals operation success; operationOutcome remains notEvaluated until the caller completes domain checks. The private one-shot watcher is an internal prearmed host helper only. It has no SDK thread and can be stopped only by its owner; helper stop does not cancel Fusion. Watcher disarm/timeout is not proof that an underlying SDK operation was cancelled. Bounded inspect → one qualified authorized action → reinspect using ui.inspect/ui.respond primitives. ui resolve --doc <open-name> --doc-id <creationId> --doc-file-id <fileId> --data \'<request>\' [--json]',
    example: {
      requestId: "request-001",
      lease: {
        id: "LEASE_TOKEN",
        requestId: "request-001",
        operationId: "authorized-operation-1",
        expiresAt: 1893456000000,
        target: { name: "Model", creationId: "CREATION_ID", fileId: "FILE_ID" },
      },
      target: { name: "Model", creationId: "CREATION_ID", fileId: "FILE_ID" },
      intent: "confirmRequestedUpdate",
      allowedProfiles: ["update-all-latest"],
      maxActions: 3,
      timeBudgetMs: 10000,
    },
  },
  {
    item: {
      id: "datum.transform",
      kind: "operation",
      method: "datum transform",
      summary:
        "Convert points, vectors and directed point differences between explicit rigid frames. Returns matrix and arrays with units; no mutation.",
      implementation: "catalog-declared",
      service: "python:datum.transform",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["from", "to"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Snapshot, not equations. Matrix is row-major with column vectors: inverse(to-to-root) * from-to-root; translation entries in cm. Scale, shear and reflections are refused.",
      ],
    },
    searchText:
      'datum.transform datum transform cad datum transform Convert points, vectors and directed point differences between explicit rigid frames. Returns matrix and arrays with units; no mutation. schemaVersion from to points vectors differences Optional integer 1. Version 1 frame creation defaults onExisting to error. root, component, context, or {component:REF}, {occurrence:REF,datum?:NAME}, {component:REF,datum:NAME}, {sketch:REF}. Full nested occurrence paths are supported; repeated definitions require explicit occurrence context. root, component, context, or {component:REF}, {occurrence:REF,datum?:NAME}, {component:REF,datum:NAME}, {sketch:REF}. Full nested occurrence paths are supported; repeated definitions require explicit occurrence context. Array of [x,y,z] length-expression triples. Array of finite unitless triples. Magnitudes and zero vectors are preserved; translation is excluded. Array of {from:[length expressions],to:[length expressions]}. Computes to minus from, then rotates only. Results are cm. from to {"from":"component","to":"root","points":[["1 mm","2 mm","3 mm"]],"vectors":[[0,0,2]]} Snapshot, not equations. Matrix is row-major with column vectors: inverse(to-to-root) * from-to-root; translation entries in cm. Scale, shear and reflections are refused. Convert points, vectors and directed point differences between explicit rigid frames. Returns matrix and arrays with units; no mutation.',
    example: {
      from: "component",
      to: "root",
      points: [["1 mm", "2 mm", "3 mm"]],
      vectors: [[0, 0, 2]],
    },
  },
  {
    item: {
      id: "datum.plane-on-path",
      kind: "operation",
      method: "datum plane-on-path",
      summary:
        "Create a native plane normal to a connected 3D path using proportional or physical distance. Preflight rejects out-of-range positions instead of native clamping.",
      implementation: "catalog-declared",
      service: "python:datum.plane-on-path",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["name", "path", "position"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: false,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Native SDK runtime acceptance pending. Parametric mode retains the distance expression and path reference; direct mode is snapshot.",
        "Orientation controls returned snapshot section-frame metadata, not native plane/sketch roll. Later native parameter/path edits may clamp physical distance; rerun preflight after edits.",
        "Non-atomic: post-add readback errors can retain the plane. No implicit save or retries.",
      ],
    },
    searchText:
      'datum.plane-on-path datum plane-on-path cad datum plane-on-path Create a native plane normal to a connected 3D path using proportional or physical distance. Preflight rejects out-of-range positions instead of native clamping. schemaVersion name path position orientation representation Optional integer 1. Version 1 frame creation defaults onExisting to error. Unique new datum name. Existing path descriptor {curves:[refs],chain?:none|connected|tangent,kind?:path}; reuses the modeling path builder. {mode:proportional,value:unitless expression string in [0,1]} or {mode:length,value:length expression in [0,pathLength]}. Endpoints included; never auto-clamped. {direction:[finite unitless values],frame:FRAME}. Projects the direction into the section plane to report a snapshot sectionFrame; parallel directions are refused before creation. native only. Missing setByPath or PathDistanceTypes gives blocked, no fallback. name path position {"name":"Section","path":{"curves":[{"token":"curve-token"}],"chain":"none"},"position":{"mode":"proportional","value":"0.5"},"representation":"native"} Native SDK runtime acceptance pending. Parametric mode retains the distance expression and path reference; direct mode is snapshot. Orientation controls returned snapshot section-frame metadata, not native plane/sketch roll. Later native parameter/path edits may clamp physical distance; rerun preflight after edits. Non-atomic: post-add readback errors can retain the plane. No implicit save or retries. Create a native plane normal to a connected 3D path using proportional or physical distance. Preflight rejects out-of-range positions instead of native clamping.',
    example: {
      name: "Section",
      path: { curves: [{ token: "curve-token" }], chain: "none" },
      position: { mode: "proportional", value: "0.5" },
      representation: "native",
    },
  },
  {
    item: {
      id: "joint.frame",
      kind: "operation",
      method: "joint frame",
      summary:
        "Inspect current joint geometry frames, signed motion axes, occurrence paths and limits in an explicit output frame.",
      implementation: "catalog-declared",
      service: "python:joint.frame",
      prerequisites: {
        backend: ["mcp", "addin"],
        sdk: "required",
        cloud: "unknown",
        requiredInputs: ["joint"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Snapshot inspection, not a new joint. JointGeometry primary=Z, secondary=X, third=Y. Unavailable rigid/inferred geometry gives unknown, not an invented frame.",
        "Frame/sign native acceptance pending; existing limits are reported as stored, including disabled limits.",
      ],
    },
    searchText:
      'joint.frame joint frame cad joint frame Inspect current joint geometry frames, signed motion axes, occurrence paths and limits in an explicit output frame. schemaVersion joint to Optional integer 1. Version 1 frame creation defaults onExisting to error. Joint/AsBuiltJoint reference; native or explicit occurrence proxy. root, component, context, or {component:REF}, {occurrence:REF,datum?:NAME}, {component:REF,datum:NAME}, {sketch:REF}. Full nested occurrence paths are supported; repeated definitions require explicit occurrence context. joint {"joint":{"token":"joint-token"},"to":"root"} Snapshot inspection, not a new joint. JointGeometry primary=Z, secondary=X, third=Y. Unavailable rigid/inferred geometry gives unknown, not an invented frame. Frame/sign native acceptance pending; existing limits are reported as stored, including disabled limits. Inspect current joint geometry frames, signed motion axes, occurrence paths and limits in an explicit output frame.',
    example: { joint: { token: "joint-token" }, to: "root" },
  },
  {
    item: {
      id: "reference.layout",
      kind: "operation",
      method: "reference layout",
      summary:
        "GM05 local reference layout; source-preserving image artifacts and explicit uncertainty. No Fusion/backend.",
      implementation: "catalog-declared",
      service: "local:reference",
      prerequisites: {
        backend: ["local"],
        sdk: "none",
        cloud: "none",
        requiredInputs: ["schemaVersion", "original", "frame", "views", "out"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Paths resolve against invocation cwd. Output must not exist; partial I/O failures remain. --preview validates outer fields only; execution performs full image/schema validation.",
        "No automatic orthographic reconstruction, lens correction, vendor geometry scaling, native Canvas insertion or live acceptance. Native handoff: insert crop via UI, inspect its plane coordinates, then reuse reference image calibrate.",
        "See docs/GM05.md for coordinate transforms, masks, uncertainty, statuses and live handoff.",
      ],
    },
    searchText:
      'reference.layout reference layout cad reference layout GM05 local reference layout; source-preserving image artifacts and explicit uncertainty. No Fusion/backend. schemaVersion original frame views conflicts out python 1 Source {path,status:CONFIRMED|ESTIMATED|OPEN|DERIVED,sha256?,revision?,uncertaintyPx,derivedFrom?}. Paths are CLI-local, relative to cwd. Right-handed {name,origin:[length,length,length],xAxis:[number,number,number],yAxis:[number,number,number]}. Nonempty [{id,orientation:front|side|rear|top|bottom|left|right|custom,crop:[x,y,width,height],rotation:"0 deg",mirrorX?:boolean,camera:{projection:orthographic|perspective|unknown,orientation,frame,eye?,target?,up?}}]. Crop pixels use original raster coordinates. Optional [{views:[id,...],reason,source}] recording known contradictions; never silently reconciled. NEW output directory with existing parent. Optional local Python executable with Pillow, NumPy and SciPy; default python3. No installation or shell. schemaVersion original frame views out {"schemaVersion":1,"original":{"path":"source.png","status":"ESTIMATED","uncertaintyPx":2},"frame":{"name":"root","origin":["0 mm","0 mm","0 mm"],"xAxis":[1,0,0],"yAxis":[0,1,0]},"views":[{"id":"front","orientation":"front","crop":[0,0,100,200],"rotation":"0 deg","camera":{"projection":"unknown","orientation":"front","frame":"root"}}],"out":"layout-output"} Paths resolve against invocation cwd. Output must not exist; partial I/O failures remain. --preview validates outer fields only; execution performs full image/schema validation. No automatic orthographic reconstruction, lens correction, vendor geometry scaling, native Canvas insertion or live acceptance. Native handoff: insert crop via UI, inspect its plane coordinates, then reuse reference image calibrate. See docs/GM05.md for coordinate transforms, masks, uncertainty, statuses and live handoff. GM05 local reference layout; source-preserving image artifacts and explicit uncertainty. No Fusion/backend. reference layout --file request.json [--python EXE] [--json] [--preview]',
    example: {
      schemaVersion: 1,
      original: { path: "source.png", status: "ESTIMATED", uncertaintyPx: 2 },
      frame: {
        name: "root",
        origin: ["0 mm", "0 mm", "0 mm"],
        xAxis: [1, 0, 0],
        yAxis: [0, 1, 0],
      },
      views: [
        {
          id: "front",
          orientation: "front",
          crop: [0, 0, 100, 200],
          rotation: "0 deg",
          camera: {
            projection: "unknown",
            orientation: "front",
            frame: "root",
          },
        },
      ],
      out: "layout-output",
    },
  },
  {
    item: {
      id: "reference.calibrate",
      kind: "operation",
      method: "reference calibrate",
      summary:
        "GM05 local reference calibrate; source-preserving image artifacts and explicit uncertainty. No Fusion/backend.",
      implementation: "catalog-declared",
      service: "local:reference",
      prerequisites: {
        backend: ["local"],
        sdk: "none",
        cloud: "none",
        requiredInputs: [
          "schemaVersion",
          "layout",
          "dimension",
          "controls",
          "tolerance",
          "out",
        ],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Paths resolve against invocation cwd. Output must not exist; partial I/O failures remain. --preview validates outer fields only; execution performs full image/schema validation.",
        "No automatic orthographic reconstruction, lens correction, vendor geometry scaling, native Canvas insertion or live acceptance. Native handoff: insert crop via UI, inspect its plane coordinates, then reuse reference image calibrate.",
        "See docs/GM05.md for coordinate transforms, masks, uncertainty, statuses and live handoff.",
      ],
    },
    searchText:
      'reference.calibrate reference calibrate cad reference calibrate GM05 local reference calibrate; source-preserving image artifacts and explicit uncertainty. No Fusion/backend. schemaVersion layout dimension controls checks tolerance out python 1 Existing layout report.json; original and crop hashes are rechecked. One common {id,value:length expression,uncertainty:length expression,source:{path,status,derivedFrom?}}. OPEN is unresolved. One per view being calibrated: {view,segment:[[originalX,originalY],[originalX,originalY]],anchor:[length,length],angle:angle expression}. All segments represent the SAME dimension; ONE least-squares scale is fitted across all views. Optional [{id,view,segment,dimension}] independent dimensional checks; never used to refit. Nonnegative length expression for residuals, excluding explicitly reported source uncertainty. NEW output directory with existing parent. Optional local Python executable with Pillow, NumPy and SciPy; default python3. No installation or shell. schemaVersion layout dimension controls tolerance out {"schemaVersion":1,"layout":"layout/report.json","dimension":{"id":"height","value":"250 mm","uncertainty":"5 mm","source":{"path":"brief.md","status":"ESTIMATED"}},"controls":[{"view":"front","segment":[[50,0],[50,199]],"anchor":["0 mm","0 mm"],"angle":"90 deg"}],"tolerance":"1 mm","out":"calibrate-output"} Paths resolve against invocation cwd. Output must not exist; partial I/O failures remain. --preview validates outer fields only; execution performs full image/schema validation. No automatic orthographic reconstruction, lens correction, vendor geometry scaling, native Canvas insertion or live acceptance. Native handoff: insert crop via UI, inspect its plane coordinates, then reuse reference image calibrate. See docs/GM05.md for coordinate transforms, masks, uncertainty, statuses and live handoff. GM05 local reference calibrate; source-preserving image artifacts and explicit uncertainty. No Fusion/backend. reference calibrate --file request.json [--python EXE] [--json] [--preview]',
    example: {
      schemaVersion: 1,
      layout: "layout/report.json",
      dimension: {
        id: "height",
        value: "250 mm",
        uncertainty: "5 mm",
        source: { path: "brief.md", status: "ESTIMATED" },
      },
      controls: [
        {
          view: "front",
          segment: [
            [50, 0],
            [50, 199],
          ],
          anchor: ["0 mm", "0 mm"],
          angle: "90 deg",
        },
      ],
      tolerance: "1 mm",
      out: "calibrate-output",
    },
  },
  {
    item: {
      id: "reference.compare",
      kind: "operation",
      method: "reference compare",
      summary:
        "GM05 local reference compare; source-preserving image artifacts and explicit uncertainty. No Fusion/backend.",
      implementation: "catalog-declared",
      service: "local:reference",
      prerequisites: {
        backend: ["local"],
        sdk: "none",
        cloud: "none",
        requiredInputs: ["schemaVersion", "calibration", "comparisons", "out"],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "unknown",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Paths resolve against invocation cwd. Output must not exist; partial I/O failures remain. --preview validates outer fields only; execution performs full image/schema validation.",
        "No automatic orthographic reconstruction, lens correction, vendor geometry scaling, native Canvas insertion or live acceptance. Native handoff: insert crop via UI, inspect its plane coordinates, then reuse reference image calibrate.",
        "See docs/GM05.md for coordinate transforms, masks, uncertainty, statuses and live handoff.",
      ],
    },
    searchText:
      'reference.compare reference compare cad reference compare GM05 local reference compare; source-preserving image artifacts and explicit uncertainty. No Fusion/backend. schemaVersion calibration comparisons out python 1 Existing calibration report.json; source chain and crop hashes are rechecked. Nonempty [{view,render,camera,renderToView?:3x3 positive similarity,landmarks?:[{id,reference:[originalX,originalY],render:[x,y]}],referenceMask?:path,renderMask?:path,roiMask?:path,tolerancePx:number}]. Masks are binary 0/255; reference mask uses original raster, ROI uses oriented view raster. Render is a caller-captured model image; camera must describe it honestly. NEW output directory with existing parent. Optional local Python executable with Pillow, NumPy and SciPy; default python3. No installation or shell. schemaVersion calibration comparisons out {"schemaVersion":1,"calibration":"calibration/report.json","comparisons":[{"view":"front","render":"front.png","camera":{"projection":"unknown","orientation":"front","frame":"root"},"landmarks":[{"id":"tip","reference":[50,0],"render":[50,0]}],"tolerancePx":2}],"out":"compare-output"} Paths resolve against invocation cwd. Output must not exist; partial I/O failures remain. --preview validates outer fields only; execution performs full image/schema validation. No automatic orthographic reconstruction, lens correction, vendor geometry scaling, native Canvas insertion or live acceptance. Native handoff: insert crop via UI, inspect its plane coordinates, then reuse reference image calibrate. See docs/GM05.md for coordinate transforms, masks, uncertainty, statuses and live handoff. GM05 local reference compare; source-preserving image artifacts and explicit uncertainty. No Fusion/backend. reference compare --file request.json [--python EXE] [--json] [--preview]',
    example: {
      schemaVersion: 1,
      calibration: "calibration/report.json",
      comparisons: [
        {
          view: "front",
          render: "front.png",
          camera: {
            projection: "unknown",
            orientation: "front",
            frame: "root",
          },
          landmarks: [{ id: "tip", reference: [50, 0], render: [50, 0] }],
          tolerancePx: 2,
        },
      ],
      out: "compare-output",
    },
  },
  {
    item: {
      id: "helper.mechanism_drive_test",
      kind: "helper",
      method: "FMCAD.mechanism_drive_test",
      summary:
        "Run the guarded driver-only mechanism test in the current context.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "operation-specific",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Delegates to mechanism.drive-test. Driver motion and restoration depend on native evidence; this entry does not qualify follower coupling or solver behavior.",
      ],
    },
    example: null,
    searchText:
      "mechanism_drive_test FMCAD.mechanism_drive_test Run the guarded driver-only mechanism test in the current context. mechanism driver joint motion Delegates to mechanism.drive-test. Driver motion and restoration depend on native evidence; this entry does not qualify follower coupling or solver behavior.",
  },
  {
    item: {
      id: "helper.call",
      kind: "helper",
      method: "FMCAD.call",
      summary:
        "Dispatch one catalog operation through the current cad-v1 context.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "operation-specific",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The effect and restoration behavior come from the selected operation; this facade is not a sandbox or rollback mechanism.",
      ],
    },
    example: null,
    searchText:
      "call FMCAD.call Dispatch one catalog operation through the current cad-v1 context. execute operation read only mutation The effect and restoration behavior come from the selected operation; this facade is not a sandbox or rollback mechanism.",
  },
  {
    item: {
      id: "helper.resolve",
      kind: "helper",
      method: "FMCAD.resolve",
      summary:
        "Resolve a reference to one entity of an optional expected kind.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Resolution depends on the active context and supported entity resolver; ambiguous or stale references are not accepted as unique.",
      ],
    },
    example: null,
    searchText:
      "resolve FMCAD.resolve Resolve a reference to one entity of an optional expected kind. find lookup entity reference ambiguous Resolution depends on the active context and supported entity resolver; ambiguous or stale references are not accepted as unique.",
  },
  {
    item: {
      id: "helper.frame_context_audit",
      kind: "helper",
      method: "FMCAD.frame_context_audit",
      summary:
        "Audit independent datum, native/proxy transforms and sampled BRep points for one explicit instance.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Datum provenance must be independent of the transform being audited; BRep witnesses are sampled, not exact equivalence.",
      ],
    },
    example: null,
    searchText:
      "frame_context_audit FMCAD.frame_context_audit Audit independent datum, native/proxy transforms and sampled BRep points for one explicit instance. frame context transform proxy datum BRep Datum provenance must be independent of the transform being audited; BRep witnesses are sampled, not exact equivalence.",
  },
  {
    item: {
      id: "helper.snapshot_capture_v2",
      kind: "helper",
      method: "FMCAD.snapshot_capture_v2",
      summary:
        "Capture an inline semantic model snapshot v2 for explicit role/source/instance bindings.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The snapshot is returned inline; no global snapshot store or exact BRep equivalence is provided.",
      ],
    },
    example: null,
    searchText:
      "snapshot_capture_v2 FMCAD.snapshot_capture_v2 Capture an inline semantic model snapshot v2 for explicit role/source/instance bindings. snapshot semantic model state identity visibility The snapshot is returned inline; no global snapshot store or exact BRep equivalence is provided.",
  },
  {
    item: {
      id: "helper.snapshot_diff_v2",
      kind: "helper",
      method: "FMCAD.snapshot_diff_v2",
      summary:
        "Diff inline semantic model snapshots by identity and observed state channels.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Allowlisted moved subtrees permit only pose differences and do not prove exact geometry equivalence.",
      ],
    },
    example: null,
    searchText:
      "snapshot_diff_v2 FMCAD.snapshot_diff_v2 Diff inline semantic model snapshots by identity and observed state channels. snapshot diff pose geometry topology allowed subtree Allowlisted moved subtrees permit only pose differences and do not prove exact geometry equivalence.",
  },
  {
    item: {
      id: "helper.stage",
      kind: "helper",
      method: "FMCAD.stage",
      summary:
        "Read the authenticated queued worker's attached stage journal snapshot.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Available only to the authenticated queued worker context; not a filesystem or broker query facade.",
      ],
    },
    example: null,
    searchText:
      "stage FMCAD.stage Read the authenticated queued worker's attached stage journal snapshot. stage journal queue worker reconciliation Available only to the authenticated queued worker context; not a filesystem or broker query facade.",
  },
  {
    item: {
      id: "helper.journalInspect",
      kind: "helper",
      method: "FMCAD.journalInspect",
      summary:
        "Inspect the authenticated queued worker's attached stage journal evidence.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Returns only the immutable snapshot injected by the authenticated worker; it does not inspect arbitrary paths or reconcile work.",
      ],
    },
    example: null,
    searchText:
      "journalInspect FMCAD.journalInspect Inspect the authenticated queued worker's attached stage journal evidence. stage journal inspect reconciliation Returns only the immutable snapshot injected by the authenticated worker; it does not inspect arbitrary paths or reconcile work.",
  },
  {
    item: {
      id: "helper.resumePlan",
      kind: "helper",
      method: "FMCAD.resumePlan",
      summary:
        "Read the authenticated queued worker's safe stage continuation plan.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The plan is descriptive and never resumes or retries a stage by itself.",
      ],
    },
    example: null,
    searchText:
      "resumePlan FMCAD.resumePlan Read the authenticated queued worker's safe stage continuation plan. stage resume plan reconciliation The plan is descriptive and never resumes or retries a stage by itself.",
  },
  {
    item: {
      id: "helper.selection_rule_define",
      kind: "helper",
      method: "FMCAD.selection_rule_define",
      summary:
        "Define a scoped in-memory native entity selection rule manifest.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The current entity query must satisfy explicit expected cardinality and component/occurrence/instance scope before an inline manifest is returned.",
        "The cad-v1 helper returns an inline manifest and does not persist it; it has no durable ArtifactStore port. Use selection.rule.define through CLI/MCP for project-owned persistence.",
        "This does not mutate CAD geometry or qualify native Fusion behavior.",
      ],
    },
    example: null,
    searchText:
      "selection_rule_define FMCAD.selection_rule_define Define a scoped in-memory native entity selection rule manifest. selection rule entity scope manifest The current entity query must satisfy explicit expected cardinality and component/occurrence/instance scope before an inline manifest is returned. The cad-v1 helper returns an inline manifest and does not persist it; it has no durable ArtifactStore port. Use selection.rule.define through CLI/MCP for project-owned persistence. This does not mutate CAD geometry or qualify native Fusion behavior.",
  },
  {
    item: {
      id: "helper.selection_rule_inspect",
      kind: "helper",
      method: "FMCAD.selection_rule_inspect",
      summary:
        "Inspect an owned selection rule manifest without resolving topology.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The exact project and document owner are required; inspection does not check current topology.",
        "The cad-v1 helper accepts an inline manifest only; use selection.rule.inspect through CLI/MCP for an owned artifact reference.",
      ],
    },
    example: null,
    searchText:
      "selection_rule_inspect FMCAD.selection_rule_inspect Inspect an owned selection rule manifest without resolving topology. selection rule inspect provenance owner The exact project and document owner are required; inspection does not check current topology. The cad-v1 helper accepts an inline manifest only; use selection.rule.inspect through CLI/MCP for an owned artifact reference.",
  },
  {
    item: {
      id: "helper.selection_rule_resolve",
      kind: "helper",
      method: "FMCAD.selection_rule_resolve",
      summary:
        "Re-run a persisted selection rule against current native topology.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Resolution reports topology changes explicitly and never chooses a first match or repairs historical references.",
        "The cad-v1 helper accepts and returns inline manifests but does not persist an update. Use selection.rule.resolve through CLI/MCP for an owned artifact reference.",
        "Native Fusion qualification remains pending.",
      ],
    },
    example: null,
    searchText:
      "selection_rule_resolve FMCAD.selection_rule_resolve Re-run a persisted selection rule against current native topology. selection rule resolve split merge stale ambiguous Resolution reports topology changes explicitly and never chooses a first match or repairs historical references. The cad-v1 helper accepts and returns inline manifests but does not persist an update. Use selection.rule.resolve through CLI/MCP for an owned artifact reference. Native Fusion qualification remains pending.",
  },
  {
    item: {
      id: "helper.selection_rule_check",
      kind: "helper",
      method: "FMCAD.selection_rule_check",
      summary:
        "Require an owned selection rule to resolve with exact cardinality and current source version.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Only an unambiguous resolved result passes; native topology correctness and physical CAD acceptance are not implied.",
        "The cad-v1 helper checks an inline manifest only; use selection.rule.check through CLI/MCP for durable project/document ownership.",
      ],
    },
    example: null,
    searchText:
      "selection_rule_check FMCAD.selection_rule_check Require an owned selection rule to resolve with exact cardinality and current source version. selection rule check acceptance cardinality Only an unambiguous resolved result passes; native topology correctness and physical CAD acceptance are not implied. The cad-v1 helper checks an inline manifest only; use selection.rule.check through CLI/MCP for durable project/document ownership.",
  },
  {
    item: {
      id: "helper.length",
      kind: "helper",
      method: "FMCAD.length",
      summary: "Create a length value using the current cad-v1 context.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Unit parsing and native feasibility are delegated to the current context and are not independently qualified here.",
      ],
    },
    example: null,
    searchText:
      "length FMCAD.length Create a length value using the current cad-v1 context. dimension units distance Unit parsing and native feasibility are delegated to the current context and are not independently qualified here.",
  },
  {
    item: {
      id: "helper.angle",
      kind: "helper",
      method: "FMCAD.angle",
      summary: "Create an angle value using the current cad-v1 context.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Unit parsing and native feasibility are delegated to the current context and are not independently qualified here.",
      ],
    },
    example: null,
    searchText:
      "angle FMCAD.angle Create an angle value using the current cad-v1 context. rotation units orientation Unit parsing and native feasibility are delegated to the current context and are not independently qualified here.",
  },
  {
    item: {
      id: "helper.point",
      kind: "helper",
      method: "FMCAD.point",
      summary: "Create a point value using the current cad-v1 context.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Coordinate frame and unit behavior are delegated to the current context and must be checked by the caller.",
      ],
    },
    example: null,
    searchText:
      "point FMCAD.point Create a point value using the current cad-v1 context. coordinate position vector Coordinate frame and unit behavior are delegated to the current context and must be checked by the caller.",
  },
  {
    item: {
      id: "helper.value",
      kind: "helper",
      method: "FMCAD.value",
      summary: "Evaluate or wrap a value using the current cad-v1 context.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Evaluation semantics are delegated to the current context; a returned value is not evidence that a model update is feasible.",
      ],
    },
    example: null,
    searchText:
      "value FMCAD.value Evaluate or wrap a value using the current cad-v1 context. expression parameter units Evaluation semantics are delegated to the current context; a returned value is not evidence that a model update is feasible.",
  },
  {
    item: {
      id: "helper.collection",
      kind: "helper",
      method: "FMCAD.collection",
      summary: "Create a collection using the current cad-v1 context.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Accepted collection elements and native behavior are delegated to the current context.",
      ],
    },
    example: null,
    searchText:
      "collection FMCAD.collection Create a collection using the current cad-v1 context. entities selection collection Accepted collection elements and native behavior are delegated to the current context.",
  },
  {
    item: {
      id: "helper.parameter_test",
      kind: "helper",
      method: "FMCAD.parameter_test",
      summary:
        "Run parameter cases with caller-supplied case and restoration checks.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "operation-specific",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The helper may change parameters while evaluating cases; caller callbacks must verify the requested state and restoration.",
        "A helper result does not make an incomplete or unknown case a pass.",
      ],
    },
    example: null,
    searchText:
      "parameter_test FMCAD.parameter_test Run parameter cases with caller-supplied case and restoration checks. parameter sensitivity restore regenerate The helper may change parameters while evaluating cases; caller callbacks must verify the requested state and restoration. A helper result does not make an incomplete or unknown case a pass.",
  },
  {
    item: {
      id: "helper.temporary_body",
      kind: "helper",
      method: "FMCAD.temporary_body",
      summary:
        "Measure a body using a temporary construction in the current context.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "possible",
        restoration: "operation-specific",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Temporary geometry and cleanup are implementation-specific; inspect returned restoration evidence before treating the result as complete.",
      ],
    },
    example: null,
    searchText:
      "temporary_body FMCAD.temporary_body Measure a body using a temporary construction in the current context. temporary body measurement restore Temporary geometry and cleanup are implementation-specific; inspect returned restoration evidence before treating the result as complete.",
  },
  {
    item: {
      id: "helper.compare_bodies",
      kind: "helper",
      method: "FMCAD.compare_bodies",
      summary: "Compare two bodies using the requested frame and tolerances.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "unknown",
        restoration: "operation-specific",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The underlying method determines precision and coverage; this catalog entry does not claim exact equivalence or a native qualification.",
      ],
    },
    example: null,
    searchText:
      "compare_bodies FMCAD.compare_bodies Compare two bodies using the requested frame and tolerances. compare difference geometry tolerance BRep The underlying method determines precision and coverage; this catalog entry does not claim exact equivalence or a native qualification.",
  },
  {
    item: {
      id: "helper.require_pass",
      kind: "helper",
      method: "FMCAD.require_pass",
      summary:
        "Require an unambiguous passing result and reject unresolved evidence states.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "This checks the supplied result fields; it does not rerun a control, validate geometry, or supply missing evidence.",
      ],
    },
    example: null,
    searchText:
      "require_pass FMCAD.require_pass Require an unambiguous passing result and reject unresolved evidence states. acceptance gate unknown partial unsupported missing stale blocked This checks the supplied result fields; it does not rerun a control, validate geometry, or supply missing evidence.",
  },
  {
    item: {
      id: "helper.require_history_end",
      kind: "helper",
      method: "FMCAD.require_history_end",
      summary:
        "Require the design history marker to be at the end of the timeline.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "A marker-at-end check does not prove that features are healthy or that geometry is correct.",
      ],
    },
    example: null,
    searchText:
      "require_history_end FMCAD.require_history_end Require the design history marker to be at the end of the timeline. timeline history rollback end A marker-at-end check does not prove that features are healthy or that geometry is correct.",
  },
  {
    item: {
      id: "helper.emit",
      kind: "helper",
      method: "FMCAD.emit",
      summary:
        "Publish one JSON-serializable result through the cad-v1 terminal envelope.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "Emission is limited to one JSON-serializable value and does not itself validate its claims.",
      ],
    },
    example: null,
    searchText:
      "emit FMCAD.emit Publish one JSON-serializable result through the cad-v1 terminal envelope. result output json Emission is limited to one JSON-serializable value and does not itself validate its claims.",
  },
  {
    item: {
      id: "helper.terminal",
      kind: "helper",
      method: "FMCAD.terminal",
      summary: "Write the cad-v1 terminal envelope used by the run wrapper.",
      implementation: "cad-v1-helper",
      service: "fusion-script:cad-v1",
      prerequisites: {
        backend: ["fmcad run --helpers cad-v1"],
        sdk: "conditional",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: true,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: null,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: [
        "The wrapper calls this lifecycle method. Calling it directly can produce duplicate terminal markers. The envelope alone does not prove native completion or restoration.",
      ],
    },
    example: null,
    searchText:
      "terminal FMCAD.terminal Write the cad-v1 terminal envelope used by the run wrapper. terminal result output envelope The wrapper calls this lifecycle method. Calling it directly can produce duplicate terminal markers. The envelope alone does not prove native completion or restoration.",
  },
];
