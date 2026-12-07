import { createHash } from "node:crypto";
import type { JsonValue } from "../contracts";
import { decodeCloudFileInspectInput } from "../contracts";
import type {
  CloudFileInspectField,
  CloudFileInspectInput,
} from "../contracts";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
  CadSourcePlan,
} from "./types";
import { preparePythonArtifact } from "../python/artifact";
import { prepareRegisteredCadSources } from "./source-registry";

const filename = "src/cad/cloud-file-inspect.py";
const sourceId = (symbol: string) => `cloud.file.inspect.${symbol}`;

const definitions: readonly CadSourceDefinition[] = [
  { symbol: "adsk", sourceId: sourceId("adsk-core"), dependencies: [] },
  {
    symbol: "_cloud_file_snapshot",
    sourceId: sourceId("snapshot"),
    dependencies: [{ symbol: "adsk" }],
  },
  {
    symbol: "_cloud_file_select_version",
    sourceId: sourceId("select-version"),
    dependencies: [{ symbol: "adsk" }],
  },
  {
    symbol: "_cloud_file_latest",
    sourceId: sourceId("latest"),
    dependencies: [{ symbol: "adsk" }, { symbol: "_cloud_file_snapshot" }],
  },
  {
    symbol: "_cloud_file_reference_rows",
    sourceId: sourceId("reference-rows"),
    dependencies: [{ symbol: "adsk" }, { symbol: "_cloud_file_snapshot" }],
  },
  {
    symbol: "_cloud_file_parent_references",
    sourceId: sourceId("parent-references"),
    dependencies: [
      { symbol: "adsk" },
      { symbol: "_cloud_file_reference_rows" },
    ],
  },
  {
    symbol: "_cloud_file_child_references",
    sourceId: sourceId("child-references"),
    dependencies: [
      { symbol: "adsk" },
      { symbol: "_cloud_file_reference_rows" },
    ],
  },
  {
    symbol: "_cloud_file_error",
    sourceId: sourceId("error"),
    dependencies: [],
  },
];

const sources: readonly CadSourceReference[] = [
  {
    id: sourceId("adsk-core"),
    filename,
    symbol: "adsk",
    importName: "adsk.core",
  },
  ...[
    ["snapshot", "_cloud_file_snapshot"],
    ["select-version", "_cloud_file_select_version"],
    ["latest", "_cloud_file_latest"],
    ["reference-rows", "_cloud_file_reference_rows"],
    ["parent-references", "_cloud_file_parent_references"],
    ["child-references", "_cloud_file_child_references"],
    ["error", "_cloud_file_error"],
  ].map(([id, symbol]) => ({
    id: sourceId(id!),
    filename,
    symbol: symbol!,
  })),
];

const adskTyping: readonly CadSourceReference[] = [
  {
    id: sourceId("adsk-core-type"),
    filename,
    symbol: "adsk",
    importName: "adsk.core",
    typeOnly: true,
  },
];

const objectValue = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const readData = (value: JsonValue): CloudFileInspectInput => {
  if (!objectValue(value))
    throw new TypeError("cloud.file.inspect data must be an object");
  return decodeCloudFileInspectInput({
    requestId: "cloud-file-inspect-compile",
    ...value,
  });
};

const symbolsFor = (data: CloudFileInspectInput): readonly string[] => [
  "_cloud_file_snapshot",
  ...(data.version === undefined ? [] : ["_cloud_file_select_version"]),
  ...(data.fields.includes("latest")
    ? ["_cloud_file_latest", "_cloud_file_error"]
    : []),
  ...(data.fields.includes("parents")
    ? ["_cloud_file_parent_references", "_cloud_file_error"]
    : []),
  ...(data.fields.includes("children")
    ? ["_cloud_file_child_references", "_cloud_file_error"]
    : []),
];

const encoded = (value: string): string => JSON.stringify(value);

const optionalReadLines = (
  field: CloudFileInspectField,
  helper: string,
  data: CloudFileInspectInput
): string[] => {
  if (field === "latest") {
    return [
      "try:",
      `    _cloud_latest_value = ${helper}(selected_file, file_id, project_id, selected_version)`,
      '    cloud_result["latest"] = {"status": "available", "value": _cloud_latest_value}',
      "except Exception as cloud_error:",
      "    cloud_error_value = _cloud_file_error(cloud_error)",
      '    cloud_result["latest"] = {"status": "error", "error": cloud_error_value}',
      '    cloud_error_row: dict[str, str] = {"field": "latest"}',
      "    cloud_error_row.update(cloud_error_value)",
      "    cloud_errors.append(cloud_error_row)",
      '    cloud_result["complete"] = False',
    ];
  }
  const key = field;
  const local = field === "parents" ? "parent" : "child";
  const errorValue = `${local}_error_value`;
  const errorRow = `${local}_error_row`;
  return [
    "try:",
    `    ${local}_rows, ${local}_truncated = ${helper}(selected_file, ${data.maxReferences})`,
    `    ${local}_group: dict[str, object] = {"status": "available", "value": ${local}_rows}`,
    `    if ${local}_truncated:`,
    `        ${local}_group["truncated"] = True`,
    '        cloud_result["complete"] = False',
    `    cloud_result[${encoded(key)}] = ${local}_group`,
    "except Exception as cloud_error:",
    `    ${errorValue} = _cloud_file_error(cloud_error)`,
    `    cloud_result[${encoded(key)}] = {"status": "error", "error": ${errorValue}}`,
    `    ${errorRow}: dict[str, str] = {"field": ${encoded(key)}}`,
    `    ${errorRow}.update(${errorValue})`,
    `    cloud_errors.append(${errorRow})`,
    '    cloud_result["complete"] = False',
  ];
};

const buildWrapperForInput = (input: CloudFileInspectInput): string => {
  const lines = [
    "from datetime import datetime, timezone",
    "app = adsk.core.Application.get()",
    `file_id = ${encoded(input.fileId)}`,
    `project_id = ${encoded(input.projectId)}`,
    "observed_at = datetime.now(timezone.utc).isoformat()",
    "cloud_file = app.data.findFileById(file_id)",
    'if not getattr(cloud_file, "isValid", False):',
    '    raise ValueError("DATA_FILE_NOT_FOUND")',
    "if cloud_file.id != file_id:",
    '    raise ValueError("DATA_FILE_IDENTITY_MISMATCH")',
    "if cloud_file.parentFolder.parentProject.id != project_id:",
    '    raise ValueError("DATA_FILE_PROJECT_MISMATCH")',
  ];
  if (input.version === undefined) {
    lines.push("selected_file = cloud_file");
  } else {
    lines.push(
      `selected_file = _cloud_file_select_version(cloud_file, ${input.version}, file_id, project_id)`
    );
  }
  lines.push(
    "cloud_result = _cloud_file_snapshot(selected_file)",
    "selected_version = selected_file.versionNumber",
    "if (",
    '    cloud_result["fileId"] != file_id',
    '    or cloud_result["projectId"] != project_id',
    ...(input.version === undefined
      ? []
      : [`    or selected_version != ${input.version}`]),
    "):",
    '    raise ValueError("DATA_FILE_IDENTITY_MISMATCH")',
    "cloud_errors: list[dict[str, str]] = []",
    "cloud_result.update({",
    `    "versionSelection": ${encoded(input.version === undefined ? "observed" : "exact")},`,
    '    "observedAt": observed_at,',
    '    "complete": True,',
    '    "errors": cloud_errors,',
    "})"
  );
  if (input.fields.includes("latest"))
    lines.push(...optionalReadLines("latest", "_cloud_file_latest", input));
  if (input.fields.includes("parents"))
    lines.push(
      ...optionalReadLines("parents", "_cloud_file_parent_references", input)
    );
  if (input.fields.includes("children"))
    lines.push(
      ...optionalReadLines("children", "_cloud_file_child_references", input)
    );
  lines.push(
    "if (",
    "    not selected_file.isValid",
    "    or selected_file.id != file_id",
    "    or selected_file.parentFolder.parentProject.id != project_id",
    "    or selected_file.versionNumber != selected_version",
    "):",
    '    raise ValueError("DATA_FILE_CHANGED_DURING_INSPECTION")',
    "_cloud_file_result = cloud_result",
    ""
  );
  return lines.join("\n");
};

const buildWrapper = ({ data }: CadMethodBuildInput): string =>
  buildWrapperForInput(readData(data));

export const cloudFileInspectCadMethod: CadMethodModule = {
  operation: "cloud.file.inspect",
  resultMode: "none",
  activateDocument: false,
  roots: ({ data }) => symbolsFor(readData(data)),
  conditions: {},
  definitions,
  sources,
  typeCheckSources: adskTyping,
  buildWrapper,
};

const wrapperUnit = (source: string) => ({
  id: "cad.wrapper",
  filename: "<cad-wrapper>",
  role: "wrapper" as const,
  source,
});

const hash = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

export const prepareCloudFileInspect = (options: {
  readonly sourceRoot: string;
  readonly input: CloudFileInspectInput;
}) => {
  const { input } = options;
  const method = cloudFileInspectCadMethod;
  const wrapper = buildWrapperForInput(input);
  const plan: CadSourcePlan = {
    operation: method.operation,
    roots: symbolsFor(input),
    conditions: {},
    definitions: method.definitions,
    sources: method.sources,
    typeCheckSources: adskTyping,
    buildWrapper: method.buildWrapper,
  };
  const prepared = prepareRegisteredCadSources(
    options.sourceRoot,
    plan,
    wrapper,
    true
  );
  const artifact = preparePythonArtifact([
    ...prepared.sources,
    wrapperUnit(wrapper),
  ]);
  const sourceCode = artifact.script;
  const sourceHash = artifact.sha256;
  const inputHash = hash(JSON.stringify(input));
  const code = [
    sourceCode.trimEnd(),
    "import json as _cloud_file_inspect_envelope_json",
    "import os as _cloud_file_inspect_envelope_os",
    'globals()["_mcp_result"] = _cloud_file_inspect_envelope_json.dumps({',
    '    "schema": "fmcad.cloud-file-inspect.v1",',
    `    "requestId": ${encoded(input.requestId)},`,
    `    "sourceHash": ${encoded(sourceHash)},`,
    `    "inputHash": ${encoded(inputHash)},`,
    '    "pid": _cloud_file_inspect_envelope_os.getpid(),',
    '    "result": _cloud_file_result,',
    "}, allow_nan=False)",
    "",
  ].join("\n");
  return Object.freeze({
    code,
    sourceCode,
    sourceHash,
    inputHash,
    wireHash: hash(code),
    ...(prepared.typeCheckPrelude === undefined
      ? {}
      : { typeCheckPrelude: prepared.typeCheckPrelude }),
  });
};
