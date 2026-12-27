import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentTypingSources,
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/visibility-restore.py";

type JsonRecord = { readonly [key: string]: JsonValue };

const isRecord = (value: JsonValue): value is JsonRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const referencesFor = (data: JsonValue): readonly JsonValue[] => {
  const state = isRecord(data) ? data["state"] : undefined;
  if (state === undefined || !isRecord(state)) return [];
  const items = state["items"];
  if (!Array.isArray(items)) return [];
  return items.map((item, index) => {
    if (!isRecord(item) || !Object.hasOwn(item, "ref"))
      throw new Error(`visibility.restore state.items[${index}] requires ref`);
    return item["ref"] ?? null;
  });
};

const referenceRecord = (value: JsonValue, label: string): JsonRecord => {
  if (!isRecord(value))
    throw new Error(`${label} must be a canonical visibility reference object`);
  return value;
};

const kindNames: Readonly<Record<string, readonly string[]>> = {
  component: ["Component"],
  occurrence: ["Occurrence"],
  body: ["BRepBody"],
  face: ["BRepFace"],
  edge: ["BRepEdge"],
  vertex: ["BRepVertex"],
  sketch: ["Sketch"],
  profile: ["Profile"],
  plane: ["ConstructionPlane"],
  axis: ["ConstructionAxis"],
  point: ["ConstructionPoint", "SketchPoint"],
  parameter: ["UserParameter", "ModelParameter"],
};

const supportedKinds = new Set([...Object.keys(kindNames), "feature"]);
const proxyFreeKinds = new Set(["component", "occurrence", "parameter"]);

const readKind = (reference: JsonRecord, label: string): string => {
  const kind = reference["kind"];
  if (typeof kind !== "string" || !supportedKinds.has(kind))
    throw new Error(`${label} has an unsupported visibility reference kind`);
  return kind;
};

const hasToken = (reference: JsonRecord): boolean =>
  typeof reference["token"] === "string" && reference["token"].length > 0;

const hasScopeValue = (reference: JsonRecord, key: string) =>
  Object.hasOwn(reference, key) && reference[key] !== null;

const isRootReference = (reference: JsonRecord): boolean =>
  reference["kind"] === "component" &&
  reference["name"] === "root" &&
  !hasToken(reference);

const needsProxy = (reference: JsonValue): boolean => {
  if (!isRecord(reference)) return false;
  const kind = reference["kind"];
  return (
    typeof kind === "string" &&
    !proxyFreeKinds.has(kind) &&
    hasScopeValue(reference, "occurrence")
  );
};

const kindPredicate = (kind: string, value: string): string => {
  if (kind === "feature")
    return `${value}.objectType.split("::")[-1].endswith("Feature")`;
  const names = kindNames[kind];
  if (!names) throw new Error(`Unsupported visibility kind: ${kind}`);
  const suffix = names.map((name) => JSON.stringify(name)).join(", ");
  return `${value}.objectType.split("::")[-1] in (${suffix},)`;
};

const ownerExpression = (kind: string, value: string): string => {
  const native = `(getattr(${value}, "nativeObject", None) or ${value})`;
  switch (kind) {
    case "component":
      return native;
    case "occurrence":
    case "plane":
    case "axis":
      return `${native}.component`;
    case "body":
    case "sketch":
    case "feature":
      return `${native}.parentComponent`;
    case "face":
    case "edge":
    case "vertex":
      return `${native}.body.parentComponent`;
    case "profile":
      return `cast("_cad_document_fusion.Profile", ${native}).parentSketch.parentComponent`;
    case "point":
      return `(getattr(${native}, "component", None) or getattr(getattr(${native}, "parentSketch", None), "parentComponent", None))`;
    case "parameter":
      return "None";
    default:
      throw new Error(`Unsupported visibility kind: ${kind}`);
  }
};

const collectionLines = (
  kind: string,
  component: string,
  suffix: string
): string[] => {
  const candidates = `_candidates_${suffix}`;
  const collection = `_collection_${suffix}`;
  switch (kind) {
    case "component":
      return [
        `${collection} = design.allComponents`,
        `${candidates} = cast("list[adsk.core.Base]", [${collection}.item(_index_${suffix}) for _index_${suffix} in range(${collection}.count)])`,
      ];
    case "occurrence":
      return [
        `${collection} = root.allOccurrences`,
        `${candidates} = cast("list[adsk.core.Base]", [${collection}.item(_index_${suffix}) for _index_${suffix} in range(${collection}.count)])`,
      ];
    case "parameter":
      return [
        `${collection} = design.allParameters`,
        `${candidates} = cast("list[adsk.core.Base]", [${collection}.item(_index_${suffix}) for _index_${suffix} in range(${collection}.count)])`,
      ];
    case "body":
    case "sketch":
    case "feature":
    case "plane":
    case "axis":
      return [
        `${collection} = ${component}.${
          {
            body: "bRepBodies",
            sketch: "sketches",
            feature: "features",
            plane: "constructionPlanes",
            axis: "constructionAxes",
          }[kind]
        }`,
        `${candidates} = cast("list[adsk.core.Base]", [${collection}.item(_index_${suffix}) for _index_${suffix} in range(${collection}.count)])`,
      ];
    case "point":
      return [
        `${candidates}: list[adsk.core.Base] = []`,
        `_collection_${suffix}_construction = ${component}.constructionPoints`,
        `for _index_${suffix} in range(_collection_${suffix}_construction.count):`,
        `    ${candidates}.append(cast("adsk.core.Base", _collection_${suffix}_construction.item(_index_${suffix})))`,
        `_collection_${suffix}_sketches = ${component}.sketches`,
        `for _sketch_index_${suffix} in range(_collection_${suffix}_sketches.count):`,
        `    _sketch_${suffix} = _collection_${suffix}_sketches.item(_sketch_index_${suffix})`,
        `    _collection_${suffix}_points = _sketch_${suffix}.sketchPoints`,
        `    for _point_index_${suffix} in range(_collection_${suffix}_points.count):`,
        `        ${candidates}.append(cast("adsk.core.Base", _collection_${suffix}_points.item(_point_index_${suffix})))`,
      ];
    case "face":
    case "edge":
    case "vertex": {
      const property = {
        face: "faces",
        edge: "edges",
        vertex: "vertices",
      }[kind];
      return [
        `${candidates}: list[adsk.core.Base] = []`,
        `_collection_${suffix}_bodies = ${component}.bRepBodies`,
        `for _body_index_${suffix} in range(_collection_${suffix}_bodies.count):`,
        `    _body_${suffix} = _collection_${suffix}_bodies.item(_body_index_${suffix})`,
        `    _collection_${suffix}_subentities = _body_${suffix}.${property}`,
        `    for _subentity_index_${suffix} in range(_collection_${suffix}_subentities.count):`,
        `        ${candidates}.append(cast("adsk.core.Base", _collection_${suffix}_subentities.item(_subentity_index_${suffix})))`,
      ];
    }
    case "profile":
      return [
        `${candidates}: list[adsk.core.Base] = []`,
        `_collection_${suffix}_sketches = ${component}.sketches`,
        `for _sketch_index_${suffix} in range(_collection_${suffix}_sketches.count):`,
        `    _sketch_${suffix} = _collection_${suffix}_sketches.item(_sketch_index_${suffix})`,
        `    _collection_${suffix}_profiles = _sketch_${suffix}.profiles`,
        `    for _profile_index_${suffix} in range(_collection_${suffix}_profiles.count):`,
        `        ${candidates}.append(cast("adsk.core.Base", _collection_${suffix}_profiles.item(_profile_index_${suffix})))`,
      ];
    default:
      throw new Error(`Unsupported visibility kind: ${kind}`);
  }
};

const componentReferenceLines = (
  value: JsonValue,
  variable: string,
  suffix: string
): string[] => {
  const reference = referenceRecord(value, "Visibility component reference");
  if (reference["kind"] !== "component")
    return ['raise ValueError("Reference kind conflicts with required kind")'];
  if (isRootReference(reference)) return [`${variable} = root`];
  if (hasToken(reference)) {
    const token = JSON.stringify(reference["token"]);
    return [
      `_component_candidates_${suffix} = list(design.findEntityByToken(${token}))`,
      `_component_candidates_${suffix} = [entity for entity in _component_candidates_${suffix} if entity.objectType.split("::")[-1] == "Component"]`,
      `${variable} = cast("_cad_document_fusion.Component", _visibility_restore_unique(_component_candidates_${suffix}, "Entity token"))`,
    ];
  }
  const name = reference["name"];
  if (typeof name !== "string" || !name)
    return [
      'raise ValueError("Reference requires token, name, or a profile sketch")',
    ];
  return [
    `_component_collection_${suffix} = design.allComponents`,
    `_component_candidates_${suffix} = cast("list[adsk.core.Base]", [_component_collection_${suffix}.item(_index_${suffix}) for _index_${suffix} in range(_component_collection_${suffix}.count)])`,
    `_component_candidates_${suffix} = [entity for entity in _component_candidates_${suffix} if getattr(entity, "name", None) == ${JSON.stringify(name)}]`,
    `${variable} = cast("_cad_document_fusion.Component", _visibility_restore_unique(_component_candidates_${suffix}, ${JSON.stringify(`Reference ${name}`)}))`,
  ];
};

const occurrenceReferenceLines = (
  value: JsonValue,
  variable: string,
  suffix: string
): string[] => {
  const reference = referenceRecord(value, "Visibility occurrence reference");
  if (reference["kind"] !== "occurrence")
    return ['raise ValueError("Reference kind conflicts with required kind")'];
  const lines: string[] = [];
  if (hasScopeValue(reference, "component"))
    lines.push(
      ...componentReferenceLines(
        reference["component"] ?? null,
        `_occurrence_component_${suffix}`,
        `${suffix}_occurrence_component`
      )
    );
  if (hasToken(reference)) {
    lines.push(
      `_occurrence_candidates_${suffix} = list(design.findEntityByToken(${JSON.stringify(reference["token"])}))`,
      `_occurrence_candidates_${suffix} = [entity for entity in _occurrence_candidates_${suffix} if entity.objectType.split("::")[-1] == "Occurrence"]`
    );
    if (reference["path"] !== undefined && reference["path"] !== null) {
      if (typeof reference["path"] !== "string")
        return ['raise ValueError("Occurrence path must be text")'];
      lines.push(
        `_occurrence_native_candidates_${suffix} = [getattr(entity, "nativeObject", None) or entity for entity in _occurrence_candidates_${suffix}]`,
        `_all_occurrences_${suffix} = root.allOccurrences`,
        `_occurrence_candidates_${suffix} = cast("list[adsk.core.Base]", [_all_occurrences_${suffix}.item(_index_${suffix}) for _index_${suffix} in range(_all_occurrences_${suffix}.count) if _all_occurrences_${suffix}.item(_index_${suffix}).fullPathName == ${JSON.stringify(reference["path"])} and (getattr(_all_occurrences_${suffix}.item(_index_${suffix}), "nativeObject", None) or _all_occurrences_${suffix}.item(_index_${suffix})) in _occurrence_native_candidates_${suffix}])`
      );
    }
    if (hasScopeValue(reference, "component"))
      lines.push(
        `_occurrence_candidates_${suffix} = [entity for entity in _occurrence_candidates_${suffix} if entity.component == _occurrence_component_${suffix}]`
      );
    lines.push(
      `${variable} = cast("_cad_document_fusion.Occurrence", _visibility_restore_unique(_occurrence_candidates_${suffix}, "Entity token"))`
    );
  } else {
    const name = reference["name"];
    if (typeof name !== "string" || !name)
      return [
        'raise ValueError("Reference requires token, name, or a profile sketch")',
      ];
    lines.push(
      `_occurrence_collection_${suffix} = root.allOccurrences`,
      `_occurrence_candidates_${suffix} = cast("list[adsk.core.Base]", [_occurrence_collection_${suffix}.item(_index_${suffix}) for _index_${suffix} in range(_occurrence_collection_${suffix}.count)])`,
      `_occurrence_candidates_${suffix} = [entity for entity in _occurrence_candidates_${suffix} if getattr(entity, "name", None) == ${JSON.stringify(name)} or cast("_cad_document_fusion.Occurrence", entity).fullPathName == ${JSON.stringify(name)}]`,
      `${variable} = cast("_cad_document_fusion.Occurrence", _visibility_restore_unique(_occurrence_candidates_${suffix}, ${JSON.stringify(`Reference ${name}`)}))`
    );
  }
  return lines;
};

const profileSelectionLines = (
  reference: JsonRecord,
  profiles: string,
  entity: string,
  suffix: string
): string[] => {
  const hasIndex = Object.hasOwn(reference, "index");
  const hasLoopCount = Object.hasOwn(reference, "loopCount");
  if (hasIndex && hasLoopCount)
    return [
      'raise ValueError("Profile loopCount cannot be combined with index")',
    ];
  if (hasIndex) {
    const index = reference["index"];
    if (typeof index !== "number" || !Number.isInteger(index))
      return [
        'raise ValueError("Profile index must be an explicit in-range zero-based integer")',
      ];
    return [
      `_profile_index_value_${suffix} = ${JSON.stringify(index)}`,
      `if type(_profile_index_value_${suffix}) is not int or _profile_index_value_${suffix} < 0 or _profile_index_value_${suffix} >= len(${profiles}):`,
      '    raise ValueError("Profile index must be an explicit in-range zero-based integer")',
      `${entity} = ${profiles}[_profile_index_value_${suffix}]`,
    ];
  }
  if (hasLoopCount) {
    const loopCount = reference["loopCount"];
    if (typeof loopCount !== "number" || !Number.isInteger(loopCount))
      return [
        'raise ValueError("Profile loopCount must be a positive integer and cannot be combined with index")',
      ];
    return [
      `_profile_loop_count_${suffix} = ${JSON.stringify(loopCount)}`,
      `if type(_profile_loop_count_${suffix}) is not int or _profile_loop_count_${suffix} < 1:`,
      '    raise ValueError("Profile loopCount must be a positive integer and cannot be combined with index")',
      `_profile_matches_${suffix} = [profile for profile in ${profiles} if cast("_cad_document_fusion.Profile", profile).profileLoops.count == _profile_loop_count_${suffix}]`,
      `${entity} = _visibility_restore_unique(_profile_matches_${suffix}, ${JSON.stringify(`Sketch profiles with loopCount ${loopCount}`)})`,
    ];
  }
  return [
    `${entity} = _visibility_restore_unique(${profiles}, "Sketch profiles; supply an explicit index when ambiguous")`,
  ];
};

const entityCandidateLines = (
  reference: JsonRecord,
  kind: string,
  component: string,
  occurrence: string,
  entity: string,
  suffix: string
): string[] => {
  const lines: string[] = [];
  if (kind === "profile" && hasScopeValue(reference, "sketch")) {
    let sketchValue = reference["sketch"] ?? null;
    if (typeof sketchValue === "string") sketchValue = { name: sketchValue };
    if (!isRecord(sketchValue))
      return ['raise ValueError("Profile sketch reference must be an object")'];
    const sketch: JsonRecord = {
      ...sketchValue,
      ...(Object.hasOwn(reference, "component")
        ? { component: reference["component"] }
        : {}),
      ...(Object.hasOwn(reference, "occurrence")
        ? { occurrence: reference["occurrence"] }
        : {}),
      kind: "sketch",
    };
    lines.push(
      ...entityCandidateLines(
        sketch,
        "sketch",
        component,
        occurrence,
        `_profile_sketch_${suffix}`,
        `${suffix}_profile_sketch`
      )
    );
    lines.push(
      `_profiles_${suffix} = cast("_cad_document_fusion.Sketch", _profile_sketch_${suffix}).profiles`,
      `_profiles_${suffix} = cast("list[adsk.core.Base]", [_profiles_${suffix}.item(_index_${suffix}) for _index_${suffix} in range(_profiles_${suffix}.count)])`,
      ...profileSelectionLines(reference, `_profiles_${suffix}`, entity, suffix)
    );
    return lines;
  }
  lines.push(...collectionLines(kind, component, suffix));
  if (hasScopeValue(reference, "occurrence") && !proxyFreeKinds.has(kind))
    lines.push(
      `${entity} = [_visibility_restore_proxy(candidate, ${occurrence}) for candidate in _candidates_${suffix}]`,
      `_candidates_${suffix} = ${entity}`
    );
  if (kind === "profile") {
    lines.push(
      `${entity} = _visibility_restore_unique([candidate for candidate in _candidates_${suffix} if getattr(candidate, "name", None) == ${JSON.stringify(reference["name"])}], ${JSON.stringify(`Reference ${String(reference["name"] ?? "")}`)})`
    );
    return lines;
  }
  const name = reference["name"];
  if (typeof name !== "string" || !name)
    return [
      'raise ValueError("Reference requires token, name, or a profile sketch")',
    ];
  const nameMatch =
    kind === "occurrence"
      ? `getattr(candidate, "name", None) == ${JSON.stringify(name)} or cast("_cad_document_fusion.Occurrence", candidate).fullPathName == ${JSON.stringify(name)}`
      : `getattr(candidate, "name", None) == ${JSON.stringify(name)}`;
  lines.push(
    `${entity} = _visibility_restore_unique([candidate for candidate in _candidates_${suffix} if ${nameMatch}], ${JSON.stringify(`Reference ${name}`)})`
  );
  return lines;
};

const refExpression = (
  kind: string,
  value: string,
  owner: string,
  root: string
): string => {
  const componentReference = `({"kind": "component", "name": "root"} if ${owner} == ${root} else {"token": getattr(${owner}, "entityToken", None), "kind": "component", "name": getattr(${owner}, "name", None)})`;
  const base =
    kind === "component"
      ? `{"token": getattr(${value}, "entityToken", None), "kind": "component", "name": getattr(${value}, "name", None)}`
      : `{"token": getattr(${value}, "entityToken", None), "kind": ${JSON.stringify(kind)}, "name": getattr(${value}, "name", None), "component": ${componentReference}}`;
  if (kind === "occurrence")
    return `{**${base}, "path": ${value}.fullPathName}`;
  return base;
};

const serializerLines = (
  reference: JsonRecord,
  kind: string,
  functionName: string,
  suffix: string
): string[] => {
  const native = `_native_${suffix}`;
  const entity = `_entity_${suffix}`;
  const result = `_result_${suffix}`;
  const lines = [
    `def ${functionName}(value: "adsk.core.Base") -> "dict[str, object]":`,
    `    ${entity} = value`,
  ];
  if (kind === "component") {
    lines.push(
      `    if ${entity} == root:`,
      '        return {"kind": "component", "name": "root"}',
      `    return {"token": getattr(${entity}, "entityToken", None), "kind": "component", "name": getattr(${entity}, "name", None)}`
    );
    return lines;
  }
  let typed: string;
  switch (kind) {
    case "occurrence":
      typed = "_cad_document_fusion.Occurrence";
      break;
    case "body":
      typed = "_cad_document_fusion.BRepBody";
      break;
    case "face":
      typed = "_cad_document_fusion.BRepFace";
      break;
    case "edge":
      typed = "_cad_document_fusion.BRepEdge";
      break;
    case "vertex":
      typed = "_cad_document_fusion.BRepVertex";
      break;
    case "sketch":
      typed = "_cad_document_fusion.Sketch";
      break;
    case "profile":
      typed = "_cad_document_fusion.Profile";
      break;
    case "plane":
      typed = "_cad_document_fusion.ConstructionPlane";
      break;
    case "axis":
      typed = "_cad_document_fusion.ConstructionAxis";
      break;
    case "point":
      typed =
        "_cad_document_fusion.ConstructionPoint | _cad_document_fusion.SketchPoint";
      break;
    case "parameter":
      typed =
        "_cad_document_fusion.UserParameter | _cad_document_fusion.ModelParameter";
      break;
    case "feature":
      typed = "_cad_document_fusion.Feature";
      break;
    default:
      throw new Error(`Unsupported visibility kind: ${kind}`);
  }
  lines.push(
    `    ${native} = cast("${typed}", getattr(${entity}, "nativeObject", None) or ${entity})`,
    `    ${result}: dict[str, object] = {"token": getattr(${entity}, "entityToken", None), "kind": ${JSON.stringify(kind)}, "name": getattr(${entity}, "name", None)}`
  );
  const owner =
    kind === "occurrence" || kind === "plane" || kind === "axis"
      ? `${native}.component`
      : kind === "body" || kind === "sketch" || kind === "feature"
        ? `${native}.parentComponent`
        : kind === "face" || kind === "edge" || kind === "vertex"
          ? `${native}.body.parentComponent`
          : kind === "profile"
            ? `${native}.parentSketch.parentComponent`
            : "None";
  if (kind !== "parameter") {
    if (kind === "point") {
      lines.push(
        `    _owner_${suffix} = cast("_cad_document_fusion.Component | None", getattr(${native}, "component", None))`,
        `    if _owner_${suffix} is None:`,
        `        _parent_sketch_${suffix} = cast("_cad_document_fusion.Sketch | None", getattr(${native}, "parentSketch", None))`,
        `        if _parent_sketch_${suffix} is not None:`,
        `            _owner_${suffix} = _parent_sketch_${suffix}.parentComponent`,
        `    if _owner_${suffix} is not None:`,
        `        ${result}["component"] = {"kind": "component", "name": "root"} if _owner_${suffix} == root else {"token": getattr(_owner_${suffix}, "entityToken", None), "kind": "component", "name": getattr(_owner_${suffix}, "name", None)}`
      );
    } else {
      lines.push(
        `    _owner_${suffix} = ${owner}`,
        `    ${result}["component"] = {"kind": "component", "name": "root"} if _owner_${suffix} == root else {"token": getattr(_owner_${suffix}, "entityToken", None), "kind": "component", "name": getattr(_owner_${suffix}, "name", None)}`
      );
    }
  }
  if (kind === "occurrence") {
    lines.push(`    ${result}["path"] = ${native}.fullPathName`);
  } else if (hasScopeValue(reference, "occurrence")) {
    const occurrence = `_assembly_context_${suffix}`;
    lines.push(
      `    ${occurrence} = cast("_cad_document_fusion.Occurrence | None", getattr(${entity}, "assemblyContext", None))`,
      `    if ${occurrence} is not None:`,
      `        ${result}["occurrence"] = ${refExpression("occurrence", occurrence, `${occurrence}.component`, "root")}`
    );
  }
  if (kind === "profile") {
    const sketch = `_parent_sketch_${suffix}`;
    const sketchOwner = `${sketch}.parentComponent`;
    const sketchReference = `_sketch_reference_${suffix}`;
    lines.push(
      `    ${sketch} = ${native}.parentSketch`,
      `    ${sketchReference}: dict[str, object] = ${refExpression("sketch", sketch, sketchOwner, "root")}`
    );
    if (hasScopeValue(reference, "occurrence")) {
      const occurrence = `_sketch_assembly_context_${suffix}`;
      lines.push(
        `    ${occurrence} = cast("_cad_document_fusion.Occurrence | None", getattr(${sketch}, "assemblyContext", None))`,
        `    if ${occurrence} is not None:`,
        `        ${sketchReference}["occurrence"] = ${refExpression("occurrence", occurrence, `${occurrence}.component`, "root")}`
      );
    }
    lines.push(`    ${result}["sketch"] = ${sketchReference}`);
    if (Object.hasOwn(reference, "index"))
      lines.push(
        `    ${result}["index"] = ${JSON.stringify(reference["index"])}`
      );
  }
  lines.push(`    return ${result}`);
  return lines;
};

const resolverLines = (
  value: JsonValue,
  index: number
): { readonly lines: readonly string[]; readonly needsProxy: boolean } => {
  const reference = referenceRecord(value, `Visibility reference ${index}`);
  const kind = readKind(reference, `Visibility reference ${index}`);
  const suffix = `${index}`;
  const functionName = `_visibility_restore_resolve_${suffix}`;
  const serializeName = `_visibility_restore_serialize_${suffix}`;
  if (isRootReference(reference)) {
    return {
      lines: [
        `def ${functionName}() -> "adsk.core.Base":`,
        "    return root",
        ...serializerLines(reference, kind, serializeName, suffix),
      ],
      needsProxy: false,
    };
  }
  const component = `_component_${suffix}`;
  const occurrence = `_occurrence_${suffix}`;
  const entity = `_resolved_${suffix}`;
  const lines: string[] = [`def ${functionName}() -> "adsk.core.Base":`];
  const componentReference = reference["component"];
  if (hasScopeValue(reference, "component"))
    lines.push(
      ...componentReferenceLines(
        componentReference ?? null,
        component,
        `${suffix}_component`
      ).map((line) => `    ${line}`)
    );
  else lines.push(`    ${component} = root`);
  const occurrenceReference = reference["occurrence"];
  if (hasScopeValue(reference, "occurrence")) {
    const occurrenceLines = occurrenceReferenceLines(
      occurrenceReference ?? null,
      occurrence,
      `${suffix}_occurrence`
    );
    lines.push(...occurrenceLines.map((line) => `    ${line}`));
    if (hasScopeValue(reference, "component"))
      lines.push(
        `    if ${occurrence}.component != ${component}:`,
        '        raise ValueError("Component and occurrence contexts disagree")'
      );
    lines.push(`    ${component} = ${occurrence}.component`);
  } else lines.push(`    ${occurrence} = None`);

  if (hasToken(reference)) {
    lines.push(
      `    _candidates_${suffix} = list(design.findEntityByToken(${JSON.stringify(reference["token"])}))`,
      `    _candidates_${suffix} = [candidate for candidate in _candidates_${suffix} if ${kindPredicate(kind, "candidate")}]`
    );
    if (reference["path"] !== undefined && reference["path"] !== null) {
      if (typeof reference["path"] !== "string")
        lines.push('    raise ValueError("Occurrence path must be text")');
      else
        lines.push(
          `    _token_native_${suffix} = [getattr(candidate, "nativeObject", None) or candidate for candidate in _candidates_${suffix}]`,
          `    _all_occurrences_${suffix} = root.allOccurrences`,
          `    _candidates_${suffix} = cast("list[adsk.core.Base]", [_all_occurrences_${suffix}.item(_index_${suffix}) for _index_${suffix} in range(_all_occurrences_${suffix}.count) if _all_occurrences_${suffix}.item(_index_${suffix}).fullPathName == ${JSON.stringify(reference["path"])} and (getattr(_all_occurrences_${suffix}.item(_index_${suffix}), "nativeObject", None) or _all_occurrences_${suffix}.item(_index_${suffix})) in _token_native_${suffix}])`
        );
    }
    if (
      Object.hasOwn(reference, "component") ||
      Object.hasOwn(reference, "occurrence")
    )
      lines.push(
        `    _candidates_${suffix} = [candidate for candidate in _candidates_${suffix} if ${ownerExpression(kind, "candidate")} == ${component}]`
      );
    lines.push(
      `    ${entity} = _visibility_restore_unique(_candidates_${suffix}, "Entity token")`
    );
    if (!proxyFreeKinds.has(kind) && hasScopeValue(reference, "occurrence"))
      lines.push(
        `    ${entity} = _visibility_restore_proxy(${entity}, ${occurrence})`
      );

    if (
      kind === "profile" &&
      (Object.hasOwn(reference, "index") ||
        Object.hasOwn(reference, "loopCount"))
    ) {
      if (!hasScopeValue(reference, "sketch"))
        lines.push(
          '    raise ValueError("An explicit profile index or loopCount requires a sketch reference")'
        );
      else {
        let sketchValue = reference["sketch"] ?? null;
        if (typeof sketchValue === "string")
          sketchValue = { name: sketchValue };
        const sketch = referenceRecord(sketchValue, "Profile sketch reference");
        const effectiveSketch: JsonRecord = {
          ...sketch,
          kind: "sketch",
          ...(Object.hasOwn(reference, "component")
            ? { component: reference["component"] }
            : {}),
          ...(Object.hasOwn(reference, "occurrence")
            ? { occurrence: reference["occurrence"] }
            : {}),
        };
        const selectionEntity = `_profile_selection_${suffix}`;
        lines.push(
          ...entityCandidateLines(
            effectiveSketch,
            "sketch",
            component,
            occurrence,
            `_profile_sketch_${suffix}`,
            `${suffix}_profile_check`
          ).map((line) => `    ${line}`),
          `    _profiles_${suffix} = cast("_cad_document_fusion.Sketch", _profile_sketch_${suffix}).profiles`,
          `    _profiles_${suffix} = cast("list[adsk.core.Base]", [_profiles_${suffix}.item(_index_${suffix}) for _index_${suffix} in range(_profiles_${suffix}.count)])`,
          ...profileSelectionLines(
            reference,
            `_profiles_${suffix}`,
            selectionEntity,
            `${suffix}_profile_check`
          ).map((line) => `    ${line}`),
          `    if (getattr(${selectionEntity}, "nativeObject", None) or ${selectionEntity}) != (getattr(${entity}, "nativeObject", None) or ${entity}):`,
          '        raise ValueError("Profile token disagrees with explicit sketch/index or loopCount selection")'
        );
      }
    }
  } else {
    const resolutionLines = entityCandidateLines(
      reference,
      kind,
      component,
      occurrence,
      entity,
      suffix
    );
    lines.push(...resolutionLines.map((line) => `    ${line}`));
  }
  lines.push("    return " + entity);
  lines.push(...serializerLines(reference, kind, serializeName, suffix));
  const hasProxy = needsProxy(reference);
  return { lines, needsProxy: hasProxy };
};

const sourceDefinitions = [
  {
    symbol: "visibility_restore",
    sourceId: "visibility.restore.handler",
    dependencies: [
      { symbol: "_visibility_restore_fields" },
      { symbol: "_visibility_restore_assert_document" },
    ],
  },
  {
    symbol: "_visibility_restore_fields",
    sourceId: "visibility.restore.fields",
    dependencies: [{ symbol: "cast" }],
  },
  {
    symbol: "_visibility_restore_identity",
    sourceId: "visibility.restore.identity",
    dependencies: [],
  },
  {
    symbol: "_visibility_restore_assert_document",
    sourceId: "visibility.restore.assert-document",
    dependencies: [{ symbol: "_visibility_restore_identity" }],
  },
  {
    symbol: "_visibility_restore_unique",
    sourceId: "visibility.restore.unique",
    dependencies: [],
  },
  {
    symbol: "_visibility_restore_proxy",
    sourceId: "visibility.restore.proxy",
    dependencies: [{ symbol: "cast" }],
  },
  { symbol: "cast", sourceId: "visibility.restore.cast", dependencies: [] },
] as const;

const methodSources = sourceDefinitions.map(({ symbol, sourceId }) => ({
  id: sourceId,
  filename,
  symbol,
  ...(symbol === "cast" ? { importName: "typing.cast" } : {}),
}));

const readPlan = (input: CadMethodBuildInput) => {
  const references = referencesFor(input.data);
  const indexes = new Map<string, number>();
  const uniqueReferences: JsonValue[] = [];
  const resolverIndexes = references.map((reference) => {
    const key = JSON.stringify(reference);
    const existing = indexes.get(key);
    if (existing !== undefined) return existing;
    const index = uniqueReferences.length;
    indexes.set(key, index);
    uniqueReferences.push(reference);
    return index;
  });
  const resolvers = uniqueReferences.map((reference, index) =>
    resolverLines(reference, index)
  );
  const plan = cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
  return {
    resolvers,
    resolverIndexes,
    plan,
    needsUnique: references.some(
      (reference) => isRecord(reference) && !isRootReference(reference)
    ),
    needsProxy: resolvers.some(({ needsProxy: proxy }) => proxy),
  };
};

export const cadMethod: CadMethodModule = {
  operation: "visibility.restore",
  roots: (input) => {
    const { plan, needsProxy, needsUnique } = readPlan(input);
    return [
      "visibility_restore",
      "_cad_document_design",
      ...(needsUnique ? ["_visibility_restore_unique"] : []),
      ...(needsProxy ? ["_visibility_restore_proxy"] : []),
      ...plan.roots,
    ];
  },
  conditions: (input) => readPlan(input).plan.conditions,
  definitions: [...cadDocumentPinDefinitions, ...sourceDefinitions],
  sources: [...cadDocumentPinSources, ...methodSources],
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CAD_PROTOCOL", "_CadProducts"].includes(symbol)
    ),
  ],
  buildWrapper: (input) => {
    const { resolvers, resolverIndexes, plan } = readPlan(input);
    const data = JSON.stringify(input.data);
    const pinLiteral = JSON.stringify({
      name: input.document.name,
      creationId: input.document.creationId,
      ...(input.document.fileId === undefined || input.document.fileId === null
        ? {}
        : { fileId: input.document.fileId }),
      ...(input.document.version === undefined ||
      input.document.version === null
        ? {}
        : { version: input.document.version }),
    });
    const pinExpression = plan.conditions.documentPinNarrowNameCID
      ? pinLiteral
      : "pin";
    const documentExpression = plan.conditions.documentPinNarrowNameCID
      ? 'cast("adsk.core.Document", doc)'
      : "doc";
    const resolverDefinitions = resolvers.flatMap(({ lines }) => lines);
    const callables = resolverIndexes.map(
      (index) =>
        `(_visibility_restore_resolve_${index}, _visibility_restore_serialize_${index})`
    );
    return [
      "import adsk.core",
      "import json",
      `data = cast("dict[str, object]", json.loads(${JSON.stringify(data)}))`,
      "app = adsk.core.Application.get()",
      ...(plan.conditions.documentPinNarrowNameCID
        ? []
        : [`pin: dict[str, object] = ${pinLiteral}`]),
      ...plan.selectionLines({ app: "app", pin: pinExpression }),
      "design = _cad_document_design(doc)",
      "root = design.rootComponent",
      ...resolverDefinitions,
      `_visibility_restore_resolvers: "list[tuple[Callable[[], adsk.core.Base], Callable[[adsk.core.Base], dict[str, object]]]]" = [${callables.join(", ")}]`,
      `print(json.dumps(visibility_restore(${documentExpression}, design, data, _visibility_restore_resolvers), allow_nan=False))`,
      "",
    ].join("\n");
  },
};
