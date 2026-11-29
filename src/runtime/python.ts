import { createHash } from "node:crypto";
import type { DocumentPin, ResultMode } from "../contracts";

/** Literal caller unit stays intact, including future imports and its own globals.
 * The admission checker analyzes both the wrapper and the literal compile unit. */
export const preparePinnedPython = (
  code: string,
  document: DocumentPin,
  resultMode: ResultMode = "capture"
) => {
  const sourceHash = createHash("sha256").update(code, "utf8").digest("hex");
  const returnValue =
    resultMode === "none"
      ? "None"
      : 'str(_swarm_scope["_mcp_result"]) if _swarm_scope.get("_mcp_result") is not None else None';
  const fileOnlyPin = document.creationId === undefined;
  if (fileOnlyPin && document.fileId === undefined)
    throw new TypeError("file-only document pin requires fileId");
  const identityFilters = fileOnlyPin
    ? [
        `    if _swarm_documents.item(i).name == ${JSON.stringify(document.name)}`,
        `    and getattr(_swarm_documents.item(i).dataFile, "id", None) == ${JSON.stringify(document.fileId)}`,
        ...(document.version === undefined
          ? []
          : [
              `    and getattr(_swarm_documents.item(i).dataFile, "versionNumber", None) == ${document.version}`,
            ]),
      ].join("\n")
    : `    if _swarm_documents.item(i).name == ${JSON.stringify(document.name)}
    and _swarm_documents.item(i).creationId == ${JSON.stringify(document.creationId)}`;
  const identityChecks = fileOnlyPin
    ? `_swarm_document.name != ${JSON.stringify(document.name)} or _swarm_document.creationId != _swarm_resolved_creation_id`
    : `_swarm_document.name != ${JSON.stringify(document.name)} or _swarm_document.creationId != ${JSON.stringify(document.creationId)}`;
  const receiptIdentity = [
    `"name": ${JSON.stringify(document.name)}`,
    fileOnlyPin
      ? '"creationId": _swarm_resolved_creation_id'
      : `"creationId": ${JSON.stringify(document.creationId)}`,
    ...(document.fileId === undefined
      ? []
      : [`"fileId": ${JSON.stringify(document.fileId)}`]),
    ...(document.version === undefined
      ? []
      : [`"version": ${document.version}`]),
  ].join(", ");
  const afterExecute = fileOnlyPin
    ? `if not _swarm_document.isValid:
    raise ValueError("DOCUMENT_IDENTITY_MISMATCH")
_swarm_assert_target()`
    : `if _swarm_document.isValid and _swarm_document.creationId != ${JSON.stringify(document.creationId)}:
    raise ValueError("DOCUMENT_IDENTITY_MISMATCH")${
      document.fileId === undefined ? "" : "\n_swarm_assert_target()"
    }`;
  const source = `import adsk.core
import os as _swarm_os
import json as _swarm_json

_swarm_app = adsk.core.Application.get()
_swarm_documents = _swarm_app.documents
_swarm_matches = [
    _swarm_documents.item(i)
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
    not _swarm_resolved_creation_id.strip()
    or len(_swarm_resolved_creation_id) > 256
    or any(character.isspace() for character in _swarm_resolved_creation_id)
    or _swarm_resolved_creation_id.startswith("-")
):
    raise ValueError("DOCUMENT_IDENTITY_MISMATCH")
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
    if ${identityChecks}:
        raise ValueError("DOCUMENT_IDENTITY_MISMATCH")
${document.fileId === undefined ? "" : "    _swarm_assert_file(_swarm_document.dataFile)\n"}
_swarm_assert_target()
if _swarm_app.activeDocument != _swarm_document:
    if not _swarm_document.activate():
        raise ValueError("DOCUMENT_ACTIVATION_FAILED")
_swarm_assert_target()
if _swarm_app.activeDocument != _swarm_document:
    raise ValueError("DOCUMENT_ACTIVATION_MISMATCH")
_swarm_scope: dict[str, object] = {"__name__": "__main__"}
exec(compile(${JSON.stringify(code)}, "<swarm-caller>", "exec"), _swarm_scope)
${afterExecute}
_mcp_result = _swarm_json.dumps({"swarmSourceHash": ${JSON.stringify(sourceHash)}, "pid": _swarm_os.getpid(), "document": {${receiptIdentity}}, "returnValue": ${returnValue}})
`;
  return Object.freeze({
    code: source,
    sourceHash,
    wireHash: createHash("sha256").update(source, "utf8").digest("hex"),
  });
};
