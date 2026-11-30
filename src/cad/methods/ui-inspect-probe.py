from typing import TYPE_CHECKING as _UI_INSPECT_TYPE_CHECKING

if _UI_INSPECT_TYPE_CHECKING:
    import adsk.core
    __swarm_document__: adsk.core.Document


def _ui_inspect_sdk_probe() -> dict[str, object]:
    import os

    app = adsk.core.Application.get()
    document = __swarm_document__
    evidence: list[str] = []
    identity: dict[str, object] = {}
    try:
        identity["name"] = document.name
        identity["creationId"] = document.creationId
    except Exception as exc:
        evidence.append("documentIdentity:" + type(exc).__name__)
    try:
        data_file = document.dataFile
        identity["fileId"] = data_file.id if data_file else None
    except Exception as exc:
        identity["fileId"] = None
        evidence.append("fileId:" + type(exc).__name__)
    try:
        identity["isSaved"] = bool(document.isSaved)
        identity["isModified"] = bool(document.isModified)
        identity["isActive"] = document == app.activeDocument
    except Exception as exc:
        evidence.append("documentState:" + type(exc).__name__)

    command: dict[str, object] | None = None
    try:
        command_id = app.userInterface.activeCommand
        if command_id:
            definition = app.userInterface.commandDefinitions.itemById(command_id)
            command = {
                "id": command_id,
                "isNative": bool(definition.isNative) if definition else None,
                "name": definition.name if definition else None,
            }
    except Exception as exc:
        evidence.append("activeCommand:" + type(exc).__name__)

    try:
        fusion_version = str(app.version)
    except Exception as exc:
        fusion_version = None
        evidence.append("fusionVersion:" + type(exc).__name__)
    return {
        "status": "unavailable" if evidence else "resolved",
        "unavailableEvidence": evidence,
        "identity": identity,
        "processId": os.getpid(),
        "activeCommand": command,
        "fusionVersion": fusion_version,
    }
