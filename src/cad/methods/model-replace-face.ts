import type { DocumentPin, JsonValue } from "../../contracts";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/model-replace-face.py";
const documentSymbols = new Set([
  "_cad_document_cast",
  "_cad_document_fusion",
  "_cad_document_design",
]);

type ReplaceFaceReference = {
  readonly kind: "face" | "body";
  readonly token: string;
};

type ReplaceFaceInput = {
  readonly faces: readonly ReplaceFaceReference[];
  readonly replacement: ReplaceFaceReference;
  readonly name?: string;
};

const record = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const exactKeys = (
  value: { readonly [key: string]: JsonValue },
  keys: readonly string[]
): boolean =>
  Object.keys(value).length === keys.length &&
  Object.keys(value).every((key) => keys.includes(key));

const reference = (
  value: JsonValue | undefined,
  kind: ReplaceFaceReference["kind"],
  label: string
): ReplaceFaceReference => {
  if (
    value === undefined ||
    !record(value) ||
    !exactKeys(value, ["kind", "token"]) ||
    value["kind"] !== kind ||
    typeof value["token"] !== "string" ||
    !value["token"].trim()
  )
    throw new Error(`${label} must be an exact native ${kind} token reference`);
  return { kind, token: value["token"] };
};

const replaceFaceInput = (data: JsonValue): ReplaceFaceInput => {
  if (
    !record(data) ||
    !Object.keys(data).every((key) =>
      [
        "schemaVersion",
        "faces",
        "replacement",
        "tangentChain",
        "name",
      ].includes(key)
    ) ||
    data["schemaVersion"] !== 1
  )
    throw new Error("model.replace-face requires schemaVersion 1");

  if (data["tangentChain"] !== undefined && data["tangentChain"] !== false)
    throw new Error("model.replace-face v1 requires tangentChain false");

  const rawFaces = data["faces"];
  if (!Array.isArray(rawFaces) || rawFaces.length === 0)
    throw new Error("model.replace-face requires at least one source face");
  const faces = rawFaces.map((face, index) =>
    reference(face, "face", `faces[${index}]`)
  );
  if (new Set(faces.map(({ token }) => token)).size !== faces.length)
    throw new Error("model.replace-face faces must be distinct");

  const replacement = reference(data["replacement"], "body", "replacement");
  const name = data["name"];
  if (name !== undefined && (typeof name !== "string" || !name.trim()))
    throw new Error("model.replace-face name must be a nonempty string");

  return {
    faces,
    replacement,
    ...(name === undefined ? {} : { name }),
  };
};

const assertTargetPin = (document: DocumentPin): string => {
  if (typeof document.creationId !== "string" || !document.creationId.trim())
    throw new Error("model.replace-face requires a creationId-pinned document");
  return document.creationId;
};

const definitions: readonly CadSourceDefinition[] = [
  ...cadDocumentDefinitions.filter(({ symbol }) => documentSymbols.has(symbol)),
  {
    symbol: "_replace_face_core",
    sourceId: "model.replace-face.core",
    dependencies: [],
  },
  {
    symbol: "_replace_face_resolve_token",
    sourceId: "model.replace-face.resolve-token",
    dependencies: [],
  },
  {
    symbol: "_replace_face_reference",
    sourceId: "model.replace-face.reference",
    dependencies: [],
  },
  {
    symbol: "_replace_face_health",
    sourceId: "model.replace-face.health",
    dependencies: [{ symbol: "_cad_document_fusion" }],
  },
  {
    symbol: "_replace_face_name_available",
    sourceId: "model.replace-face.name-available",
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_model_replace_face",
    sourceId: "model.replace-face.handler",
    dependencies: [
      { symbol: "_cad_document_cast" },
      { symbol: "_replace_face_core" },
      { symbol: "_replace_face_resolve_token" },
      { symbol: "_replace_face_reference" },
      { symbol: "_replace_face_health" },
      { symbol: "_replace_face_name_available", when: "replaceFaceNamed" },
    ],
  },
];

const sources: readonly CadSourceReference[] = [
  ...cadDocumentSources.filter(({ symbol }) => documentSymbols.has(symbol)),
  {
    id: "model.replace-face.core",
    filename,
    symbol: "_replace_face_core",
    importName: "adsk.core",
  },
  {
    id: "model.replace-face.resolve-token",
    filename,
    symbol: "_replace_face_resolve_token",
  },
  {
    id: "model.replace-face.reference",
    filename,
    symbol: "_replace_face_reference",
  },
  {
    id: "model.replace-face.health",
    filename,
    symbol: "_replace_face_health",
  },
  {
    id: "model.replace-face.name-available",
    filename,
    symbol: "_replace_face_name_available",
  },
  {
    id: "model.replace-face.handler",
    filename,
    symbol: "_model_replace_face",
  },
];

const typeCheckSources = cadDocumentTypingSources.filter(({ symbol }) =>
  ["_CAD_PROTOCOL", "_CadProducts", "Callable"].includes(symbol)
);

const parsedInput = (input: CadMethodBuildInput) => {
  assertTargetPin(input.document);
  return replaceFaceInput(input.data);
};

export const cadMethod: CadMethodModule = {
  operation: "model.replace-face",
  resultMode: "capture",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: (input) => {
    parsedInput(input);
    return ["_model_replace_face", "_cad_document_design"];
  },
  conditions: (input) => ({
    replaceFaceNamed: parsedInput(input).name !== undefined,
  }),
  definitions,
  sources,
  selectSourcePlan: (input) => {
    const { name } = parsedInput(input);
    return {
      definitions,
      sources: sources.map((source) =>
        source.id === "model.replace-face.handler" && name === undefined
          ? { ...source, nullArguments: ["name"] }
          : source
      ),
    };
  },
  typeCheckSources,
  buildWrapper: (input) => {
    const { faces, replacement, name } = parsedInput(input);
    const document = input.document;
    const creationId = assertTargetPin(document);
    const pinLiteral = JSON.stringify({ ...document, creationId });
    const faceLiteral = JSON.stringify(faces);
    const replacementLiteral = JSON.stringify(replacement);
    const nameArgument = name === undefined ? "" : `, ${JSON.stringify(name)}`;
    const dataFileChecks = [
      ...(document.fileId === undefined
        ? []
        : [
            'data_file = _cad_document_cast("_replace_face_core.DataFile | None", doc.dataFile)',
            "if data_file is None or data_file.id != pin['fileId']:",
            '    raise RuntimeError("Pinned document file id changed")',
          ]),
      ...(document.version === undefined
        ? []
        : [
            'data_file = _cad_document_cast("_replace_face_core.DataFile | None", doc.dataFile)',
            "if data_file is None or data_file.versionNumber != pin['version']:",
            '    raise RuntimeError("Pinned document version changed")',
          ]),
    ];
    const postReadbackChecks = [
      "if not doc.isValid or doc.name != pin['name']:",
      '    raise RuntimeError("Pinned document identity changed after replace-face")',
      "if doc.creationId != pin['creationId']:",
      '    raise RuntimeError("Pinned document creation id changed after replace-face")',
      ...(document.fileId === undefined
        ? []
        : [
            'data_file = _cad_document_cast("_replace_face_core.DataFile | None", doc.dataFile)',
            "if data_file is None or data_file.id != pin['fileId']:",
            '    raise RuntimeError("Pinned document file id changed after replace-face")',
          ]),
      ...(document.version === undefined
        ? []
        : [
            'data_file = _cad_document_cast("_replace_face_core.DataFile | None", doc.dataFile)',
            "if data_file is None or data_file.versionNumber != pin['version']:",
            '    raise RuntimeError("Pinned document version changed after replace-face")',
          ]),
      "if design.parentDocument != doc:",
      '    raise RuntimeError("Design no longer belongs to the pinned document")',
    ];

    return [
      "import json",
      `pin = ${pinLiteral}`,
      'doc = _cad_document_cast("_replace_face_core.Document", globals()["__swarm_document__"])',
      "if not doc.isValid or doc.name != pin['name']:",
      '    raise RuntimeError("Pinned document identity changed")',
      "if doc.creationId != pin['creationId']:",
      '    raise RuntimeError("Pinned document creation id changed")',
      ...dataFileChecks,
      "design = _cad_document_design(doc)",
      "if design.parentDocument != doc:",
      '    raise RuntimeError("Design no longer belongs to the pinned document")',
      `_report = _model_replace_face(doc, design, ${faceLiteral}, ${replacementLiteral}${nameArgument})`,
      "try:",
      ...postReadbackChecks.map((line) => `    ${line}`),
      "except Exception as error:",
      '    _report["status"] = "partial" if _report["featureRef"] is not None else "unknown"',
      '    _report_failures = _cad_document_cast("list[dict[str, str]]", _report.get("failures", []))',
      '    _report_failures.append({"stage": "document-readback", "message": str(error)})',
      '    _report["failures"] = _report_failures',
      "print(json.dumps(_report, allow_nan=False))",
      "",
    ].join("\n");
  },
};
