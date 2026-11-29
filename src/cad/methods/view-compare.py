"""Return ordered metadata for an existing pair of image files."""


def view_compare(data: dict[str, object]) -> dict[str, object]:
    missing = {"left", "right"} - data.keys()
    unsupported = data.keys() - {"left", "right", "mode"}
    if missing or unsupported:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unsupported))
        )
    if data.get("mode", "pair") != "pair":
        raise ValueError(
            "Overlay compositing is not provided by the Fusion API; "
            "use mode pair and composite returned images externally"
        )

    suffixes = (".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff")
    paths: list[Path] = []
    for key in ("left", "right"):
        path = _cad_readonly_input_path(data[key], key)
        _cad_readonly_input_suffix(path, suffixes)
        _cad_readonly_input_file(path)
        paths.append(path)
    images = [_cad_file_metadata(path) for path in paths]

    return {
        "mode": "pair",
        "images": images,
        "metricVerification": False,
        "limitations": [
            "Visual pairing only; no registration, pixel overlay, dimensions, "
            "or geometric comparison."
        ],
    }
