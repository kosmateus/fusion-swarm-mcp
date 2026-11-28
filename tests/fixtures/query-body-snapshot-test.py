"""Body-only extraction of the historical CadContext.describe contract."""
import ast
from pathlib import Path
from types import SimpleNamespace

source = Path(__file__).resolve().parents[2] / "src/cad/methods/shared/entity-context.py"
tree = ast.parse(source.read_text())
functions = [
    node for node in tree.body
    if isinstance(node, ast.FunctionDef) and node.name in {
        "_cad_entity_assert_body_valid", "_cad_entity_native_body_snapshot"}
]
namespace = {}
exec(compile(ast.Module(body=functions, type_ignores=[]), str(source), "exec"), namespace)
describe = namespace["_cad_entity_native_body_snapshot"]

reference = {
    "token": "opaque-body-token",
    "kind": "body",
    "name": "ArbitraryBody",
    "component": {"kind": "component", "name": "root"},
}
body = SimpleNamespace(
    isValid=True,
    objectType="adsk::fusion::BRepBody",
    isVisible=False,
    isSolid=True,
    boundingBox=SimpleNamespace(
        minPoint=SimpleNamespace(x=-4, y=2, z=7),
        maxPoint=SimpleNamespace(x=5, y=11, z=16),
    ),
    area=486,
    volume=729,
)
result = describe(body, reference)
assert result == {
    **reference,
    "objectType": body.objectType,
    "isValid": True,
    "isVisible": False,
    "isSolid": True,
    "boundingBox": {"min": [-4.0, 2.0, 7.0], "max": [5.0, 11.0, 16.0], "units": "cm"},
    "area": {"value": 486.0, "units": "cm^2"},
    "volume": {"value": 729.0, "units": "cm^3"},
}
assert "boundingBox" not in reference
body.isValid = False
try:
    describe(body, reference)
except ValueError as error:
    assert str(error) == "Invalid entity; re-query current topology"
else:
    raise AssertionError("Invalid topology must be rejected")
print("BODY_SNAPSHOT_PASS")
