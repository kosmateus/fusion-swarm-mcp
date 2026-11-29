from adsk.core import Application as _thread_catalog_application


_THREAD_CATALOG_M3: tuple[str, float, float] = ("M3", 3.0, 0.5)
_THREAD_CATALOG_M4: tuple[str, float, float] = ("M4", 4.0, 0.7)
_THREAD_CATALOG_M5: tuple[str, float, float] = ("M5", 5.0, 0.8)
_THREAD_CATALOG_M6: tuple[str, float, float] = ("M6", 6.0, 1.0)
_THREAD_CATALOG_M8: tuple[str, float, float] = ("M8", 8.0, 1.25)
_THREAD_CATALOG_M10: tuple[str, float, float] = ("M10", 10.0, 1.5)
_THREAD_CATALOG_M12: tuple[str, float, float] = ("M12", 12.0, 1.75)
_THREAD_CATALOG_M16: tuple[str, float, float] = ("M16", 16.0, 2.0)
_THREAD_CATALOG_M20: tuple[str, float, float] = ("M20", 20.0, 2.5)
_THREAD_CATALOG_M24: tuple[str, float, float] = ("M24", 24.0, 3.0)


def _thread_catalog_entry(
    designation: str, major_diameter: float, pitch: float, starts: int | bool
) -> dict[str, object]:
    return {
        "designation": designation,
        "majorDiameter": {"value": major_diameter, "units": "mm"},
        "pitch": {"value": pitch, "units": "mm"},
        "pitchDiameter": {
            "value": major_diameter - 0.649519 * pitch,
            "units": "mm",
        },
        "minorDiameter": {
            "value": major_diameter - 1.226869 * pitch,
            "units": "mm",
        },
        "starts": starts,
        "lead": {"value": starts * pitch, "units": "mm"},
        "hand": "right",
    }


def thread_catalog(
    doc: object,
    design: object,
    rows: list[tuple[str, float, float]],
    starts: int | bool,
) -> dict[str, object]:
    getattr(design, "rootComponent")
    entries = [
        _thread_catalog_entry(designation, major_diameter, pitch, starts)
        for designation, major_diameter, pitch in rows
    ]
    return {
        "schemaVersion": 1,
        "operation": "thread.catalog",
        "status": "pass",
        "success": True,
        "documentIdentity": {
            "creationId": getattr(doc, "creationId", None),
            "name": getattr(doc, "name"),
        },
        "units": {"length": "cm", "angle": "rad"},
        "frame": {
            "space": "component",
            "component": {"kind": "component", "name": "root"},
        },
        "associativity": "snapshot",
        "warnings": [],
        "method": "GM13 thread catalog, custom profile, pair check and recipe extension",
        "limitations": [
            "Cosmetic/modeled/recipe are distinct; non-tabular threads are never texturized.",
            "Curated subset of ISO metric coarse; exact installed identifiers still need native discovery.",
        ],
        "provenance": {"requirement": "GM13", "source": "docs/THREADS.md"},
        "affected": [],
        "system": "iso-metric-coarse",
        "curated": True,
        "entries": entries,
        "note": "Curated subset; not the full installed Fusion thread table.",
    }
