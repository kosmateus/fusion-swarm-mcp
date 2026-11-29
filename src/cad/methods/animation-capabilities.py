_ANIMATION_LIMITATIONS = [
    "No exposed stable action-creation interface or video publishing in this supported SDK profile.",
    "Storyboard refs use document creationId and zero-based index, not name/id properties.",
    "Indices are not persistent after reorder, insertion or deletion; relist before use.",
    "Playback returns started, not completed; no stop method is assumed.",
]


def _animation_capabilities(
    design: "_cad_document_fusion.Design", creation_id: str
) -> dict[str, object]:
    manager = getattr(design, "animationManager", None)
    manager_type = _cad_document_cast(
        "type[_cad_document_fusion.AnimationManager] | type[None]", type(manager)
    )
    descriptor = getattr(manager_type, "storyboards", None)
    exposed = isinstance(descriptor, property) and descriptor.fget is not None
    boards_type = getattr(_cad_document_fusion, "Storyboards", None)
    return {
        "available": manager is not None,
        "profile": "stable-distributed",
        "workspaceActive": getattr(manager, "isAnimationWorkspaceActive", None),
        "listAvailable": exposed and callable(getattr(boards_type, "item", None)),
        "createAvailable": exposed and callable(getattr(boards_type, "add", None)),
        "workspaceActivationAvailable": callable(
            getattr(manager_type, "activateAnimationWorkspace", None)
        ),
        "collectionAccess": "notChecked",
        "count": None,
        "actionCreation": False,
        "videoPublish": False,
        "stop": False,
        "limitations": _ANIMATION_LIMITATIONS,
        "nativeExamples": [
            {"operation": "animation.list", "data": {}},
            {
                "operation": "animation.create",
                "data": {"confirm": True, "clean": True, "activate": True},
            },
            {
                "operation": "animation.seek",
                "data": {
                    "confirm": True,
                    "seconds": 0,
                    "storyboard": {"document": creation_id, "index": 0},
                },
            },
        ],
    }
