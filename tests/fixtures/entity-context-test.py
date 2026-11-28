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


class ReferenceTests(unittest.TestCase):
    def setUp(self):
        self.root = self.component('Root')
        self.child = self.component('Part')
        self.tokens = {}
        self.doc = types.SimpleNamespace(creationId='owned-document', isValid=True)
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
        result = self.ctx._cad_resolve_basic_reference(
            {'kind': 'profile', 'sketch': 'injected', 'index': 0}, 'profile',
            lambda ref, kind: (calls.append((ref, kind)), sketch)[1],
            lambda data: (self.root, None))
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


if __name__ == '__main__':
    unittest.main()
