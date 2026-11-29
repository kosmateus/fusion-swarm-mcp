def checkpoint_inspect(path_value: str) -> dict[str, object]:
    path = _cad_readonly_input_path(path_value, "path")
    _cad_readonly_input_suffix_check(path, (".f3d",))
    _cad_readonly_input_file(path)
    metadata = _cad_file_metadata(path)
    metadata["modifiedUnix"] = path.stat().st_mtime
    metadata["limitations"] = [
        "File metadata only; archive contents and geometry are not inspected."
    ]
    return metadata
