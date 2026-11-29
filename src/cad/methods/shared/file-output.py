def _cad_output_regular_target(path: "Path") -> None:
    if not path.parent.is_dir():
        raise ValueError("Output parent directory must already exist on the Fusion machine")
    if path.is_symlink() or (path.exists() and not path.is_file()):
        raise ValueError("Output must be a regular file, not a directory or symbolic link")


def _cad_output_require_missing(path: "Path", message: str) -> None:
    if path.exists():
        raise ValueError(message)
