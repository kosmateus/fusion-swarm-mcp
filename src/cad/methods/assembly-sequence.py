from collections import deque as _assembly_sequence_deque


def _assembly_sequence_dependencies(
    value: object, parts: list[str]
) -> list[tuple[str, str]]:
    if not isinstance(value, list):
        raise ValueError(
            "dependencies must be an array of [prerequisite, dependent] pairs"
        )
    dependencies = _cad_document_cast(list[object], value)
    edges: list[tuple[str, str]] = []
    for dependency in dependencies:
        if not isinstance(dependency, (list, tuple)):
            raise ValueError(
                "dependencies must be [prerequisite, dependent] pairs"
            )
        pair = _cad_document_cast(
            list[object] | tuple[object, ...], dependency
        )
        if len(pair) != 2:
            raise ValueError(
                "dependencies must be [prerequisite, dependent] pairs"
            )
        prerequisite, dependent = pair
        if prerequisite not in parts or dependent not in parts:
            raise ValueError(
                "dependency references an unknown part: %s -> %s"
                % (prerequisite, dependent)
            )
        edges.append(
            (
                _cad_document_cast(str, prerequisite),
                _cad_document_cast(str, dependent),
            )
        )
    return edges


def _assembly_sequence_media(
    value: object, parts: list[str]
) -> list[dict[str, object]]:
    if not isinstance(value, list):
        raise ValueError("disconnectedMedia must be an array")
    media = _cad_document_cast(list[object], value)
    media_names: set[object] = set()
    media_items: list[dict[str, object]] = []
    for item in media:
        if not isinstance(item, dict) or "name" not in item or "connects" not in item:
            raise ValueError("disconnectedMedia entries require name and connects")
        media_object = _cad_document_cast(dict[str, object], item)
        if media_object["name"] in media_names:
            raise ValueError(
                "duplicate media name: "
                + _cad_document_cast(str, media_object["name"])
            )
        media_names.add(media_object["name"])
        connects = media_object["connects"]
        if not isinstance(connects, (list, tuple)):
            raise ValueError("media connects must reference two known parts")
        connection_parts = _cad_document_cast(
            list[object] | tuple[object, ...], connects
        )
        if len(connection_parts) != 2 or any(
            connecting_part not in parts for connecting_part in connection_parts
        ):
            raise ValueError("media connects must reference two known parts")
        media_items.append(media_object)
    return media_items


def _assembly_sequence_service_states(
    value: object, parts: list[str]
) -> dict[str, list[object]]:
    if not isinstance(value, list):
        raise ValueError("serviceStates must be an array")
    service = _cad_document_cast(list[object], value)
    service_by_part: dict[str, list[object]] = {}
    for service_item in service:
        if (
            not isinstance(service_item, dict)
            or "part" not in service_item
            or "requires" not in service_item
        ):
            raise ValueError("serviceStates entries require part and requires")
        service_object = _cad_document_cast(dict[str, object], service_item)
        part = _cad_document_cast(str, service_object["part"])
        if part not in parts:
            raise ValueError("serviceStates references unknown part: " + part)
        if part in service_by_part:
            raise ValueError("duplicate serviceStates for part: " + part)
        requires = service_object["requires"]
        if not isinstance(requires, list) or not requires:
            raise ValueError("serviceStates requires must be a nonempty array")
        service_by_part[part] = _cad_document_cast(list[object], requires)
    return service_by_part


def _assembly_sequence_service_states_validate(
    value: object, parts: list[str]
) -> None:
    if not isinstance(value, list):
        raise ValueError("serviceStates must be an array")
    service = _cad_document_cast(list[object], value)
    seen_parts: set[str] = set()
    for service_item in service:
        if (
            not isinstance(service_item, dict)
            or "part" not in service_item
            or "requires" not in service_item
        ):
            raise ValueError("serviceStates entries require part and requires")
        service_object = _cad_document_cast(dict[str, object], service_item)
        part = _cad_document_cast(str, service_object["part"])
        if part not in parts:
            raise ValueError("serviceStates references unknown part: " + part)
        if part in seen_parts:
            raise ValueError("duplicate serviceStates for part: " + part)
        seen_parts.add(part)
        requires = service_object["requires"]
        if not isinstance(requires, list) or not requires:
            raise ValueError("serviceStates requires must be a nonempty array")


def _assembly_sequence_phases(
    value: object, parts: list[str]
) -> dict[str, object]:
    if not isinstance(value, list):
        raise ValueError("phases must be an array")
    phases = _cad_document_cast(list[object], value)
    phase_assignments: dict[str, object] = {}
    for phase in phases:
        if (
            not isinstance(phase, dict)
            or "name" not in phase
            or "parts" not in phase
        ):
            raise ValueError("phases entries require name and parts")
        phase_object = _cad_document_cast(dict[str, object], phase)
        phase_parts = _cad_document_cast(list[object], phase_object["parts"])
        for phase_part in phase_parts:
            if phase_part not in parts:
                raise ValueError(
                    "phase references unknown part: "
                    + _cad_document_cast(str, phase_part)
                )
            part = _cad_document_cast(str, phase_part)
            if part in phase_assignments:
                raise ValueError("part assigned to more than one phase: " + part)
            phase_assignments[part] = phase_object["name"]
    return phase_assignments


def _assembly_sequence_order(
    parts: list[str], edges: list[tuple[str, str]]
) -> tuple[list[str], list[str], dict[str, list[str]], list[str]]:
    adjacency: dict[str, list[str]] = {part: [] for part in parts}
    indegree = {part: 0 for part in parts}
    for prerequisite, dependent in edges:
        adjacency[prerequisite].append(dependent)
        indegree[dependent] += 1
    queue = _assembly_sequence_deque(
        part for part in parts if indegree[part] == 0
    )
    order: list[str] = []
    while queue:
        part = queue.popleft()
        order.append(part)
        for next_part in adjacency[part]:
            indegree[next_part] -= 1
            if indegree[next_part] == 0:
                queue.append(next_part)
    cycles = sorted(part for part in parts if indegree[part] > 0)
    blockers = {
        part: [
            prerequisite
            for prerequisite, dependent in edges
            if dependent == part
        ]
        for part in parts
    }
    disassembly_order = list(reversed(order)) if not cycles else list(order)
    return order, cycles, blockers, disassembly_order
