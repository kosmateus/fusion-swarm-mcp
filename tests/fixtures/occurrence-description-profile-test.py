"""Fake-SDK checks against the frozen canonical _CadQueryContext.describe oracle."""
import ast
import pathlib
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[2]
SOURCE = (ROOT / 'src/cad/methods/shared/entity-occurrence-description.py').read_text()
TREE = ast.parse(SOURCE)
FUNCTIONS = [
    node for node in TREE.body
    if isinstance(node, ast.FunctionDef)
    and node.name in (
        '_cad_occurrence_value_is_none',
        '_cad_entity_native_occurrence_snapshot',
    )
]
if len(FUNCTIONS) != 2:
    raise AssertionError('Expected the occurrence null helper and snapshot')
SNAPSHOT = {}
exec(compile(ast.Module(body=FUNCTIONS, type_ignores=[]), '<occurrence-snapshot>', 'exec'), SNAPSHOT)

ORACLE = {}
exec(
    compile(
        (ROOT / 'tests/fixtures/cad-component-description-oracle.py').read_text(),
        '<frozen-cad-query-context>',
        'exec',
    ),
    ORACLE,
)
ORACLE['_cad_kind'] = lambda entity: (
    'occurrence' if ORACLE['_cad_type'](entity) == 'Occurrence'
    else ORACLE['_cad_type'](entity)
)


class FakeSdkObject:
    def __init__(self, properties=None, methods=None):
        object.__setattr__(self, '_properties', dict(properties or {}))
        object.__setattr__(self, '_methods', dict(methods or {}))
        object.__setattr__(self, 'reads', [])

    def __getattribute__(self, name):
        if name in ('_properties', '_methods', 'reads', '__class__'):
            return object.__getattribute__(self, name)
        properties = object.__getattribute__(self, '_properties')
        methods = object.__getattribute__(self, '_methods')
        if name in properties:
            object.__getattribute__(self, 'reads').append(name)
            value = properties[name]
            if isinstance(value, BaseException):
                raise value
            return value
        if name in methods:
            object.__getattribute__(self, 'reads').append(name)
            return methods[name]
        raise AttributeError(name)


def point(x, y, z):
    return FakeSdkObject({'x': x, 'y': y, 'z': z})


def bounding_box(object_type='adsk::core::BoundingBox3D'):
    return FakeSdkObject({
        'objectType': object_type,
        'minPoint': point(-1, -2, -3),
        'maxPoint': point(4, 5, 6),
    })


def matrix(object_type='adsk::core::Matrix3D'):
    return FakeSdkObject(
        {'objectType': object_type},
        {'asArray': lambda: [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0,
                             0.0, 0.0, 1.0, 0.0, 2.0, 3.0, 4.0, 1.0]},
    )


def occurrence(**overrides):
    properties = {
        'objectType': 'adsk::fusion::Occurrence',
        'isValid': True,
        'isVisible': False,
        'boundingBox': bounding_box(),
        'transform2': matrix(),
    }
    properties.update(overrides)
    return FakeSdkObject(properties)


class Context:
    def __init__(self, reference):
        self.reference = reference

    def ref(self, _entity):
        return dict(self.reference)


def trace(entity):
    box = entity._properties.get('boundingBox')
    transform = entity._properties.get('transform2')
    points = []
    if isinstance(box, FakeSdkObject):
        points.extend((box._properties.get('minPoint'), box._properties.get('maxPoint')))
    return (
        list(entity.reads),
        list(box.reads) if isinstance(box, FakeSdkObject) else [],
        [list(item.reads) for item in points if isinstance(item, FakeSdkObject)],
        list(transform.reads) if isinstance(transform, FakeSdkObject) else [],
    )


def canonical_attribute_trace(entity):
    actual = trace(entity)
    return (
        [name for name in actual[0] if name != 'objectType'],
        *actual[1:],
    )


class OccurrenceSnapshotTests(unittest.TestCase):
    def setUp(self):
        self.reference = {
            'kind': 'occurrence',
            'token': 'occurrence-token',
            'name': 'Gear:1',
            'component': {'kind': 'component', 'name': 'root'},
        }

    def test_canonical_values_key_order_and_getter_order_match_frozen_oracle(self):
        expected_entity = occurrence()
        expected = ORACLE['canonical_describe'](Context(self.reference), expected_entity)
        actual_entity = occurrence()
        actual = SNAPSHOT['_cad_entity_native_occurrence_snapshot'](
            actual_entity, self.reference)
        self.assertEqual(actual, expected)
        self.assertEqual(list(actual), list(expected))
        self.assertEqual(
            canonical_attribute_trace(actual_entity),
            canonical_attribute_trace(expected_entity),
        )
        self.assertEqual(self.reference['token'], 'occurrence-token')
        self.assertEqual(actual['boundingBox'], {
            'min': [-1.0, -2.0, -3.0],
            'max': [4.0, 5.0, 6.0],
            'units': 'cm',
        })
        self.assertEqual(actual['transform'], {
            'type': 'Matrix3D',
            'matrix': [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0,
                       0.0, 0.0, 1.0, 0.0, 2.0, 3.0, 4.0, 1.0],
        })
        for key in ('isSolid', 'isSuppressed', 'errorOrWarningMessage',
                    'healthState', 'geometry', 'area', 'volume', 'length'):
            self.assertNotIn(key, actual)

    def test_nullable_canonical_values_are_preserved(self):
        properties = {
            'isValid': None,
            'isVisible': None,
            'boundingBox': None,
            'transform2': None,
        }
        expected_entity = occurrence(**properties)
        expected = ORACLE['canonical_describe'](Context(self.reference), expected_entity)
        actual_entity = occurrence(**properties)
        actual = SNAPSHOT['_cad_entity_native_occurrence_snapshot'](
            actual_entity, self.reference)
        self.assertEqual(actual, expected)
        self.assertIsNone(actual['isValid'])
        self.assertIsNone(actual['isVisible'])
        self.assertIsNone(actual['boundingBox'])
        self.assertIsNone(actual['transform'])

    def test_native_getter_errors_keep_the_canonical_exception(self):
        for name in ('boundingBox', 'transform2'):
            with self.subTest(name=name):
                failure = RuntimeError(name + ' getter failed')
                expected_entity = occurrence(**{name: failure})
                actual_entity = occurrence(**{name: failure})
                with self.assertRaisesRegex(RuntimeError, name + ' getter failed'):
                    ORACLE['canonical_describe'](Context(self.reference), expected_entity)
                with self.assertRaisesRegex(RuntimeError, name + ' getter failed'):
                    SNAPSHOT['_cad_entity_native_occurrence_snapshot'](
                        actual_entity, self.reference)

    def test_required_fields_and_sdk_types_fail_closed_on_drift(self):
        for properties in (
            {'objectType': 'adsk::fusion::BRepOccurrence'},
            {'isValid': 1},
            {'isVisible': 1},
            {'isSolid': False},
            {'isSuppressed': False},
            {'errorOrWarningMessage': ''},
            {'healthState': 0},
            {'geometry': None},
            {'area': 1.0},
            {'volume': 2.0},
            {'length': 3.0},
            {'boundingBox': bounding_box('adsk::core::Matrix3D')},
            {'transform2': matrix('adsk::core::BoundingBox3D')},
        ):
            with self.subTest(properties=properties):
                with self.assertRaises(ValueError):
                    SNAPSHOT['_cad_entity_native_occurrence_snapshot'](
                        occurrence(**properties), self.reference)

    def test_missing_required_properties_fail_closed(self):
        for name in ('isValid', 'isVisible', 'boundingBox'):
            with self.subTest(name=name):
                entity = occurrence()
                entity._properties.pop(name)
                with self.assertRaises(ValueError):
                    SNAPSHOT['_cad_entity_native_occurrence_snapshot'](
                        entity, self.reference)
        entity = occurrence()
        entity._properties.pop('transform2')
        with self.assertRaises(AttributeError):
            SNAPSHOT['_cad_entity_native_occurrence_snapshot'](entity, self.reference)


if __name__ == '__main__':
    unittest.main()
