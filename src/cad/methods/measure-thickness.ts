import type { JsonValue } from "../../contracts";
import { createCadAliasObservationPreparer } from "../alias-observation-preparer";
import { createCadRuntime } from "../compiler";
import {
  cadObservedChildRequestId,
  type CadObservedPlanner,
} from "../observed-advance";
import {
  reduceCadObservedAliasBatchPrefix,
  type CadObservedAliasReference,
} from "../observed-alias-prefix";
import type { CadObservedBuildFence } from "../observed-build";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import type { CadAliasSnapshot } from "../routing/alias-observations";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextMethodProjection,
  cadEntityContextSources,
  cadEntityContextTypingSources,
} from "./shared/entity-context";

const filename = "src/cad/methods/measure-thickness.py";
const origins = new Set(["root", "XY", "XZ", "YZ", "X", "Y", "Z", "origin"]);
const lengthUnitScales: Readonly<Record<string, number>> = {
  mm: 10,
  cm: 1,
  m: 0.01,
  in: 1 / 2.54,
};
const originSymbols: Readonly<Record<string, string>> = {
  XY: "_cad_basic_reference_origin_xy",
  XZ: "_cad_basic_reference_origin_xz",
  YZ: "_cad_basic_reference_origin_yz",
  X: "_cad_basic_reference_origin_x",
  Y: "_cad_basic_reference_origin_y",
  Z: "_cad_basic_reference_origin_z",
  origin: "_cad_basic_reference_origin_point",
};

const isRecord = (
  value: unknown
): value is Readonly<Record<string, JsonValue>> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const canonical = (value: JsonValue): string => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${value.map((item) => canonical(item)).join(",")}]`;
  if (!isRecord(value)) throw new TypeError("Unsupported JSON value.");
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key]!)}`)
    .join(",")}}`;
};

const py = (value: JsonValue | undefined): string => {
  if (value === undefined || value === null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${value.map((item) => py(item)).join(", ")}]`;
  return `{${Object.entries(value)
    .map(([key, item]) => `${JSON.stringify(key)}: ${py(item)}`)
    .join(", ")}}`;
};

const pythonTruthy = (value: JsonValue | undefined): boolean => {
  if (
    value === undefined ||
    value === null ||
    value === false ||
    value === 0 ||
    value === ""
  )
    return false;
  return !Array.isArray(value) || value.length > 0;
};

const pythonRecordTruthy = (value: JsonValue | undefined): boolean =>
  isRecord(value) ? Object.keys(value).length > 0 : pythonTruthy(value);

const selectedLengthUnit = (
  data: Readonly<Record<string, JsonValue>>
): { readonly units: JsonValue; readonly scale: number | undefined } => {
  const units = Object.hasOwn(data, "units") ? data["units"] : "mm";
  const scale =
    typeof units === "string" && Object.hasOwn(lengthUnitScales, units)
      ? lengthUnitScales[units]
      : undefined;
  return { units: units!, scale };
};

const requireData = (input: CadMethodBuildInput): Record<string, JsonValue> => {
  if (!isRecord(input.data))
    throw new Error("measure.thickness data must be an object");
  const data = input.data;
  const missing = ["a", "b"].filter((key) => !Object.hasOwn(data, key));
  const unsupported = Object.keys(data)
    .filter(
      (key) =>
        !["a", "b", "units", "mode", "tolerance", "angleTolerance"].includes(
          key
        )
    )
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing
        .sort()
        .map((key) => `'${key}'`)
        .join(", ")}]; unsupported inputs: [${unsupported
        .map((key) => `'${key}'`)
        .join(", ")}]`
    );
  if (data["mode"] !== undefined && data["mode"] !== "parallelPlanes")
    throw new Error(
      "Thickness supports selected parallel planar faces only; global minimum wall and ray sampling are unsupported"
    );
  return data;
};

interface ReferenceNode {
  readonly id: number;
  readonly reference: JsonValue;
  readonly expectedKind?: string;
  readonly data: Readonly<Record<string, JsonValue>>;
  readonly effectiveKind?: string;
  readonly observedAlias?: string | null;
  readonly route:
    "conflict" | "token" | "profile" | "root" | "origin" | "name" | "invalid";
}

interface ReferencePlan {
  readonly nodes: readonly ReferenceNode[];
  readonly roots: readonly string[];
  readonly usesProfileSelection: boolean;
}

const referencePlan = (
  refs: readonly {
    readonly reference: JsonValue;
    readonly expectedKind?: string;
  }[],
  aliases: CadAliasSnapshot
): ReferencePlan => {
  const nodes: ReferenceNode[] = [];
  const byKey = new Map<string, number>();
  const roots = new Set<string>();
  let usesProfileSelection = false;
  const add = (symbol: string): void => {
    roots.add(symbol);
  };
  const visit = (
    reference: JsonValue,
    expectedKind: string | undefined,
    activeAliases: ReadonlySet<string> = new Set()
  ): number => {
    if (typeof reference !== "string" && !isRecord(reference))
      throw new TypeError(
        "Entity reference must be a name or reference object"
      );
    const key = canonical(reference) + "\u0000" + (expectedKind ?? "");
    const existing = byKey.get(key);
    if (existing !== undefined) return existing;
    const data: Readonly<Record<string, JsonValue>> =
      typeof reference === "string" ? { name: reference } : reference;
    const referenceKind = data["kind"];
    if (
      referenceKind !== undefined &&
      referenceKind !== null &&
      typeof referenceKind !== "string" &&
      expectedKind === undefined
    )
      throw new TypeError("Reference kind must be a string");
    const effectiveKind =
      expectedKind ??
      (typeof referenceKind === "string" ? referenceKind : undefined);
    const conflict =
      expectedKind !== undefined &&
      typeof referenceKind === "string" &&
      referenceKind !== expectedKind;
    const route: ReferenceNode["route"] = conflict
      ? "conflict"
      : pythonRecordTruthy(data["token"])
        ? "token"
        : effectiveKind === "profile" && Object.hasOwn(data, "sketch")
          ? "profile"
          : data["name"] === "root"
            ? "root"
            : typeof data["name"] === "string" &&
                originSymbols[data["name"]] !== undefined
              ? "origin"
              : typeof data["name"] === "string" && data["name"].length > 0
                ? "name"
                : "invalid";
    const name = data["name"];
    const observedAlias =
      route === "name" && typeof name === "string" ? aliases[name] : undefined;
    if (route === "name" && observedAlias === undefined)
      throw new Error("Observed alias snapshot is incomplete.");
    const id = nodes.length;
    byKey.set(key, id);
    nodes.push({
      id,
      reference,
      ...(expectedKind === undefined ? {} : { expectedKind }),
      data,
      ...(effectiveKind === undefined ? {} : { effectiveKind }),
      ...(observedAlias === undefined ? {} : { observedAlias }),
      route,
    });

    for (const [field, kind] of [
      ["component", "component"],
      ["occurrence", "occurrence"],
    ] as const) {
      const nested = data[field];
      if (nested !== undefined && nested !== null)
        visit(nested, kind, activeAliases);
    }

    if (
      route === "profile" &&
      pythonRecordTruthy(data["token"]) &&
      (Object.hasOwn(data, "index") || Object.hasOwn(data, "loopCount"))
    ) {
      const withoutToken = Object.fromEntries(
        Object.entries(data).filter(([field]) => field !== "token")
      ) as Record<string, JsonValue>;
      visit(withoutToken, "profile", activeAliases);
      if (Object.hasOwn(data, "index")) usesProfileSelection = true;
      add("_cad_items");
      add("_cad_unique");
      add("_cad_entity_proxy");
      add("_cad_cast");
    }

    if (route === "profile" && !pythonRecordTruthy(data["token"])) {
      usesProfileSelection ||= Object.hasOwn(data, "index");
      add("_cad_items");
      add("_cad_unique");
      add("_cad_entity_proxy");
      add("_cad_cast");
      const sketch = data["sketch"];
      const sketchData =
        typeof sketch === "string"
          ? { name: sketch }
          : isRecord(sketch)
            ? { ...sketch }
            : {};
      visit(
        {
          ...sketchData,
          ...(Object.hasOwn(data, "component")
            ? { component: data["component"]! }
            : {}),
          ...(Object.hasOwn(data, "occurrence")
            ? { occurrence: data["occurrence"]! }
            : {}),
        },
        "sketch",
        activeAliases
      );
    }

    switch (route) {
      case "conflict":
        add("_cad_basic_reference_data");
        break;
      case "token":
        add("_cad_basic_reference_data");
        add("_cad_unique");
        add("_cad_cast");
        if (data["path"] !== undefined && data["path"] !== null)
          add("_cad_items");
        if (
          Object.hasOwn(data, "component") ||
          Object.hasOwn(data, "occurrence")
        )
          add("_cad_owner");
        if (
          data["occurrence"] !== undefined &&
          data["occurrence"] !== null &&
          !["component", "parameter", "occurrence"].includes(
            effectiveKind ?? ""
          )
        )
          add("_cad_entity_proxy");
        break;
      case "profile":
        add("_cad_basic_reference_data");
        add("_cad_unique");
        add("_cad_items");
        add("_cad_entity_proxy");
        add("_cad_cast");
        break;
      case "root":
        add("_cad_basic_reference_data");
        add("_cad_basic_reference_root");
        break;
      case "origin":
        add("_cad_basic_reference_data");
        add(originSymbols[data["name"] as string]!);
        add("_cad_entity_proxy");
        add("_cad_cast");
        break;
      case "name": {
        add("_cad_basic_reference_data");
        add("_cad_unique");
        if (observedAlias === null) {
          add("_cad_basic_reference_name_absent_snapshot");
        } else {
          add("_cad_basic_reference_name_present_snapshot");
          add("_cad_basic_reference_name_alias_target");
          add("_cad_owner");
          add("_cad_kind");
          add("_cad_entity_proxy");
          add("_cad_cast");
          add("json");
        }
        const kind = effectiveKind;
        if (kind === "face" || kind === "edge" || kind === "vertex") {
          if (data["occurrence"] !== undefined && data["occurrence"] !== null) {
            add("_cad_basic_reference_name_candidates_body_subentities");
            add("_cad_entity_candidate_bodies");
            add("_cad_items");
          } else {
            add("_cad_entity_candidate_bodies");
            add("_cad_items");
          }
        } else if (kind === "body") {
          add("_cad_basic_reference_name_candidates_bodies");
          add("_cad_entity_candidate_bodies");
        } else if (kind === "component") {
          add("_cad_basic_reference_name_candidates_components");
          add("_cad_items");
        } else if (kind === "occurrence") {
          add("_cad_basic_reference_name_candidates_occurrences");
          add("_cad_items");
        } else if (kind === "parameter") {
          add("_cad_basic_reference_name_candidates_parameters");
          add("_cad_items");
        } else if (kind === "profile") {
          add("_cad_basic_reference_name_candidates_profiles");
          add("_cad_items");
          add("_cad_entity_proxy");
        } else if (kind === "point") {
          add("_cad_basic_reference_name_candidates_points");
          add("_cad_items");
          add("_cad_entity_proxy");
        } else if (kind === "sketch" || kind === "plane" || kind === "axis") {
          add("_cad_basic_reference_name_candidates_collection");
          add("_cad_items");
          add("_cad_entity_proxy");
        } else {
          add("_cad_basic_reference_name_candidates");
          add("_cad_kind");
        }
        if (
          typeof name === "string" &&
          !origins.has(name) &&
          !activeAliases.has(name) &&
          Object.hasOwn(aliases, name) &&
          aliases[name] !== null
        ) {
          const raw = aliases[name]!;
          if (typeof raw !== "string")
            throw new Error("Invalid observed alias bytes.");
          const target = JSON.parse(raw) as JsonValue;
          visit(target, undefined, new Set([...activeAliases, name]));
        }
        break;
      }
      case "invalid":
        add("_cad_basic_reference_data");
        break;
    }
    return id;
  };

  refs.forEach(({ reference, expectedKind }) => visit(reference, expectedKind));
  return {
    nodes,
    roots: [...roots],
    usesProfileSelection,
  };
};

const pythonNameCandidate = (
  kind: string | undefined,
  hasOccurrence: boolean
): string => {
  switch (kind) {
    case "face":
    case "edge":
    case "vertex":
      if (hasOccurrence)
        return `_cad_basic_reference_name_candidates_body_subentities(name, component, occurrence, ${py(
          kind === "face" ? "faces" : kind === "edge" ? "edges" : "vertices"
        )})`;
      return `[entity for body in _cad_entity_candidate_bodies(component) for entity in _cad_items(body.${kind === "face" ? "faces" : kind === "edge" ? "edges" : "vertices"}) if getattr(entity, 'name', None) == name]`;
    case "body":
      return "_cad_basic_reference_name_candidates_bodies(name, component, occurrence)";
    case "component":
      return "_cad_basic_reference_name_candidates_components(ctx, name)";
    case "occurrence":
      return "_cad_basic_reference_name_candidates_occurrences(ctx, name)";
    case "parameter":
      return "_cad_basic_reference_name_candidates_parameters(ctx, name)";
    case "profile":
      return "_cad_basic_reference_name_candidates_profiles(name, component, occurrence)";
    case "point":
      return "_cad_basic_reference_name_candidates_points(name, component, occurrence)";
    case "sketch":
      return "_cad_basic_reference_name_candidates_collection(name, component, occurrence, 'sketches')";
    case "plane":
      return "_cad_basic_reference_name_candidates_collection(name, component, occurrence, 'constructionPlanes')";
    case "axis":
      return "_cad_basic_reference_name_candidates_collection(name, component, occurrence, 'constructionAxes')";
    default:
      return "_cad_basic_reference_name_candidates(ctx, name, kind, component, occurrence)";
  }
};

const pythonTypeCheck = (kind: string): string | undefined => {
  const exact: Readonly<Record<string, string>> = {
    component: "Component",
    occurrence: "Occurrence",
    body: "BRepBody",
    face: "BRepFace",
    edge: "BRepEdge",
    vertex: "BRepVertex",
    sketch: "Sketch",
    profile: "Profile",
    plane: "ConstructionPlane",
    axis: "ConstructionAxis",
  };
  if (kind === "point")
    return "entity.objectType.split('::')[-1] in ('ConstructionPoint', 'SketchPoint')";
  if (kind === "parameter")
    return "entity.objectType.split('::')[-1] in ('UserParameter', 'ModelParameter')";
  if (kind === "feature")
    return "entity.objectType.split('::')[-1].endswith('Feature')";
  return exact[kind] === undefined
    ? undefined
    : `entity.objectType.split('::')[-1] == ${py(exact[kind])}`;
};

const resolverWrapper = (plan: ReferencePlan): string => {
  const lines = [
    "def _measure_thickness_resolve(ctx: 'CadContext', ref: object, kind: str | None) -> 'CadEntity':",
  ];
  for (const node of plan.nodes) {
    const kindTest =
      node.expectedKind === undefined
        ? "kind is None"
        : `kind == ${py(node.expectedKind)}`;
    lines.push(
      `    if ref == ${py(node.reference)} and ${kindTest}:`,
      "        data, kind = _cad_basic_reference_data(ref, kind)",
      "        component = ctx.component",
      "        occurrence = ctx.occurrence"
    );
    if (
      node.data["component"] !== undefined &&
      node.data["component"] !== null
    ) {
      lines.push(
        `        component = ctx.resolve(data['component'], 'component')`,
        "        occurrence = None"
      );
    }
    if (
      node.data["occurrence"] !== undefined &&
      node.data["occurrence"] !== null
    ) {
      lines.push(
        "        occurrence = ctx.resolve(data['occurrence'], 'occurrence')",
        ...(node.data["component"] !== undefined &&
        node.data["component"] !== null
          ? [
              "        if occurrence.component != component:",
              "            raise ValueError('Component and occurrence contexts disagree')",
            ]
          : []),
        "        component = occurrence.component"
      );
    }

    if (node.route === "conflict") {
      lines.push(
        "        raise ValueError('Reference kind conflicts with required kind')"
      );
    } else if (node.route === "token") {
      lines.push(
        "        candidates = list(ctx.design.findEntityByToken(_cad_cast('str', data['token'])))"
      );
      if (node.data["path"] !== undefined && node.data["path"] !== null) {
        lines.push(
          "        natives = [getattr(entity, 'nativeObject', None) or entity for entity in candidates]",
          "        candidates = [entity for entity in _cad_items(ctx.root.allOccurrences) if entity.fullPathName == _cad_cast('str', data['path']) and (getattr(entity, 'nativeObject', None) or entity) in natives]"
        );
      }
      if (
        Object.hasOwn(node.data, "component") ||
        Object.hasOwn(node.data, "occurrence")
      )
        lines.push(
          "        candidates = [entity for entity in candidates if _cad_owner(entity) == component]"
        );
      const kindCheck =
        node.effectiveKind === undefined
          ? undefined
          : pythonTypeCheck(node.effectiveKind);
      if (kindCheck)
        lines.push(
          `        candidates = [entity for entity in candidates if ${kindCheck}]`
        );
      lines.push("        entity = _cad_unique(candidates, 'Entity token')");
      if (
        node.data["occurrence"] !== undefined &&
        node.data["occurrence"] !== null
      ) {
        if (
          node.effectiveKind === "component" ||
          node.effectiveKind === "parameter" ||
          node.effectiveKind === "occurrence"
        ) {
          // These entity kinds remain native in the canonical resolver.
        } else if (node.effectiveKind) {
          lines.push(
            "        if _cad_owner(entity) == component:",
            "            entity = _cad_entity_proxy(entity, occurrence)"
          );
        } else {
          lines.push(
            "        if _cad_owner(entity) == component and _cad_kind(entity) not in ('component', 'parameter', 'occurrence'):",
            "            entity = _cad_entity_proxy(entity, occurrence)"
          );
        }
      }
    } else if (node.route === "root") {
      lines.push("        entity = _cad_basic_reference_root(ctx)");
    } else if (node.route === "origin") {
      lines.push(
        `        entity = ${originSymbols[node.data["name"] as string]}(component, occurrence)`
      );
    } else if (node.route === "profile") {
      if (pythonRecordTruthy(node.data["token"])) {
        lines.push(
          "        candidates = list(ctx.design.findEntityByToken(_cad_cast('str', data['token'])))"
        );
        if (node.data["path"] !== undefined && node.data["path"] !== null)
          lines.push(
            "        natives = [getattr(entity, 'nativeObject', None) or entity for entity in candidates]",
            "        candidates = [entity for entity in _cad_items(ctx.root.allOccurrences) if entity.fullPathName == _cad_cast('str', data['path']) and (getattr(entity, 'nativeObject', None) or entity) in natives]"
          );
        if (
          (node.data["component"] !== undefined &&
            node.data["component"] !== null) ||
          (node.data["occurrence"] !== undefined &&
            node.data["occurrence"] !== null)
        )
          lines.push(
            "        candidates = [entity for entity in candidates if _cad_owner(entity) == component]"
          );
        if (node.effectiveKind) {
          const kindCheck = pythonTypeCheck(node.effectiveKind);
          if (kindCheck)
            lines.push(
              `        candidates = [entity for entity in candidates if ${kindCheck}]`
            );
        }
        lines.push("        entity = _cad_unique(candidates, 'Entity token')");
      } else {
        lines.push(
          "        sketch_ref = data['sketch']",
          "        if isinstance(sketch_ref, str):",
          "            sketch_ref = {'name': sketch_ref}",
          "        else:",
          "            sketch_ref = dict(_cad_cast('dict[object, object]', sketch_ref))"
        );
        if (node.data["component"] !== undefined)
          lines.push("        sketch_ref['component'] = data['component']");
        if (node.data["occurrence"] !== undefined)
          lines.push("        sketch_ref['occurrence'] = data['occurrence']");
        lines.push(
          "        sketch = ctx.resolve(sketch_ref, 'sketch')",
          "        profiles = _cad_items(sketch.profiles)"
        );
        if (Object.hasOwn(node.data, "loopCount")) {
          lines.push(
            "        loops = data['loopCount']",
            "        if type(loops) is not int or loops < 1 or 'index' in data:",
            "            raise ValueError('Profile loopCount must be a positive integer and cannot be combined with index')",
            "        entity = _cad_unique([profile for profile in profiles if profile.profileLoops.count == loops], 'Sketch profiles with loopCount %d' % loops)"
          );
        } else if (Object.hasOwn(node.data, "index")) {
          lines.push(
            "        index = data['index']",
            "        if type(index) is not int or index < 0 or index >= len(profiles):",
            "            raise ValueError('Profile index must be an explicit in-range zero-based integer')",
            "        entity = profiles[index]",
            "        ctx.record_profile_selection(entity, index)"
          );
        } else {
          lines.push(
            "        entity = _cad_unique(profiles, 'Sketch profiles; supply an explicit index when ambiguous')"
          );
        }
        lines.push(
          "        entity = _cad_entity_proxy(entity, getattr(sketch, 'assemblyContext', None))"
        );
      }
    } else if (node.route === "name") {
      lines.push(
        "        name = _cad_cast('str', data['name'])",
        `        matches = ${pythonNameCandidate(
          node.effectiveKind,
          node.data["occurrence"] !== undefined &&
            node.data["occurrence"] !== null
        )}`
      );
      if (node.observedAlias === null) {
        lines.push(
          "        _cad_basic_reference_name_absent_snapshot(ctx, name)"
        );
      } else {
        lines.push(
          "        alias_snapshot = _cad_basic_reference_name_present_snapshot(ctx, name)",
          "        target = _cad_basic_reference_name_alias_target(kind, component, occurrence, ctx.resolve, alias_snapshot)",
          "        if target is not None:",
          "            matches.append(_cad_cast('_cad_document_fusion.BRepFace', target))"
        );
      }
      lines.push("        entity = _cad_unique(matches, 'Reference ' + name)");
    } else {
      lines.push(
        "        raise ValueError('Reference requires token, name, or a profile sketch')"
      );
    }

    if (
      node.effectiveKind &&
      (node.route === "root" || node.route === "origin") &&
      pythonTypeCheck(node.effectiveKind)
    )
      lines.push(
        `        if not (${pythonTypeCheck(node.effectiveKind)}):`,
        "            raise ValueError('Expected %s, got %s' % (kind, entity.objectType.split('::')[-1]))"
      );
    if (
      node.route === "token" &&
      node.effectiveKind === "profile" &&
      (Object.hasOwn(node.data, "index") ||
        Object.hasOwn(node.data, "loopCount"))
    ) {
      lines.push(
        "        if 'sketch' not in data:",
        "            raise ValueError('An explicit profile index or loopCount requires a sketch reference')",
        "        selected_data = {key: value for key, value in data.items() if key != 'token'}",
        "        selected = ctx.resolve(selected_data, 'profile')",
        "        if (getattr(selected, 'nativeObject', None) or selected) != (getattr(entity, 'nativeObject', None) or entity):",
        "            raise ValueError('Profile token disagrees with explicit sketch/index or loopCount selection')"
      );
      if (Object.hasOwn(node.data, "index"))
        lines.push(
          "        ctx.record_profile_selection(entity, _cad_cast('int', data['index']))"
        );
    }
    lines.push("        return entity");
  }
  lines.push(
    "    raise TypeError('Entity reference is outside the prepared thickness reference plan')",
    ""
  );
  return lines.join("\n");
};

const measureDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_measure_thickness_geometry",
    sourceId: "measure.thickness.geometry",
    dependencies: [{ symbol: "_cad_cast" }, { symbol: "_cad_document_fusion" }],
  },
  {
    symbol: "_measure_thickness_xyz",
    sourceId: "measure.thickness.xyz",
    dependencies: [{ symbol: "_measure_thickness_core" }],
  },
  {
    symbol: "_measure_thickness_direction",
    sourceId: "measure.thickness.direction",
    dependencies: [{ symbol: "math" }],
  },
  {
    symbol: "_measure_thickness_face_owner",
    sourceId: "measure.thickness.face-owner",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_measure_thickness_core" },
      { symbol: "_cad_document_fusion" },
    ],
  },
  {
    symbol: "_measure_thickness_component_ref",
    sourceId: "measure.thickness.component-ref",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_measure_thickness_space",
    sourceId: "measure.thickness.space",
    dependencies: [
      { symbol: "_measure_thickness_face_owner" },
      { symbol: "_measure_thickness_component_ref" },
      { symbol: "_cad_cast" },
      { symbol: "_cad_document_fusion" },
    ],
  },
  {
    symbol: "_measure_thickness_require_result",
    sourceId: "measure.thickness.require-result",
    dependencies: [],
  },
  {
    symbol: "measure_thickness",
    sourceId: "measure.thickness.handler",
    dependencies: [
      { symbol: "_measure_thickness_xyz" },
      { symbol: "_measure_thickness_direction" },
      { symbol: "_measure_thickness_require_result" },
      { symbol: "_cad_cast" },
      { symbol: "_measure_thickness_core" },
      { symbol: "_cad_document_fusion" },
    ],
  },
  ...[
    {
      symbol: "_measure_thickness_core",
      importName: "adsk.core",
      id: "measure.thickness.core",
    },
  ].map(({ symbol, id }) => ({
    symbol,
    sourceId: id,
    dependencies: [],
  })),
];

const measureSources: readonly CadSourceReference[] = measureDefinitions.map(
  ({ symbol, sourceId }) => ({
    id: sourceId,
    filename,
    symbol,
    ...(symbol === "_measure_thickness_core"
      ? {
          importName: {
            _measure_thickness_core: "adsk.core",
          }[symbol]!,
        }
      : {}),
  })
);
const documentCastDefinition: CadSourceDefinition = {
  symbol: "_cad_document_cast",
  sourceId: "measure.thickness.document.cast-alias",
  dependencies: [{ symbol: "_cad_cast" }],
};
const documentCastSource: CadSourceReference = {
  id: documentCastDefinition.sourceId,
  filename,
  symbol: documentCastDefinition.symbol,
};

const mergeDefinitions = (
  ...groups: readonly (readonly CadSourceDefinition[])[]
): readonly CadSourceDefinition[] => {
  const merged = new Map<string, CadSourceDefinition>();
  for (const definition of groups.flat())
    if (!merged.has(definition.symbol))
      merged.set(definition.symbol, definition);
  return [...merged.values()];
};

const mergeSources = (
  ...groups: readonly (readonly CadSourceReference[])[]
): readonly CadSourceReference[] => {
  const merged = new Map<string, CadSourceReference>();
  for (const source of groups.flat())
    if (!merged.has(source.id)) merged.set(source.id, source);
  return [...merged.values()];
};

const buildExecutionMethod = (
  input: CadMethodBuildInput,
  aliases: CadAliasSnapshot
): CadMethodModule => {
  const data = requireData(input);
  const { units, scale } = selectedLengthUnit(data);
  const angleExpression = Object.hasOwn(data, "angleTolerance")
    ? data["angleTolerance"]!
    : "0.001 deg";
  const toleranceExpression = Object.hasOwn(data, "tolerance")
    ? data["tolerance"]!
    : "0.001 mm";
  const references = [
    { reference: data["a"]!, expectedKind: "face" },
    { reference: data["b"]!, expectedKind: "face" },
  ];
  const plan = referencePlan(references, aliases);
  const needsContextualManagerArguments = plan.nodes.some(
    (node) =>
      node.route === "token" ||
      (node.route === "name" &&
        node.observedAlias !== null &&
        node.observedAlias !== undefined) ||
      (node.data["component"] !== undefined &&
        node.data["component"] !== null) ||
      (node.data["occurrence"] !== undefined &&
        node.data["occurrence"] !== null)
  );
  const managerArguments = needsContextualManagerArguments
    ? "_measure_thickness_manager_arguments"
    : "lambda _ctx, entities: (entities, None)";
  const faceContext = needsContextualManagerArguments
    ? "lambda entities: _measure_thickness_space(ctx, entities)"
    : "lambda _entities: {'space': 'assembly', 'component': {'kind': 'component', 'name': 'root'}}";
  const geometryReader = needsContextualManagerArguments
    ? "_measure_thickness_geometry"
    : "lambda entity: entity.geometry";
  const context = cadEntityContextMethodProjection(
    [
      "resolve",
      "length",
      "angle",
      ...(plan.roots.includes("_cad_basic_reference_name_candidates")
        ? ["entities"]
        : []),
      ...(plan.usesProfileSelection ? ["record_profile_selection"] : []),
    ],
    {
      basic_reference_serializer: null,
      ...(plan.usesProfileSelection ? {} : { track_profile_selections: null }),
    }
  );
  const pinPlan = cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
  const roots = [
    "json",
    "measure_thickness",
    "_cad_document_design",
    ...pinPlan.roots,
    ...context.roots,
    ...plan.roots,
    ...(needsContextualManagerArguments
      ? [
          "_measure_thickness_geometry",
          "_measure_thickness_space",
          "_measure_thickness_manager_arguments",
        ]
      : []),
  ];
  const definitions = mergeDefinitions(
    cadDocumentPinDefinitions.filter(
      ({ symbol }) => symbol !== "_cad_document_cast"
    ),
    context.definitions,
    cadEntityContextDefinitions,
    measureDefinitions,
    [documentCastDefinition],
    ...(needsContextualManagerArguments
      ? [
          [
            {
              symbol: "_measure_thickness_manager_arguments",
              sourceId: "measure.thickness.manager-arguments",
              dependencies: [
                { symbol: "_measure_thickness_face_owner" },
                { symbol: "_cad_cast" },
                { symbol: "_cad_document_fusion" },
                { symbol: "_cad_entity_proxy" },
              ],
            },
          ] satisfies readonly CadSourceDefinition[],
        ]
      : [])
  );
  const sources = mergeSources(
    cadDocumentPinSources.filter(
      ({ symbol }) => symbol !== "_cad_document_cast"
    ),
    context.sources,
    cadEntityContextSources,
    measureSources,
    [documentCastSource],
    ...(needsContextualManagerArguments
      ? [
          [
            {
              id: "measure.thickness.manager-arguments",
              filename,
              symbol: "_measure_thickness_manager_arguments",
            },
          ] satisfies readonly CadSourceReference[],
        ]
      : [])
  );
  const outputLines =
    scale === undefined
      ? [`raise ValueError('Unsupported length units: %s' % ${py(units)})`]
      : [
          `result["value"] = _cad_cast("float", result["value"]) * ${String(scale)}`,
          "if not math.isfinite(result['value']):",
          "    raise ValueError('Measurement is non-finite')",
          `result.update({"units": ${py(units)}, "dimension": "length"})`,
        ];
  const wrapper = [
    "app = _measure_thickness_core.Application.get()",
    `document_pin: dict[str, object] = ${JSON.stringify(input.document)}`,
    ...pinPlan.selectionLines({
      app: "app",
      pin: "document_pin",
      document: "doc",
    }),
    `doc = _cad_cast("adsk.core.Document", doc)`,
    "design = _cad_document_design(doc)",
    resolverWrapper(plan),
    `ctx = _CadQueryContext(doc, design, _measure_thickness_resolve, basic_reference_aliases=${py(aliases as unknown as JsonValue)}${
      plan.usesProfileSelection ? ", track_profile_selections=True" : ""
    })`,
    "ctx.assert_identity()",
    `result = measure_thickness(ctx, app, ${py(data["a"])}, ${py(data["b"])}, ${py(angleExpression)}, ${py(toleranceExpression)}, ${faceContext}, ${geometryReader}, ${managerArguments})`,
    ...outputLines,
    "ctx.assert_identity()",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
  const typeSourceCandidates = [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CadProducts"].includes(symbol)
    ),
    ...cadEntityContextTypingSources,
    ...context.typeCheckSources,
  ];
  const typeSources = [
    ...new Map(
      typeSourceCandidates.map((source) => [source.id, source])
    ).values(),
  ];
  return {
    operation: "measure.thickness",
    resultMode: "none",
    roots,
    conditions: pinPlan.conditions,
    definitions,
    sources,
    typeCheckSources: typeSources,
    buildWrapper: () => wrapper,
  };
};

const createObservedPlanner = (options: {
  readonly sourceRoot: string;
  readonly build: CadObservedBuildFence;
}): CadObservedPlanner => {
  const observation = createCadAliasObservationPreparer({
    sourceRoot: options.sourceRoot,
  });
  return {
    currentBuildId: () => options.build.currentBuildId(),
    withBuild: (expected, admit) => options.build.withBuild(expected, admit),
    next: (root, observations) => {
      const input: CadMethodBuildInput = {
        data: root.input.data,
        document: root.input.document,
      };
      const data = requireData(input);
      const references: readonly CadObservedAliasReference[] = [
        { reference: data["a"]!, expectedKind: "face" },
        { reference: data["b"]!, expectedKind: "face" },
      ];
      const prefix = reduceCadObservedAliasBatchPrefix(
        references,
        root.input.document,
        observations
      );
      if (prefix.kind === "observe")
        return {
          kind: "observe",
          prepared: observation(
            root,
            prefix.names,
            prefix.snapshot,
            prefix.consumed
          ),
        };
      const method = buildExecutionMethod(input, prefix.snapshot);
      const runtime = createCadRuntime({
        sourceRoot: options.sourceRoot,
        methods: [method],
        detachTypeCheckSources: true,
      });
      return {
        kind: "execute",
        prepared: runtime.prepare({
          operation: "measure.thickness",
          data: root.input.data,
          document: root.input.document,
          requestId: cadObservedChildRequestId(root, prefix.consumed),
          ...(root.input.timeoutMs === undefined
            ? {}
            : { timeoutMs: root.input.timeoutMs }),
        }),
      };
    },
  };
};

export const cadMethod: CadMethodModule = {
  operation: "measure.thickness",
  createObservedPlanner,
  resultMode: "none",
  roots: [],
  conditions: {},
  definitions: [],
  sources: [],
  buildWrapper: () => {
    throw new Error(
      "measure.thickness requires its host-owned observed reference planner."
    );
  },
};
