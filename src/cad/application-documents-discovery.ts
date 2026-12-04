import { createHash } from "node:crypto";
import type { ApplicationDocumentsDiscoveryInput } from "../contracts";

const requestMarker = "__FMCAD_DISCOVERY_REQUEST_ID__";
const sourceMarker = "__FMCAD_DISCOVERY_SOURCE_HASH__";

const template = `import adsk.core
import json as _discovery_json
import os as _discovery_os
from typing import TYPE_CHECKING

_discovery_request_id = ${JSON.stringify(requestMarker)}
_discovery_source_hash = ${JSON.stringify(sourceMarker)}
_discovery_app = adsk.core.Application.get()
_discovery_documents = _discovery_app.documents
_discovery_initial_count = _discovery_documents.count
if TYPE_CHECKING:
    _discovery_rows: list[dict[str, object]]
    _discovery_row: dict[str, object]
_discovery_rows = []

for _discovery_index in range(_discovery_initial_count):
    _discovery_document = _discovery_documents.item(_discovery_index)
    if not _discovery_document.isValid:
        raise ValueError("APPLICATION_DOCUMENT_CHANGED")
    _discovery_name = _discovery_document.name
    _discovery_creation_id = _discovery_document.creationId
    if (
        not _discovery_name
        or not _discovery_creation_id
        or len(_discovery_creation_id) > 256
        or any(character.isspace() for character in _discovery_creation_id)
        or _discovery_creation_id.startswith("-")
    ):
        raise ValueError("APPLICATION_DOCUMENT_IDENTITY_UNAVAILABLE")
    _discovery_row = {
        "name": _discovery_name,
        "creationId": _discovery_creation_id,
    }
    if _discovery_document.isSaved:
        try:
            _discovery_file = _discovery_document.dataFile
        except RuntimeError as _discovery_error:
            if "Failed to get temporary file" not in str(_discovery_error):
                raise
            _discovery_file = None
        if _discovery_file is not None:
            _discovery_file_id = _discovery_file.id
            if (
                _discovery_file_id
                and not any(character.isspace() for character in _discovery_file_id)
                and not _discovery_file_id.startswith("-")
            ):
                _discovery_row["fileId"] = _discovery_file_id
                _discovery_version = _discovery_file.versionNumber
                if _discovery_version > 0:
                    _discovery_row["version"] = _discovery_version
    if (
        not _discovery_document.isValid
        or _discovery_document.name != _discovery_name
        or _discovery_document.creationId != _discovery_creation_id
    ):
        raise ValueError("APPLICATION_DOCUMENT_CHANGED")
    _discovery_rows.append(_discovery_row)

if _discovery_documents.count != _discovery_initial_count:
    raise ValueError("APPLICATION_DOCUMENT_SET_CHANGED")
for _discovery_index in range(_discovery_initial_count):
    _discovery_document = _discovery_documents.item(_discovery_index)
    _discovery_row = _discovery_rows[_discovery_index]
    if (
        not _discovery_document.isValid
        or _discovery_document.name != _discovery_row["name"]
        or _discovery_document.creationId != _discovery_row["creationId"]
    ):
        raise ValueError("APPLICATION_DOCUMENT_SET_CHANGED")

globals()["_mcp_result"] = _discovery_json.dumps({
    "schema": "fmcad.application-documents.v1",
    "requestId": _discovery_request_id,
    "sourceHash": _discovery_source_hash,
    "pid": _discovery_os.getpid(),
    "documents": _discovery_rows,
}, allow_nan=False)
`;

const digest = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

/** Compiles the single application-scoped read; the caller supplies no Python. */
export const prepareApplicationDocumentsDiscovery = (
  input: ApplicationDocumentsDiscoveryInput
) => {
  const sourceHash = digest(template);
  const code = template
    .replace(JSON.stringify(sourceMarker), JSON.stringify(sourceHash))
    .replace(JSON.stringify(requestMarker), () =>
      JSON.stringify(input.requestId)
    );
  return Object.freeze({
    code,
    sourceHash,
    wireHash: digest(code),
  });
};
