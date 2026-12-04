import inspect
import math
import sys
import types
import unittest


namespace = {}
exec(compile(sys.stdin.read(), '<prepared-root-expression>', 'exec'), namespace)


class UnitsManager:
    def __init__(self):
        self.calls = []
        self.values = {
            ('2 mm', 'cm'): 0.2,
            ('width', 'cm'): 4.5,
            ('90 deg', 'rad'): math.pi / 2,
            ('offset', 'rad'): 0.25,
            ('unitlessRef', 'cm'): 3.0,
            ('unitlessRef', 'rad'): 3.0,
            ('unitlessRef', 'cm/cm'): 3.0,
            ('2*pi', 'cm'): 6.28,
            ('infinite cm', 'cm'): math.inf,
            ('infinite rad', 'rad'): math.inf,
        }

    def isValidExpression(self, expression, units):
        self.calls.append((expression, units))
        return (expression, units) in self.values

    def evaluateExpression(self, expression, units):
        return self.values[(expression, units)]


class RootExpressionTests(unittest.TestCase):
    def setUp(self):
        self.document = types.SimpleNamespace(
            creationId='root-expression-document', isValid=True)
        self.units = UnitsManager()
        self.root = object()
        self.design = types.SimpleNamespace(
            rootComponent=self.root,
            parentDocument=self.document,
            unitsManager=self.units,
        )
        self.context = namespace['_CadQueryContext'](
            self.document, self.design,
            namespace['_cad_basic_reference_resolver'],
            namespace['_cad_basic_reference_ref_root'])

    def invoke(self, length_expression='2 mm', angle_expression='90 deg'):
        operation = namespace['_cad_root_expression_probe']
        values = {
            'length_expression': length_expression,
            'angle_expression': angle_expression,
        }
        parameters = tuple(inspect.signature(operation).parameters)[2:]
        arguments = [self.document, self.design]
        arguments.extend(values[name] for name in parameters)
        return operation(*arguments)

    def test_prepared_caller_returns_canonical_length_and_angle_values(self):
        operation = namespace['_cad_root_expression_probe']
        parameters = tuple(inspect.signature(operation).parameters)[2:]
        expected = {
            'length_expression': 0.2,
            'angle_expression': math.pi / 2,
        }
        result = self.invoke(' 2 mm ', ' 90 deg ')
        self.assertEqual(
            result[:-1],
            tuple(expected[name] for name in parameters))
        self.assertEqual(
            result[-1], {'kind': 'component', 'name': 'root'})
        expected_calls = []
        if 'length_expression' in parameters:
            expected_calls.extend([('2 mm', 'cm'), ('2 mm', 'cm/cm')])
        if 'angle_expression' in parameters:
            expected_calls.extend([('90 deg', 'rad'), ('90 deg', 'cm/cm')])
        self.assertEqual(self.units.calls, expected_calls)

    def test_parameter_references_keep_dimensioned_results(self):
        operation = namespace['_cad_root_expression_probe']
        parameters = tuple(inspect.signature(operation).parameters)[2:]
        expected = {
            'length_expression': 4.5,
            'angle_expression': 0.25,
        }
        result = self.invoke('width', 'offset')
        self.assertEqual(
            result[:-1],
            tuple(expected[name] for name in parameters))
        self.assertEqual(
            result[-1], {'kind': 'component', 'name': 'root'})

    def test_rejects_non_string_empty_and_implicit_constant_expressions(self):
        for method in ('length', 'angle'):
            if not hasattr(self.context, method):
                continue
            evaluate = getattr(self.context, method)
            for expression in (1, True, None, '', '  ', '1', '2*pi'):
                with self.subTest(method=method, expression=expression), \
                        self.assertRaises(ValueError):
                    evaluate(expression)
            with self.subTest(method=method, expression='2*pi'), \
                    self.assertRaisesRegex(
                        ValueError,
                        'Explicit units or a parameter reference are required'):
                evaluate('2*pi')
            self.assertEqual(self.units.calls, [])

    def test_rejects_dimensionless_and_incompatible_expressions(self):
        cases = []
        if hasattr(self.context, 'length'):
            cases.extend([
                ('length', 'unitlessRef'),
                ('length', '1 deg'),
            ])
        if hasattr(self.context, 'angle'):
            cases.extend([
                ('angle', 'unitlessRef'),
                ('angle', '2 mm'),
            ])
        for method, expression in cases:
            with self.subTest(method=method, expression=expression), \
                    self.assertRaises(ValueError):
                getattr(self.context, method)(expression)

    def test_rejects_non_finite_evaluations(self):
        for method in ('length', 'angle'):
            if not hasattr(self.context, method):
                continue
            expression = 'infinite cm' if method == 'length' else 'infinite rad'
            with self.subTest(method=method), \
                    self.assertRaisesRegex(ValueError, 'non-finite'):
                getattr(self.context, method)(expression)


if __name__ == '__main__':
    unittest.main()
