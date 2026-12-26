import ast
import json
import sys
from types import SimpleNamespace
from typing import cast as _cad_cast


class Entity:
    def __init__(self, kind, name, token):
        self.objectType = 'adsk::fusion::' + kind
        self.name = name
        self.entityToken = token


request = json.load(sys.stdin)
kind = request['kind']
serializer = '_cad_basic_reference_ref_' + kind
tree = ast.parse(request['source'])
functions = {'_cad_type', '_cad_basic_reference_ref_root', serializer}
selected = [
    node for node in tree.body
    if isinstance(node, ast.FunctionDef) and node.name in functions
]
scope = {'_cad_cast': _cad_cast}
exec(compile(ast.Module(body=selected, type_ignores=[]),
             '<prepared-basic-reference-serializer>', 'exec'), scope)

root = Entity('Component', 'Root', 'root-token')
context = SimpleNamespace(root=root)
native_component = Entity('Component', 'Part', 'part-token')
owner_component = Entity('Component', 'Part proxy', 'part-proxy-token')
owner_occurrence_native = Entity(
    'Occurrence', 'Owner occurrence', 'owner-occurrence-token')
owner_occurrence_native.component = native_component
owner_occurrence_native.fullPathName = 'Assembly:1+Part:1'
owner_occurrence = Entity(
    'Occurrence', 'Owner occurrence', 'owner-occurrence-token')
owner_occurrence.nativeObject = owner_occurrence_native
owner_occurrence.fullPathName = owner_occurrence_native.fullPathName
owner_component.assemblyContext = owner_occurrence

entity_occurrence_native = Entity(
    'Occurrence', 'Entity occurrence', 'entity-occurrence-token')
entity_occurrence_native.component = native_component
entity_occurrence_native.fullPathName = 'Assembly:1+Part:2'
entity_occurrence = Entity(
    'Occurrence', 'Entity occurrence', 'entity-occurrence-token')
entity_occurrence.nativeObject = entity_occurrence_native
entity_occurrence.fullPathName = entity_occurrence_native.fullPathName

target = Entity(
    'BRepFace' if kind == 'face' else 'ConstructionPlane',
    kind + ' target',
    kind + '-token')
if kind == 'face':
    target.body = SimpleNamespace(parentComponent=owner_component)
else:
    target.component = owner_component
target.assemblyContext = entity_occurrence

root_owned_target = Entity(
    'BRepFace' if kind == 'face' else 'ConstructionPlane',
    'Root-owned target',
    'root-owned-token')
if kind == 'face':
    root_owned_target.body = SimpleNamespace(parentComponent=root)
else:
    root_owned_target.component = root

serialize = scope[serializer]
result = {
    'root': serialize(context, root),
    'native': serialize(context, target),
    'rootOwner': serialize(context, root_owned_target),
}
invalid_kind = 'BRepBody' if kind == 'face' else 'BRepFace'
try:
    serialize(context, Entity(invalid_kind, 'Wrong kind', 'wrong-token'))
except Exception as error:
    result['invalid'] = {
        'name': type(error).__name__,
        'message': str(error),
    }
print(json.dumps(result, sort_keys=True))
