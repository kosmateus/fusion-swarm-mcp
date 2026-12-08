import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/model-derive.py";
const modelDeriveSourceIds = {
  requireIdentity: "model.derive.require-identity",
  requireSaved: "model.derive.require-saved",
  resolveToken: "model.derive.resolve-token",
  resolveFeature: "model.derive.resolve-feature",
  entityReference: "model.derive.entity-reference",
  parameterRecord: "model.derive.parameter-record",
  parameters: "model.derive.parameters",
  health: "model.derive.health",
  prepare: "model.derive.prepare",
  add: "model.derive.add",
  recordFailure: "model.derive.record-failure",
  readbackFailure: "model.derive.readback-failure",
  readback: "model.derive.readback",
} as const;

const modelDeriveDefinitions = [
  {
    symbol: "_model_derive_require_identity",
    sourceId: modelDeriveSourceIds.requireIdentity,
    dependencies: [],
  },
  {
    symbol: "_model_derive_require_saved_document",
    sourceId: modelDeriveSourceIds.requireSaved,
    dependencies: [{ symbol: "_model_derive_require_identity" }],
  },
  {
    symbol: "_model_derive_resolve_token",
    sourceId: modelDeriveSourceIds.resolveToken,
    dependencies: [],
  },
  {
    symbol: "_model_derive_resolve_feature",
    sourceId: modelDeriveSourceIds.resolveFeature,
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_model_derive_entity_reference",
    sourceId: modelDeriveSourceIds.entityReference,
    dependencies: ["_cad_document_cast"].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_model_derive_parameter_record",
    sourceId: modelDeriveSourceIds.parameterRecord,
    dependencies: [
      { symbol: "_cad_document_cast" },
      { symbol: "_cad_document_fusion" },
      { symbol: "math" },
    ],
  },
  {
    symbol: "_model_derive_parameters",
    sourceId: modelDeriveSourceIds.parameters,
    dependencies: [
      { symbol: "_model_derive_parameter_record" },
      { symbol: "_cad_document_cast" },
      { symbol: "_cad_document_fusion" },
    ],
  },
  {
    symbol: "_model_derive_health",
    sourceId: modelDeriveSourceIds.health,
    dependencies: ["_cad_document_cast", "_cad_document_fusion"].map(
      (symbol) => ({ symbol })
    ),
  },
  {
    symbol: "_model_derive_prepare",
    sourceId: modelDeriveSourceIds.prepare,
    dependencies: ["_cad_document_cast", "_cad_document_fusion"].map(
      (symbol) => ({ symbol })
    ),
  },
  {
    symbol: "_model_derive_add",
    sourceId: modelDeriveSourceIds.add,
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_model_derive_record_failure",
    sourceId: modelDeriveSourceIds.recordFailure,
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_model_derive_readback_failure",
    sourceId: modelDeriveSourceIds.readbackFailure,
    dependencies: [],
  },
  {
    symbol: "_model_derive_readback",
    sourceId: modelDeriveSourceIds.readback,
    dependencies: [
      "_model_derive_entity_reference",
      "_model_derive_health",
      "_model_derive_require_identity",
      "_cad_document_cast",
    ].map((symbol) => ({ symbol })),
  },
  { symbol: "math", sourceId: "model.derive.math", dependencies: [] },
] as const;

type SourceKind =
  | "body"
  | "MeshBody"
  | "sketch"
  | "plane"
  | "occurrence"
  | "component"
  | "flatPattern"
  | "canvas";

type ComponentReference =
  | { readonly kind: "component"; readonly name: "root" }
  | {
      readonly kind: "component";
      readonly token: string;
      readonly name?: string;
    };

type NativeSourceReference =
  | ComponentReference
  | {
      readonly kind: Exclude<SourceKind, "component">;
      readonly token: string;
      readonly name?: string;
      readonly component?: ComponentReference;
      readonly path?: string;
    };

interface ExactDocumentPin {
  readonly name: string;
  readonly creationId: string;
  readonly fileId: string;
  readonly version: number;
}

interface ModelDeriveInput {
  readonly source: ExactDocumentPin;
  readonly sourceEntities: readonly NativeSourceReference[];
  readonly includeFavoriteParameters: boolean;
  readonly includeComponentParameters: boolean;
  readonly beforeFeature?: {
    readonly token: string;
    readonly name?: string;
  };
  readonly name?: string;
}

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const exactPin = (value: JsonValue, label: string): ExactDocumentPin => {
  if (!isRecord(value))
    throw new Error(`${label} must be an exact saved-document pin`);
  const allowed = ["name", "creationId", "fileId", "version"];
  if (Object.keys(value).some((key) => !allowed.includes(key)))
    throw new Error(`${label} contains unsupported pin fields`);
  const { name, creationId, fileId, version } = value;
  if (typeof name !== "string" || !name.trim())
    throw new Error(`${label}.name must be explicit`);
  if (
    typeof creationId !== "string" ||
    !creationId ||
    /\s/.test(creationId) ||
    creationId.startsWith("-")
  )
    throw new Error(`${label}.creationId must be exact`);
  if (
    typeof fileId !== "string" ||
    !fileId ||
    /\s/.test(fileId) ||
    fileId.startsWith("-")
  )
    throw new Error(`${label}.fileId must be exact`);
  if (
    !Number.isSafeInteger(version) ||
    typeof version !== "number" ||
    version < 1
  )
    throw new Error(`${label}.version must be a positive integer`);
  return { name, creationId, fileId, version };
};

const componentReference = (value: JsonValue): ComponentReference => {
  if (!isRecord(value) || value["kind"] !== "component")
    throw new Error("source entity component must be a component reference");
  if (
    value["name"] === "root" &&
    Object.keys(value).every((key) => ["kind", "name"].includes(key))
  )
    return { kind: "component", name: "root" };
  const token = value["token"];
  const name = value["name"];
  if (
    typeof token !== "string" ||
    !token ||
    /\s/.test(token) ||
    Object.keys(value).some(
      (key) => !["kind", "token", "name"].includes(key)
    ) ||
    (name !== undefined && (typeof name !== "string" || !name.trim()))
  )
    throw new Error(
      "source entity component must be an exact native component reference"
    );
  return {
    kind: "component",
    token,
    ...(typeof name === "string" ? { name } : {}),
  };
};

const sourceReference = (value: JsonValue): NativeSourceReference => {
  if (!isRecord(value))
    throw new Error("sourceEntities entries must be native references");
  const kind = value["kind"];
  if (kind === "component" && value["name"] === "root")
    return componentReference(value);
  const allowedKinds: readonly SourceKind[] = [
    "body",
    "MeshBody",
    "sketch",
    "plane",
    "occurrence",
    "component",
    "flatPattern",
    "canvas",
  ];
  if (typeof kind !== "string" || !allowedKinds.includes(kind as SourceKind))
    throw new Error("source entity kind is not supported by native Derive");
  const token = value["token"];
  const name = value["name"];
  const path = value["path"];
  const component = value["component"];
  if (
    typeof token !== "string" ||
    !token ||
    /\s/.test(token) ||
    (name !== undefined && (typeof name !== "string" || !name.trim())) ||
    (path !== undefined &&
      (kind !== "occurrence" || typeof path !== "string" || !path.trim())) ||
    Object.keys(value).some(
      (key) => !["kind", "token", "name", "component", "path"].includes(key)
    )
  )
    throw new Error("source entity must be an exact native reference");
  if (kind === "component") {
    if (
      Object.keys(value).some((key) => !["kind", "token", "name"].includes(key))
    )
      throw new Error("component source references cannot have another owner");
    return {
      kind: "component",
      token,
      ...(typeof name === "string" ? { name } : {}),
    };
  }
  if (kind === "occurrence" && typeof path !== "string")
    throw new Error("occurrence source references require an exact path");
  return {
    kind: kind as Exclude<SourceKind, "component">,
    token,
    ...(typeof name === "string" ? { name } : {}),
    ...(component === undefined
      ? {}
      : { component: componentReference(component) }),
    ...(typeof path === "string" ? { path } : {}),
  };
};

const beforeFeatureReference = (
  value: JsonValue
): { readonly token: string; readonly name?: string } => {
  if (
    !isRecord(value) ||
    value["kind"] !== "feature" ||
    Object.keys(value).some((key) => !["kind", "token", "name"].includes(key))
  )
    throw new Error(
      "insertion.beforeFeature must be an exact native feature reference"
    );
  const token = value["token"];
  const name = value["name"];
  if (
    typeof token !== "string" ||
    !token ||
    (name !== undefined && (typeof name !== "string" || !name.trim()))
  )
    throw new Error("insertion.beforeFeature requires a native feature token");
  return { token, ...(typeof name === "string" ? { name } : {}) };
};

const readInput = (data: JsonValue, target: JsonValue): ModelDeriveInput => {
  if (!isRecord(data)) throw new Error("model.derive data must be an object");
  const allowed = [
    "schemaVersion",
    "source",
    "sourceEntities",
    "includeFavoriteParameters",
    "includeComponentParameters",
    "insertion",
    "name",
  ];
  const missing = ["schemaVersion", "source", "sourceEntities"].filter(
    (key) => !Object.hasOwn(data, key)
  );
  const unsupported = Object.keys(data)
    .filter((key) => !allowed.includes(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing.join(", ")}]; unsupported inputs: [${unsupported.join(", ")}]`
    );
  if (data["schemaVersion"] !== 1)
    throw new Error("model.derive requires schemaVersion 1");

  const source = exactPin(data["source"]!, "source");
  const targetPin = exactPin(target, "target document");
  if (source.fileId === targetPin.fileId)
    throw new Error("model.derive source and target must be different files");
  const sourceEntitiesValue = data["sourceEntities"];
  if (!Array.isArray(sourceEntitiesValue) || sourceEntitiesValue.length === 0)
    throw new Error("sourceEntities must be a nonempty array");
  const sourceEntities = sourceEntitiesValue.map(sourceReference);
  const identities = new Set(
    sourceEntities.map((reference) => {
      if (reference.kind === "component")
        return "token" in reference
          ? `component:${reference.token}`
          : "component:root";
      return [
        reference.kind,
        reference.token,
        reference.path ?? "",
        reference.component === undefined
          ? ""
          : "token" in reference.component
            ? reference.component.token
            : "root",
      ].join(":");
    })
  );
  if (identities.size !== sourceEntities.length)
    throw new Error(
      "sourceEntities must not contain duplicate native references"
    );

  const includeFavoriteParameters = data["includeFavoriteParameters"] ?? false;
  const includeComponentParameters =
    data["includeComponentParameters"] ?? false;
  if (typeof includeFavoriteParameters !== "boolean")
    throw new Error("includeFavoriteParameters must be boolean");
  if (typeof includeComponentParameters !== "boolean")
    throw new Error("includeComponentParameters must be boolean");

  let beforeFeature: ModelDeriveInput["beforeFeature"];
  if (data["insertion"] !== undefined) {
    const insertion = data["insertion"];
    if (!isRecord(insertion)) throw new Error("insertion must be an object");
    if (insertion["at"] === "end" && Object.keys(insertion).length === 1) {
      beforeFeature = undefined;
    } else if (
      Object.keys(insertion).length === 1 &&
      Object.hasOwn(insertion, "beforeFeature")
    ) {
      beforeFeature = beforeFeatureReference(insertion["beforeFeature"]!);
    } else {
      throw new Error('insertion must be {at:"end"} or {beforeFeature:...}');
    }
  }
  const name = data["name"];
  if (name !== undefined && (typeof name !== "string" || !name.trim()))
    throw new Error("name must be a nonempty string");

  return {
    source,
    sourceEntities,
    includeFavoriteParameters,
    includeComponentParameters,
    ...(beforeFeature === undefined ? {} : { beforeFeature }),
    ...(typeof name === "string" ? { name } : {}),
  };
};

const sdkType: Record<SourceKind, string> = {
  body: "BRepBody",
  MeshBody: "MeshBody",
  sketch: "Sketch",
  plane: "ConstructionPlane",
  occurrence: "Occurrence",
  component: "Component",
  flatPattern: "FlatPattern",
  canvas: "Canvas",
};

const ownerProperty: Partial<Record<Exclude<SourceKind, "component">, string>> =
  {
    body: "parentComponent",
    MeshBody: "parentComponent",
    sketch: "parentComponent",
    plane: "component",
    occurrence: "component",
    flatPattern: "parentComponent",
    canvas: "parentComponent",
  };

const selectedRoots = (input: CadMethodBuildInput): readonly string[] => {
  const plan = readInput(input.data, input.document);
  const roots = [
    "_cad_document_pin_identity",
    "_cad_document_pin_validate_version",
    "_cad_document_pin_verify_version",
    "_cad_document_target_identity",
    "_cad_document_design",
    "_cad_document_cast",
    "_cad_document_fusion",
    "_model_derive_require_identity",
    "_model_derive_require_saved_document",
    "_model_derive_entity_reference",
    "_model_derive_health",
    "_model_derive_prepare",
    "_model_derive_add",
    "_model_derive_record_failure",
    "_model_derive_readback_failure",
    "_model_derive_readback",
  ];
  if (plan.includeFavoriteParameters || plan.includeComponentParameters)
    roots.push("_model_derive_parameters");
  if (
    plan.sourceEntities.some(
      (reference) => reference.kind !== "component" || "token" in reference
    )
  )
    roots.push("_model_derive_resolve_token");
  if (plan.beforeFeature !== undefined)
    roots.push("_model_derive_resolve_feature");
  return roots;
};

const sourceReferenceLines = (
  references: readonly NativeSourceReference[]
): string[] => {
  const lines = [
    'source_entities: "list[adsk.core.Base]" = []',
    "source_kinds: list[str] = []",
    "source_object_types: list[str] = []",
  ];
  references.forEach((reference, index) => {
    if (reference.kind === "component") {
      if (!("token" in reference)) {
        lines.push(`source_entity_${index} = source_design.rootComponent`);
      } else {
        lines.push(
          `source_entity_${index} = _cad_document_cast("_cad_document_fusion.Component", _model_derive_resolve_token(source_design, ${JSON.stringify(reference.token)}, "Component"))`
        );
        if (reference.name !== undefined)
          lines.push(
            `if source_entity_${index}.name != ${JSON.stringify(reference.name)}:`,
            '    raise ValueError("Source component name changed after pinning")'
          );
      }
      lines.push(`source_object_type_${index} = "Component"`);
    } else {
      const ownerKind = reference.component;
      const ownerVariable = `source_owner_${index}`;
      if (ownerKind !== undefined && !("token" in ownerKind)) {
        lines.push(`${ownerVariable} = source_design.rootComponent`);
      } else if (ownerKind !== undefined) {
        lines.push(
          `${ownerVariable} = _cad_document_cast("_cad_document_fusion.Component", _model_derive_resolve_token(source_design, ${JSON.stringify(ownerKind.token)}, "Component"))`
        );
        if (ownerKind.name !== undefined)
          lines.push(
            `if ${ownerVariable}.name != ${JSON.stringify(ownerKind.name)}:`,
            '    raise ValueError("Source component name changed after pinning")'
          );
      }
      lines.push(
        `source_entity_${index} = _cad_document_cast(${JSON.stringify(`_cad_document_fusion.${sdkType[reference.kind]}`)}, _model_derive_resolve_token(source_design, ${JSON.stringify(reference.token)}, ${JSON.stringify(sdkType[reference.kind])}))`
      );
      if (reference.name !== undefined)
        lines.push(
          `if source_entity_${index}.name != ${JSON.stringify(reference.name)}:`,
          '    raise ValueError("Source entity name changed after pinning")'
        );
      const ownerAttribute = ownerProperty[reference.kind];
      if (ownerKind !== undefined) {
        if (ownerAttribute === undefined)
          throw new Error(
            `Source entity kind ${reference.kind} cannot be owner-scoped`
          );
        lines.push(
          `if source_entity_${index}.${ownerAttribute} != ${ownerVariable}:`,
          '    raise ValueError("Source entity owner changed after pinning")'
        );
      }
      if (reference.path !== undefined)
        lines.push(
          `if source_entity_${index}.fullPathName != ${JSON.stringify(reference.path)}:`,
          '    raise ValueError("Source occurrence path changed after pinning")'
        );
      lines.push(
        `source_object_type_${index} = ${JSON.stringify(sdkType[reference.kind])}`
      );
    }
    lines.push(
      `source_entities.append(source_entity_${index})`,
      `source_kinds.append(${JSON.stringify(reference.kind)})`,
      `source_object_types.append(source_object_type_${index})`
    );
  });
  return lines;
};

const buildWrapper = (input: CadMethodBuildInput): string => {
  const plan = readInput(input.data, input.document);
  const targetPinPlan = exactPin(
    input.document as JsonValue,
    "target document"
  );
  const before = plan.beforeFeature;
  const parameterFlagLines = [
    ...(plan.includeFavoriteParameters
      ? [
          "derive_input.isIncludeFavoriteParameters = True",
          "if derive_input.isIncludeFavoriteParameters is not True:",
          '    raise RuntimeError("Favorite-parameter flag readback mismatch")',
        ]
      : []),
    ...(plan.includeComponentParameters
      ? [
          "derive_input.isIncludeComponentParameters = True",
          "if derive_input.isIncludeComponentParameters is not True:",
          '    raise RuntimeError("Component-parameter flag readback mismatch")',
        ]
      : []),
  ];
  const beforeFeatureLines =
    before === undefined
      ? []
      : [
          `before_feature = _model_derive_resolve_feature(target_design, ${JSON.stringify(before.token)})`,
          ...(before.name === undefined
            ? []
            : [
                `if before_feature.name != ${JSON.stringify(before.name)}:`,
                '    raise ValueError("Insertion feature name changed after pinning")',
              ]),
          "before_feature_timeline = before_feature.timelineObject",
          "before_feature_index = before_feature_timeline.index",
          "if before_feature_index < 0 or before_feature_index >= timeline.count:",
          '    raise ValueError("Insertion feature is not in the target timeline")',
        ];
  const addAndReadback = [
    "feature, derive_failures = _model_derive_add(derive_features, derive_input)",
    ...(plan.name === undefined
      ? []
      : [
          "if feature is not None:",
          "    try:",
          `        feature.name = ${JSON.stringify(plan.name)}`,
          `        if feature.name != ${JSON.stringify(plan.name)}:`,
          '            raise RuntimeError("Derive feature name readback mismatch")',
          "    except Exception as error:",
          '        derive_failures.append({"stage": "name", "error": str(error)})',
        ]),
    "result = _model_derive_readback(target_doc, target_design, target_pin, source_doc, source_design, source_pin, source_entities, source_kinds, source_object_types, feature, derive_failures, _model_derive_entity_reference)",
    ...(plan.includeFavoriteParameters || plan.includeComponentParameters
      ? [
          "if feature is not None:",
          "    try:",
          '        result["derivedParameters"] = _model_derive_parameters(target_design, feature)',
          "    except Exception as error:",
          '        _model_derive_record_failure(result, "parameterReadback", error)',
        ]
      : []),
  ];
  const markerPositionLines =
    before === undefined
      ? []
      : [
          "if before_feature.timelineObject.index != before_feature_index:",
          '    raise ValueError("Insertion feature changed after its timeline index was read")',
          "timeline.markerPosition = before_feature_index",
          "if timeline.markerPosition != before_feature_index:",
          '    raise RuntimeError("history marker did not reach the insertion feature")',
        ];
  const markerSetupLines =
    markerPositionLines.length === 0 ? ["pass"] : markerPositionLines;
  const insertionReadbackLines =
    before === undefined
      ? []
      : [
          "if feature is not None and feature.timelineObject.index + 1 != before_feature.timelineObject.index:",
          '    _model_derive_record_failure(result, "insertionReadback", "Created Derive feature is not immediately before the pinned feature")',
        ];
  const execution = [
    "feature = None",
    "derive_failures = []",
    "try:",
    ...markerSetupLines.map((line) => `    ${line}`),
    "except Exception as error:",
    '    result = _model_derive_readback_failure(feature, source_pin, "markerPosition", error)',
    "else:",
    "    try:",
    ...addAndReadback.map((line) => `        ${line}`),
    ...insertionReadbackLines.map((line) => `        ${line}`),
    "    except Exception as error:",
    '        result = _model_derive_readback_failure(feature, source_pin, "readback", error)',
    "if timeline.markerPosition != timeline.count:",
    "    try:",
    "        timeline.markerPosition = timeline.count",
    "        if timeline.markerPosition != timeline.count:",
    '            raise RuntimeError("history marker did not reach the end")',
    "    except Exception as error:",
    '        result["markerRestored"] = False',
    '        result["markerRestorationError"] = str(error)',
    '        _model_derive_record_failure(result, "markerRestore", error)',
  ];

  return [
    "import adsk.core",
    "import json",
    "app = adsk.core.Application.get()",
    `target_pin: dict[str, object] = ${JSON.stringify(targetPinPlan)}`,
    'target_doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
    "target_pin, target_name, target_creation_id = _cad_document_pin_identity(target_pin)",
    "_cad_document_pin_validate_version(target_pin)",
    "_cad_document_target_identity([target_doc], target_name, target_creation_id)",
    "_cad_document_pin_verify_version(target_doc, target_pin, target_name)",
    "target_design = _cad_document_design(target_doc)",
    `source_pin: dict[str, object] = ${JSON.stringify(plan.source)}`,
    "source_pin, source_name, source_creation_id = _cad_document_pin_identity(source_pin)",
    "_cad_document_pin_validate_version(source_pin)",
    "source_documents = [app.documents.item(index) for index in range(app.documents.count)]",
    "source_doc = _cad_document_target_identity(source_documents, source_name, source_creation_id)",
    "_cad_document_pin_verify_version(source_doc, source_pin, source_name)",
    "source_design = _cad_document_design(source_doc)",
    `_model_derive_require_saved_document(target_doc, target_design, ${JSON.stringify(targetPinPlan)})`,
    `_model_derive_require_saved_document(source_doc, source_design, ${JSON.stringify(plan.source)})`,
    'if target_pin["fileId"] == source_pin["fileId"]:',
    '    raise ValueError("model.derive source and target must be different files")',
    "if source_doc.allDocumentReferences.count != 0:",
    '    raise ValueError("Source dependency graph is not empty; cycle safety cannot be established")',
    ...sourceReferenceLines(plan.sourceEntities),
    "timeline = target_design.timeline",
    "if timeline.markerPosition != timeline.count:",
    '    raise ValueError("model.derive requires the target history marker at the end")',
    "if target_design.activeEditObject != target_design.rootComponent or source_design.activeEditObject != source_design.rootComponent:",
    '    raise ValueError("model.derive requires documents without an active edit")',
    "if target_design.snapshots.hasPendingSnapshot or source_design.snapshots.hasPendingSnapshot:",
    '    raise ValueError("model.derive requires documents without pending positions")',
    "if target_design.designType != _cad_document_fusion.DesignTypes.ParametricDesignType:",
    '    raise ValueError("model.derive requires a parametric target design")',
    "if target_doc.dataFile.isReadOnly:",
    '    raise ValueError("model.derive target document is read-only")',
    "derive_features = target_design.rootComponent.features.deriveFeatures",
    ...(plan.name === undefined
      ? []
      : [
          `if derive_features.itemByName(${JSON.stringify(plan.name)}) is not None:`,
          '    raise ValueError("A derive feature with this name already exists")',
        ]),
    "derive_input = _model_derive_prepare(target_design, source_design, source_entities)",
    ...parameterFlagLines,
    ...beforeFeatureLines,
    ...execution,
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const sourceReferences = [
  ...cadDocumentSources,
  {
    id: modelDeriveSourceIds.requireIdentity,
    filename,
    symbol: "_model_derive_require_identity",
  },
  {
    id: modelDeriveSourceIds.requireSaved,
    filename,
    symbol: "_model_derive_require_saved_document",
  },
  {
    id: modelDeriveSourceIds.resolveToken,
    filename,
    symbol: "_model_derive_resolve_token",
  },
  {
    id: modelDeriveSourceIds.resolveFeature,
    filename,
    symbol: "_model_derive_resolve_feature",
  },
  {
    id: modelDeriveSourceIds.entityReference,
    filename,
    symbol: "_model_derive_entity_reference",
  },
  {
    id: modelDeriveSourceIds.parameterRecord,
    filename,
    symbol: "_model_derive_parameter_record",
  },
  {
    id: modelDeriveSourceIds.parameters,
    filename,
    symbol: "_model_derive_parameters",
  },
  {
    id: modelDeriveSourceIds.health,
    filename,
    symbol: "_model_derive_health",
  },
  {
    id: modelDeriveSourceIds.prepare,
    filename,
    symbol: "_model_derive_prepare",
  },
  {
    id: modelDeriveSourceIds.add,
    filename,
    symbol: "_model_derive_add",
  },
  {
    id: modelDeriveSourceIds.recordFailure,
    filename,
    symbol: "_model_derive_record_failure",
  },
  {
    id: modelDeriveSourceIds.readbackFailure,
    filename,
    symbol: "_model_derive_readback_failure",
  },
  {
    id: modelDeriveSourceIds.readback,
    filename,
    symbol: "_model_derive_readback",
  },
  {
    id: "model.derive.math",
    filename,
    symbol: "math",
    importName: "math",
  },
];

export const cadMethod: CadMethodModule = {
  operation: "model.derive",
  resultMode: "capture",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: selectedRoots,
  conditions: {},
  definitions: [...cadDocumentDefinitions, ...modelDeriveDefinitions],
  sources: sourceReferences,
  typingSources: cadDocumentTypingSources,
  buildWrapper,
};
