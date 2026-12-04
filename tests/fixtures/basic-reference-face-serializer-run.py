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
tree = ast.parse(request['source'])
functions = {
    '_cad_type',
    '_cad_basic_reference_ref_root',
    '_cad_basic_reference_ref_face',
}
selected = [
    node for node in tree.body
    if isinstance(node, ast.FunctionDef) and node.name in functions
]
scope = {'_cad_cast': _cad_cast}
exec(compile(ast.Module(body=selected, type_ignores=[]),
             '<prepared-face-reference>', 'exec'), scope)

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

body = SimpleNamespace(parentComponent=owner_component)
native_face = Entity('BRepFace', 'Front face', 'face-token')
native_face.body = body
face_proxy = Entity('BRepFace', 'Front face', 'face-token')
face_proxy.nativeObject = native_face
face_occurrence_native = Entity(
    'Occurrence', 'Face occurrence', 'face-occurrence-token')
face_occurrence_native.component = native_component
face_occurrence_native.fullPathName = 'Assembly:1+Part:2'
face_occurrence = Entity(
    'Occurrence', 'Face occurrence', 'face-occurrence-token')
face_occurrence.nativeObject = face_occurrence_native
face_occurrence.fullPathName = face_occurrence_native.fullPathName
face_proxy.assemblyContext = face_occurrence

serialize = scope['_cad_basic_reference_ref_face']
result = {
    'root': serialize(context, root),
    'native': serialize(context, native_face),
    'proxy': serialize(context, face_proxy),
}
root_owned_face = Entity('BRepFace', 'Root face', 'root-face-token')
root_owned_face.body = SimpleNamespace(parentComponent=root)
result['rootOwner'] = serialize(context, root_owned_face)
try:
    serialize(context, Entity('BRepBody', 'Wrong kind', 'body-token'))
except Exception as error:
    result['invalid'] = {
        'name': type(error).__name__,
        'message': str(error),
    }
print(json.dumps(result, sort_keys=True))
