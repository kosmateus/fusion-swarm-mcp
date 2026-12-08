import type { CadMethodBuildInput, CadMethodModule } from "../types";
import type { JsonValue } from "../../contracts";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadJointMotionDefinitions,
  cadJointMotionSources,
  cadJointMotionTypingSources,
} from "./shared/joint-motion";

const filename = "src/cad/methods/joint-list.py";
const typingFilename = "src/cad/methods/shared/joint-list.types.py";

type JointListInput = {
  readonly scope:
    | "root"
    | { readonly component: Record<string, JsonValue> }
    | { readonly occurrence: Record<string, JsonValue> };
  readonly scopeKind: "root" | "component" | "occurrence";
  readonly collection: "both" | "regular" | "asBuilt";
  readonly name: string | undefined;
  readonly include: readonly ("motionValues" | "limits" | "health")[];
  readonly limit: number;
};

const objectValue = (
  value: JsonValue,
  label: string
): Record<string, JsonValue> => {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error(`${label} must be an object`);
  return value as Record<string, JsonValue>;
};

const exactKeys = (
  value: Record<string, JsonValue>,
  allowed: readonly string[],
  label: string
): void => {
  const unexpected = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unexpected.length)
    throw new Error(
      `${label} does not support fields: ${unexpected.sort().join(", ")}`
    );
};

const parseComponentReference = (
  value: JsonValue
): Record<string, JsonValue> => {
  const reference = objectValue(value, "scope.component");
  exactKeys(reference, ["token", "kind", "name"], "scope.component");
  if (reference["kind"] !== "component")
    throw new Error('scope.component.kind must be "component"');
  if (reference["name"] === "root" && reference["token"] === undefined)
    return reference;
  if (typeof reference["token"] !== "string" || !reference["token"])
    throw new Error("scope.component.token must be a non-empty string");
  if (typeof reference["name"] !== "string" || !reference["name"])
    throw new Error("scope.component.name must be a non-empty string");
  return reference;
};

const parseOccurrenceReference = (
  value: JsonValue
): Record<string, JsonValue> => {
  const reference = objectValue(value, "scope.occurrence");
  exactKeys(
    reference,
    ["token", "kind", "name", "component", "path"],
    "scope.occurrence"
  );
  if (reference["kind"] !== "occurrence")
    throw new Error('scope.occurrence.kind must be "occurrence"');
  for (const field of ["token", "name", "path"] as const) {
    const item = reference[field];
    if (typeof item !== "string" || !item)
      throw new Error(`scope.occurrence.${field} must be a non-empty string`);
  }
  if (reference["component"] === undefined)
    throw new Error(
      "scope.occurrence.component must be an exact component reference"
    );
  return {
    ...reference,
    component: parseComponentReference(reference["component"]),
  };
};

const parseInput = (value: JsonValue): JointListInput => {
  const data = objectValue(value, "joint.list data");
  exactKeys(
    data,
    ["scope", "collection", "name", "include", "limit"],
    "joint.list data"
  );

  const scopeValue = data["scope"];
  let scope: JointListInput["scope"] = "root";
  let scopeKind: JointListInput["scopeKind"] = "root";
  if (scopeValue !== undefined && scopeValue !== "root") {
    const scopeRecord = objectValue(scopeValue, "scope");
    exactKeys(scopeRecord, ["component", "occurrence"], "scope");
    const hasComponent = Object.hasOwn(scopeRecord, "component");
    const hasOccurrence = Object.hasOwn(scopeRecord, "occurrence");
    if (hasComponent === hasOccurrence)
      throw new Error("scope must select exactly one component or occurrence");
    if (hasComponent) {
      const component = parseComponentReference(scopeRecord["component"]!);
      if (component["name"] === "root" && component["token"] === undefined) {
        scope = "root";
      } else {
        scope = { component };
        scopeKind = "component";
      }
    } else {
      scope = {
        occurrence: parseOccurrenceReference(scopeRecord["occurrence"]!),
      };
      scopeKind = "occurrence";
    }
  }

  const collectionValue =
    data["collection"] === undefined ? "both" : data["collection"];
  if (
    collectionValue !== "both" &&
    collectionValue !== "regular" &&
    collectionValue !== "asBuilt"
  )
    throw new Error("collection must be both, regular, or asBuilt");

  const name = data["name"];
  if (name !== undefined && typeof name !== "string")
    throw new Error("name must be a string");

  const includeValue = data["include"] === undefined ? [] : data["include"];
  if (!Array.isArray(includeValue)) throw new Error("include must be an array");
  const include: ("motionValues" | "limits" | "health")[] = [];
  for (const item of includeValue) {
    if (item !== "motionValues" && item !== "limits" && item !== "health")
      throw new Error(`Unsupported include group: ${String(item)}`);
    if (include.includes(item))
      throw new Error(`include groups must be unique: ${item}`);
    include.push(item);
  }

  const limit = data["limit"] === undefined ? 1000 : data["limit"];
  if (
    typeof limit !== "number" ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 10000
  )
    throw new Error("limit must be an integer from 1 through 10000");

  return {
    scope,
    scopeKind,
    collection: collectionValue,
    name,
    include,
    limit,
  };
};

const sourceId = (symbol: string) => `joint.list.${symbol}`;
const sourceDefinitions = [
  {
    symbol: "_joint_list_callable",
    sourceId: sourceId("callable"),
    dependencies: [],
  },
  {
    symbol: "joint_list",
    sourceId: sourceId("handler"),
    dependencies: [
      { symbol: "_joint_list_callable" },
      { symbol: "_joint_list_scope_root", when: "scopeRoot" },
      { symbol: "_joint_list_guard_root", when: "scopeRoot" },
      { symbol: "_joint_list_scope_component", when: "scopeComponent" },
      { symbol: "_joint_list_guard_component", when: "scopeComponent" },
      { symbol: "_joint_list_scope_occurrence", when: "scopeOccurrence" },
      { symbol: "_joint_list_guard_occurrence", when: "scopeOccurrence" },
      { symbol: "_joint_list_collect_regular", when: "collectionRegular" },
      { symbol: "_joint_list_collect_as_built", when: "collectionAsBuilt" },
      { symbol: "_joint_list_collect_both", when: "collectionBoth" },
      { symbol: "_joint_list_row_native", when: "rowNative" },
      { symbol: "_joint_list_row_occurrence", when: "rowContextual" },
      { symbol: "_joint_list_match_all", when: "nameAbsent" },
      { symbol: "_joint_list_match_name", when: "namePresent" },
      { symbol: "_joint_list_motion_values", when: "includeMotionValues" },
      { symbol: "_joint_list_limits", when: "includeLimits" },
      { symbol: "_joint_list_health", when: "includeHealth" },
    ],
  },
  {
    symbol: "_joint_list_component_ref",
    sourceId: sourceId("component-ref"),
    dependencies: [],
  },
  {
    symbol: "_joint_list_occurrence_ref",
    sourceId: sourceId("occurrence-ref"),
    dependencies: [{ symbol: "_joint_list_component_ref" }],
  },
  {
    symbol: "_joint_list_joint_ref",
    sourceId: sourceId("joint-ref"),
    dependencies: [],
  },
  {
    symbol: "_joint_list_component_from_ref",
    sourceId: sourceId("component-from-ref"),
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_joint_list_occurrence_from_ref",
    sourceId: sourceId("occurrence-from-ref"),
    dependencies: [
      { symbol: "_cad_document_cast" },
      { symbol: "_joint_list_component_from_ref" },
    ],
  },
  {
    symbol: "_joint_list_scope_root",
    sourceId: sourceId("scope-root"),
    dependencies: [],
  },
  {
    symbol: "_joint_list_guard_root",
    sourceId: sourceId("guard-root"),
    dependencies: [],
  },
  {
    symbol: "_joint_list_scope_component",
    sourceId: sourceId("scope-component"),
    dependencies: [
      { symbol: "_joint_list_component_ref" },
      { symbol: "_joint_list_component_from_ref" },
      { symbol: "_cad_document_cast" },
    ],
  },
  {
    symbol: "_joint_list_guard_component",
    sourceId: sourceId("guard-component"),
    dependencies: [{ symbol: "_joint_list_scope_component" }],
  },
  {
    symbol: "_joint_list_scope_occurrence",
    sourceId: sourceId("scope-occurrence"),
    dependencies: [
      { symbol: "_joint_list_component_ref" },
      { symbol: "_joint_list_occurrence_ref" },
      { symbol: "_joint_list_occurrence_from_ref" },
      { symbol: "_cad_document_cast" },
    ],
  },
  {
    symbol: "_joint_list_guard_occurrence",
    sourceId: sourceId("guard-occurrence"),
    dependencies: [{ symbol: "_joint_list_scope_occurrence" }],
  },
  {
    symbol: "_joint_list_row_fields",
    sourceId: sourceId("row-fields"),
    dependencies: [
      { symbol: "_joint_list_joint_ref" },
      { symbol: "_joint_list_occurrence_ref" },
    ],
  },
  {
    symbol: "_joint_list_row_native",
    sourceId: sourceId("row-native"),
    dependencies: [{ symbol: "_joint_list_row_fields" }],
  },
  {
    symbol: "_joint_list_row_occurrence",
    sourceId: sourceId("row-occurrence"),
    dependencies: [
      { symbol: "_joint_list_row_fields" },
      { symbol: "_joint_list_component_ref" },
      { symbol: "_joint_list_occurrence_ref" },
    ],
  },
  {
    symbol: "_joint_list_match_all",
    sourceId: sourceId("match-all"),
    dependencies: [],
  },
  {
    symbol: "_joint_list_match_name",
    sourceId: sourceId("match-name"),
    dependencies: [],
  },
  {
    symbol: "_joint_list_error",
    sourceId: sourceId("error"),
    dependencies: [
      { symbol: "_joint_list_joint_ref" },
      { symbol: "_joint_list_component_ref" },
      { symbol: "_joint_list_occurrence_ref" },
    ],
  },
  {
    symbol: "_joint_list_snapshot",
    sourceId: sourceId("snapshot"),
    dependencies: [],
  },
  {
    symbol: "_joint_list_assert_membership",
    sourceId: sourceId("assert-membership"),
    dependencies: [],
  },
  {
    symbol: "_joint_list_scan",
    sourceId: sourceId("scan"),
    dependencies: [{ symbol: "_joint_list_error" }],
  },
  {
    symbol: "_joint_list_collect_one",
    sourceId: sourceId("collect-one"),
    dependencies: [
      { symbol: "_joint_list_snapshot" },
      { symbol: "_joint_list_scan" },
      { symbol: "_joint_list_assert_membership" },
      { symbol: "_cad_document_cast" },
    ],
  },
  {
    symbol: "_joint_list_collect_regular",
    sourceId: sourceId("collect-regular"),
    dependencies: [{ symbol: "_joint_list_collect_one" }],
  },
  {
    symbol: "_joint_list_collect_as_built",
    sourceId: sourceId("collect-as-built"),
    dependencies: [{ symbol: "_joint_list_collect_one" }],
  },
  {
    symbol: "_joint_list_collect_both",
    sourceId: sourceId("collect-both"),
    dependencies: [{ symbol: "_joint_list_collect_one" }],
  },
  {
    symbol: "_joint_list_motion_values",
    sourceId: sourceId("motion-values"),
    dependencies: [{ symbol: "_cad_joint_motion_type_name" }],
  },
  {
    symbol: "_joint_list_limits",
    sourceId: sourceId("limits"),
    dependencies: [
      { symbol: "_cad_joint_motion_type_name" },
      { symbol: "_cad_joint_motion_limit_record" },
      { symbol: "_cad_document_cast" },
    ],
  },
  {
    symbol: "_joint_list_health",
    sourceId: sourceId("health"),
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
] as const;

const sourceReferences = sourceDefinitions.map(({ symbol, sourceId }) => ({
  id: sourceId,
  filename,
  symbol,
}));

const typingSymbols = [
  "_JointListDocument",
  "_JointListComponent",
  "_JointListOccurrence",
  "_JointListJoint",
  "_JointListMotionJoint",
  "_JointListItemCollection",
  "_JointListOccurrenceCollection",
  "_JointListOccurrenceRoot",
  "_JointListRegularComponent",
  "_JointListAsBuiltComponent",
  "_JointListBothComponent",
  "_JointListDesign",
  "_JointListResolvableDesign",
] as const;

const typingSources = [
  {
    id: "joint.list.types.protocol",
    filename: typingFilename,
    symbol: "Protocol",
    importName: "typing.Protocol",
  },
  ...typingSymbols.map((symbol) => ({
    id: `joint.list.types.${symbol}`,
    filename: typingFilename,
    symbol,
  })),
];

const conditionsFor = (input: JointListInput) => ({
  scopeRoot: input.scopeKind === "root",
  scopeComponent: input.scopeKind === "component",
  scopeOccurrence: input.scopeKind === "occurrence",
  collectionRegular: input.collection === "regular",
  collectionAsBuilt: input.collection === "asBuilt",
  collectionBoth: input.collection === "both",
  rowNative: input.scopeKind !== "occurrence",
  rowContextual: input.scopeKind === "occurrence",
  nameAbsent: input.name === undefined,
  namePresent: input.name !== undefined,
  includeMotionValues: input.include.includes("motionValues"),
  includeLimits: input.include.includes("limits"),
  includeHealth: input.include.includes("health"),
});

const inputFor = (input: CadMethodBuildInput): JointListInput =>
  parseInput(input.data);

const methodTypingSources = (input: CadMethodBuildInput) => {
  const data = inputFor(input);
  return [
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CAD_PROTOCOL", "_CadProducts"].includes(symbol)
    ),
    ...typingSources.filter(({ symbol }) => {
      if (symbol === "Protocol") return true;
      if (
        [
          "_JointListDocument",
          "_JointListComponent",
          "_JointListOccurrence",
          "_JointListJoint",
          "_JointListItemCollection",
          "_JointListDesign",
        ].includes(symbol)
      )
        return true;
      if (data.scopeKind !== "root" && symbol === "_JointListResolvableDesign")
        return true;
      if (
        data.scopeKind === "occurrence" &&
        ["_JointListOccurrenceCollection", "_JointListOccurrenceRoot"].includes(
          symbol
        )
      )
        return true;
      if (
        data.collection === "regular" &&
        symbol === "_JointListRegularComponent"
      )
        return true;
      if (
        data.collection === "asBuilt" &&
        symbol === "_JointListAsBuiltComponent"
      )
        return true;
      if (data.collection === "both" && symbol === "_JointListBothComponent")
        return true;
      if (
        (data.include.includes("motionValues") ||
          data.include.includes("limits")) &&
        symbol === "_JointListMotionJoint"
      )
        return true;
      if (
        data.include.includes("limits") &&
        symbol === "_CadJointMotionLimitRead"
      )
        return true;
      return false;
    }),
    ...(data.include.includes("limits")
      ? cadJointMotionTypingSources.filter(
          ({ symbol }) => symbol === "_CadJointMotionLimitRead"
        )
      : []),
  ];
};

export const cadMethod: CadMethodModule = {
  operation: "joint.list",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ["_cad_document_design", "joint_list"],
  conditions: (input) => conditionsFor(inputFor(input)),
  definitions: [
    ...cadDocumentDefinitions,
    ...sourceDefinitions,
    ...cadJointMotionDefinitions,
  ],
  sources: [
    ...cadDocumentSources,
    ...sourceReferences,
    ...cadJointMotionSources,
  ],
  typingSources: methodTypingSources,
  buildWrapper: (input) => {
    const data = inputFor(input);
    const scopeHelper = `_joint_list_scope_${data.scopeKind}`;
    const guardHelper = `_joint_list_guard_${data.scopeKind}`;
    const collectHelper =
      data.collection === "both"
        ? "_joint_list_collect_both"
        : data.collection === "regular"
          ? "_joint_list_collect_regular"
          : "_joint_list_collect_as_built";
    const rowHelper =
      data.scopeKind === "occurrence"
        ? "_joint_list_row_occurrence"
        : "_joint_list_row_native";
    const matchHelper =
      data.name === undefined
        ? "_joint_list_match_all"
        : "_joint_list_match_name";
    const scope = data.scope === "root" ? "None" : JSON.stringify(data.scope);
    const name = data.name === undefined ? "None" : JSON.stringify(data.name);
    const selectedRow = [
      'def _joint_list_selected_row(joint: "_JointListJoint", root: "_JointListComponent", owner: "_JointListComponent", owner_ref: dict[str, object], context: "_JointListOccurrence | None", collection: str, errors: list[dict[str, object]]) -> dict[str, object]:',
      data.scopeKind === "occurrence"
        ? `    row = ${rowHelper}(joint, root, owner, context, collection)`
        : `    row = ${rowHelper}(joint, root, owner, owner_ref, collection)`,
      ...(data.include.includes("motionValues")
        ? [
            "    try:",
            '        row["motionValues"] = _joint_list_motion_values(_cad_document_cast("_JointListMotionJoint", joint))',
            "    except Exception as error:",
            "        message = str(error)",
            '        row["motionValues"] = {"status": "error", "message": message}',
            '        errors.append({"collection": collection, "ref": row["ref"], "group": "motionValues", "message": message})',
          ]
        : []),
      ...(data.include.includes("limits")
        ? [
            "    try:",
            '        row["limits"] = _joint_list_limits(_cad_document_cast("_JointListMotionJoint", joint))',
            "    except Exception as error:",
            "        message = str(error)",
            '        row["limits"] = {"status": "error", "message": message}',
            '        errors.append({"collection": collection, "ref": row["ref"], "group": "limits", "message": message})',
          ]
        : []),
      ...(data.include.includes("health")
        ? [
            "    try:",
            '        row["health"] = _joint_list_health(joint)',
            "    except Exception as error:",
            "        message = str(error)",
            '        row["health"] = {"status": "error", "message": message}',
            '        errors.append({"collection": collection, "ref": row["ref"], "group": "health", "message": message})',
          ]
        : []),
      "    return row",
      "",
    ];
    return [
      "import json",
      'doc = _cad_document_cast("_JointListDocument", globals()["__swarm_document__"])',
      'design = _cad_document_cast("_JointListDesign", _cad_document_design(doc))',
      ...selectedRow,
      `print(json.dumps(joint_list(doc, design, ${JSON.stringify({
        name: input.document.name,
        creationId: input.document.creationId,
      })}, ${scope}, ${scopeHelper}, ${guardHelper}, ${collectHelper}, _joint_list_selected_row, ${matchHelper}, ${name}, ${data.limit}), allow_nan=False))`,
      "",
    ].join("\n");
  },
};
