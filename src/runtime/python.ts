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
  typeCheckPrelude?: string
): Readonly<{
  code: string;
  admissionCode: string;
  sourceHash: string;
  wireHash: string;
}> => {
  if (documentBinding !== undefined && activateDocument)
    throw new TypeError("documentBinding requires activateDocument: false");
  if (typeCheckPrelude !== undefined && !typeCheckPrelude.trim())
    throw new TypeError("typeCheckPrelude must be nonempty");
  const sourceHash = createHash("sha256").update(code, "utf8").digest("hex");
  const buildSource = (callerCode: string): string => {
    const returnValue =
      resultMode === "none"
        ? "None"
        : 'str(_swarm_scope["_mcp_result"]) if _swarm_scope.get("_mcp_result") is not None else None';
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
    const postExecution = activateDocument
      ? `if _swarm_document.isValid and _swarm_document.creationId != ${JSON.stringify(document.creationId)}:
    raise ValueError("DOCUMENT_IDENTITY_MISMATCH")`
      : "_swarm_assert_target()";
    const validityCheck = activateDocument
      ? ""
      : '    if not _swarm_document.isValid:\n        raise ValueError("DOCUMENT_IDENTITY_MISMATCH")\n';
    const documents = activateDocument
      ? "_swarm_app = adsk.core.Application.get()\n_swarm_documents = _swarm_app.documents"
      : "_swarm_documents = adsk.core.Application.get().documents";
    const receipt = `_swarm_json.dumps({"swarmSourceHash": ${JSON.stringify(sourceHash)}, "pid": _swarm_os.getpid(), "document": {"name": ${JSON.stringify(document.name)}, "creationId": ${JSON.stringify(document.creationId)}}, "returnValue": ${returnValue}})`;
    // Result coercion/serialization can execute caller-controlled callbacks.
    // Check the background target only after that work, before publishing success.
    const completion = activateDocument
      ? `${postExecution}\n_mcp_result = ${receipt}`
      : `_swarm_result = ${receipt}\n${postExecution}\n_mcp_result = _swarm_result`;
    return `import adsk.core
import os as _swarm_os
import json as _swarm_json

${documents}
_swarm_matches = [
    _swarm_candidate
    for i in range(_swarm_documents.count)
    if (_swarm_candidate := _swarm_documents.item(i)).name == ${JSON.stringify(document.name)}
    and _swarm_candidate.creationId == ${JSON.stringify(document.creationId)}
]
if len(_swarm_matches) != 1:
    raise ValueError("DOCUMENT_IDENTITY_MISMATCH")
_swarm_document = _swarm_matches[0]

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
${validityCheck}    if _swarm_document.name != ${JSON.stringify(document.name)} or _swarm_document.creationId != ${JSON.stringify(document.creationId)}:
        raise ValueError("DOCUMENT_IDENTITY_MISMATCH")
${document.fileId === undefined ? "" : "    _swarm_assert_file(_swarm_document.dataFile)\n"}
_swarm_assert_target()
${activation}${scopeDeclaration}exec(compile(${JSON.stringify(callerCode)}, "<swarm-caller>", "exec"), ${scope})
${completion}
`;
  };
  const source = buildSource(code);
  const admissionCode =
    typeCheckPrelude === undefined
      ? source
      : buildSource(`${typeCheckPrelude.trimEnd()}\n${code}`);
  return Object.freeze({
    code: source,
    admissionCode,
    sourceHash,
    wireHash: createHash("sha256").update(source, "utf8").digest("hex"),
  });
};
