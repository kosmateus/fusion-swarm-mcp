"""Read-only reference context extracted from fmcad assets/cad/core.py.

No activation, mutation handlers, unit evaluator, or operation registry.
"""
import json
import math
import re
from collections.abc import Callable, Mapping, Sequence
from typing import TYPE_CHECKING, Literal, Protocol, TypeAlias, TypeVar, cast as _cad_cast, overload as _cad_overload

import adsk.core
import adsk.fusion

JsonValue: TypeAlias = None | bool | int | float | str | Sequence["JsonValue"] | Mapping[str, "JsonValue"]
JsonObject: TypeAlias = dict[str, JsonValue]
JsonRecord: TypeAlias = dict[str, JsonValue]
CadEntity: TypeAlias = adsk.core.Base
_CadItem = TypeVar("_CadItem")
_CadItemCo = TypeVar("_CadItemCo", covariant=True)


class _CadItemCollection(Protocol[_CadItemCo]):
    @property
    def count(self) -> int: ...

    def item(self, index: int, /) -> _CadItemCo: ...


if TYPE_CHECKING:
    class CadContextScopeInterface(Protocol):
        component: 'adsk.fusion.Component'
        occurrence: 'adsk.fusion.Occurrence | None'

        def resolve(
                self, ref: object, kind: str | None = None) -> 'CadEntity': ...

    class CadContextRootInterface(Protocol):
        root: 'adsk.fusion.Component'

    class CadContextDesignInterface(Protocol):
        design: 'adsk.fusion.Design'

    class CadContextProxyInterface(Protocol):
        def proxy(
                self, entity: 'CadEntity',
                occurrence: 'adsk.fusion.Occurrence | None') -> 'CadEntity': ...

    class CadContextEntitiesInterface(Protocol):
        def entities(
                self, kind: str | None = None,
                component: 'adsk.fusion.Component | None' = None,
                occurrence: 'adsk.fusion.Occurrence | None' = None
                ) -> 'Sequence[CadEntity]': ...

    class CadContextProfileSelectionInterface(Protocol):
        def record_profile_selection(
                self, entity: 'adsk.fusion.Profile', index: int) -> None: ...

    class CadContextPhysicalNameInterface(
            CadContextRootInterface, CadContextEntitiesInterface, Protocol):
        pass

    class CadContextProxyNameInterface(
            CadContextRootInterface, CadContextProxyInterface, Protocol):
        pass

    class CadContextNameInterface(
            CadContextProxyNameInterface, CadContextEntitiesInterface, Protocol):
        pass

    class CadContextTokenInterface(
            CadContextRootInterface, Protocol):
        design: 'adsk.fusion.Design'

    class CadContextProfileInterface(
            CadContextProxyInterface, CadContextProfileSelectionInterface, Protocol):
        pass

    class CadContextRuntimeInterface(
            CadContextScopeInterface, CadContextTokenInterface,
            CadContextNameInterface, CadContextProfileInterface, Protocol):
        pass


_CAD_ALIAS_GROUP = 'fmcad.aliases'
_CAD_UNITLESS = 'cm/cm'
_CAD_KINDS = {
    'Component': 'component', 'Occurrence': 'occurrence', 'BRepBody': 'body',
    'BRepFace': 'face', 'BRepEdge': 'edge', 'BRepVertex': 'vertex',
    'Sketch': 'sketch', 'Profile': 'profile', 'ConstructionPlane': 'plane',
    'ConstructionAxis': 'axis', 'ConstructionPoint': 'point', 'SketchPoint': 'point',
    'UserParameter': 'parameter', 'ModelParameter': 'parameter',
}
_CAD_ORIGINS = {'XY': 'xYConstructionPlane', 'XZ': 'xZConstructionPlane',
                'YZ': 'yZConstructionPlane', 'X': 'xConstructionAxis',
                'Y': 'yConstructionAxis', 'Z': 'zConstructionAxis',
                'origin': 'originConstructionPoint'}

def _cad_alias_snapshot(
        root: 'adsk.fusion.Component', name: str) -> 'str | None':
    return getattr(
        root.attributes.itemByName(_CAD_ALIAS_GROUP, name), 'value', None)


def _cad_alias_assert_current(
        root: 'adsk.fusion.Component', name: str, expected: str) -> None:
    if _cad_alias_snapshot(root, name) != expected:
        raise RuntimeError('Entity alias changed after its reference snapshot')


def _cad_alias_assert_absent(
        root: 'adsk.fusion.Component', name: str) -> None:
    if bool(root.attributes.itemByName(_CAD_ALIAS_GROUP, name)):
        raise RuntimeError('Entity alias changed after its reference snapshot')


def _cad_items(collection: '_CadItemCollection[_CadItem] | list[_CadItem] | tuple[_CadItem, ...]') -> 'list[_CadItem]':
    if isinstance(collection, (list, tuple)):
        return list(collection)
    return [collection.item(i) for i in range(collection.count)]


def _cad_entity_candidate_bodies(
        component: 'adsk.fusion.Component'
        ) -> 'list[adsk.fusion.BRepBody]':
    bodies = component.bRepBodies
    return [bodies.item(index) for index in range(bodies.count)]


def _cad_type(entity: 'adsk.core.Base') -> str:
    return entity.objectType.split('::')[-1]


def _cad_kind(entity: 'adsk.core.Base') -> str:
    name = _cad_type(entity)
    return _CAD_KINDS.get(name, 'feature' if name.endswith('Feature') else name)


def _cad_owner(entity: 'CadEntity') -> 'adsk.fusion.Component | None':
    native = _cad_cast('adsk.core.Base', getattr(entity, 'nativeObject', None) or entity)
    kind = _cad_kind(native)
    if kind == 'component':
        return _cad_cast('adsk.fusion.Component', native)
    if kind == 'occurrence':
        return _cad_cast('adsk.fusion.Occurrence', native).component
    if kind in ('plane', 'axis', 'point') and hasattr(native, 'component'):
        return _cad_cast('adsk.fusion.Component', getattr(native, 'component'))
    if hasattr(native, 'parentComponent'):
        return _cad_cast('adsk.fusion.Component', getattr(native, 'parentComponent'))
    if hasattr(native, 'body'):
        body = _cad_cast('adsk.fusion.BRepBody', getattr(native, 'body'))
        return _cad_cast('adsk.fusion.Component', getattr(body, 'parentComponent'))
    parent_sketch = _cad_cast('adsk.fusion.Sketch | None', getattr(native, 'parentSketch', None))
    if parent_sketch is not None:
        return _cad_cast('adsk.fusion.Component', getattr(parent_sketch, 'parentComponent'))
    return None


def _cad_basic_reference_body_owner(
        entity: 'CadEntity'
        ) -> 'adsk.fusion.Component | None':
    native = _cad_cast(
        'adsk.core.Base', getattr(entity, 'nativeObject', None) or entity)
    return _cad_cast(
        'adsk.fusion.Component | None',
        getattr(native, 'parentComponent', None))


def _cad_unique(entities: 'list[_CadItem]', label: str) -> '_CadItem':
    unique: list[_CadItem] = []
    for entity in entities:
        if not any(entity == other for other in unique):
            unique.append(entity)
    if len(unique) != 1:
        raise ValueError('%s: expected one match, found %d' % (label, len(unique)))
    return unique[0]


def _cad_require_result(result: '_CadItem | None', operation: str) -> '_CadItem':
    if result is None or result is False:
        raise RuntimeError(operation + ' failed; inspect the document for partial changes')
    return result


def _cad_entity_proxy(
        entity: 'CadEntity',
        occurrence: 'adsk.fusion.Occurrence | None') -> 'CadEntity':
    if occurrence is None or _cad_cast(
            'adsk.fusion.Occurrence | None',
            getattr(entity, 'assemblyContext', None)) == occurrence:
        return entity
    native = _cad_cast(
        'adsk.core.Base', getattr(entity, 'nativeObject', None) or entity)
    if not hasattr(native, 'createForAssemblyContext'):
        raise ValueError('Entity cannot be represented in the requested occurrence context')
    create_proxy = _cad_cast(
        'Callable[[adsk.fusion.Occurrence], adsk.core.Base]',
        getattr(native, 'createForAssemblyContext'))
    return _cad_require_result(create_proxy(occurrence), 'Create proxy')


def _cad_basic_reference_ref_root(
        ctx: 'CadContext', entity: 'adsk.core.Base'
        ) -> 'JsonRecord':
    if entity != ctx.root:
        raise RuntimeError('Root reference resolved to a non-root entity')
    return {'kind': 'component', 'name': 'root'}


def _cad_basic_reference_token_candidates(
        ctx: 'CadContextTokenInterface', data: 'JsonObject'
        ) -> 'list[CadEntity]':
    return list(ctx.design.findEntityByToken(_cad_cast('str', data['token'])))


def _cad_basic_reference_token_path(
        ctx: 'CadContextTokenInterface', data: 'JsonObject',
        candidates: 'list[CadEntity]'
        ) -> 'list[CadEntity]':
    natives = [getattr(entity, 'nativeObject', None) or entity for entity in candidates]
    occurrences = ctx.root.allOccurrences
    return [
        entity for index in range(occurrences.count)
        if (entity := occurrences.item(index)).fullPathName ==
        _cad_cast('str', data['path']) and
        (getattr(entity, 'nativeObject', None) or entity) in natives]


def _cad_basic_reference_token_scope(
        candidates: 'list[CadEntity]',
        component: 'adsk.fusion.Component'
        ) -> 'list[CadEntity]':
    return [entity for entity in candidates if _cad_owner(entity) == component]


def _cad_basic_reference_token_body_scope(
        candidates: 'list[CadEntity]',
        component: 'adsk.fusion.Component'
        ) -> 'list[CadEntity]':
    return [
        entity for entity in candidates
        if _cad_basic_reference_body_owner(entity) == component]


def _cad_basic_reference_token_proxy(
        entity: 'CadEntity', occurrence: 'adsk.fusion.Occurrence'
        ) -> 'CadEntity':
    if _cad_kind(entity) not in ('component', 'parameter', 'occurrence'):
        return _cad_entity_proxy(entity, occurrence)
    return entity


def _cad_basic_reference_token(
        ctx: 'CadContextTokenInterface', data: 'JsonObject', kind: 'str | None',
        component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None'
        ) -> 'CadEntity':
    candidates = list(ctx.design.findEntityByToken(_cad_cast('str', data['token'])))
    if data.get('path') is not None:
        natives = [getattr(entity, 'nativeObject', None) or entity for entity in candidates]
        candidates = [entity for entity in _cad_items(ctx.root.allOccurrences)
                      if entity.fullPathName == _cad_cast('str', data['path']) and
                      (getattr(entity, 'nativeObject', None) or entity) in natives]
    if 'component' in data or 'occurrence' in data:
        candidates = [entity for entity in candidates if _cad_owner(entity) == component]
    candidates = [entity for entity in candidates if not kind or _cad_kind(entity) == kind]
    entity = _cad_unique(candidates, 'Entity token')
    if occurrence is not None and _cad_owner(entity) == component:
        if _cad_kind(entity) not in ('component', 'parameter', 'occurrence'):
            entity = _cad_entity_proxy(entity, occurrence)
    return entity


def _cad_basic_reference_profile(
        ctx: 'CadContextProfileSelectionInterface', data: 'JsonObject',
        resolve_reference: 'Callable[[object, str | None], CadEntity]'
        ) -> 'CadEntity':
    sketch_ref = data['sketch']
    if isinstance(sketch_ref, str):
        sketch_ref = {'name': sketch_ref}
    sketch_ref = dict(_cad_cast('JsonObject', sketch_ref))
    for key in ('component', 'occurrence'):
        if key in data:
            sketch_ref[key] = data[key]
    sketch = _cad_cast('adsk.fusion.Sketch', resolve_reference(sketch_ref, 'sketch'))
    profiles = _cad_items(sketch.profiles)
    if 'loopCount' in data:
        loops = _cad_cast('int', data['loopCount'])
        if type(loops) is not int or loops < 1 or 'index' in data:
            raise ValueError('Profile loopCount must be a positive integer and cannot be combined with index')
        entity = _cad_unique([profile for profile in profiles if profile.profileLoops.count == loops],
                             'Sketch profiles with loopCount %d' % loops)
    elif 'index' in data:
        index = _cad_cast('int', data['index'])
        if type(index) is not int or index < 0 or index >= len(profiles):
            raise ValueError('Profile index must be an explicit in-range zero-based integer')
        entity = profiles[index]
    else:
        entity = _cad_unique(profiles, 'Sketch profiles; supply an explicit index when ambiguous')
    entity = _cad_cast(
        'adsk.fusion.Profile',
        _cad_entity_proxy(
            entity,
            _cad_cast(
                'adsk.fusion.Occurrence | None',
                getattr(sketch, 'assemblyContext', None))))
    if 'index' in data:
        ctx.record_profile_selection(entity, _cad_cast('int', data['index']))
    return entity


def _cad_basic_reference_root(
        ctx: 'CadContextRootInterface'
        ) -> 'CadEntity':
    return ctx.root


def _cad_basic_reference_origin_xy(
        component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None'
        ) -> 'CadEntity':
    return _cad_entity_proxy(
        _cad_cast('adsk.core.Base', component.xYConstructionPlane), occurrence)


def _cad_basic_reference_origin_xz(
        component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None'
        ) -> 'CadEntity':
    return _cad_entity_proxy(
        _cad_cast('adsk.core.Base', component.xZConstructionPlane), occurrence)


def _cad_basic_reference_origin_yz(
        component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None'
        ) -> 'CadEntity':
    return _cad_entity_proxy(
        _cad_cast('adsk.core.Base', component.yZConstructionPlane), occurrence)


def _cad_basic_reference_origin_x(
        component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None'
        ) -> 'CadEntity':
    return _cad_entity_proxy(
        _cad_cast('adsk.core.Base', component.xConstructionAxis), occurrence)


def _cad_basic_reference_origin_y(
        component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None'
        ) -> 'CadEntity':
    return _cad_entity_proxy(
        _cad_cast('adsk.core.Base', component.yConstructionAxis), occurrence)


def _cad_basic_reference_origin_z(
        component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None'
        ) -> 'CadEntity':
    return _cad_entity_proxy(
        _cad_cast('adsk.core.Base', component.zConstructionAxis), occurrence)


def _cad_basic_reference_origin_point(
        component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None'
        ) -> 'CadEntity':
    return _cad_entity_proxy(
        _cad_cast('adsk.core.Base', component.originConstructionPoint), occurrence)


def _cad_basic_reference_name_candidates(
        ctx: 'CadContextEntitiesInterface', name: str, kind: 'str | None',
        component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None'
        ) -> 'list[CadEntity]':
    candidates = list(ctx.entities(kind, component, occurrence))
    if kind is None:
        candidates += list(ctx.entities('component')) + list(ctx.entities('occurrence'))
    return [entity for entity in candidates if _cad_cast('str | None', getattr(entity, 'name', None)) == name or
            (_cad_kind(entity) == 'occurrence' and _cad_cast('adsk.fusion.Occurrence', entity).fullPathName == name)]


def _cad_basic_reference_name_candidates_components(
        ctx: 'CadContextDesignInterface', name: str) -> 'list[CadEntity]':
    components = ctx.design.allComponents
    return [
        entity for index in range(components.count)
        if _cad_cast(
            'str | None',
            getattr((entity := components.item(index)), 'name', None)) == name]


def _cad_basic_reference_name_candidates_occurrences(
        ctx: 'CadContextRootInterface', name: str) -> 'list[CadEntity]':
    occurrences = ctx.root.allOccurrences
    return [
        entity for index in range(occurrences.count)
        if _cad_cast(
            'str | None',
            getattr((entity := occurrences.item(index)), 'name', None)) == name or
        entity.fullPathName == name]


def _cad_basic_reference_name_candidates_parameters(
        ctx: 'CadContextDesignInterface', name: str) -> 'list[CadEntity]':
    return [entity for entity in _cad_items(ctx.design.allParameters)
            if _cad_cast('str | None', getattr(entity, 'name', None)) == name]


def _cad_basic_reference_name_candidates_bodies(
        name: str, component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None') -> 'list[CadEntity]':
    candidates = [
        _cad_entity_proxy(entity, occurrence)
        for entity in _cad_entity_candidate_bodies(component)]
    return [entity for entity in candidates
            if _cad_cast('str | None', getattr(entity, 'name', None)) == name]


def _cad_basic_reference_name_candidates_collection(
        name: str, component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None',
        collection_name: str) -> 'list[CadEntity]':
    collection = _cad_cast(
        '_CadItemCollection[adsk.core.Base]',
        getattr(component, collection_name))
    candidates = [
        _cad_entity_proxy(entity, occurrence)
        for entity in _cad_items(collection)]
    return [entity for entity in candidates
            if _cad_cast('str | None', getattr(entity, 'name', None)) == name]


def _cad_basic_reference_name_candidates_body_subentities(
        name: str, component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None',
        collection_name: str) -> 'list[CadEntity]':
    candidates: list[CadEntity] = []
    for body in _cad_entity_candidate_bodies(component):
        collection = _cad_cast(
            '_CadItemCollection[adsk.core.Base]',
            getattr(body, collection_name))
        candidates.extend(_cad_items(collection))
    candidates = [_cad_entity_proxy(entity, occurrence) for entity in candidates]
    return [entity for entity in candidates
            if _cad_cast('str | None', getattr(entity, 'name', None)) == name]


def _cad_basic_reference_name_candidates_profiles(
        name: str, component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None') -> 'list[CadEntity]':
    candidates: list[CadEntity] = []
    for sketch in _cad_items(component.sketches):
        candidates.extend(_cad_items(sketch.profiles))
    candidates = [_cad_entity_proxy(entity, occurrence) for entity in candidates]
    return [entity for entity in candidates
            if _cad_cast('str | None', getattr(entity, 'name', None)) == name]


def _cad_basic_reference_name_candidates_points(
        name: str, component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None') -> 'list[CadEntity]':
    candidates: list[CadEntity] = [
        _cad_cast('CadEntity', entity)
        for entity in _cad_items(component.constructionPoints)]
    for sketch in _cad_items(component.sketches):
        candidates.extend(_cad_items(sketch.sketchPoints))
    candidates = [_cad_entity_proxy(entity, occurrence) for entity in candidates]
    return [entity for entity in candidates
            if _cad_cast('str | None', getattr(entity, 'name', None)) == name]


def _cad_basic_reference_name_candidates_bodies_root(
        name: str, component: 'adsk.fusion.Component'
        ) -> 'list[CadEntity]':
    bodies = component.bRepBodies
    return [body for index in range(bodies.count)
            if _cad_cast(
                'str | None',
                getattr((body := bodies.item(index)), 'name', None)) == name]


def _cad_basic_reference_name_candidates_collection_root(
        name: str, component: 'adsk.fusion.Component',
        collection_name: str) -> 'list[CadEntity]':
    collection = _cad_cast(
        '_CadItemCollection[adsk.core.Base]',
        getattr(component, collection_name))
    return [entity for index in range(collection.count)
            if _cad_cast(
                'str | None',
                getattr((entity := collection.item(index)), 'name', None)) == name]


def _cad_basic_reference_name_candidates_body_subentities_root(
        name: str, component: 'adsk.fusion.Component',
        collection_name: str) -> 'list[CadEntity]':
    bodies = component.bRepBodies
    return [
        entity
        for body_index in range(bodies.count)
        for body in (bodies.item(body_index),)
        for collection in (
            _cad_cast(
                '_CadItemCollection[adsk.core.Base]',
                getattr(body, collection_name)),
        )
        for index in range(collection.count)
        if _cad_cast(
            'str | None',
            getattr((entity := collection.item(index)), 'name', None)) == name]


def _cad_basic_reference_name_candidates_profiles_root(
        name: str, component: 'adsk.fusion.Component'
        ) -> 'list[CadEntity]':
    sketches = component.sketches
    return [
        profile
        for sketch_index in range(sketches.count)
        for sketch in (sketches.item(sketch_index),)
        for profiles in (sketch.profiles,)
        for profile_index in range(profiles.count)
        if _cad_cast(
            'str | None',
            getattr((profile := profiles.item(profile_index)), 'name', None)) == name]


def _cad_basic_reference_name_candidates_points_root(
        name: str, component: 'adsk.fusion.Component'
        ) -> 'list[CadEntity]':
    construction_points = component.constructionPoints
    sketches = component.sketches
    return [
        _cad_cast('CadEntity', point)
        for point_index in range(construction_points.count)
        if _cad_cast(
            'str | None',
            getattr(
                (point := construction_points.item(point_index)),
                'name',
                None)) == name
    ] + [
        _cad_cast('CadEntity', point)
        for sketch_index in range(sketches.count)
        for sketch in (sketches.item(sketch_index),)
        for sketch_points in (sketch.sketchPoints,)
        for point_index in range(sketch_points.count)
        if _cad_cast(
            'str | None',
            getattr((point := sketch_points.item(point_index)), 'name', None)) == name]


def _cad_basic_reference_name_snapshot(ctx: 'CadContextRootInterface', name: str) -> 'str | None':
    alias_snapshot = _cad_alias_snapshot(ctx.root, name)
    observed_aliases = _cad_cast(
        'Mapping[str, str | None] | None',
        getattr(ctx, 'basic_reference_aliases', None))
    if observed_aliases is not None:
        expected_aliases = observed_aliases
        if name not in expected_aliases or alias_snapshot != expected_aliases[name]:
            raise RuntimeError('Entity alias changed after its reference snapshot')
    return alias_snapshot


def _cad_basic_reference_name_absent_snapshot(ctx: 'CadContextRootInterface', name: str) -> None:
    aliases = _cad_cast(
        'Mapping[str, str | None] | None',
        getattr(ctx, 'basic_reference_aliases', None))
    if aliases is None:
        raise RuntimeError('Entity alias source was not included')
    alias_snapshot = _cad_alias_snapshot(ctx.root, name)
    if aliases[name] is not None or alias_snapshot is not None:
        raise RuntimeError('Entity alias changed after its reference snapshot')


def _cad_basic_reference_name_present_snapshot(ctx: 'CadContextRootInterface', name: str) -> str:
    aliases = _cad_cast(
        'Mapping[str, str | None] | None',
        getattr(ctx, 'basic_reference_aliases', None))
    if aliases is None:
        raise RuntimeError('Entity alias source was not included')
    expected = aliases[name]
    alias_snapshot = _cad_alias_snapshot(ctx.root, name)
    if expected is None or alias_snapshot != expected:
        raise RuntimeError('Entity alias changed after its reference snapshot')
    return _cad_cast('str', alias_snapshot)


def _cad_basic_reference_name_alias_target(
        kind: 'str | None',
        component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None',
        resolve_reference: 'Callable[[object, str | None], CadEntity]',
        alias_snapshot: str
        ) -> 'CadEntity | None':
    target = resolve_reference(_cad_cast(object, json.loads(alias_snapshot)), None)
    if (not kind or _cad_kind(target) == kind) and (_cad_owner(target) == component or
                                                    _cad_kind(target) in ('component', 'occurrence', 'parameter')):
        target_context = _cad_cast('adsk.fusion.Occurrence | None', getattr(target, 'assemblyContext', None))
        if occurrence is None or target_context is None or target_context == occurrence:
            if _cad_kind(target) in ('component', 'parameter', 'occurrence'):
                return target
            return _cad_entity_proxy(target, occurrence)
    return None


def _cad_basic_reference_name_physical(
        ctx: 'CadContextRootInterface', data: 'JsonObject',
        matches: 'list[CadEntity]'
        ) -> 'CadEntity':
    name = _cad_cast('str', data['name'])
    _cad_basic_reference_name_absent_snapshot(ctx, name)
    return _cad_unique(matches, 'Reference ' + name)


def _cad_basic_reference_name_alias(
        ctx: 'CadContextRootInterface', data: 'JsonObject', kind: 'str | None',
        component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None',
        resolve_reference: 'Callable[[object, str | None], CadEntity]',
        matches: 'list[CadEntity]'
        ) -> 'CadEntity':
    name = _cad_cast('str', data['name'])
    alias_snapshot = _cad_basic_reference_name_present_snapshot(ctx, name)
    target = _cad_basic_reference_name_alias_target(
        kind, component, occurrence, resolve_reference, alias_snapshot)
    if target is not None:
        matches.append(target)
    return _cad_unique(matches, 'Reference ' + name)


def _cad_basic_reference_name(
        ctx: 'CadContextNameInterface', data: 'JsonObject', kind: 'str | None',
        component: 'adsk.fusion.Component',
        occurrence: 'adsk.fusion.Occurrence | None',
        resolve_reference: 'Callable[[object, str | None], CadEntity]'
        ) -> 'CadEntity':
    name = _cad_cast('str', data['name'])
    matches = _cad_basic_reference_name_candidates(ctx, name, kind, component, occurrence)
    alias_snapshot = _cad_basic_reference_name_snapshot(ctx, name)
    if alias_snapshot is not None:
        target = _cad_basic_reference_name_alias_target(
            kind, component, occurrence, resolve_reference, alias_snapshot)
        if target is not None:
            matches.append(target)
    return _cad_unique(matches, 'Reference ' + name)


def _cad_basic_reference_profile_token_check(
        ctx: 'CadContextProfileSelectionInterface', data: 'JsonObject', entity: 'CadEntity',
        resolve_reference: 'Callable[[object, str | None], CadEntity]'
        ) -> None:
    if 'sketch' not in data:
        raise ValueError('An explicit profile index or loopCount requires a sketch reference')
    selected = resolve_reference({key: value for key, value in data.items() if key != 'token'}, 'profile')
    if (_cad_cast('adsk.core.Base', getattr(selected, 'nativeObject', None) or selected)) != (
            _cad_cast('adsk.core.Base', getattr(entity, 'nativeObject', None) or entity)):
        raise ValueError('Profile token disagrees with explicit sketch/index or loopCount selection')
    if 'index' in data:
        ctx.record_profile_selection(
            _cad_cast('adsk.fusion.Profile', entity), _cad_cast(int, data['index']))


def _cad_basic_reference_data(
        ref: object, required_kind: str | None
        ) -> 'tuple[JsonObject, str | None]':
    data: JsonObject = _cad_cast(
        'JsonObject',
        {'name': ref} if isinstance(ref, str)
        else dict(_cad_cast('dict[object, object]', ref)))
    reference_kind = _cad_cast('str | None', data.get('kind'))
    if required_kind and reference_kind and required_kind != reference_kind:
        raise ValueError('Reference kind conflicts with required kind')
    kind = required_kind or reference_kind
    return data, kind


def _cad_basic_reference_input(
        ctx: 'CadContextScopeInterface', ref: object, required_kind: str | None
        ) -> 'tuple[JsonObject, str | None, adsk.fusion.Component, adsk.fusion.Occurrence | None]':
    data, kind = _cad_basic_reference_data(ref, required_kind)
    component, occurrence = _cad_basic_reference_scope(ctx, data)
    return data, kind, component, occurrence


def _cad_basic_reference_scope(
        ctx: 'CadContextScopeInterface', data: 'JsonObject'
        ) -> 'tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None]':
    occurrence = ctx.occurrence
    component = ctx.component
    if data.get('component') is not None:
        component = _cad_cast(
            'adsk.fusion.Component', ctx.resolve(data['component'], 'component'))
        occurrence = None
    if data.get('occurrence') is not None:
        occurrence = _cad_cast(
            'adsk.fusion.Occurrence', ctx.resolve(data['occurrence'], 'occurrence'))
        if data.get('component') is not None and occurrence.component != component:
            raise ValueError('Component and occurrence contexts disagree')
        component = occurrence.component
    return component, occurrence


class CadContext:
    if TYPE_CHECKING:
        # Query adapters receive the same context interface. Runtime query-only
        # methods live in the subclass and are absent from basic-reference wire.
        def describe(self, entity: 'adsk.core.Base') -> 'JsonRecord': ...
        def length(self, expression: object) -> float: ...
        def angle(self, expression: object) -> float: ...
        def point(self, coordinates: object) -> 'adsk.core.Point3D': ...

    def __init__(
            self, doc: 'adsk.core.Document', design: 'adsk.fusion.Design',
            basic_reference_resolver: 'Callable[[CadContext, object, str | None], CadEntity]',
            basic_reference_serializer: 'Callable[[CadContext, adsk.core.Base], JsonRecord]',
            basic_reference_aliases: 'Mapping[str, str | None] | None' = None,
            track_profile_selections: bool | None = None,
            track_reference_scope: bool | None = True
            ) -> None:
        self.doc = doc
        self.design = design
        self.root = design.rootComponent
        if track_reference_scope is not None and track_reference_scope:
            self.component = self.root
            self.occurrence: adsk.fusion.Occurrence | None = None
        self._document_creation_id = doc.creationId
        self._basic_reference_resolver = basic_reference_resolver
        self._basic_reference_serializer = basic_reference_serializer
        if basic_reference_aliases is not None:
            self.basic_reference_aliases = basic_reference_aliases
        if track_profile_selections is not None:
            self._profile_selections: list[tuple[adsk.fusion.Profile, int]] = []

    def assert_identity(self) -> None:
        if not self.doc.isValid or self.doc.creationId != self._document_creation_id:
            raise RuntimeError('Pinned document identity changed during entity reference resolution')
        if self.design.parentDocument != self.doc:
            raise RuntimeError('Design no longer belongs to the pinned document')

    def _scope(
            self: 'CadContextRuntimeInterface', data: 'JsonObject'
            ) -> 'tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None]':
        return _cad_basic_reference_scope(self, data)

    def proxy(self, entity: 'CadEntity', occurrence: 'adsk.fusion.Occurrence | None') -> 'CadEntity':
        if occurrence is None or _cad_kind(entity) in ('component', 'parameter', 'occurrence'):
            return entity
        return _cad_entity_proxy(entity, occurrence)

    def entities(self, kind: str | None = None, component: 'adsk.fusion.Component | None' = None,
                 occurrence: 'adsk.fusion.Occurrence | None' = None) -> 'Sequence[CadEntity]':
        component = component or self.component
        supported = set(_CAD_KINDS.values()) | {'feature'}
        if kind is not None and kind not in supported:
            raise ValueError('Unsupported kind: ' + str(kind))
        entities: list[adsk.core.Base] = []
        if kind == 'component':
            return _cad_cast('list[adsk.core.Base]', _cad_items(self.design.allComponents))
        if kind == 'occurrence':
            return _cad_cast('list[adsk.core.Base]', _cad_items(self.root.allOccurrences))
        if kind == 'parameter':
            return _cad_cast('list[adsk.core.Base]', _cad_items(self.design.allParameters))
        if kind is None or kind == 'body':
            entities.extend(_cad_entity_candidate_bodies(component))
        for k, prop in (('sketch', 'sketches'), ('feature', 'features'),
                        ('plane', 'constructionPlanes'), ('axis', 'constructionAxes'),
                        ('point', 'constructionPoints')):
            if kind is None or kind == k:
                entities.extend(_cad_items(_cad_cast('_CadItemCollection[adsk.core.Base]', getattr(component, prop))))
        if kind in ('face', 'edge', 'vertex'):
            for body in _cad_items(component.bRepBodies):
                entities.extend(_cad_items(_cad_cast('_CadItemCollection[adsk.core.Base]', getattr(body, {'face': 'faces', 'edge': 'edges', 'vertex': 'vertices'}[kind]))))
        if kind == 'profile':
            for sketch in _cad_items(component.sketches):
                entities.extend(_cad_items(sketch.profiles))
        if kind == 'point':
            for sketch in _cad_items(component.sketches):
                entities.extend(_cad_items(sketch.sketchPoints))
        return [self.proxy(entity, occurrence) for entity in entities]

    def record_profile_selection(
            self, entity: 'adsk.fusion.Profile', index: int) -> None:
        self._profile_selections.append((entity, index))

    if TYPE_CHECKING:
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['component']") -> "adsk.fusion.Component": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['occurrence']") -> "adsk.fusion.Occurrence": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['body']") -> "adsk.fusion.BRepBody": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['face']") -> "adsk.fusion.BRepFace": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['edge']") -> "adsk.fusion.BRepEdge": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['vertex']") -> "adsk.fusion.BRepVertex": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['sketch']") -> "adsk.fusion.Sketch": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['profile']") -> "adsk.fusion.Profile": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['plane']") -> "adsk.fusion.ConstructionPlane": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['axis']") -> "adsk.fusion.ConstructionAxis": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['point']") -> "adsk.fusion.ConstructionPoint | adsk.fusion.SketchPoint": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['parameter']") -> "adsk.fusion.Parameter": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['feature']") -> "adsk.fusion.Feature": ...
        @_cad_overload
        def resolve(self, ref: object, kind: str | None = None) -> "CadEntity": ...

    def resolve(self, ref: object, kind: str | None = None) -> 'CadEntity':
        if not isinstance(ref, (str, dict)):
            raise TypeError('Entity reference must be a name or reference object')
        return self._cad_resolve_basic_reference(
            _cad_cast('str | JsonObject', ref), kind)

    def _cad_resolve_basic_reference(
            self, ref: object, kind: str | None
            ) -> 'CadEntity':
        return self._basic_reference_resolver(self, ref, kind)

    def ref(self, entity: 'adsk.core.Base') -> 'JsonRecord':
        return self._basic_reference_serializer(self, entity)


def _cad_basic_reference_ref_full(
        ctx: 'CadContext', entity: 'adsk.core.Base'
        ) -> 'JsonRecord':
    # Fusion exposes a root token that findEntityByToken may not resolve.
    if entity == ctx.root:
        return {'kind': 'component', 'name': 'root'}
    result: JsonRecord = {'token': _cad_cast('str | None', getattr(entity, 'entityToken', None)), 'kind': _cad_kind(entity),
              'name': _cad_cast('str | None', getattr(entity, 'name', None))}
    owner = _cad_owner(entity)
    if owner is not None and owner != entity:
        result['component'] = ctx.ref(owner)
    occurrence = _cad_cast('adsk.fusion.Occurrence | None', getattr(entity, 'assemblyContext', None))
    if occurrence is not None and result['kind'] != 'occurrence':
        result['occurrence'] = ctx.ref(occurrence)
    if result['kind'] == 'occurrence':
        result['path'] = _cad_cast('adsk.fusion.Occurrence', entity).fullPathName
    if result['kind'] == 'profile':
        result['sketch'] = ctx.ref(_cad_cast('adsk.fusion.Profile', entity).parentSketch)
        profile_selections = _cad_cast(
            'list[tuple[adsk.fusion.Profile, int]]',
            getattr(ctx, '_profile_selections', []))
        for selected, index in profile_selections:
            if selected == entity:
                result['index'] = index
                break
    return result


def _cad_basic_reference_ref_face(
        ctx: 'CadContext', entity: 'adsk.core.Base'
        ) -> 'JsonRecord':
    if entity == ctx.root:
        return _cad_basic_reference_ref_root(ctx, entity)
    if _cad_type(entity) != 'BRepFace':
        raise ValueError('Expected a face reference')

    def component_reference(component: 'adsk.fusion.Component') -> 'JsonRecord':
        if component == ctx.root:
            return _cad_basic_reference_ref_root(ctx, component)
        result: JsonRecord = {
            'token': _cad_cast('str | None', getattr(component, 'entityToken', None)),
            'kind': 'component',
            'name': _cad_cast('str | None', getattr(component, 'name', None))}
        occurrence = _cad_cast(
            'adsk.fusion.Occurrence | None',
            getattr(component, 'assemblyContext', None))
        if occurrence is not None:
            result['occurrence'] = occurrence_reference(occurrence)
        return result

    def occurrence_reference(
            occurrence: 'adsk.fusion.Occurrence') -> 'JsonRecord':
        result: JsonRecord = {
            'token': _cad_cast('str | None', getattr(occurrence, 'entityToken', None)),
            'kind': 'occurrence',
            'name': _cad_cast('str | None', getattr(occurrence, 'name', None))}
        native = _cad_cast(
            'adsk.core.Base',
            getattr(occurrence, 'nativeObject', None) or occurrence)
        owner = _cad_cast(
            'adsk.fusion.Component | None',
            getattr(native, 'component', None))
        if owner is not None:
            result['component'] = component_reference(owner)
        result['path'] = occurrence.fullPathName
        return result

    result: JsonRecord = {
        'token': _cad_cast('str | None', getattr(entity, 'entityToken', None)),
        'kind': 'face',
        'name': _cad_cast('str | None', getattr(entity, 'name', None))}
    native = _cad_cast(
        'adsk.core.Base',
        getattr(entity, 'nativeObject', None) or entity)
    body = _cad_cast(
        'adsk.fusion.BRepBody | None', getattr(native, 'body', None))
    owner = _cad_cast(
        'adsk.fusion.Component | None', getattr(body, 'parentComponent', None))
    if owner is not None:
        result['component'] = component_reference(owner)
    occurrence = _cad_cast(
        'adsk.fusion.Occurrence | None',
        getattr(entity, 'assemblyContext', None))
    if occurrence is not None:
        result['occurrence'] = occurrence_reference(occurrence)
    return result


def _cad_basic_reference_ref_plane(
        ctx: 'CadContext', entity: 'adsk.core.Base'
        ) -> 'JsonRecord':
    if entity == ctx.root:
        return _cad_basic_reference_ref_root(ctx, entity)
    if _cad_type(entity) != 'ConstructionPlane':
        raise ValueError('Expected a construction plane reference')

    def component_reference(component: 'adsk.fusion.Component') -> 'JsonRecord':
        if component == ctx.root:
            return _cad_basic_reference_ref_root(ctx, component)
        result: JsonRecord = {
            'token': _cad_cast('str | None', getattr(component, 'entityToken', None)),
            'kind': 'component',
            'name': _cad_cast('str | None', getattr(component, 'name', None))}
        occurrence = _cad_cast(
            'adsk.fusion.Occurrence | None',
            getattr(component, 'assemblyContext', None))
        if occurrence is not None:
            result['occurrence'] = occurrence_reference(occurrence)
        return result

    def occurrence_reference(
            occurrence: 'adsk.fusion.Occurrence') -> 'JsonRecord':
        result: JsonRecord = {
            'token': _cad_cast('str | None', getattr(occurrence, 'entityToken', None)),
            'kind': 'occurrence',
            'name': _cad_cast('str | None', getattr(occurrence, 'name', None))}
        native = _cad_cast(
            'adsk.core.Base',
            getattr(occurrence, 'nativeObject', None) or occurrence)
        owner = _cad_cast(
            'adsk.fusion.Component | None',
            getattr(native, 'component', None))
        if owner is not None:
            result['component'] = component_reference(owner)
        result['path'] = occurrence.fullPathName
        return result

    result: JsonRecord = {
        'token': _cad_cast('str | None', getattr(entity, 'entityToken', None)),
        'kind': 'plane',
        'name': _cad_cast('str | None', getattr(entity, 'name', None))}
    native = _cad_cast(
        'adsk.core.Base',
        getattr(entity, 'nativeObject', None) or entity)
    owner = _cad_cast(
        'adsk.fusion.Component | None',
        getattr(native, 'component', None) or
        getattr(native, 'parentComponent', None))
    if owner is not None:
        result['component'] = component_reference(owner)
    occurrence = _cad_cast(
        'adsk.fusion.Occurrence | None',
        getattr(entity, 'assemblyContext', None))
    if occurrence is not None:
        result['occurrence'] = occurrence_reference(occurrence)
    return result


def _cad_resolve_basic_reference_full(
        ctx: 'CadContext', ref: object, kind: str | None
        ) -> 'CadEntity':
    """Canonical full dispatcher used by non-projected contexts."""
    data, kind, component, occurrence = _cad_basic_reference_input(ctx, ref, kind)
    name = _cad_cast('str | None', data.get('name'))
    if data.get('token'):
        entity = _cad_basic_reference_token(ctx, data, kind, component, occurrence)
    elif kind == 'profile' and 'sketch' in data:
        entity = _cad_basic_reference_profile(ctx, data, ctx.resolve)
    elif name == 'root':
        entity = _cad_basic_reference_root(ctx)
    elif _cad_cast('str', name) in _cad_cast(
            'Mapping[str, object]', _CAD_ORIGINS):
        entity = ctx.proxy(
            _cad_cast(
                'adsk.core.Base',
                getattr(component, _CAD_ORIGINS[_cad_cast('str', name)])),
            occurrence)
    else:
        if not isinstance(name, str) or not name:
            raise ValueError('Reference requires token, name, or a profile sketch')
        entity = _cad_basic_reference_name(
            ctx, data, kind, component, occurrence, ctx.resolve)
    if kind and _cad_kind(entity) != kind:
        raise ValueError('Expected %s, got %s' % (kind, _cad_kind(entity)))
    if _cad_kind(entity) == 'profile' and data.get('token') and (
            'index' in data or 'loopCount' in data):
        _cad_basic_reference_profile_token_check(ctx, data, entity, ctx.resolve)
    return entity


class _CadQueryContext(CadContext):
    """Read-only geometric inspection required only by query references."""

    if TYPE_CHECKING:
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['component']") -> "adsk.fusion.Component": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['occurrence']") -> "adsk.fusion.Occurrence": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['body']") -> "adsk.fusion.BRepBody": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['face']") -> "adsk.fusion.BRepFace": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['edge']") -> "adsk.fusion.BRepEdge": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['vertex']") -> "adsk.fusion.BRepVertex": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['sketch']") -> "adsk.fusion.Sketch": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['profile']") -> "adsk.fusion.Profile": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['plane']") -> "adsk.fusion.ConstructionPlane": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['axis']") -> "adsk.fusion.ConstructionAxis": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['point']") -> "adsk.fusion.ConstructionPoint | adsk.fusion.SketchPoint": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['parameter']") -> "adsk.fusion.Parameter": ...
        @_cad_overload
        def resolve(self, ref: object, kind: "Literal['feature']") -> "adsk.fusion.Feature": ...
        @_cad_overload
        def resolve(self, ref: object, kind: str | None = None) -> "CadEntity": ...

    def __init__(
            self, doc: 'adsk.core.Document', design: 'adsk.fusion.Design',
            resolve_query: 'Callable[[CadContext, JsonObject, str | None], CadEntity]',
            basic_reference_resolver: 'Callable[[CadContext, object, str | None], CadEntity]'
            ) -> None:
        super().__init__(
            doc, design, basic_reference_resolver, _cad_basic_reference_ref_full,
            None, True, True)
        self._resolve_query = resolve_query

    def resolve(self, ref: object, kind: str | None = None) -> 'CadEntity':
        if not isinstance(ref, (str, dict)):
            raise TypeError('Entity reference must be a name or reference object')
        if isinstance(ref, dict) and 'query' in ref:
            return self._resolve_query(self, _cad_cast('JsonObject', ref), kind)
        return self._cad_resolve_basic_reference(
            _cad_cast('str | JsonObject', ref), kind)

    def describe(self, entity: 'adsk.core.Base') -> 'JsonRecord':
        result = self.ref(entity)
        if _cad_kind(entity) == 'body':
            return _cad_cast(
                'JsonRecord',
                _cad_entity_native_body_snapshot(
                    _cad_cast('adsk.fusion.BRepBody', entity), result))
        result['objectType'] = entity.objectType
        for key in ('isValid', 'isVisible', 'isSolid', 'isSuppressed', 'errorOrWarningMessage'):
            if hasattr(entity, key):
                result[key] = _cad_json(_cad_cast(object, getattr(entity, key)))
        if hasattr(entity, 'healthState'):
            state = _cad_cast(int, getattr(entity, 'healthState'))
            states = adsk.fusion.FeatureHealthStates
            result['healthState'] = {'value': int(state), 'name': next((n for n in
                ('HealthyFeatureHealthState', 'WarningFeatureHealthState', 'ErrorFeatureHealthState',
                 'SuppressedFeatureHealthState') if hasattr(states, n) and _cad_cast(int, getattr(states, n)) == state), 'unknown')}
        if hasattr(entity, 'boundingBox'):
            bounding_box = _cad_cast('adsk.core.BoundingBox3D', getattr(entity, 'boundingBox'))
            result['boundingBox'] = _cad_json(bounding_box)
            if _cad_kind(entity) == 'profile':
                _cad_cast('JsonRecord', result['boundingBox'])['space'] = 'sketch'
        if hasattr(entity, 'geometry'):
            geometry_value = _cad_cast(object, getattr(entity, 'worldGeometry') if hasattr(entity, 'worldGeometry') else getattr(entity, 'geometry'))
            geometry = _cad_cast('adsk.core.Base | None', geometry_value)
            result['geometry'] = _cad_geometry(geometry) if geometry is not None else None
            if result['geometry'] is not None:
                result['geometry']['space'] = 'assembly' if _cad_cast('adsk.fusion.Occurrence | None', getattr(entity, 'assemblyContext', None)) else 'component local'
        for prop, unit in (('area', 'cm^2'), ('volume', 'cm^3'), ('length', 'cm')):
            if hasattr(entity, prop):
                result[prop] = {'value': float(_cad_cast('int | float', getattr(entity, prop))), 'units': unit}
        if _cad_kind(entity) == 'profile':
            profile = _cad_cast('adsk.fusion.Profile', entity)
            area = profile.areaProperties()
            result['area'] = {'value': area.area, 'units': 'cm^2'}
            _cad_cast('JsonRecord', result['area'])['accuracy'] = 'Fusion default low accuracy, approximately +/- 1%'
            result['centroid'] = {'xyz': _cad_xyz(area.centroid), 'units': 'cm', 'space': 'sketch'}
            result['loops'] = profile.profileLoops.count
            result['indexStability'] = 'Profile indices are topology-dependent; re-inspect after sketch edits'
        if _cad_kind(entity) == 'occurrence':
            result['transform'] = _cad_json(_cad_cast('object', _cad_cast('adsk.fusion.Occurrence', entity).transform2))
        if _cad_kind(entity) == 'parameter':
            result.update(_cad_parameter_info(self, _cad_cast('adsk.fusion.Parameter', entity)))
        return result

    def _expression_text(self, expression: object) -> str:
        if not isinstance(expression, str) or not expression.strip():
            raise ValueError('Dimension expressions must be nonempty strings with units or parameter references')
        return expression.strip()

    def _expression_require_explicit_units(self, expression: str) -> None:
        words = _cad_cast('list[str]', re.findall(r'[A-Za-z_][A-Za-z_0-9]*', re.sub(
            r'(?<![A-Za-z_0-9])(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?', '', expression)))
        constants = {'pi', 'PI', 'e', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan',
                     'atan2', 'sqrt', 'abs', 'min', 'max', 'floor', 'ceil', 'round', 'exp', 'log', 'ln'}
        if not any(w not in constants for w in words):
            raise ValueError('Explicit units or a parameter reference are required: ' + expression)

    def _expression_dimensional(self, expression: object, units: str) -> float:
        expression = self._expression_text(expression)
        self._expression_require_explicit_units(expression)
        manager = self.design.unitsManager
        if not manager.isValidExpression(expression, units):
            raise ValueError('Invalid or incompatible expression %r for units %r' % (expression, units))
        if manager.isValidExpression(expression, _CAD_UNITLESS):
            raise ValueError('Dimensionless expression cannot implicitly acquire units: ' + expression)
        value = manager.evaluateExpression(expression, units)
        if not math.isfinite(value):
            raise ValueError('Expression evaluated to a non-finite value: ' + expression)
        return value

    def _expression(self, expression: object, units: str | None = None, unitless: bool = False) -> tuple[str, float]:
        expression = self._expression_text(expression)
        if not unitless:
            self._expression_require_explicit_units(expression)
        manager = self.design.unitsManager
        candidates = [units or _CAD_UNITLESS] if units is not None else ['cm', 'rad', _CAD_UNITLESS, 'cm^2', 'cm^3', 'kg', 's']
        valid = next((u for u in candidates if manager.isValidExpression(expression, u)), None)
        if valid is None:
            raise ValueError('Invalid or incompatible expression %r for units %r' % (expression, units))
        if units and manager.isValidExpression(expression, _CAD_UNITLESS):
            raise ValueError('Dimensionless expression cannot implicitly acquire units: ' + expression)
        value = manager.evaluateExpression(expression, valid)
        if not math.isfinite(value):
            raise ValueError('Expression evaluated to a non-finite value: ' + expression)
        return expression, value

    def length(self, expression: object) -> float:
        return self._expression_dimensional(expression, 'cm')

    def angle(self, expression: object) -> float:
        return self._expression_dimensional(expression, 'rad')

    def point(self, coordinates: object) -> 'adsk.core.Point3D':
        if not isinstance(coordinates, (list, tuple)):
            raise ValueError('Point requires three length expressions')
        values = _cad_cast('list[object] | tuple[object, ...]', coordinates)
        if len(values) != 3:
            raise ValueError('Point requires three length expressions')
        point = adsk.core.Point3D.create(*(self.length(v) for v in values))
        return _cad_cast('adsk.core.Point3D', point)


def _cad_entity_assert_body_valid(body: 'adsk.fusion.BRepBody') -> None:
    if not body.isValid:
        raise ValueError('Invalid entity; re-query current topology')


def _cad_entity_native_body_snapshot(
        body: 'adsk.fusion.BRepBody', reference: 'Mapping[str, object]'
        ) -> 'dict[str, object]':
    _cad_entity_assert_body_valid(body)
    result = dict(reference)
    result['objectType'] = body.objectType
    result['isValid'] = body.isValid
    result['isVisible'] = body.isVisible
    result['isSolid'] = body.isSolid
    box = body.boundingBox
    low, high = box.minPoint, box.maxPoint
    result['boundingBox'] = {
        'min': [float(low.x), float(low.y), float(low.z)],
        'max': [float(high.x), float(high.y), float(high.z)],
        'units': 'cm',
    }
    result['area'] = {'value': float(body.area), 'units': 'cm^2'}
    result['volume'] = {'value': float(body.volume), 'units': 'cm^3'}
    return result


class _CadDocumentContext:
    """Pinned document identity and root-component resolution only."""

    def __init__(self, doc: 'adsk.core.Document', design: 'adsk.fusion.Design') -> None:
        self.doc = doc
        self.design = design
        self.root = design.rootComponent
        self._document_creation_id = doc.creationId

    def assert_identity(self) -> None:
        if not self.doc.isValid or self.doc.creationId != self._document_creation_id:
            raise RuntimeError('Pinned document identity changed during entity reference resolution')
        if self.design.parentDocument != self.doc:
            raise RuntimeError('Design no longer belongs to the pinned document')


class _CadRootBodyContext(_CadDocumentContext):
    """Minimal identity/reference facade for a root-scoped body query."""

    def ref(
            self, entity: 'adsk.fusion.BRepBody | adsk.fusion.Component'
            ) -> 'dict[str, object]':
        if entity == self.root:
            return {'kind': 'component', 'name': 'root'}
        return {
            'token': entity.entityToken,
            'kind': 'body',
            'name': entity.name,
            'component': {'kind': 'component', 'name': 'root'},
        }


def _cad_entity_root_body_context(
        doc: 'adsk.core.Document', design: 'adsk.fusion.Design'
        ) -> '_CadRootBodyContext':
    context = _CadRootBodyContext(doc, design)
    context.assert_identity()
    return context


def _cad_entity_context(
        doc: 'adsk.core.Document', design: 'adsk.fusion.Design'
        ) -> 'CadContext':
    context = CadContext(
        doc, design, _cad_resolve_basic_reference_full,
        _cad_basic_reference_ref_full, None, True, True)
    context.assert_identity()
    return context


def _cad_entity_query_context(
        doc: 'adsk.core.Document', design: 'adsk.fusion.Design',
        resolve_query: 'Callable[[CadContext, JsonObject, str | None], CadEntity]'
        ) -> '_CadQueryContext':
    context = _CadQueryContext(
        doc, design, resolve_query, _cad_resolve_basic_reference_full)
    context.assert_identity()
    return context
