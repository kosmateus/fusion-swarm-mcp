import adsk.core
import adsk.fusion
from collections.abc import Mapping
from typing import TYPE_CHECKING


if TYPE_CHECKING:
    from typing import Protocol

    class _CadOccurrenceDescriptionInput(Protocol):
        @property
        def objectType(self) -> str: ...
        @property
        def isValid(self) -> object: ...
        @property
        def isVisible(self) -> object: ...
        @property
        def boundingBox(self) -> adsk.core.BoundingBox3D | None: ...
        @property
        def transform2(self) -> adsk.core.Matrix3D | None: ...


def _cad_entity_native_occurrence_snapshot(
        occurrence: '_CadOccurrenceDescriptionInput', reference: 'Mapping[str, object]'
        ) -> 'dict[str, object]':
    object_type = occurrence.objectType
    if object_type != 'adsk::fusion::Occurrence':
        raise ValueError('Occurrence description shape changed')
    result = dict(reference)
    result['objectType'] = object_type
    if not hasattr(occurrence, 'isValid'):
        raise ValueError('Occurrence description shape changed')
    valid = occurrence.isValid
    if valid is not None and type(valid) is not bool:
        raise ValueError('Occurrence description shape changed')
    result['isValid'] = valid
    if not hasattr(occurrence, 'isVisible'):
        raise ValueError('Occurrence description shape changed')
    visible = occurrence.isVisible
    if visible is not None and type(visible) is not bool:
        raise ValueError('Occurrence description shape changed')
    result['isVisible'] = visible
    for key in ('isSolid', 'isSuppressed', 'errorOrWarningMessage'):
        if hasattr(occurrence, key):
            raise ValueError('Occurrence description shape changed')
    if hasattr(occurrence, 'healthState'):
        raise ValueError('Occurrence description shape changed')
    if not hasattr(occurrence, 'boundingBox'):
        raise ValueError('Occurrence description shape changed')
    bounds = occurrence.boundingBox
    if bounds is None:
        result['boundingBox'] = None
    else:
        if bounds.objectType != 'adsk::core::BoundingBox3D':
            raise ValueError('Occurrence bounding box shape changed')
        minimum = bounds.minPoint
        minimum_coordinates = [float(minimum.x), float(minimum.y), float(minimum.z)]
        maximum = bounds.maxPoint
        result['boundingBox'] = {
            'min': minimum_coordinates,
            'max': [float(maximum.x), float(maximum.y), float(maximum.z)],
            'units': 'cm',
        }
    if hasattr(occurrence, 'geometry'):
        raise ValueError('Occurrence description shape changed')
    for key in ('area', 'volume', 'length'):
        if hasattr(occurrence, key):
            raise ValueError('Occurrence description shape changed')
    transform = occurrence.transform2
    if transform is None:
        result['transform'] = None
    else:
        if transform.objectType != 'adsk::core::Matrix3D':
            raise ValueError('Occurrence transform shape changed')
        result['transform'] = {
            'type': 'Matrix3D',
            'matrix': list(transform.asArray()),
        }
    return result
