def checkpoint_inspect(path_value: str) -> dict[str, object]:
    path = _cad_readonly_input_path(path_value, "path")
    _cad_readonly_input_suffix_check(path, (".f3d",))
    _cad_readonly_input_file(path)
    file_stat = path.stat()
    metadata = _cad_file_metadata_size(path, file_stat.st_size)
    metadata["modifiedUnix"] = file_stat.st_mtime
    metadata["limitations"] = [
        "File metadata only; archive contents and geometry are not inspected."
    ]
    return metadata
