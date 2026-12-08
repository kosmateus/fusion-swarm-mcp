import type { JsonValue, DocumentPin } from "../../contracts";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
} from "./shared/entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
  cadEntityQueryTypingSources,
} from "./shared/entity-query";

const filename = "src/cad/methods/assembly-copy-bodies.py";
const entityContextFilename = "src/cad/methods/shared/entity-context.py";

interface BodyReference {
  readonly token: string;
  readonly kind: "body";
  readonly name?: string;
  readonly component?: { readonly kind: "component"; readonly name: "root" };
}

interface OccurrenceReference {
  readonly token: string;
  readonly kind: "occurrence";
  readonly name?: string;
  readonly path: string;
  readonly component?: {
    readonly kind: "component";
    readonly token?: string;
    readonly name?: string;
  };
}

type CopySelection =
  | { readonly rootBody: BodyReference }
  | {
      readonly occurrence: OccurrenceReference;
      readonly recursive: boolean;
    };

interface AssemblyCopyBodiesInput {
  readonly sourceDocument: DocumentPin & {
    readonly creationId: string;
    readonly fileId: string;
    readonly version: number;
  };
  readonly selection: readonly CopySelection[];
  readonly namePrefix: string;
  readonly maxBodies: number;
}

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const exactKeys = (
  value: Readonly<Record<string, JsonValue>>,
  required: readonly string[],
  optional: readonly string[],
  label: string
): void => {
  const allowed = new Set([...required, ...optional]);
  const missing = required.filter((key) => !Object.hasOwn(value, key));
  const unsupported = Object.keys(value).filter((key) => !allowed.has(key));
  if (missing.length || unsupported.length)
    throw new Error(
      `${label} requires [${required.join(", ")}]; unsupported [${unsupported.sort().join(", ")}]`
    );
};

const exactIdentity = (value: JsonValue, label: string): string => {
  if (
    typeof value !== "string" ||
    !value ||
    /\s/.test(value) ||
    value.startsWith("-")
  )
    throw new Error(`${label} must be an exact identity`);
  return value;
};

const readSourcePin = (
  value: JsonValue
): AssemblyCopyBodiesInput["sourceDocument"] => {
  if (!isRecord(value))
    throw new Error("sourceDocument must be an exact document pin");
  exactKeys(
    value,
    ["name", "creationId", "fileId", "version"],
    [],
    "sourceDocument"
  );
  const name = value["name"];
  if (typeof name !== "string" || !name.trim())
    throw new Error("sourceDocument.name must be explicit");
  const creationId = exactIdentity(
    value["creationId"] ?? null,
    "sourceDocument.creationId"
  );
  const fileId = exactIdentity(
    value["fileId"] ?? null,
    "sourceDocument.fileId"
  );
  const version = value["version"];
  if (
    !Number.isSafeInteger(version) ||
    typeof version !== "number" ||
    version < 1
  )
    throw new Error("sourceDocument.version must be a positive integer");
  return { name, creationId, fileId, version };
};

const readBodyReference = (value: JsonValue): BodyReference => {
  if (!isRecord(value))
    throw new Error("selection.rootBody must be a native body reference");
  exactKeys(value, ["token", "kind"], ["name", "component"], "rootBody");
  const token = exactIdentity(value["token"] ?? null, "rootBody.token");
  if (value["kind"] !== "body")
    throw new Error("selection.rootBody.kind must be body");
  const name = value["name"];
  if (name !== undefined && typeof name !== "string")
    throw new Error("rootBody.name must be a string");
  let component: BodyReference["component"];
  if (value["component"] !== undefined) {
    const rawComponent = value["component"];
    if (
      !isRecord(rawComponent) ||
      Object.keys(rawComponent).sort().join(",") !== "kind,name" ||
      rawComponent["kind"] !== "component" ||
      rawComponent["name"] !== "root"
    )
      throw new Error("rootBody.component must identify the source root");
    component = { kind: "component", name: "root" };
  }
  return {
    token,
    kind: "body",
    ...(name === undefined ? {} : { name }),
    ...(component === undefined ? {} : { component }),
  };
};

const readOccurrenceReference = (value: JsonValue): OccurrenceReference => {
  if (!isRecord(value))
    throw new Error(
      "selection.occurrence must be a root-context occurrence reference"
    );
  exactKeys(
    value,
    ["token", "kind", "path"],
    ["name", "component"],
    "occurrence"
  );
  const token = exactIdentity(value["token"] ?? null, "occurrence.token");
  const path = value["path"];
  if (value["kind"] !== "occurrence")
    throw new Error("selection.occurrence.kind must be occurrence");
  if (
    typeof path !== "string" ||
    !path.trim() ||
    path.startsWith("+") ||
    path.endsWith("+")
  )
    throw new Error("occurrence.path must be a full root-context path");
  const name = value["name"];
  if (name !== undefined && typeof name !== "string")
    throw new Error("occurrence.name must be a string");
  let component: OccurrenceReference["component"];
  if (value["component"] !== undefined) {
    const rawComponent = value["component"];
    if (
      !isRecord(rawComponent) ||
      rawComponent["kind"] !== "component" ||
      Object.keys(rawComponent).some(
        (key) => !["kind", "token", "name"].includes(key)
      )
    )
      throw new Error("occurrence.component must be a component reference");
    const componentName = rawComponent["name"];
    const componentToken = rawComponent["token"];
    if (
      (componentName !== undefined && typeof componentName !== "string") ||
      (componentToken !== undefined && typeof componentToken !== "string")
    )
      throw new Error("occurrence.component identity fields must be strings");
    component = {
      kind: "component",
      ...(componentName === undefined ? {} : { name: componentName }),
      ...(componentToken === undefined ? {} : { token: componentToken }),
    };
  }
  return {
    token,
    kind: "occurrence",
    path,
    ...(name === undefined ? {} : { name }),
    ...(component === undefined ? {} : { component }),
  };
};

const readInput = (value: JsonValue): AssemblyCopyBodiesInput => {
  if (!isRecord(value))
    throw new Error("assembly.copy_bodies inputs must be an object");
  exactKeys(
    value,
    ["sourceDocument", "selection"],
    ["namePrefix", "maxBodies"],
    "assembly.copy_bodies"
  );
  const sourceDocument = readSourcePin(value["sourceDocument"] ?? null);
  const rawSelection = value["selection"];
  if (!Array.isArray(rawSelection) || rawSelection.length === 0)
    throw new Error("selection must be a nonempty array");
  const selection = rawSelection.map((entry, index): CopySelection => {
    if (!isRecord(entry))
      throw new Error(`selection[${index}] must be an object`);
    const hasRootBody = Object.hasOwn(entry, "rootBody");
    const hasOccurrence = Object.hasOwn(entry, "occurrence");
    if (hasRootBody === hasOccurrence)
      throw new Error(
        `selection[${index}] must specify exactly one of rootBody or occurrence`
      );
    if (hasRootBody) {
      exactKeys(entry, ["rootBody"], [], `selection[${index}]`);
      return { rootBody: readBodyReference(entry["rootBody"] ?? null) };
    }
    exactKeys(entry, ["occurrence", "recursive"], [], `selection[${index}]`);
    const recursive = entry["recursive"];
    if (typeof recursive !== "boolean")
      throw new Error(`selection[${index}].recursive must be explicit boolean`);
    return {
      occurrence: readOccurrenceReference(entry["occurrence"] ?? null),
      recursive,
    };
  });
  const namePrefix = value["namePrefix"] ?? "";
  if (typeof namePrefix !== "string")
    throw new Error("namePrefix must be a string");
  const maxBodies = value["maxBodies"] ?? 1000;
  if (
    typeof maxBodies !== "number" ||
    !Number.isSafeInteger(maxBodies) ||
    maxBodies < 1 ||
    maxBodies > 10000
  )
    throw new Error("maxBodies must be an integer from 1 through 10000");
  return { sourceDocument, selection, namePrefix, maxBodies };
};

const documentPin = (document: DocumentPin): DocumentPin => {
  if (typeof document.name !== "string" || !document.name.trim())
    throw new Error("assembly.copy_bodies requires an exact target editor pin");
  exactIdentity(document.creationId ?? null, "target document.creationId");
  if (
    document.fileId !== undefined &&
    !exactIdentity(document.fileId, "target document.fileId")
  )
    throw new Error("target document.fileId must be an exact identity");
  if (
    document.version !== undefined &&
    (!Number.isSafeInteger(document.version) ||
      document.version < 1 ||
      document.fileId === undefined)
  )
    throw new Error(
      "target document.version requires fileId and a positive integer"
    );
  return document;
};

const assemblyCopyBodiesDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "math",
    sourceId: "assembly.copy_bodies.math",
    dependencies: [],
  },
  {
    symbol: "_assembly_copy_bodies_source_guard",
    sourceId: "assembly.copy_bodies.source-guard",
    dependencies: [],
  },
  {
    symbol: "_assembly_copy_bodies_target_guard",
    sourceId: "assembly.copy_bodies.target-guard",
    dependencies: [],
  },
  {
    symbol: "_assembly_copy_bodies_target_after",
    sourceId: "assembly.copy_bodies.target-after",
    dependencies: [],
  },
  {
    symbol: "_assembly_copy_bodies_root_bodies",
    sourceId: "assembly.copy_bodies.root-bodies",
    dependencies: [],
  },
  {
    symbol: "_assembly_copy_bodies_resolve_occurrence",
    sourceId: "assembly.copy_bodies.resolve-occurrence",
    dependencies: [],
  },
  {
    symbol: "_assembly_copy_bodies_occurrence_matrix",
    sourceId: "assembly.copy_bodies.occurrence-matrix",
    dependencies: [
      { symbol: "_entity_matrix" },
      { symbol: "_entity_multiply" },
      { symbol: "_entity_inverse" },
    ],
  },
  {
    symbol: "_assembly_copy_bodies_occurrence_bodies",
    sourceId: "assembly.copy_bodies.occurrence-bodies",
    dependencies: [
      { symbol: "_assembly_copy_bodies_occurrence_matrix" },
      { symbol: "_assembly_copy_bodies_resolve_occurrence" },
      { symbol: "_assembly_copy_bodies_occurrence_bodies_for" },
    ],
  },
  {
    symbol: "_assembly_copy_bodies_occurrence_bodies_for",
    sourceId: "assembly.copy_bodies.occurrence-bodies-for",
    dependencies: [{ symbol: "_assembly_copy_bodies_occurrence_matrix" }],
  },
  {
    symbol: "_assembly_copy_bodies_occurrence_recursive",
    sourceId: "assembly.copy_bodies.occurrence-recursive",
    dependencies: [
      { symbol: "_assembly_copy_bodies_occurrence_bodies_for" },
      { symbol: "_assembly_copy_bodies_resolve_occurrence" },
    ],
  },
  {
    symbol: "_assembly_copy_bodies_preflight",
    sourceId: "assembly.copy_bodies.preflight",
    dependencies: [],
  },
  {
    symbol: "_assembly_copy_bodies_copy_body",
    sourceId: "assembly.copy_bodies.copy-body",
    dependencies: [],
  },
  {
    symbol: "_assembly_copy_bodies_copy_transformed_body",
    sourceId: "assembly.copy_bodies.copy-transformed-body",
    dependencies: [],
  },
  {
    symbol: "_assembly_copy_bodies_copy_root_plans",
    sourceId: "assembly.copy_bodies.copy-root-plans",
    dependencies: [{ symbol: "_assembly_copy_bodies_copy_body" }],
  },
  {
    symbol: "_assembly_copy_bodies_copy_occurrence_plans",
    sourceId: "assembly.copy_bodies.copy-occurrence-plans",
    dependencies: [{ symbol: "_assembly_copy_bodies_copy_transformed_body" }],
  },
  {
    symbol: "_assembly_copy_bodies_persist",
    sourceId: "assembly.copy_bodies.persist",
    dependencies: [
      { symbol: "_assembly_copy_bodies_source_guard" },
      { symbol: "_assembly_copy_bodies_target_after" },
    ],
  },
];

const assemblyCopyBodiesSources: readonly CadSourceReference[] =
  assemblyCopyBodiesDefinitions.map(({ sourceId, symbol }) => ({
    id: sourceId,
    filename: symbol === "math" ? entityContextFilename : filename,
    symbol,
    ...(symbol === "math" ? { importName: "math" } : {}),
  }));

const typingSymbols = [
  "_AssemblyCopyCollection",
  "_AssemblyCopyDataFile",
  "_AssemblyCopyDocument",
  "_AssemblyCopyTimeline",
  "_AssemblyCopySnapshots",
  "_AssemblyCopyMatrix",
  "_AssemblyCopyBodyCollection",
  "_AssemblyCopyBody",
  "_AssemblyCopyBaseFeature",
  "_AssemblyCopyBaseFeatures",
  "_AssemblyCopyFeatures",
  "_AssemblyCopyRootComponent",
  "_AssemblyCopyOccurrenceComponent",
  "_AssemblyCopyOccurrence",
  "_AssemblyCopyOccurrenceRootComponent",
  "_AssemblyCopyDesign",
  "_AssemblyCopyTemporaryBRepManager",
  "_AssemblyCopyTemporaryBRepTransformManager",
] as const;

const assemblyCopyBodiesTypingSources = (
  input: CadMethodBuildInput
): readonly CadSourceReference[] => {
  const usesOccurrences = readInput(input.data).selection.some(
    (selection) => "occurrence" in selection
  );
  const symbols = usesOccurrences
    ? typingSymbols
    : typingSymbols.filter(
        (symbol) =>
          symbol !== "_AssemblyCopyMatrix" &&
          symbol !== "_AssemblyCopyOccurrence" &&
          symbol !== "_AssemblyCopyOccurrenceComponent" &&
          symbol !== "_AssemblyCopyOccurrenceRootComponent" &&
          symbol !== "_AssemblyCopyTemporaryBRepTransformManager"
      );
  return [
    {
      id: "assembly.copy_bodies.type.type-checking",
      filename,
      symbol: "_ASSEMBLY_COPY_TYPE_CHECKING",
      importName: "typing.TYPE_CHECKING",
      typeOnly: true,
    },
    ...symbols.map((symbol) => ({
      id: `assembly.copy_bodies.type.${symbol}`,
      filename,
      symbol,
      guard: "_ASSEMBLY_COPY_TYPE_CHECKING",
    })),
  ];
};

const sourcePinPlan = (
  sourceDocument: AssemblyCopyBodiesInput["sourceDocument"]
) => cadDocumentPinPlan(sourceDocument, { knownPinDictionary: true });

const roots = ({ data, document }: CadMethodBuildInput): readonly string[] => {
  const input = readInput(data);
  documentPin(document);
  const usesRootBodies = input.selection.some((entry) => "rootBody" in entry);
  const occurrenceSelections = input.selection.filter(
    (
      entry
    ): entry is Extract<CopySelection, { occurrence: OccurrenceReference }> =>
      "occurrence" in entry
  );
  const usesOccurrences = occurrenceSelections.length > 0;
  const usesFlatOccurrences = occurrenceSelections.some(
    ({ recursive }) => !recursive
  );
  const usesRecursiveOccurrences = occurrenceSelections.some(
    ({ recursive }) => recursive
  );
  return [
    "_assembly_copy_bodies_source_guard",
    "_assembly_copy_bodies_target_guard",
    "_assembly_copy_bodies_preflight",
    "_assembly_copy_bodies_persist",
    "_cad_document_design",
    ...sourcePinPlan(input.sourceDocument).roots,
    ...(usesRootBodies
      ? [
          "_assembly_copy_bodies_root_bodies",
          "_assembly_copy_bodies_copy_root_plans",
        ]
      : []),
    ...(usesOccurrences
      ? [
          "_assembly_copy_bodies_resolve_occurrence",
          "_assembly_copy_bodies_occurrence_matrix",
          "_assembly_copy_bodies_copy_occurrence_plans",
          "_entity_matrix",
          "_entity_multiply",
          "_entity_inverse",
        ]
      : []),
    ...(usesFlatOccurrences ? ["_assembly_copy_bodies_occurrence_bodies"] : []),
    ...(usesRecursiveOccurrences
      ? ["_assembly_copy_bodies_occurrence_recursive"]
      : []),
  ];
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const input = readInput(data);
  const targetPin = documentPin(document);
  const pinPlan = sourcePinPlan(input.sourceDocument);
  const sourcePinLiteral = JSON.stringify(JSON.stringify(input.sourceDocument));
  const targetPinLiteral = JSON.stringify(JSON.stringify(targetPin));
  if (sourcePinLiteral === undefined || targetPinLiteral === undefined)
    throw new Error(
      "assembly.copy_bodies document pins could not be serialized"
    );

  const rootPlans: string[] = [];
  const occurrencePlans: string[] = [];
  const hasRootBodies = input.selection.some((entry) => "rootBody" in entry);
  const hasOccurrences = input.selection.some((entry) => "occurrence" in entry);
  const occurrenceRoot = hasOccurrences
    ? "source_root_for_occurrences"
    : "source_root";
  input.selection.forEach((selection, selectionIndex) => {
    const selectorLiteral = JSON.stringify(
      JSON.stringify(
        "rootBody" in selection ? selection.rootBody : selection.occurrence
      )
    );
    if (selectorLiteral === undefined)
      throw new Error("assembly.copy_bodies selection could not be serialized");
    if ("rootBody" in selection) {
      rootPlans.push(
        `root_plans.extend(_assembly_copy_bodies_root_bodies(source_root, _cad_document_cast("dict[str, object]", json.loads(${selectorLiteral})), ${selectionIndex}))`
      );
      return;
    }
    const helper = selection.recursive
      ? "_assembly_copy_bodies_occurrence_recursive"
      : "_assembly_copy_bodies_occurrence_bodies";
    occurrencePlans.push(
      `occurrence_plans.extend(${helper}(${occurrenceRoot}, _cad_document_cast("dict[str, object]", json.loads(${selectorLiteral})), ${selectionIndex}))`
    );
  });

  const planSelection = [
    ...(hasRootBodies
      ? ["root_plans: list[dict[str, object]] = []", ...rootPlans]
      : []),
    ...(hasOccurrences
      ? ["occurrence_plans: list[dict[str, object]] = []", ...occurrencePlans]
      : []),
    `plans: list[dict[str, object]] = ${hasRootBodies && hasOccurrences ? "root_plans + occurrence_plans" : hasRootBodies ? "root_plans" : "occurrence_plans"}`,
  ];
  const copySelection = [
    "temporary_manager = _cad_document_cast(",
    '    "_AssemblyCopyTemporaryBRepManager", adsk.fusion.TemporaryBRepManager.get()',
    ")",
    ...(hasOccurrences
      ? [
          "occurrence_manager = _cad_document_cast(",
          '    "_AssemblyCopyTemporaryBRepTransformManager", temporary_manager',
          ")",
        ]
      : []),
    ...(hasRootBodies
      ? [
          "root_copies = _assembly_copy_bodies_copy_root_plans(temporary_manager, root_plans)",
        ]
      : []),
    ...(hasOccurrences
      ? [
          "occurrence_copies = _assembly_copy_bodies_copy_occurrence_plans(occurrence_manager, occurrence_plans)",
        ]
      : []),
    `copies = ${hasRootBodies && hasOccurrences ? "root_copies + occurrence_copies" : hasRootBodies ? "root_copies" : "occurrence_copies"}`,
    'copies.sort(key=lambda item: (item[0]["selectionIndex"], item[0]["sourceInstancePath"], item[0]["bodyIndex"]))',
  ];
  const selectionLines = pinPlan.selectionLines({
    app: "app",
    pin: "source_pin",
    document: "source_doc",
  });

  return [
    "import json",
    "import adsk.core",
    "import adsk.fusion",
    "app = _cad_document_cast(",
    '    "_CadPinApplication[_CadPinVersionDocument]", adsk.core.Application.get()',
    ")",
    `source_pin = _cad_document_cast("dict[str, object]", json.loads(${sourcePinLiteral}))`,
    `target_pin = _cad_document_cast("dict[str, object]", json.loads(${targetPinLiteral}))`,
    ...selectionLines,
    'source_doc = _cad_document_cast("_AssemblyCopyDocument", source_doc)',
    'target_doc = _cad_document_cast("_AssemblyCopyDocument", globals()["__swarm_document__"])',
    'source_design = _cad_document_cast("_AssemblyCopyDesign", _cad_document_design(_cad_document_cast("_CadDocument", source_doc)))',
    'target_design = _cad_document_cast("_AssemblyCopyDesign", _cad_document_design(_cad_document_cast("_CadDocument", target_doc)))',
    "source_root = source_design.rootComponent",
    "target_root = target_design.rootComponent",
    ...(hasOccurrences
      ? [
          'source_root_for_occurrences = _cad_document_cast("_AssemblyCopyOccurrenceRootComponent", source_root)',
        ]
      : []),
    "source_snapshot = _assembly_copy_bodies_source_guard(source_doc, source_design, target_doc, source_pin)",
    "target_snapshot = _assembly_copy_bodies_target_guard(target_doc, target_design, target_root, target_pin, source_snapshot)",
    ...planSelection,
    `_assembly_copy_bodies_preflight(plans, ${input.maxBodies})`,
    ...copySelection,
    "current_source_snapshot = _assembly_copy_bodies_source_guard(source_doc, source_design, target_doc, source_pin)",
    "current_target_snapshot = _assembly_copy_bodies_target_guard(target_doc, target_design, target_root, target_pin, source_snapshot)",
    "if current_source_snapshot != source_snapshot or current_target_snapshot != target_snapshot:",
    '    raise RuntimeError("Source or target revision changed before base-feature insertion")',
    `result = _assembly_copy_bodies_persist(source_doc, source_design, source_pin, target_doc, target_design, target_root, target_pin, target_snapshot, copies, ${JSON.stringify(input.namePrefix)})`,
    'globals()["_mcp_result"] = json.dumps(result, allow_nan=False)',
    "",
  ].join("\n");
};

const sharedTypingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(
    ({ symbol }) =>
      symbol === "Callable" ||
      symbol === "_CadDataFile" ||
      symbol === "_CadDocument" ||
      symbol === "_CadProducts"
  ),
];

export const cadMethod: CadMethodModule = {
  operation: "assembly.copy_bodies",
  resultMode: "capture",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots,
  conditions: (input) =>
    sourcePinPlan(readInput(input.data).sourceDocument).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadEntityContextDefinitions,
    ...cadEntityQueryDefinitions,
    ...assemblyCopyBodiesDefinitions,
  ],
  sources: [
    ...cadDocumentPinSources,
    ...cadEntityContextSources,
    ...cadEntityQuerySources,
    ...assemblyCopyBodiesSources,
  ],
  typingSources: (input) => [
    ...sharedTypingSources,
    ...cadEntityContextTypingSources,
    ...(readInput(input.data).selection.some(
      (selection) => "occurrence" in selection
    )
      ? cadEntityQueryTypingSources
      : []),
    ...assemblyCopyBodiesTypingSources(input),
  ],
  buildWrapper,
};
