"""Retained basic resolver scenarios, without the legacy checkout or runtime."""
import json
from pathlib import Path
import sys
import types
import unittest


class Entity:
    def __init__(self, kind, name, owner=None, token=None):
        self.objectType = 'adsk::fusion::' + kind
        self.name = name
        self.entityToken = token or name
        self.parentComponent = owner


class Collection:
    def __init__(self, values=()):
        self.values = list(values)

    @property
    def count(self):
        return len(self.values)

    def item(self, index):
        return self.values[index]


class Attributes:
    def __init__(self):
        self.values = {}

    def itemByName(self, group, name):
        return self.values.get((group, name))


adsk = types.ModuleType('adsk')
adsk.__path__ = []
adsk.core = types.ModuleType('adsk.core')
adsk.fusion = types.ModuleType('adsk.fusion')
adsk.core.Base = Entity
sys.modules.update({'adsk': adsk, 'adsk.core': adsk.core, 'adsk.fusion': adsk.fusion})
source_path = Path(__file__).resolve().parents[2] / 'src/cad/methods/shared/entity-context.py'
namespace = {}
exec(compile(source_path.read_text(), str(source_path), 'exec'), namespace)
attribute_source = (
    Path(__file__).resolve().parents[2]
    / 'runtime/python/cad/entity_attribute_get.py'
)
attribute_namespace = {}
exec(compile(attribute_source.read_text(), str(attribute_source), 'exec'), attribute_namespace)


class ReferenceTests(unittest.TestCase):
    def setUp(self):
        self.root = self.component('Root')
        self.child = self.component('Part')
        self.tokens = {self.child.entityToken: [self.child]}
        self.doc = types.SimpleNamespace(
            creationId='owned-document', isValid=True, name='Pinned fixture')
        self.design = types.SimpleNamespace(
            rootComponent=self.root, parentDocument=self.doc,
            allComponents=Collection([self.root, self.child]),
            allParameters=Collection(), findEntityByToken=lambda token: self.tokens.get(token, []))
        self.ctx = namespace['_cad_entity_context'](self.doc, self.design)

    def component(self, name):
        entity = Entity('Component', name)
        entity.attributes = Attributes()
        for collection in ('bRepBodies', 'sketches', 'features', 'constructionPlanes',
                           'constructionAxes', 'constructionPoints', 'allOccurrences'):
            setattr(entity, collection, Collection())
        return entity

    def body(self, name='Body', owner=None, token=None):
        owner = owner or self.root
        entity = Entity('BRepBody', name, owner, token)
        owner.bRepBodies.values.append(entity)
        self.tokens.setdefault(entity.entityToken, []).append(entity)
        return entity

    def test_root_identity_does_not_emit_unresolvable_root_token(self):
        self.assertIs(self.ctx.resolve('root'), self.root)
        self.assertEqual(self.ctx.ref(self.root), {'kind': 'component', 'name': 'root'})

    def test_body_serializer_preserves_owner_and_occurrence_identity(self):
        body = self.body('Scoped', self.child, token='body-token')
        occurrence = Entity(
            'Occurrence', 'Part', token='occurrence-token')
        occurrence.component = self.child
        occurrence.fullPathName = 'Assembly:1+Part:1'
        body.assemblyContext = occurrence

        body_reference = namespace['_cad_basic_reference_ref_body'](
            self.ctx, body)
        self.assertEqual(
            body_reference,
            {
                'token': 'body-token',
                'kind': 'body',
                'name': 'Scoped',
                'component': {
                    'token': 'Part',
                    'kind': 'component',
                    'name': 'Part',
                },
                'occurrence': {
                    'token': 'occurrence-token',
                    'kind': 'occurrence',
                    'name': 'Part',
                    'component': {
                        'token': 'Part',
                        'kind': 'component',
                        'name': 'Part',
                    },
                    'path': 'Assembly:1+Part:1',
                },
            })
        self.assertEqual(body_reference, self.ctx.ref(body))
        self.assertEqual(
            namespace['_cad_basic_reference_ref_body'](self.ctx, self.root),
            {'kind': 'component', 'name': 'root'})

    def test_body_token_helpers_preserve_scope_path_and_proxy_identity(self):
        root_body = self.body('Shared', self.root, token='shared-token')
        child_body = self.body('Shared', self.child, token='shared-token')
        scoped = namespace['_cad_basic_reference_token_body_scope'](
            [root_body, child_body], self.child)
        self.assertEqual(scoped, [child_body])
        self.assertIs(
            namespace['_cad_unique'](scoped, 'Entity token'), child_body)
        self.assertIs(
            namespace['_cad_basic_reference_body_owner'](child_body),
            self.child)
        duplicate = self.body(
            'Other Shared', self.child, token='shared-token')
        self.assertEqual(
            namespace['_cad_basic_reference_token_body_scope'](
                [root_body, child_body, duplicate], self.child),
            [child_body, duplicate])
        with self.assertRaisesRegex(ValueError, 'found 2'):
            namespace['_cad_unique'](
                [child_body, duplicate], 'Entity token')

        occurrence = Entity('Occurrence', 'Part', token='occurrence-token')
        occurrence.fullPathName = 'Assembly:1+Part:1'
        occurrence.nativeObject = child_body
        self.root.allOccurrences = Collection([occurrence])
        self.assertEqual(
            namespace['_cad_basic_reference_token_path'](
                self.ctx, {'path': occurrence.fullPathName},
                [root_body, child_body]),
            [occurrence])
        self.assertEqual(
            namespace['_cad_basic_reference_token_path'](
                self.ctx, {'path': 'Assembly:1+Other:1'},
                [root_body, child_body]),
            [])

        requested = Entity('Occurrence', 'Requested', token='requested-token')
        native_proxy = Entity('BRepBody', 'Shared', self.child, token='shared-token')
        child_body.createForAssemblyContext = lambda context: native_proxy
        proxy = namespace['_cad_entity_proxy'](child_body, requested)
        proxy.assemblyContext = requested
        self.assertIs(proxy, native_proxy)
        self.assertIs(
            namespace['_cad_entity_proxy'](proxy, requested), proxy)

    def test_selected_basic_reference_handlers_fail_closed(self):
        def selected_resolver(context, ref, kind):
            if ref == 'root':
                return namespace['_cad_basic_reference_root'](context)
            raise RuntimeError('Basic reference source branch was not included')

        context = namespace['CadContext'](
            self.doc, self.design, selected_resolver,
            namespace['_cad_basic_reference_ref_full'])
        self.assertIs(context.resolve('root'), self.root)
        with self.assertRaisesRegex(
                RuntimeError, 'source branch was not included'):
            context.resolve('Part')

    def test_observed_alias_handler_checks_exact_raw_snapshot(self):
        body = self.body('Target')
        raw = json.dumps(self.ctx.ref(body))
        self.root.attributes.values[('fmcad.aliases', 'alias')] = types.SimpleNamespace(
            value=raw)
        context = namespace['CadContext'](
            self.doc, self.design,
            namespace['_cad_resolve_basic_reference_full'],
            namespace['_cad_basic_reference_ref_full'], {'alias': raw})
        self.assertIs(context.resolve('alias', 'body'), body)
        self.root.attributes.values[('fmcad.aliases', 'alias')].value = '{"name":"changed"}'
        with self.assertRaisesRegex(RuntimeError, 'alias changed'):
            context.resolve('alias', 'body')

    def test_token_is_authoritative_over_stale_name_not_kind_or_scope(self):
        body = self.body()
        self.assertIs(self.ctx.resolve({'token': body.entityToken, 'name': 'old name'}), body)
        with self.assertRaisesRegex(ValueError, 'found 0'):
            self.ctx.resolve({'token': body.entityToken, 'kind': 'face'})
        with self.assertRaisesRegex(ValueError, 'found 0'):
            self.ctx.resolve({'token': body.entityToken, 'component': 'Part'})
        self.assertIs(self.ctx.resolve({'token': body.entityToken, 'component': 'root'}), body)

    def test_name_scope_alias_and_ambiguous_reference(self):
        body = self.body()
        scoped = self.body('Scoped', self.child)
        self.assertIs(self.ctx.resolve('Body', 'body'), body)
        self.assertIs(self.ctx.resolve({'name': 'Scoped', 'component': 'Part'}, 'body'), scoped)
        self.root.attributes.values[('fmcad.aliases', 'alias')] = types.SimpleNamespace(
            value=json.dumps(self.ctx.ref(body)))
        self.assertIs(self.ctx.resolve('alias', 'body'), body)
        self.body()
        with self.assertRaisesRegex(ValueError, 'found 2'):
            self.ctx.resolve('Body', 'body')
        with self.assertRaisesRegex(ValueError, 'found 0'):
            self.ctx.resolve('missing')
        with self.assertRaisesRegex(ValueError, 'kind conflicts'):
            self.ctx.resolve({'name': 'Body', 'kind': 'body'}, 'face')

    def test_attribute_get_uses_physical_name_when_root_alias_is_absent(self):
        body = self.body('Body')
        body.attributes = Attributes()
        body.attributes.values[('coverage', 'source')] = types.SimpleNamespace(
            name='source', value='physical-body-value')

        result = attribute_namespace['entity_attribute_get'](
            self.ctx,
            {
                'ref': {'kind': 'body', 'name': 'Body'},
                'group': 'coverage',
                'name': 'source',
            })

        self.assertEqual(result['attributes'], [
            {'name': 'source', 'value': 'physical-body-value'}])
        self.assertEqual(result['resourceIdentity'], self.ctx.ref(body))
        self.assertIsNone(namespace['_cad_alias_snapshot'](self.root, 'Body'))
        self.root.attributes.values[('fmcad.aliases', 'Body')] = types.SimpleNamespace(
            value=json.dumps(self.ctx.ref(body)))
        with self.assertRaisesRegex(RuntimeError, 'changed after its reference snapshot'):
            namespace['_cad_alias_assert_absent'](self.root, 'Body')

    def test_attribute_get_resolves_a_root_alias_and_current_guard_rejects_change(self):
        body = self.body('Alias target')
        body.attributes = Attributes()
        body.attributes.values[('coverage', 'source')] = types.SimpleNamespace(
            name='source', value='alias-target-value')
        raw = json.dumps(self.ctx.ref(body))
        self.root.attributes.values[('fmcad.aliases', 'bodyAlias')] = types.SimpleNamespace(
            value=raw)

        namespace['_cad_alias_assert_current'](self.root, 'bodyAlias', raw)
        result = attribute_namespace['entity_attribute_get'](
            self.ctx,
            {
                'ref': {'kind': 'body', 'name': 'bodyAlias'},
                'group': 'coverage',
                'name': 'source',
            })
        self.assertEqual(result['attributes'], [
            {'name': 'source', 'value': 'alias-target-value'}])
        self.assertEqual(result['resourceIdentity'], self.ctx.ref(body))

        self.root.attributes.values[('fmcad.aliases', 'bodyAlias')].value = '{}'
        with self.assertRaisesRegex(RuntimeError, 'changed after its reference snapshot'):
            namespace['_cad_alias_assert_current'](self.root, 'bodyAlias', raw)

    def test_alias_reader_preserves_raw_values_and_physical_unique_semantics(self):
        physical = self.body('alias')
        target = self.body('target')
        attribute = types.SimpleNamespace(value=json.dumps(self.ctx.ref(physical)))
        key = ('fmcad.aliases', 'alias')
        self.root.attributes.values[key] = attribute
        original_reader = namespace['_cad_alias_snapshot']
        reads = []

        def read_alias(root, name):
            reads.append((root, name))
            return original_reader(root, name)

        namespace['_cad_alias_snapshot'] = read_alias
        try:
            self.assertEqual(original_reader(self.root, 'alias'), attribute.value)
            self.assertIs(self.ctx.resolve('alias', 'body'), physical)
            attribute.value = json.dumps(self.ctx.ref(target))
            with self.assertRaisesRegex(ValueError, 'found 2'):
                self.ctx.resolve('alias', 'body')
            attribute.value = ''
            with self.assertRaises(json.JSONDecodeError):
                self.ctx.resolve('alias', 'body')
            del self.root.attributes.values[key]
            self.assertIs(self.ctx.resolve('alias', 'body'), physical)
            with self.assertRaisesRegex(ValueError, 'found 0'):
                self.ctx.resolve('absent', 'body')
            self.assertEqual(
                [name for _, name in reads],
                ['alias', 'alias', 'alias', 'alias', 'absent'])
        finally:
            namespace['_cad_alias_snapshot'] = original_reader

    def test_token_ambiguity_and_missing_token_never_fall_back_to_name(self):
        self.body(token='same-token')
        self.body('Other', token='same-token')
        with self.assertRaisesRegex(ValueError, 'found 2'):
            self.ctx.resolve({'token': 'same-token'})
        with self.assertRaisesRegex(ValueError, 'found 0'):
            self.ctx.resolve({'token': 'missing-token', 'name': 'Body'})

    def test_profile_selection_and_injected_basic_resolver_seam(self):
        sketch = Entity('Sketch', 'Section', self.root)
        profiles = [Entity('Profile', 'p0'), Entity('Profile', 'p1')]
        for profile in profiles:
            profile.profileLoops = Collection([object()])
            profile.parentSketch = sketch
        sketch.profiles = Collection(profiles)
        self.root.sketches.values.append(sketch)
        self.tokens[sketch.entityToken] = [sketch]
        selected = self.ctx.resolve({'kind': 'profile', 'sketch': 'Section', 'index': 1})
        self.assertIs(selected, profiles[1])
        self.assertEqual(self.ctx.ref(selected)['index'], 1)
        for index in (-1, 2, True):
            with self.assertRaisesRegex(ValueError, 'in-range zero-based integer'):
                self.ctx.resolve({'kind': 'profile', 'sketch': 'Section', 'index': index})
        with self.assertRaisesRegex(ValueError, 'found 2'):
            self.ctx.resolve({'kind': 'profile', 'sketch': 'Section'})
        calls = []

        def injected_resolver(context, ref, kind):
            data = ref if isinstance(ref, dict) else {'name': ref}
            return namespace['_cad_basic_reference_profile'](
                context, data,
                lambda target, expected: (
                    calls.append((target, expected)), sketch)[1])

        context = namespace['CadContext'](
            self.doc, self.design, injected_resolver,
            namespace['_cad_basic_reference_ref_full'], None, True)
        result = context.resolve(
            {'kind': 'profile', 'sketch': 'injected', 'index': 0}, 'profile')
        self.assertIs(result, profiles[0])
        self.assertEqual(calls, [({'name': 'injected'}, 'sketch')])

    def test_pinned_document_identity_guard(self):
        self.ctx.assert_identity()
        self.doc.creationId = 'different-document'
        with self.assertRaisesRegex(RuntimeError, 'identity changed'):
            self.ctx.assert_identity()
        self.doc.creationId = 'owned-document'
        self.design.parentDocument = object()
        with self.assertRaisesRegex(RuntimeError, 'pinned document'):
            self.ctx.assert_identity()

    def test_occurrence_path_and_proxy_context_are_preserved(self):
        native = Entity('Occurrence', 'Part', token='occurrence-token')
        native.component = self.child
        native.fullPathName = 'Native'
        occurrences = []
        for path in ('Assembly:1+Part:1', 'Assembly:2+Part:1'):
            occurrence = Entity('Occurrence', 'Part', token=native.entityToken)
            occurrence.component = self.child
            occurrence.nativeObject = native
            occurrence.fullPathName = path
            occurrences.append(occurrence)
        self.root.allOccurrences.values = occurrences
        self.tokens[native.entityToken] = [native]
        selected = self.ctx.resolve({
            'token': native.entityToken, 'path': occurrences[1].fullPathName,
            'kind': 'occurrence'})
        self.assertIs(selected, occurrences[1])
        identity = self.ctx.ref(selected)
        self.assertEqual(identity['path'], occurrences[1].fullPathName)
        self.assertIs(self.ctx.resolve(identity), selected)
        body = self.body('Scoped', self.child)
        proxy = Entity('BRepBody', body.name, self.child, body.entityToken)
        proxy.nativeObject = body
        proxy.assemblyContext = selected
        body.createForAssemblyContext = lambda occurrence: (
            proxy if occurrence is selected else None)
        resolved = self.ctx.resolve({'token': body.entityToken, 'occurrence': identity})
        self.assertIs(resolved, proxy)
        self.assertEqual(self.ctx.ref(proxy)['occurrence'], identity)
        with self.assertRaisesRegex(ValueError, 'contexts disagree'):
            self.ctx.resolve({
                'token': body.entityToken, 'component': 'root',
                'occurrence': identity})
        del body.createForAssemblyContext
        with self.assertRaisesRegex(ValueError, 'requested occurrence context'):
            self.ctx.resolve({'token': body.entityToken, 'occurrence': identity})

    def test_profile_token_must_agree_with_explicit_selection(self):
        sketch = Entity('Sketch', 'Section', self.root)
        profiles = [Entity('Profile', 'p0', token='profile0'),
                    Entity('Profile', 'p1', token='profile1')]
        for profile in profiles:
            profile.parentSketch = sketch
            profile.profileLoops = Collection([object()])
            self.tokens[profile.entityToken] = [profile]
        sketch.profiles = Collection(profiles)
        self.root.sketches.values.append(sketch)
        ref = {'kind': 'profile', 'token': 'profile1', 'sketch': 'Section', 'index': 1}
        self.assertIs(self.ctx.resolve(ref), profiles[1])
        self.assertEqual(self.ctx.ref(profiles[1])['index'], 1)
        with self.assertRaisesRegex(ValueError, 'disagrees'):
            self.ctx.resolve(dict(ref, index=0))
        del ref['sketch']
        with self.assertRaisesRegex(ValueError, 'requires a sketch'):
            self.ctx.resolve(ref)

    def test_query_dimensions_keep_explicit_units_and_finite_signed_values(self):
        values = {
            ('2 mm', 'cm'): 0.2,
            ('-1 cm', 'cm'): -1.0,
            ('90 deg', 'rad'): 1.5707963267948966,
            ('infinite cm', 'cm'): float('inf'),
            ('unitlessRef', 'cm'): 3.0,
            ('unitlessRef', 'cm/cm'): 3.0,
        }
        self.design.unitsManager = types.SimpleNamespace(
            isValidExpression=lambda expression, units: (expression, units) in values,
            evaluateExpression=lambda expression, units: values[(expression, units)])
        self.ctx = namespace['_cad_entity_query_context'](
            self.doc, self.design, lambda context, ref, kind: context.root)
        self.assertEqual(self.ctx.length(' 2 mm '), 0.2)
        self.assertEqual(self.ctx.length('-1 cm'), -1.0)
        self.assertAlmostEqual(self.ctx.angle('90 deg'), 1.5707963267948966)
        for expression in ('1e3', '2', 'pi', '1 + 2'):
            with self.assertRaisesRegex(ValueError, 'Explicit units'):
                self.ctx.length(expression)
        with self.assertRaisesRegex(ValueError, 'non-finite'):
            self.ctx.length('infinite cm')
        with self.assertRaisesRegex(ValueError, 'Dimensionless'):
            self.ctx.length('unitlessRef')
        with self.assertRaisesRegex(ValueError, 'incompatible'):
            self.ctx.length('unsupported furlong')
        adsk.core.Point3D = types.SimpleNamespace(create=lambda *xyz: xyz)
        self.assertEqual(self.ctx.point(['2 mm', '-1 cm', '2 mm']), (0.2, -1.0, 0.2))
        for coordinates in (None, {}, [1, 2], [1, 2, 3, 4]):
            with self.assertRaisesRegex(ValueError, 'three length expressions'):
                self.ctx.point(coordinates)

    def test_attribute_readback_handles_root_direct_query_and_nested_alias_query(self):
        body = self.body('PartBody', self.child, token='body-token')
        body.attributes = types.SimpleNamespace(itemByName=lambda group, name:
            types.SimpleNamespace(name=name, value='query-readback')
            if (group, name) == ('coverage', 'source') else None)
        self.root.attributes.values[('coverage', 'source')] = types.SimpleNamespace(
            name='source', value='root-readback')

        calls = []

        def resolve_query(context, ref, kind):
            calls.append((ref, kind))
            query = ref['query']
            query_kind = query['kind']
            filters = query.get('filters', {})
            if query_kind == 'body' and filters.get('name') == 'PartBody':
                return body
            if query_kind == 'component' and filters.get('name') == 'Part':
                return self.child
            raise AssertionError('Unexpected query reference: %r' % ref)

        self.ctx = namespace['_cad_entity_query_context'](
            self.doc, self.design, resolve_query)
        get_attribute = attribute_namespace['entity_attribute_get']

        root_result = get_attribute(self.ctx, {
            'ref': 'root', 'group': 'coverage', 'name': 'source'})
        self.assertEqual(root_result['resourceIdentity'], self.ctx.ref(self.root))
        self.assertEqual(root_result['attributes'], [
            {'name': 'source', 'value': 'root-readback'}])

        direct_query = {
            'query': {'kind': 'body', 'filters': {'name': 'PartBody'}}}
        direct_result = get_attribute(self.ctx, {
            'ref': direct_query, 'group': 'coverage', 'name': 'source'})
        self.assertEqual(direct_result['resourceIdentity'], self.ctx.ref(body))
        self.assertEqual(direct_result['attributes'], [
            {'name': 'source', 'value': 'query-readback'}])
        self.assertEqual(calls, [(direct_query, None)])

        alias_query = {
            'query': {'kind': 'component', 'filters': {'name': 'Part'}}}
        self.root.attributes.values[
            ('fmcad.aliases', 'storedScopeAlias')] = types.SimpleNamespace(
                value=json.dumps(alias_query))
        nested_reference = {
            'kind': 'body', 'token': 'body-token',
            'name': 'stale display name', 'component': 'storedScopeAlias'}
        nested_result = get_attribute(self.ctx, {
            'ref': nested_reference, 'group': 'coverage', 'name': 'source'})
        self.assertEqual(nested_result['resourceIdentity'], self.ctx.ref(body))
        self.assertEqual(nested_result['attributes'], [
            {'name': 'source', 'value': 'query-readback'}])
        self.assertEqual(calls, [
            (direct_query, None), (alias_query, None)])


if __name__ == '__main__':
    unittest.main()
