from typing import TYPE_CHECKING as _ANIMATION_INSPECT_TYPE_CHECKING


if _ANIMATION_INSPECT_TYPE_CHECKING:
    import adsk.core
    import adsk.fusion


def _animation_inspect(
    document: "adsk.core.Document",
    index: int,
) -> dict[str, object]:
    design = cast(
        "adsk.fusion.Design | None",
        getattr(adsk.fusion.Design, "cast")(
            document.products.itemByProductType("DesignProductType")
        ),
    )
    if design is None:
        raise ValueError(
            "Document has no Fusion Design product: " + document.name
        )
    manager = cast(
        "adsk.fusion.AnimationManager | None",
        getattr(design, "animationManager", None),
    )
    if manager is None:
        raise ValueError("Installed API does not expose Design.animationManager")
    if not manager.isAnimationWorkspaceActive:
        raise ValueError(
            "Storyboard access requires an active Animation workspace; "
            "run animation.workspace with confirm:true explicitly, then retry"
        )
    try:
        boards = manager.storyboards
    except RuntimeError as error:
        if "assetRoot" not in str(error):
            raise
        raise RuntimeError(
            "Storyboard data is not initialized (assetRoot); run animation.workspace "
            "with confirm:true explicitly, then retry. " + str(error)
        ) from error

    if index >= boards.count:
        raise ValueError("Storyboard index out of range; relist storyboards")
    board = cast("adsk.fusion.Storyboard | None", boards.item(index))
    if board is None:
        raise RuntimeError(
            "Read storyboard failed; inspect the document for partial changes"
        )

    descriptor = getattr(type(board), "playheadPosition", None)
    return {
        "ref": {"document": document.creationId, "index": index},
        "isActive": getattr(board, "isActive", None),
        "end": getattr(board, "end", None),
        "playheadPosition": getattr(board, "playheadPosition", None),
        "isInPlayMode": getattr(board, "isInPlayMode", None),
        "methods": {
            name: callable(getattr(board, name, None))
            for name in ("activate", "play")
        },
        "seekExposed": isinstance(descriptor, property)
        and descriptor.fset is not None,
        "limitations": _ANIMATION_LIMITATIONS,
    }
