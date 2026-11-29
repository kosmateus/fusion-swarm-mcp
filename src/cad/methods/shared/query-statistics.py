_ENTITY_STAT_EXTRACTORS: dict[str, "Callable[[JsonRecord], int | float | None]"] = {}


def _entity_stat_metric(
        key: str
        ) -> "Callable[[Callable[[JsonRecord], int | float | None]], Callable[[JsonRecord], int | float | None]]":
    def register(
            extractor: "Callable[[JsonRecord], int | float | None]"
            ) -> "Callable[[JsonRecord], int | float | None]":
        _ENTITY_STAT_EXTRACTORS[key] = extractor
        return extractor
    return register


def _entity_metric_stats(
        values: "Sequence[int | float | None]", units: str
        ) -> dict[str, int | float | str | None]:
    known = [value for value in values if value is not None]
    return {'count': len(known), 'missing': len(values) - len(known), 'units': units,
            'min': min(known) if known else None, 'max': max(known) if known else None,
            'sum': sum(known) if known else None, 'mean': sum(known) / len(known) if known else None}


def _entity_stat_quantity(row: "JsonRecord", key: str) -> int | float | None:
    value = row.get(key)
    if value is None:
        return None
    return _entity_quantity(value, key)['value']


@_entity_stat_metric('radius')
def _entity_stat_radius(row: "JsonRecord") -> int | float | None:
    return _entity_geometry(row.get('geometry')).get('radius')


@_entity_stat_metric('length')
def _entity_stat_length(row: "JsonRecord") -> int | float | None:
    return _entity_stat_quantity(row, 'length')


@_entity_stat_metric('area')
def _entity_stat_area(row: "JsonRecord") -> int | float | None:
    return _entity_stat_quantity(row, 'area')


@_entity_stat_metric('volume')
def _entity_stat_volume(row: "JsonRecord") -> int | float | None:
    return _entity_stat_quantity(row, 'volume')


def _entity_statistics(rows: "Sequence[JsonRecord]") -> "JsonRecord":
    result: JsonRecord = {}
    for key, units in (('radius', 'cm'), ('length', 'cm'), ('area', 'cm^2'), ('volume', 'cm^3')):
        extract = _ENTITY_STAT_EXTRACTORS.get(key)
        values = [extract(row) if extract is not None else None for row in rows]
        result[key] = _entity_metric_stats(values, units)
    return result
