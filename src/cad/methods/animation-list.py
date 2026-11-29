def _animation_storyboard_row(
    creation_id: str,
    board: "_cad_document_fusion.Storyboard",
    index: int,
) -> dict[str, object]:
    descriptor = _cad_document_cast(
        "property | None", getattr(type(board), "playheadPosition", None)
    )
    return {
        "ref": {"document": creation_id, "index": index},
        "isActive": getattr(board, "isActive", None),
        "end": getattr(board, "end", None),
        "playheadPosition": getattr(board, "playheadPosition", None),
        "isInPlayMode": getattr(board, "isInPlayMode", None),
        "methods": {
            name: callable(getattr(board, name, None))
            for name in ("activate", "play")
        },
        "seekExposed": descriptor is not None and descriptor.fset is not None,
    }


def _animation_list(
    design: "_cad_document_fusion.Design", creation_id: str
) -> dict[str, object]:
    manager = _cad_document_cast(
        "_cad_document_fusion.AnimationManager | None",
        getattr(design, "animationManager", None),
    )
    if manager is None:
        raise ValueError("Installed API does not expose Design.animationManager")
    if not manager.isAnimationWorkspaceActive:
        raise ValueError(
            "Storyboard access requires an active Animation workspace; run "
            "animation.workspace with confirm:true explicitly, then retry "
            "(mutating operations also accept activate:true)"
        )
    try:
        storyboards = manager.storyboards
    except RuntimeError as error:
        if "assetRoot" not in str(error):
            raise
        raise RuntimeError(
            "Storyboard data is not initialized (assetRoot); run "
            "animation.workspace with confirm:true explicitly, then retry. "
            + str(error)
        ) from error
    return {
        "storyboards": [
            _animation_storyboard_row(creation_id, storyboards.item(index), index)
            for index in range(storyboards.count)
        ],
        "limitations": _ANIMATION_LIMITATIONS,
    }
