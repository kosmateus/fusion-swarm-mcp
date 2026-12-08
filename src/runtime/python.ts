import { createHash } from "node:crypto";
import type { DocumentPin, ExecuteRequest, ResultMode } from "../contracts";

/** Literal caller unit stays intact, including future imports and its own globals.
 * The admission checker analyzes both the wrapper and the literal compile unit. */
export const preparePinnedPython = (
  code: string,
  document: DocumentPin,
  resultMode: ResultMode = "capture",
  activateDocument = true,
  documentBinding?: ExecuteRequest["documentBinding"],
  quarantinedCreationIds: readonly string[] = [],
  typeCheckPrelude?: string
) => {
  if (typeCheckPrelude !== undefined && !typeCheckPrelude.trim())
    throw new TypeError("typeCheckPrelude must be nonempty");
  if (documentBinding !== undefined && activateDocument)
    throw new TypeError("documentBinding requires activateDocument: false");
  const sourceHash = createHash("sha256").update(code, "utf8").digest("hex");
  const returnValue =
    resultMode === "none"
      ? "None"
      : 'str(_swarm_scope["_mcp_result"]) if _swarm_scope.get("_mcp_result") is not None else None';
  const fileOnlyPin = document.creationId === undefined;
  if (fileOnlyPin && document.fileId === undefined)
    throw new TypeError("file-only document pin requires fileId");
  if (
    quarantinedCreationIds.length > 0 &&
    (!fileOnlyPin ||
      quarantinedCreationIds.some(
        (id) =>
          typeof id !== "string" ||
          id.length === 0 ||
          id.length > 256 ||
          /\s/.test(id) ||
          id.startsWith("-")
      ))
  )
    throw new TypeError(
      "quarantine exclusions require file-only pins and exact creation IDs"
    );
  const quarantineGuard =
    quarantinedCreationIds.length === 0
      ? ""
      : `if _swarm_resolved_creation_id in (${[
          ...new Set(quarantinedCreationIds),
        ]
          .sort()
          .map((id) => JSON.stringify(id))
          .join(", ")},):
    raise ValueError("DOCUMENT_QUARANTINED")
`;
  const identityFilters = fileOnlyPin
    ? [
        `    if (_swarm_candidate := _swarm_documents.item(i)).name == ${JSON.stringify(document.name)}`,
        `    and getattr(${document.version === undefined ? "_swarm_candidate.dataFile" : "_swarm_candidate_file := _swarm_candidate.dataFile"}, "id", None) == ${JSON.stringify(document.fileId)}`,
        ...(document.version === undefined
          ? []
          : [
              `    and getattr(_swarm_candidate_file, "versionNumber", None) == ${document.version}`,
            ]),
      ].join("\n")
    : `    if (_swarm_candidate := _swarm_documents.item(i)).name == ${JSON.stringify(document.name)}
    and _swarm_candidate.creationId == ${JSON.stringify(document.creationId)}`;
  const identityChecks = fileOnlyPin
    ? `_swarm_document.name != ${JSON.stringify(document.name)} or _swarm_document.creationId != _swarm_resolved_creation_id`
    : `_swarm_document.name != ${JSON.stringify(document.name)} or _swarm_document.creationId != ${JSON.stringify(document.creationId)}`;
  const receiptIdentity = [
    `"name": ${JSON.stringify(document.name)}`,
    fileOnlyPin
      ? '"creationId": _swarm_resolved_creation_id'
      : `"creationId": ${JSON.stringify(document.creationId)}`,
    ...(document.fileId === undefined || !fileOnlyPin
      ? []
      : [`"fileId": ${JSON.stringify(document.fileId)}`]),
    ...(document.version === undefined || !fileOnlyPin
      ? []
      : [`"version": ${document.version}`]),
  ].join(", ");
  const initialScope =
    documentBinding === undefined
      ? '{"__name__": "__main__"}'
      : '{"__name__": "__main__", "__swarm_document__": _swarm_document}';
  const scopeDeclaration =
    resultMode === "none"
      ? ""
      : `_swarm_scope: dict[str, object] = ${initialScope}\n`;
  const scope = resultMode === "none" ? initialScope : "_swarm_scope";
  const activation = activateDocument
    ? `if _swarm_app.activeDocument != _swarm_document:
    if not _swarm_document.activate():
        raise ValueError("DOCUMENT_ACTIVATION_FAILED")
_swarm_assert_target()
if _swarm_app.activeDocument != _swarm_document:
    raise ValueError("DOCUMENT_ACTIVATION_MISMATCH")
`
    : "";
  const stableTarget = fileOnlyPin || !activateDocument;
  const postExecution = stableTarget
    ? "_swarm_assert_target()"
    : `if _swarm_document.isValid and _swarm_document.creationId != ${JSON.stringify(document.creationId)}:
    raise ValueError("DOCUMENT_IDENTITY_MISMATCH")`;
  const validityCheck = stableTarget
    ? '    if not _swarm_document.isValid:\n        raise ValueError("DOCUMENT_IDENTITY_MISMATCH")\n'
    : "";
  const documents = activateDocument
    ? "_swarm_app = adsk.core.Application.get()\n_swarm_documents = _swarm_app.documents"
    : "_swarm_documents = adsk.core.Application.get().documents";
  const receipt = `_swarm_json.dumps({"swarmSourceHash": ${JSON.stringify(sourceHash)}, "pid": _swarm_os.getpid(), "document": {${receiptIdentity}}, "returnValue": ${returnValue}})`;
  // Result coercion/serialization can execute caller-controlled callbacks.
  // Check the stable target only after that work, before publishing success.
  const completion = stableTarget
    ? `_swarm_result = ${receipt}\n${postExecution}\n_mcp_result = _swarm_result`
    : `${postExecution}\n_mcp_result = ${receipt}`;
  const buildSource = (callerSource: string) => `import adsk.core
import os as _swarm_os
import json as _swarm_json

${documents}
_swarm_matches = [
    _swarm_candidate
    for i in range(_swarm_documents.count)
${identityFilters}
]
if len(_swarm_matches) != 1:
    raise ValueError("DOCUMENT_IDENTITY_MISMATCH")
_swarm_document = _swarm_matches[0]
${
  fileOnlyPin
    ? `_swarm_resolved_creation_id = _swarm_document.creationId
if (
    not _swarm_resolved_creation_id
    or len(_swarm_resolved_creation_id) > 256
    or any(character.isspace() for character in _swarm_resolved_creation_id)
    or _swarm_resolved_creation_id.startswith("-")
):
    raise ValueError("DOCUMENT_IDENTITY_MISMATCH")
${quarantineGuard}
`
    : ""
}
${
  document.fileId === undefined
    ? ""
    : `def _swarm_assert_file(_swarm_file: adsk.core.DataFile | None) -> None:
    if _swarm_file is None or _swarm_file.id != ${JSON.stringify(document.fileId)}:
        raise ValueError("DOCUMENT_FILE_MISMATCH")
${
  document.version === undefined
    ? ""
    : `    if _swarm_file.versionNumber != ${document.version}:
        raise ValueError("DOCUMENT_VERSION_MISMATCH")
`
}
`
}
def _swarm_assert_target() -> None:
${validityCheck}    if ${identityChecks}:
        raise ValueError("DOCUMENT_IDENTITY_MISMATCH")
${document.fileId === undefined ? "" : "    _swarm_assert_file(_swarm_document.dataFile)\n"}
_swarm_assert_target()
${activation}${scopeDeclaration}exec(compile(${JSON.stringify(callerSource)}, "<swarm-caller>", "exec"), ${scope})
${completion}
`;
  const source = buildSource(code);
  return Object.freeze({
    code: source,
    admissionCode:
      typeCheckPrelude === undefined
        ? source
        : buildSource(`${typeCheckPrelude}\n${code}`),
    sourceHash,
    wireHash: createHash("sha256").update(source, "utf8").digest("hex"),
  });
};

/** Wrap application-target source without inventing a document selection. */
export const prepareApplicationPython = (
  code: string,
  operation: string,
  requestId: string,
  typeCheckPrelude?: string
) => {
  if (typeCheckPrelude !== undefined && !typeCheckPrelude.trim())
    throw new TypeError("typeCheckPrelude must be nonempty");
  const sourceHash = createHash("sha256").update(code, "utf8").digest("hex");
  const buildSource = (callerSource: string) => `import adsk.core
import os as _swarm_os
import json as _swarm_json

_swarm_application = adsk.core.Application.get()
_swarm_scope: dict[str, object] = {"__name__": "__main__"}
exec(compile(${JSON.stringify(callerSource)}, "<swarm-application-caller>", "exec"), _swarm_scope)
_swarm_value = _swarm_scope.get("_mcp_result")
_swarm_return_value = str(_swarm_value) if _swarm_value is not None else None
if adsk.core.Application.get() is not _swarm_application:
    raise ValueError("APPLICATION_IDENTITY_MISMATCH")
_mcp_result = _swarm_json.dumps({
    "swarmSourceHash": ${JSON.stringify(sourceHash)},
    "pid": _swarm_os.getpid(),
    "operation": ${JSON.stringify(operation)},
    "requestId": ${JSON.stringify(requestId)},
    "returnValue": _swarm_return_value,
}, allow_nan=False)
`;
  const source = buildSource(code);
  return Object.freeze({
    code: source,
    admissionCode: buildSource(
      typeCheckPrelude === undefined ? code : `${typeCheckPrelude}\n${code}`
    ),
    sourceHash,
    wireHash: createHash("sha256").update(source, "utf8").digest("hex"),
  });
};
