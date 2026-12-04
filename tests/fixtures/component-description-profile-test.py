import ast
from pathlib import Path
import types
import unittest


ROOT = Path(__file__).resolve().parents[2]
tree = ast.parse((ROOT / 'src/cad/methods/shared/entity-description-profiles.py').read_text())
selected = [node for node in tree.body if isinstance(node, ast.FunctionDef)
            and node.name == '_cad_entity_component_box_snapshot']
assert len(selected) == 1
namespace = {}
exec(compile(ast.Module(body=selected, type_ignores=[]), '<component-profile>', 'exec'), namespace)
snapshot = namespace['_cad_entity_component_box_snapshot']
oracle = {}
exec((ROOT / 'tests/fixtures/cad-component-description-oracle.py').read_text(), oracle)


class Point:
    def __init__(self, trace, label, values):
        self.trace, self.label, self.values = trace, label, values

    @property
    def x(self):
        self.trace.append(self.label + '.x')
        return self.values[0]

    @property
    def y(self):
        self.trace.append(self.label + '.y')
        return self.values[1]

    @property
    def z(self):
        self.trace.append(self.label + '.z')
        return self.values[2]


class Bounds:
    objectType = 'adsk::core::BoundingBox3D'

    def __init__(self, trace, minimum, maximum):
        self.trace, self.minimum, self.maximum = trace, minimum, maximum

    @property
    def minPoint(self):
        self.trace.append('minPoint')
        return Point(self.trace, 'min', self.minimum)

    @property
    def maxPoint(self):
        self.trace.append('maxPoint')
        return Point(self.trace, 'max', self.maximum)


class Component:
    objectType = 'adsk::fusion::Component'

    def __init__(self, valid=True, minimum=(0, 1, 2), maximum=(3, 4, 5), fail=None):
        self.trace = []
        self.valid = valid
        self.bounds = Bounds(self.trace, minimum, maximum)
        self.fail = fail

    def __getattr__(self, name):
        self.trace.append('missing:' + name)
        raise AttributeError(name)

    @property
    def isValid(self):
        self.trace.append('isValid')
        if self.fail == 'valid':
            raise RuntimeError('validity read failed')
        return self.valid

    @property
    def boundingBox(self):
        self.trace.append('boundingBox')
        if self.fail == 'bounds':
            raise RuntimeError('bounds read failed')
        return self.bounds


class ComponentDescriptionTests(unittest.TestCase):
    def compare(self, **options):
        reference = {'kind': 'component', 'name': 'Root', 'token': 'owned-token',
                     'objectType': 'old', 'isValid': 'old', 'boundingBox': 'old'}
        context = types.SimpleNamespace(ref=lambda _entity: dict(reference))
        expected_entity = Component(**options)
        actual_entity = Component(**options)

        def outcome(call):
            try:
                return ('result', call())
            except Exception as error:
                return ('error', type(error), str(error))

        expected = outcome(lambda: oracle['canonical_describe'](context, expected_entity))
        actual = outcome(lambda: snapshot(actual_entity, reference))
        self.assertEqual(actual, expected)
        self.assertEqual(actual_entity.trace, expected_entity.trace)
        self.assertEqual(reference['boundingBox'], 'old')
        self.assertEqual(reference['isValid'], 'old')
        return actual

    def test_qualified_values_and_invalid_component_match_canonical(self):
        for valid in (True, False):
            with self.subTest(valid=valid):
                result = self.compare(valid=valid, minimum=(-3, 1.25, 0), maximum=(8, 8, 8))
                self.assertEqual(result[1]['isValid'], valid)
                self.assertEqual(result[1]['boundingBox']['units'], 'cm')

    def test_degenerate_and_infinite_coordinates_keep_canonical_semantics(self):
        self.compare(minimum=(0, 0, 0), maximum=(0, 0, 0))
        self.compare(minimum=(-float('inf'), 0, 0), maximum=(float('inf'), 0, 0))

    def test_original_sdk_and_coordinate_errors_keep_order(self):
        self.compare(fail='valid')
        self.compare(fail='bounds')
        self.compare(minimum=(0, 'not-a-number', 0))

    def test_unobserved_optional_properties_refuse_without_fallback(self):
        for key in ('isVisible', 'isSolid', 'isSuppressed', 'errorOrWarningMessage',
                    'healthState', 'geometry', 'area', 'volume', 'length'):
            with self.subTest(key=key):
                entity = Component()
                setattr(entity, key, None)
                with self.assertRaisesRegex(ValueError, 'shape changed'):
                    snapshot(entity, {})

    def test_kind_validity_and_bounding_type_drift_refuse(self):
        entity = Component()
        entity.objectType = 'adsk::fusion::Occurrence'
        with self.assertRaisesRegex(ValueError, 'shape changed'):
            snapshot(entity, {})
        for value in (None, 'true', 1, float('nan')):
            with self.subTest(value=value):
                with self.assertRaisesRegex(ValueError, 'validity shape changed'):
                    snapshot(Component(valid=value), {})
        entity = Component()
        entity.bounds.objectType = 'adsk::core::Point3D'
        with self.assertRaisesRegex(ValueError, 'bounding box shape changed'):
            snapshot(entity, {})
        entity.bounds = None
        with self.assertRaises(AttributeError):
            snapshot(entity, {})

    def test_missing_observed_fields_refuse(self):
        with self.assertRaisesRegex(ValueError, 'shape changed'):
            snapshot(types.SimpleNamespace(objectType='adsk::fusion::Component'), {})
        with self.assertRaisesRegex(ValueError, 'shape changed'):
            snapshot(types.SimpleNamespace(objectType='adsk::fusion::Component', isValid=True), {})


if __name__ == '__main__':
    unittest.main()
