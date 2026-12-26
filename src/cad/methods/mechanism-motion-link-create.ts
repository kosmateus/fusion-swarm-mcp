import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentPinSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadJointMotionDefinitions,
  cadJointMotionSources,
} from "./shared/joint-motion";

const filename = "src/cad/methods/mechanism-motion-link-create.py";
const requiredFields = [
  "schemaVersion",
  "frame",
  "confirm",
  "jointOne",
  "jointTwo",
  "valueOne",
  "valueTwo",
] as const;
const allowedFields = new Set([...requiredFields, "isReversed"]);
const jointKinds = new Set(["joint", "Joint", "AsBuiltJoint"]);
const componentKinds = new Set(["component", "Component"]);
const pythonWhitespace = new Set(
  " \t\n\v\f\r\u001c\u001d\u001e\u001f\u0085\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000"
);

type JsonRecord = { readonly [key: string]: JsonValue };
type ReferenceMode = "name" | "token";
interface ComponentReferencePlan {
  readonly mode: ReferenceMode;
  readonly value: string;
}
interface ReferencePlan {
  readonly mode: ReferenceMode;
  readonly value: string;
  readonly kind?: string;
  readonly component?: ComponentReferencePlan;
}

const isRecord = (value: JsonValue): value is JsonRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const sameJsonValue = (left: JsonValue, right: JsonValue): boolean => {
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right))
    return (
      left.length === right.length &&
      left.every((value, index) => sameJsonValue(value, right[index]!))
    );
  if (isRecord(left) && isRecord(right)) {
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    return (
      leftKeys.length === rightKeys.length &&
      leftKeys.every(
        (key, index) =>
          key === rightKeys[index] && sameJsonValue(left[key]!, right[key]!)
      )
    );
  }
  return false;
};

const readComponentReference = (
  value: JsonValue,
  label: string
): ComponentReferencePlan => {
  if (typeof value === "string") {
    if (value.length === 0)
      throw new Error(`${label} must be a nonempty component reference`);
    return { mode: "name", value };
  }
  if (!isRecord(value) || Object.keys(value).length === 0)
    throw new Error(`${label} must be an exact component reference`);

  const unknown = Object.keys(value).filter(
    (key) => !["kind", "name", "token"].includes(key)
  );
  if (unknown.length)
    throw new Error(`${label} contains unsupported reference fields`);
  const kind = value["kind"];
  if (kind !== undefined && kind !== null && !componentKinds.has(String(kind)))
    throw new Error(`${label}.kind must identify a component`);
  const token = value["token"];
  if (token !== undefined && token !== null && token !== "") {
    if (typeof token !== "string")
      throw new Error(`${label}.token must be a string`);
    return { mode: "token", value: token };
  }
  const name = value["name"];
  if (typeof name !== "string" || name.length === 0)
    throw new Error(`${label} requires a component token or name`);
  return { mode: "name", value: name };
};

const readReference = (value: JsonValue, label: string): ReferencePlan => {
  if (typeof value === "string") {
    if (!value.trim())
      throw new Error(`${label} must be a nonempty native joint reference`);
    return { mode: "name", value };
  }
  if (!isRecord(value) || Object.keys(value).length === 0)
    throw new Error(`${label} must be a nonempty native joint reference`);

  const unknown = Object.keys(value).filter(
    (key) => !["kind", "name", "token", "component"].includes(key)
  );
  if (unknown.length)
    throw new Error(`${label} contains unsupported reference fields`);

  const kind = value["kind"];
  if (kind !== undefined && kind !== null) {
    if (typeof kind !== "string" || !jointKinds.has(kind))
      throw new Error(`${label}.kind must identify a Joint or AsBuiltJoint`);
  }

  const token = value["token"];
  let mode: ReferenceMode;
  let referenceValue: string;
  if (token !== undefined && token !== null && token !== "") {
    if (typeof token !== "string")
      throw new Error(`${label}.token must be a string`);
    mode = "token";
    referenceValue = token;
  } else {
    const name = value["name"];
    if (typeof name !== "string" || name.length === 0)
      throw new Error(`${label} requires a native joint token or name`);
    mode = "name";
    referenceValue = name;
  }

  const component = value["component"];
  return {
    mode,
    value: referenceValue,
    ...(typeof kind === "string" ? { kind } : {}),
    ...(component === undefined || component === null
      ? {}
      : { component: readComponentReference(component, `${label}.component`) }),
  };
};

const readInput = (
  data: JsonValue
): {
  readonly references: readonly ReferencePlan[];
  readonly valueOne: string;
  readonly valueTwo: string;
  readonly isReversed: boolean;
} => {
  if (!isRecord(data)) throw new Error("motion-link data must be an object");
  const missing = requiredFields.filter((field) => !Object.hasOwn(data, field));
  const unknown = Object.keys(data)
    .filter((field) => !allowedFields.has(field))
    .sort();
  if (missing.length || unknown.length)
    throw new Error(
      `motion-link inputs missing ${JSON.stringify(missing)}; unsupported ${JSON.stringify(unknown)}`
    );
  if (data["schemaVersion"] !== 1 || data["frame"] !== "component")
    throw new Error("motion-link requires schemaVersion:1 and frame:component");
  if (data["confirm"] !== true)
    throw new Error("motion-link requires confirm:true");
  const jointOne = readReference(data["jointOne"]!, "jointOne");
  const jointTwo = readReference(data["jointTwo"]!, "jointTwo");
  if (sameJsonValue(data["jointOne"]!, data["jointTwo"]!))
    throw new Error("motion-link requires two distinct joints");
  const valueOne = data["valueOne"];
  if (
    typeof valueOne !== "string" ||
    [...valueOne].length > 256 ||
    [...valueOne].every((character) => pythonWhitespace.has(character)) ||
    [...valueOne].some(
      (character) =>
        (character.codePointAt(0) ?? 0) < 32 || character.codePointAt(0) === 127
    )
  )
    throw new Error("valueOne must be a bounded angle expression");
  const valueTwo = data["valueTwo"];
  if (
    typeof valueTwo !== "string" ||
    [...valueTwo].length > 256 ||
    [...valueTwo].every((character) => pythonWhitespace.has(character)) ||
    [...valueTwo].some(
      (character) =>
        (character.codePointAt(0) ?? 0) < 32 || character.codePointAt(0) === 127
    )
  )
    throw new Error("valueTwo must be a bounded angle expression");
  if (
    Object.hasOwn(data, "isReversed") &&
    typeof data["isReversed"] !== "boolean"
  )
    throw new Error("isReversed must be boolean");

  return {
    references: [jointOne, jointTwo],
    valueOne,
    valueTwo,
    isReversed: data["isReversed"] === true,
  };
};

const motionLinkDependencies: Readonly<Record<string, readonly string[]>> = {
  _motion_link_json: [],
  _motion_link_math: [],
  _motion_link_re: [],
  _motion_link_core: [],
  _motion_link_fusion: [],
  _motion_link_unique: [],
  _motion_link_component_token: [
    "_cad_joint_motion_type_name",
    "_motion_link_unique",
  ],
  _motion_link_component_name: [
    "_motion_link_component_token",
    "_motion_link_unique",
    "_motion_link_json",
  ],
  _motion_link_joint_token_candidates: ["_cad_joint_motion_type_name"],
  _motion_link_joint_token: [
    "_motion_link_joint_token_candidates",
    "_motion_link_unique",
  ],
  _motion_link_joint_token_in_component: [
    "_motion_link_joint_token_candidates",
    "_motion_link_unique",
  ],
  _motion_link_joint_name: [
    "_cad_joint_motion_type_name",
    "_motion_link_component_name",
    "_motion_link_component_token",
    "_motion_link_joint_token",
    "_motion_link_joint_token_in_component",
    "_motion_link_json",
    "_motion_link_unique",
  ],
  _motion_link_aliases_current: [],
  _motion_link_guard: ["_motion_link_core", "_motion_link_fusion"],
  _motion_link_explicit_units: ["_motion_link_re"],
  _motion_link_angle: ["_motion_link_explicit_units", "_motion_link_math"],
  _motion_link_capture_ready: ["_motion_link_fusion"],
  _motion_link_require_result: [],
  _motion_link_number: ["_cad_joint_motion_cast", "_motion_link_math"],
  _motion_link_reference: ["_cad_joint_motion_type_name"],
  _motion_link_validate_joint: [
    "_cad_joint_motion_cast",
    "_cad_joint_motion_type_name",
  ],
  _motion_link_create: [
    "_cad_joint_motion_cast",
    "_motion_link_angle",
    "_motion_link_capture_ready",
    "_motion_link_core",
    "_motion_link_fusion",
    "_motion_link_guard",
    "_motion_link_number",
    "_motion_link_reference",
    "_motion_link_require_result",
    "_motion_link_validate_joint",
  ],
};

const motionLinkDefinitions = Object.entries(motionLinkDependencies).map(
  ([symbol, dependencies]) => ({
    symbol,
    sourceId: `mechanism.motion-link.create.${symbol}`,
    dependencies: dependencies.map((dependency) => ({ symbol: dependency })),
  })
);

const motionLinkSources = Object.entries(motionLinkDependencies).map(
  ([symbol]) => ({
    id: `mechanism.motion-link.create.${symbol}`,
    filename,
    symbol,
    ...(symbol === "_motion_link_json"
      ? { importName: "json" }
      : symbol === "_motion_link_math"
        ? { importName: "math" }
        : symbol === "_motion_link_re"
          ? { importName: "re" }
          : symbol === "_motion_link_core"
            ? { importName: "adsk.core" }
            : symbol === "_motion_link_fusion"
              ? { importName: "adsk.fusion" }
              : {}),
  })
);

const documentTypeSources = cadDocumentTypingSources.filter(({ symbol }) =>
  ["Callable", "_CAD_PROTOCOL", "_CadProducts"].includes(symbol)
);

const pythonString = (value: string): string =>
  JSON.stringify(value)
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");

const jointResolutionLines = (
  inputKey: "jointOne" | "jointTwo",
  reference: ReferencePlan
): string[] => {
  const suffix = inputKey === "jointOne" ? "one" : "two";
  const owner = reference.component
    ? `motion_link_component_${suffix}`
    : "root";
  const lines: string[] = [];

  if (reference.component?.mode === "name") {
    lines.push(
      `motion_link_component_${suffix} = _motion_link_component_name(design, root, ${pythonString(reference.component.value)}, alias_snapshots, set())`
    );
  } else if (reference.component?.mode === "token") {
    lines.push(
      `motion_link_component_${suffix} = _motion_link_component_token(design, ${pythonString(reference.component.value)})`
    );
  }

  const kind =
    reference.kind === undefined ? "None" : pythonString(reference.kind);
  if (reference.mode === "name") {
    lines.push(
      `motion_link_joint_${suffix} = _motion_link_joint_name(design, root, ${owner}, ${pythonString(reference.value)}, ${kind}, alias_snapshots, set())`
    );
  } else {
    const resolver = reference.component
      ? "_motion_link_joint_token_in_component"
      : "_motion_link_joint_token";
    lines.push(
      `motion_link_joint_${suffix} = ${resolver}(design, ${pythonString(reference.value)}, ${kind}${reference.component ? `, ${owner}` : ""})`
    );
  }
  return lines;
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  if (
    typeof document.name !== "string" ||
    !document.name ||
    typeof document.creationId !== "string" ||
    !document.creationId
  )
    throw new Error("motion-link requires an exact pinned document");
  const input = readInput(data);
  const [jointOne, jointTwo] = input.references;
  const aliasTracking =
    jointOne?.mode === "name" ||
    jointTwo?.mode === "name" ||
    jointOne?.component?.mode === "name" ||
    jointTwo?.component?.mode === "name";
  return [
    `doc = _cad_joint_motion_cast("_motion_link_core.Document", globals()["__swarm_document__"])`,
    "design = _cad_document_design(doc)",
    "root = design.rootComponent",
    "app = _motion_link_core.Application.get()",
    `_motion_link_guard(doc, design, app, ${pythonString(document.name)}, ${pythonString(document.creationId)})`,
    ...(aliasTracking ? ["alias_snapshots: dict[str, object] = {}"] : []),
    ...jointResolutionLines("jointOne", jointOne!),
    ...jointResolutionLines("jointTwo", jointTwo!),
    ...(aliasTracking
      ? ["_motion_link_aliases_current(root, alias_snapshots)"]
      : []),
    `result = _motion_link_create(doc, design, root, app, motion_link_joint_one, motion_link_joint_two, ${pythonString(input.valueOne)}, ${pythonString(input.valueTwo)}, ${input.isReversed ? "True" : "False"}, ${pythonString(document.name)}, ${pythonString(document.creationId)})`,
    "print(_motion_link_json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "mechanism.motion-link.create",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: (input) => {
    const { references } = readInput(input.data);
    const roots = [
      "_cad_document_design",
      "_motion_link_create",
      "_motion_link_json",
    ];
    let tracksAliases = false;
    for (const reference of references) {
      if (reference.mode === "name") roots.push("_motion_link_joint_name");
      else if (reference.component)
        roots.push("_motion_link_joint_token_in_component");
      else roots.push("_motion_link_joint_token");
      if (reference.component?.mode === "name") {
        roots.push("_motion_link_component_name");
        tracksAliases = true;
      } else if (reference.component?.mode === "token") {
        roots.push("_motion_link_component_token");
      }
      if (reference.mode === "name") tracksAliases = true;
    }
    if (tracksAliases) roots.push("_motion_link_aliases_current");
    return roots;
  },
  conditions: {},
  definitions: [
    ...cadDocumentDefinitions,
    ...cadJointMotionDefinitions,
    ...motionLinkDefinitions,
  ],
  sources: [
    ...cadDocumentPinSources,
    ...cadJointMotionSources,
    ...motionLinkSources,
  ],
  typingSources: documentTypeSources,
  buildWrapper,
};
