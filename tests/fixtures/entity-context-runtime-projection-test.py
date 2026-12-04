import ast
import math
import sys
import types
import unittest


payload = ast.parse(sys.stdin.read())
selected_classes = {
    node.name: node for node in payload.body
    if isinstance(node, ast.ClassDef)
    and node.name in ('CadContext', '_CadQueryContext')
}
if set(selected_classes) != {'CadContext', '_CadQueryContext'}:
    raise AssertionError('Expected compiler-projected context classes')

adsk = types.ModuleType('adsk')
adsk.__path__ = []
adsk.core = types.ModuleType('adsk.core')
adsk.fusion = types.ModuleType('adsk.fusion')


class Point3D:
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z

    @staticmethod
    def create(x, y, z):
        return Point3D(x, y, z)


adsk.core.Point3D = Point3D
sys.modules.update({
    'adsk': adsk,
    'adsk.core': adsk.core,
    'adsk.fusion': adsk.fusion,
})

required_bindings = {'_cad_cast', '_CAD_UNITLESS', 'math', 're', 'adsk'}
module = []
for statement in payload.body:
    if isinstance(statement, ast.ClassDef) and statement.name in selected_classes:
        module.append(statement)
    elif isinstance(statement, ast.Assign) and any(
            isinstance(target, ast.Name) and target.id == '_CAD_UNITLESS'
            for target in statement.targets):
        module.append(statement)
    elif isinstance(statement, (ast.Import, ast.ImportFrom)):
        if isinstance(statement, ast.ImportFrom) and statement.module == '__future__':
            module.append(statement)
            continue
        aliases = [
            alias for alias in statement.names
            if (alias.asname or (
                alias.name.split('.')[0]
                if isinstance(statement, ast.Import) else alias.name
            )) in required_bindings
        ]
        if aliases:
            module.append(ast.copy_location(
                ast.Import(names=aliases) if isinstance(statement, ast.Import)
                else ast.ImportFrom(module=statement.module, names=aliases,
                                   level=statement.level),
                statement))

namespace = {}
exec(compile(ast.Module(body=module, type_ignores=[]),
             '<compiler-projected-context>', 'exec'), namespace)


class UnitsManager:
    def __init__(self):
        self.calls = []
        self.values = {
            ('2 mm', 'cm'): 0.2,
            ('-1 cm', 'cm'): -1.0,
            ('0 mm', 'cm'): 0.0,
            ('90 deg', 'rad'): math.pi / 2,
            ('unitlessRef', 'cm'): 3.0,
            ('unitlessRef', 'cm/cm'): 3.0,
            ('4', 'cm/cm'): 4.0,
            ('1 cm / 1 cm', 'cm/cm'): 1.0,
            ('infinite cm', 'cm'): math.inf,
        }

    def isValidExpression(self, expression, units):
        self.calls.append((expression, units))
        return (expression, units) in self.values

    def evaluateExpression(self, expression, units):
        return self.values[(expression, units)]


class RuntimeProjectionTests(unittest.TestCase):
    def setUp(self):
        self.document = types.SimpleNamespace(
            creationId='projection-document', isValid=True)
        self.units = UnitsManager()
        self.design = types.SimpleNamespace(
            rootComponent=object(),
            parentDocument=self.document,
            unitsManager=self.units,
        )
        self.context = namespace['_CadQueryContext'](
            self.document, self.design, lambda *_: None, lambda *_: None)

    def test_length_preserves_explicit_units_and_signed_values(self):
        self.assertAlmostEqual(self.context.length(' 2 mm '), 0.2)
        self.assertEqual(self.context.length('-1 cm'), -1.0)
        self.assertEqual(self.units.calls, [
            ('2 mm', 'cm'),
            ('2 mm', 'cm/cm'),
            ('-1 cm', 'cm'),
            ('-1 cm', 'cm/cm'),
        ])

    def test_expression_uses_historical_default_units_and_normalization(self):
        self.assertEqual(
            self.context._expression(' 90 deg '),
            ('90 deg', math.pi / 2))
        self.assertEqual(self.units.calls, [
            ('90 deg', 'cm'),
            ('90 deg', 'rad'),
        ])

    def test_expression_keeps_explicit_dimensionless_mode(self):
        self.assertEqual(self.context._expression('4', '', unitless=True),
                         ('4', 4.0))
        self.assertEqual(
            self.context._expression('1 cm / 1 cm', '', unitless=True),
            ('1 cm / 1 cm', 1.0))
        self.assertEqual(
            self.units.calls,
            [('4', 'cm/cm'), ('1 cm / 1 cm', 'cm/cm')])
        with self.assertRaisesRegex(ValueError, 'Invalid or incompatible'):
            self.context._expression('2 mm', '', unitless=True)

    def test_expression_rejects_implicit_units_dimensionless_values_and_bad_inputs(self):
        for expression in (1, True, None, '', '  ', '1', '2*pi'):
            with self.subTest(expression=expression), self.assertRaises(ValueError):
                self.context.length(expression)
        with self.assertRaisesRegex(ValueError, 'Dimensionless'):
            self.context.length('unitlessRef')
        with self.assertRaisesRegex(ValueError, 'Invalid or incompatible'):
            self.context.length('1 deg')
        with self.assertRaisesRegex(ValueError, 'non-finite'):
            self.context.length('infinite cm')

    def test_expression_default_unit_candidates_keep_historical_order(self):
        with self.assertRaisesRegex(ValueError, 'Invalid or incompatible'):
            self.context._expression('missingParameter')
        self.assertEqual(
            self.units.calls,
            [
                ('missingParameter', 'cm'),
                ('missingParameter', 'rad'),
                ('missingParameter', 'cm/cm'),
                ('missingParameter', 'cm^2'),
                ('missingParameter', 'cm^3'),
                ('missingParameter', 'kg'),
                ('missingParameter', 's'),
            ])

    def test_length_does_not_assign_units_to_dimensionless_parameters(self):
        with self.assertRaisesRegex(ValueError, 'Dimensionless'):
            self.context.length('unitlessRef')
        self.assertEqual(self.units.calls, [
            ('unitlessRef', 'cm'),
            ('unitlessRef', 'cm/cm'),
        ])

    def test_point_converts_three_length_expressions_to_point3d(self):
        point = self.context.point(['2 mm', '-1 cm', '0 mm'])
        self.assertIsInstance(point, Point3D)
        self.assertEqual((point.x, point.y, point.z), (0.2, -1.0, 0.0))

    def test_point_rejects_non_sequences_and_wrong_coordinate_counts(self):
        for coordinates in (None, {}, [1, 2], [1, 2, 3, 4]):
            with self.subTest(coordinates=coordinates), self.assertRaisesRegex(
                    ValueError, 'three length expressions'):
                self.context.point(coordinates)


if __name__ == '__main__':
    unittest.main()
