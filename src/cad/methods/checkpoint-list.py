from typing import cast


def checkpoint_list(data: object) -> dict[str, object]:
    if not isinstance(data, dict):
        raise ValueError("checkpoint.list data must be an object")
    inputs = cast("dict[str, object]", data)
    missing = {"directory"} - inputs.keys()
    unsupported = inputs.keys() - {"directory"}
    if missing or unsupported:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unsupported))
        )

    directory = inputs["directory"]
    if not isinstance(directory, str):
        raise ValueError(
            "directory must exist on the Fusion machine and be absolute"
        )
    path = Path(directory)
    if not path.is_absolute() or not path.is_dir():
        raise ValueError(
            "directory must exist on the Fusion machine and be absolute"
        )

    candidates = [
        entry
        for entry in sorted(path.iterdir())
        if entry.is_file() and entry.suffix.lower() == ".f3d"
    ]
    return {
        "checkpoints": [
            _cad_file_metadata_size(candidate, candidate.stat().st_size)
            for candidate in candidates
        ],
        "limitations": [
            "Lists local F3D candidates, not authenticated provenance or cloud versions."
        ],
    }
