import ast
import json
import sys
from types import SimpleNamespace
from typing import cast as _cad_cast


class Collection:
    def __init__(self, items):
        self._items = items
        self.count = len(items)

    def item(self, index):
        return self._items[index]


request = json.load(sys.stdin)
tree = ast.parse(request['source'])
helper = next(
    node for node in tree.body
    if isinstance(node, ast.FunctionDef) and
    node.name == '_cad_basic_reference_name_candidates_body_subentities_root')
scope = {'_cad_cast': _cad_cast}
exec(compile(ast.Module(body=[helper], type_ignores=[]),
             '<prepared-root-candidate-helper>', 'exec'), scope)

items = [SimpleNamespace(name=name) for name in request['candidateNames']]
body = SimpleNamespace(
    **{request['collectionName']: Collection(items)})
component = SimpleNamespace(bRepBodies=Collection([body]))
matches = scope[helper.name](
    request['requestedName'], component, request['collectionName'])
print(json.dumps([entity.name for entity in matches]))
