from pathlib import Path


def _cad_readonly_input_path(value: object, key: str) -> Path:
    if not isinstance(value, str) or not value.strip():
        raise ValueError(key + " must be a nonempty absolute Fusion-machine path")
    path = Path(value)
    if not path.is_absolute():
        raise ValueError(
            "Use an absolute path on the machine running Fusion; the integrator maps client paths"
        )
    return path


def _cad_readonly_input_file(path: Path) -> None:
    if not path.is_file():
        raise ValueError(
            "Input file does not exist on the machine running Fusion: " + str(path)
        )


def _cad_readonly_input_suffix_check(
    path: Path, suffixes: tuple[str, ...]
) -> None:
    if path.suffix.lower() not in suffixes:
        raise ValueError("Expected extension: " + ", ".join(suffixes))


def _cad_readonly_input_suffix(path: Path, suffixes: tuple[str, ...]) -> None:
    if suffixes:
        _cad_readonly_input_suffix_check(path, suffixes)


def _cad_file_metadata_size(path: Path, size: int) -> dict[str, object]:
    return {
        "path": str(path),
        "exists": True,
        "bytes": size,
        "pathHost": "machine running Fusion",
        "geometryVerified": False,
    }


def _cad_file_metadata(path: Path) -> dict[str, object]:
    """Return metadata for a path already validated as a regular input file."""
    file_stat = path.stat()
    return _cad_file_metadata_size(path, file_stat.st_size)
