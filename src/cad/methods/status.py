def _cad_status(document: object, design: object) -> dict[str, object]:
    root = _cad_document_cast(object, getattr(design, "rootComponent"))
    components = _cad_document_cast(object, getattr(design, "allComponents"))
    component_count = _cad_document_cast(int, getattr(components, "count"))
    component_at = _cad_document_cast(
        "Callable[[int], object]", getattr(components, "item")
    )
    body_definitions = 0
    sketch_definitions = 0
    feature_definitions = 0
    for index in range(component_count):
        component = component_at(index)
        bodies = _cad_document_cast(object, getattr(component, "bRepBodies"))
        body_definitions += _cad_document_cast(int, getattr(bodies, "count"))
        sketches = _cad_document_cast(object, getattr(component, "sketches"))
        sketch_definitions += _cad_document_cast(int, getattr(sketches, "count"))
        features = _cad_document_cast(object, getattr(component, "features"))
        feature_definitions += _cad_document_cast(int, getattr(features, "count"))

    occurrences = _cad_document_cast(
        object, getattr(root, "allOccurrences")
    )
    timeline = _cad_document_cast(object, getattr(design, "timeline"))
    health = _cad_root_history_health_measure(
        root,
        _cad_root_history_health_items(timeline),
        _cad_document_fusion.FeatureHealthStates,
    )
    parameters = _cad_document_cast(object, getattr(design, "allParameters"))
    issues = [
        row
        for row in health
        if not row.get("duplicate")
        and (
            row["state"] != "HealthyFeatureHealthState"
            or row["rolledBack"]
        )
    ]
    return {
        "document": {
            "name": _cad_document_cast(str, getattr(document, "name")),
            "isModified": _cad_document_cast(
                bool, getattr(document, "isModified")
            ),
        },
        "counts": {
            "componentDefinitions": component_count,
            "occurrences": _cad_document_cast(
                int, getattr(occurrences, "count")
            ),
            "bodyDefinitions": body_definitions,
            "sketchDefinitions": sketch_definitions,
            "featureDefinitions": feature_definitions,
            "parameters": _cad_document_cast(
                int, getattr(parameters, "count")
            ),
            "timelineItems": len(health),
        },
        "issues": issues,
        "observedHealth": "issues" if issues else "noReportedIssues",
        "acceptance": "notEvaluated",
        "limitations": [
            "Pure observation; no activation or recompute. Cached health may be stale.",
            "Definition counts are not assembly instance quantities. Snapshot is not full topology or a geometry equivalence proof.",
        ],
    }
