import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityRootBodyContextDefinitions,
  cadEntityRootBodyContextSources,
  cadEntityRootBodyContextTypingSources,
  cadEntityContextSources,
} from "./shared/entity-context";
import type { CadSourceDefinition, CadSourceReference } from "../types";

const filename = "src/cad/methods/measure-curvature-samples.py";

const isRecord = (value: unknown): value is Record<string, JsonValue> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | {
      [key: string]: JsonValue;
    };

type CurvatureUnits = "mm" | "cm" | "m" | "in";

type CurvatureSourceMode =
  | {
      readonly kind: "edge";
      readonly referenceKind: "edge";
      readonly scopeFields: readonly string[];
      readonly componentIsRoot: boolean;
      readonly occurrenceHasPath: boolean;
    }
  | {
      readonly kind: "sketch";
      readonly referenceKind: string;
      readonly scopeFields: readonly string[];
      readonly componentIsRoot: boolean;
      readonly occurrenceHasPath: boolean;
    }
  | { readonly kind: "nurbs" };

interface CurvatureBuildPlan {
  readonly source: CurvatureSourceMode;
  readonly units: CurvatureUnits;
  readonly unitToCm: number;
}

const unitToCm: Readonly<Record<CurvatureUnits, number>> = {
  mm: 0.1,
  cm: 1,
  m: 100,
  in: 2.54,
};

const validateContextReference = (
  value: JsonValue,
  expectedKind: "component" | "occurrence"
): { readonly isRoot: boolean; readonly hasPath: boolean } => {
  if (expectedKind === "component" && value === "root")
    return { isRoot: true, hasPath: false };
  if (!isRecord(value))
    throw new TypeError(`${expectedKind} scope must be an exact reference`);
  const allowed =
    expectedKind === "occurrence"
      ? new Set(["kind", "token", "name", "path"])
      : new Set(["kind", "token", "name"]);
  if (Object.keys(value).some((key) => !allowed.has(key)))
    throw new TypeError(`${expectedKind} scope contains unsupported fields`);
  const kind = value["kind"];
  if (kind !== undefined && kind !== expectedKind)
    throw new TypeError(`${expectedKind} scope kind does not match its role`);
  const token = value["token"];
  if (
    token !== undefined &&
    token !== null &&
    (typeof token !== "string" || token.trim().length === 0)
  )
    throw new TypeError(`${expectedKind} scope token must be nonempty`);
  const name = value["name"];
  if (
    name !== undefined &&
    (typeof name !== "string" || name.trim().length === 0)
  )
    throw new TypeError(`${expectedKind} scope name must be nonempty`);
  if (
    (token === undefined || token === null) &&
    !(expectedKind === "component" && name === "root")
  )
    throw new TypeError(`${expectedKind} scope requires an exact token`);
  const path = value["path"];
  if (
    path !== undefined &&
    (expectedKind !== "occurrence" ||
      typeof path !== "string" ||
      path.trim().length === 0)
  )
    throw new TypeError("Only occurrence scopes accept an exact path");
  return {
    isRoot:
      expectedKind === "component" &&
      (token === undefined || token === null) &&
      name === "root",
    hasPath: expectedKind === "occurrence" && path !== undefined,
  };
};

const buildPlan = (input: CadMethodBuildInput): CurvatureBuildPlan => {
  if (!isRecord(input.data))
    throw new TypeError("measure.curvature-samples requires an object request");
  const data = input.data;
  const rawSource = data["source"];
  if (!isRecord(rawSource))
    throw new TypeError("measure.curvature-samples requires a source object");
  const source = rawSource;
  const requestedUnits = data["units"] === undefined ? "mm" : data["units"];
  if (
    typeof requestedUnits !== "string" ||
    !Object.hasOwn(unitToCm, requestedUnits)
  )
    throw new TypeError("units must be one of mm, cm, m, or in");
  const units = requestedUnits as CurvatureUnits;
  if (Object.hasOwn(source, "ref") === Object.hasOwn(source, "nurbs"))
    throw new TypeError("source must contain exactly one of ref or nurbs");

  if (Object.hasOwn(source, "nurbs"))
    return { source: { kind: "nurbs" }, units, unitToCm: unitToCm[units] };

  const reference = source["ref"];
  if (!isRecord(reference) || typeof reference["kind"] !== "string")
    throw new TypeError("source.ref requires a typed exact CurveRef");
  const referenceKind = reference["kind"];
  const scopeFields = Object.keys(reference).filter(
    (key) => key === "component" || key === "occurrence"
  );
  const componentScope = Object.hasOwn(reference, "component")
    ? validateContextReference(reference["component"]!, "component")
    : { isRoot: false, hasPath: false };
  const occurrenceScope = Object.hasOwn(reference, "occurrence")
    ? validateContextReference(reference["occurrence"]!, "occurrence")
    : { isRoot: false, hasPath: false };
  if (referenceKind === "edge")
    return {
      source: {
        kind: "edge",
        referenceKind,
        scopeFields,
        componentIsRoot: componentScope.isRoot,
        occurrenceHasPath: occurrenceScope.hasPath,
      },
      units,
      unitToCm: unitToCm[units],
    };
  if (
    referenceKind === "sketchCurve" ||
    referenceKind === "SketchCurve" ||
    referenceKind.startsWith("Sketch")
  )
    return {
      source: {
        kind: "sketch",
        referenceKind,
        scopeFields,
        componentIsRoot: componentScope.isRoot,
        occurrenceHasPath: occurrenceScope.hasPath,
      },
      units,
      unitToCm: unitToCm[units],
    };
  throw new TypeError("source.ref must identify a BRepEdge or sketch curve");
};

const documentPinPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const sourceDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "json",
    sourceId: "measure.curvature-samples.json",
    dependencies: [],
  },
  {
    symbol: "math",
    sourceId: "measure.curvature-samples.math",
    dependencies: [],
  },
  { symbol: "re", sourceId: "measure.curvature-samples.re", dependencies: [] },
  {
    symbol: "_curvature_validate_common",
    sourceId: "measure.curvature-samples.validate-common",
    dependencies: [{ symbol: "math" }, { symbol: "_cad_cast" }],
  },
  {
    symbol: "_curvature_validate_reference",
    sourceId: "measure.curvature-samples.validate-reference",
    dependencies: [
      { symbol: "_curvature_validate_common" },
      { symbol: "_cad_cast" },
    ],
  },
  {
    symbol: "_curvature_unique_reference",
    sourceId: "measure.curvature-samples.unique-reference",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_curvature_validate_nurbs",
    sourceId: "measure.curvature-samples.validate-nurbs",
    dependencies: [
      { symbol: "_curvature_validate_common" },
      { symbol: "math" },
      { symbol: "_cad_cast" },
    ],
  },
  {
    symbol: "_curvature_edge_reference",
    sourceId: "measure.curvature-samples.edge-reference",
    dependencies: [{ symbol: "adsk" }],
  },
  {
    symbol: "_curvature_sketch_reference",
    sourceId: "measure.curvature-samples.sketch-reference",
    dependencies: [{ symbol: "adsk" }],
  },
  {
    symbol: "_curvature_reference_frame",
    sourceId: "measure.curvature-samples.reference-frame",
    dependencies: [],
  },
  {
    symbol: "_curvature_sample_result",
    sourceId: "measure.curvature-samples.sample-result",
    dependencies: [{ symbol: "math" }],
  },
  {
    symbol: "_curvature_measure_edge",
    sourceId: "measure.curvature-samples.measure-edge",
    dependencies: [
      { symbol: "_curvature_reference_frame" },
      { symbol: "_curvature_sample_result" },
      { symbol: "_cad_cast" },
      { symbol: "adsk" },
    ],
  },
  {
    symbol: "_curvature_measure_sketch_curve",
    sourceId: "measure.curvature-samples.measure-sketch-curve",
    dependencies: [
      { symbol: "_curvature_reference_frame" },
      { symbol: "_curvature_sample_result" },
      { symbol: "adsk" },
    ],
  },
  {
    symbol: "_curvature_measure_nurbs",
    sourceId: "measure.curvature-samples.measure-nurbs",
    dependencies: [
      { symbol: "_curvature_sample_result" },
      { symbol: "_curvature_descriptor_point" },
      { symbol: "_cad_cast" },
    ],
  },
  {
    symbol: "_curvature_descriptor_point",
    sourceId: "measure.curvature-samples.descriptor-point",
    dependencies: [
      { symbol: "math" },
      { symbol: "re" },
      { symbol: "_cad_cast" },
    ],
  },
];

const methodSources: readonly CadSourceReference[] = [
  {
    id: "measure.curvature-samples.json",
    filename,
    symbol: "json",
    importName: "json",
  },
  {
    id: "measure.curvature-samples.math",
    filename,
    symbol: "math",
    importName: "math",
  },
  {
    id: "measure.curvature-samples.re",
    filename,
    symbol: "re",
    importName: "re",
  },
  {
    id: "measure.curvature-samples.validate-common",
    filename,
    symbol: "_curvature_validate_common",
  },
  {
    id: "measure.curvature-samples.validate-reference",
    filename,
    symbol: "_curvature_validate_reference",
  },
  {
    id: "measure.curvature-samples.unique-reference",
    filename,
    symbol: "_curvature_unique_reference",
  },
  {
    id: "measure.curvature-samples.validate-nurbs",
    filename,
    symbol: "_curvature_validate_nurbs",
  },
  {
    id: "measure.curvature-samples.edge-reference",
    filename,
    symbol: "_curvature_edge_reference",
  },
  {
    id: "measure.curvature-samples.sketch-reference",
    filename,
    symbol: "_curvature_sketch_reference",
  },
  {
    id: "measure.curvature-samples.reference-frame",
    filename,
    symbol: "_curvature_reference_frame",
  },
  {
    id: "measure.curvature-samples.sample-result",
    filename,
    symbol: "_curvature_sample_result",
  },
  {
    id: "measure.curvature-samples.measure-edge",
    filename,
    symbol: "_curvature_measure_edge",
  },
  {
    id: "measure.curvature-samples.measure-sketch-curve",
    filename,
    symbol: "_curvature_measure_sketch_curve",
  },
  {
    id: "measure.curvature-samples.measure-nurbs",
    filename,
    symbol: "_curvature_measure_nurbs",
  },
  {
    id: "measure.curvature-samples.descriptor-point",
    filename,
    symbol: "_curvature_descriptor_point",
  },
];

const callableTypingSource: CadSourceReference = {
  id: "measure.curvature-samples.type.callable",
  filename,
  symbol: "Callable",
  importName: "collections.abc.Callable",
};

const uniqueDefinitions = (
  definitions: readonly CadSourceDefinition[]
): readonly CadSourceDefinition[] => [
  ...new Map(
    definitions.map((definition) => [definition.symbol, definition])
  ).values(),
];

const uniqueSources = (
  sources: readonly CadSourceReference[]
): readonly CadSourceReference[] => [
  ...new Map(sources.map((source) => [source.id, source])).values(),
];

const planParts = (input: CadMethodBuildInput) => {
  const plan = buildPlan(input);
  const document = documentPinPlan(input);
  const reference = plan.source.kind !== "nurbs";
  const castDefinitions = cadEntityContextDefinitions.filter(
    ({ symbol }) => symbol === "_cad_cast"
  );
  const castSources = cadEntityContextSources.filter(
    ({ symbol }) => symbol === "_cad_cast"
  );
  const apiImportName = reference ? "adsk.fusion" : null;
  return {
    plan,
    document,
    reference,
    definitions: uniqueDefinitions([
      ...cadDocumentPinDefinitions,
      ...cadEntityRootBodyContextDefinitions,
      ...sourceDefinitions,
      ...castDefinitions,
      ...(apiImportName
        ? [
            {
              symbol: "adsk",
              sourceId: `measure.curvature-samples.${apiImportName}`,
              dependencies: [],
            },
          ]
        : []),
    ]),
    sources: uniqueSources([
      ...cadDocumentPinSources,
      ...cadEntityRootBodyContextSources,
      ...methodSources,
      ...castSources,
      ...(apiImportName
        ? [
            {
              id: `measure.curvature-samples.${apiImportName}`,
              filename,
              symbol: "adsk",
              importName: apiImportName,
            },
          ]
        : []),
    ]),
    typeCheckSources: uniqueSources([
      ...cadDocumentPinTypingSources,
      ...cadDocumentTypingSources.filter(
        ({ id }) =>
          id === "shared.document.type.design" ||
          id === "shared.document.type.callable" ||
          id === "shared.document.type._CadProducts"
      ),
      ...cadEntityRootBodyContextTypingSources,
      callableTypingSource,
      ...(reference
        ? [
            {
              id: "measure.curvature-samples.type.adsk-fusion",
              filename,
              symbol: "adsk",
              importName: "adsk.fusion",
            },
          ]
        : []),
    ]),
  };
};

const sourceRoots = (plan: CurvatureBuildPlan): readonly string[] => {
  const common = ["json", "math", "_curvature_sample_result"];
  switch (plan.source.kind) {
    case "edge":
      return [
        ...common,
        "_curvature_validate_reference",
        "_curvature_measure_edge",
        ...(plan.source.scopeFields.length > 0
          ? ["_CadDocumentContext", "_curvature_unique_reference"]
          : ["_CadDocumentContext", "_curvature_edge_reference"]),
      ];
    case "sketch":
      return [
        ...common,
        "_curvature_validate_reference",
        "_curvature_measure_sketch_curve",
        ...(plan.source.scopeFields.length > 0
          ? ["_CadDocumentContext", "_curvature_unique_reference"]
          : ["_CadDocumentContext", "_curvature_sketch_reference"]),
      ];
    case "nurbs":
      return [
        ...common,
        "_curvature_validate_nurbs",
        "_curvature_measure_nurbs",
        "_CadDocumentContext",
      ];
  }
};

const buildScopedResolverLines = (
  source: Exclude<CurvatureSourceMode, { kind: "nurbs" }>
): string[] => {
  const lines = ["def _resolve_curvature_reference():"];
  if (source.scopeFields.includes("component")) {
    if (source.componentIsRoot) {
      lines.push("    component = design.rootComponent");
    } else {
      lines.push(
        '    component_data = _cad_cast("dict[str, object]", curve_ref["component"])',
        '    component_token = _cad_cast("str", component_data["token"])',
        "    component_candidates = [",
        "        entity",
        "        for entity in design.findEntityByToken(component_token)",
        "        if isinstance(entity, adsk.fusion.Component)",
        "    ]",
        '    component = _cad_cast("adsk.fusion.Component", _curvature_unique_reference(component_candidates, "Component token"))'
      );
    }
  }
  if (source.scopeFields.includes("occurrence")) {
    lines.push(
      '    occurrence_data = _cad_cast("dict[str, object]", curve_ref["occurrence"])',
      '    occurrence_token = _cad_cast("str", occurrence_data["token"])',
      "    occurrence_candidates = [",
      "        entity",
      "        for entity in design.findEntityByToken(occurrence_token)",
      "        if isinstance(entity, adsk.fusion.Occurrence)",
      "    ]"
    );
    if (source.occurrenceHasPath) {
      lines.push(
        '    occurrence_path = _cad_cast("str", occurrence_data["path"])',
        "    native_occurrences = [entity.nativeObject or entity for entity in occurrence_candidates]",
        "    all_occurrences = design.rootComponent.allOccurrences",
        '    path_candidates: list["adsk.fusion.Occurrence"] = []',
        "    for index in range(all_occurrences.count):",
        "        candidate = all_occurrences.item(index)",
        "        if candidate.fullPathName == occurrence_path and (candidate.nativeObject or candidate) in native_occurrences:",
        "            path_candidates.append(candidate)",
        "    occurrence_candidates = path_candidates"
      );
    }
    lines.push(
      '    occurrence = _cad_cast("adsk.fusion.Occurrence", _curvature_unique_reference(occurrence_candidates, "Occurrence token"))'
    );
    if (source.scopeFields.includes("component")) {
      lines.push(
        "    if occurrence.component != component:",
        '        raise ValueError("Component and occurrence contexts disagree")'
      );
    } else {
      lines.push("    component = occurrence.component");
    }
  }
  if (source.kind === "edge") {
    lines.push(
      '    curve_token = _cad_cast("str", curve_ref["token"])',
      "    curve_candidates = [",
      "        entity",
      "        for entity in design.findEntityByToken(curve_token)",
      "        if isinstance(entity, adsk.fusion.BRepEdge)",
      "    ]",
      '    curve = _cad_cast("adsk.fusion.BRepEdge", _curvature_unique_reference(curve_candidates, "Edge token"))',
      "    if curve.body.parentComponent != component:",
      '        raise ValueError("Edge does not belong to the requested component")'
    );
    if (source.scopeFields.includes("occurrence")) {
      lines.push(
        "    if curve.assemblyContext != occurrence:",
        "        native = curve.nativeObject or curve",
        '        proxy: "adsk.fusion.BRepEdge | None" = native.createForAssemblyContext(occurrence)',
        "        if not proxy:",
        '            raise ValueError("Could not create edge occurrence proxy")',
        "        curve = proxy"
      );
    }
  } else {
    lines.push(
      '    curve_token = _cad_cast("str", curve_ref["token"])',
      "    curve_candidates = [",
      "        entity",
      "        for entity in design.findEntityByToken(curve_token)",
      "        if isinstance(entity, adsk.fusion.SketchCurve)",
      "    ]",
      '    curve = _cad_cast("adsk.fusion.SketchCurve", _curvature_unique_reference(curve_candidates, "Sketch curve token"))'
    );
    if (
      source.referenceKind !== "sketchCurve" &&
      source.referenceKind !== "SketchCurve"
    ) {
      lines.push(
        '    actual_kind = curve.objectType.split("::")[-1]',
        `    if actual_kind != ${JSON.stringify(source.referenceKind)}:`,
        `        raise ValueError("Expected ${source.referenceKind}, got %s" % actual_kind)`
      );
    }
    lines.push(
      "    if curve.parentSketch.parentComponent != component:",
      '        raise ValueError("Sketch curve does not belong to the requested component")'
    );
    if (source.scopeFields.includes("occurrence")) {
      lines.push(
        '    curve_context = getattr(curve, "assemblyContext", None)',
        "    if curve_context and curve_context != occurrence:",
        '        raise ValueError("Sketch curve proxy context does not match the requested occurrence")'
      );
    }
  }
  lines.push("    return curve");
  return lines;
};

const buildWrapper = (input: CadMethodBuildInput): string => {
  const { plan, document } = planParts(input);
  const sourceJson = JSON.stringify(JSON.stringify(input.data));
  const lines = [
    `data = _cad_cast("dict[str, object]", json.loads(${sourceJson}))`,
  ];
  if (plan.source.kind === "nurbs") {
    lines.push(
      `source, descriptor, fractions = _curvature_validate_nurbs(data, ${JSON.stringify(plan.units)})`
    );
  } else {
    lines.push(
      `source, curve_ref, fractions = _curvature_validate_reference(data, ${JSON.stringify(plan.units)}, ${JSON.stringify(plan.source.referenceKind)}, ${JSON.stringify(plan.source.scopeFields)})`
    );
    if (plan.source.scopeFields.length > 0)
      lines.push(
        ...buildScopedResolverLines(
          plan.source as Exclude<CurvatureSourceMode, { kind: "nurbs" }>
        )
      );
  }
  lines.push(
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${JSON.stringify(input.document)}`,
    ...document.selectionLines({ app: "app", pin: "document_pin" }),
    'doc = _cad_document_cast("adsk.core.Document", doc)',
    "design = _cad_document_design(doc)"
  );
  if (plan.source.kind === "nurbs") {
    lines.push(
      "ctx = _CadDocumentContext(doc, design)",
      "ctx.assert_identity()",
      `_result = _curvature_measure_nurbs(source, descriptor, fractions, ${JSON.stringify(plan.units)}, ${plan.unitToCm}, ctx, design)`
    );
  } else {
    let resolver: string;
    lines.push(
      "ctx = _CadDocumentContext(doc, design)",
      "ctx.assert_identity()"
    );
    if (plan.source.scopeFields.length > 0) {
      resolver = "_resolve_curvature_reference()";
      lines.push("curve = _resolve_curvature_reference()");
    } else {
      resolver =
        plan.source.kind === "edge"
          ? "_curvature_edge_reference"
          : "_curvature_sketch_reference";
      lines.push(`curve = ${resolver}(ctx, curve_ref)`);
      resolver = `${resolver}(ctx, curve_ref)`;
    }
    if (plan.source.kind === "edge") {
      lines.push(
        `_result = _curvature_measure_edge(source, curve, fractions, ${JSON.stringify(plan.units)}, ${plan.unitToCm}, ctx.assert_identity)`
      );
      lines.push(
        "ctx.assert_identity()",
        `curve_check = ${resolver}`,
        'if curve_check != curve: raise RuntimeError("Curve reference changed during curvature sampling")',
        "ctx.assert_identity()"
      );
    } else {
      lines.push(
        `_result = _curvature_measure_sketch_curve(source, curve, fractions, ${JSON.stringify(plan.units)}, ${plan.unitToCm}, ctx.assert_identity)`
      );
      lines.push(
        "ctx.assert_identity()",
        `curve_check = ${resolver}`,
        'if curve_check != curve: raise RuntimeError("Curve reference changed during curvature sampling")',
        "ctx.assert_identity()"
      );
    }
  }
  lines.push("print(json.dumps(_result, allow_nan=False))", "");
  return ["import adsk.core", ...lines].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "measure.curvature-samples",
  resultMode: "none",
  activateDocument: false,
  roots: (input) => [
    ...documentPinPlan(input).roots,
    "_cad_document_design",
    ...sourceRoots(buildPlan(input)),
  ],
  conditions: (input) => documentPinPlan(input).conditions,
  definitions: sourceDefinitions,
  sources: methodSources,
  selectSourcePlan: (input) => {
    const parts = planParts(input);
    return {
      definitions: parts.definitions,
      sources: parts.sources,
    };
  },
  typeCheckSources: (input) => planParts(input).typeCheckSources,
  buildWrapper,
};
