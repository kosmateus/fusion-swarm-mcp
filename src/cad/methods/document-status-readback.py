def _document_readback_status() -> dict[str, object]:
    doc = __swarm_document__
    saved = doc.isSaved
    file = doc.dataFile if saved else None
    folder = file.parentFolder if file else None
    project = folder.parentProject if folder else None
    return {
        "creationId": doc.creationId,
        "saved": saved,
        "modified": doc.isModified,
        "fileId": file.id if file else None,
        "version": getattr(file, "versionNumber", None),
        "isComplete": getattr(file, "isComplete", None),
        "projectId": project.id if project else None,
    }
