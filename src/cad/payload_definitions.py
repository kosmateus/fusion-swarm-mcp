"""Offline extraction of exact canonical definitions, never source execution."""
import ast
import json
import math
import sys
import textwrap


def bindings(node):
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
        return [node.name]
    if isinstance(node, (ast.Import, ast.ImportFrom)):
        return [alias.asname or (alias.name.split('.')[0]
                if isinstance(node, ast.Import) else alias.name)
                for alias in node.names]
    targets = node.targets if isinstance(node, ast.Assign) else (
        [node.target] if isinstance(node, ast.AnnAssign) else [])
    return [child.id for target in targets for child in ast.walk(target)
            if isinstance(child, ast.Name) and isinstance(child.ctx, ast.Store)]


class NullSpecializer(ast.NodeTransformer):
    """Fold only identity tests with None for explicitly pinned arguments."""
    def __init__(self, names):
        self.names = names

    def predicate(self, node):
        if (isinstance(node, ast.Compare) and len(node.ops) == 1
                and isinstance(node.left, ast.Name) and node.left.id in self.names
                and isinstance(node.comparators[0], ast.Constant)
                and node.comparators[0].value is None):
            if isinstance(node.ops[0], ast.Is):
                return True
            if isinstance(node.ops[0], ast.IsNot):
                return False
        if isinstance(node, ast.BoolOp):
            for expr in node.values:
                value = self.predicate(expr)
                if value is None:
                    return None
                if isinstance(node.op, ast.And) and not value:
                    return False
                if isinstance(node.op, ast.Or) and value:
                    return True
            return value
        return None

    def visit_If(self, node):
        value = self.predicate(node.test)
        if value is None:
            return self.generic_visit(node)
        return self.generic_visit(ast.Module(body=node.body if value else node.orelse,
                                             type_ignores=[])).body

    def visit_IfExp(self, node):
        value = self.predicate(node.test)
        return self.generic_visit(node) if value is None else self.visit(node.body if value else node.orelse)


def omit_basic_reference_callback(node, method, callback, members):
    """Omit one explicitly unused canonical constructor callback, not arbitrary code."""
    if callback not in ('resolver', 'serializer'):
        raise ValueError('Unknown basic reference callback')
    parameter = 'basic_reference_' + callback
    attribute = '_' + parameter
    if node.name != 'CadContext' or method.name != '__init__':
        raise ValueError(f'Basic reference {callback} binding requires CadContext.__init__')
    arguments = method.args.posonlyargs + method.args.args
    names = [argument.arg for argument in arguments]
    successor = 'basic_reference_serializer' if callback == 'resolver' else 'basic_reference_aliases'
    if (parameter not in names or successor not in names
            or names.index(successor) != names.index(parameter) + 1):
        raise ValueError(f'CadContext {callback} argument order changed')
    if callback == 'serializer' and any(
            isinstance(child, ast.Attribute) and child.attr == attribute
            for other in node.body
            if isinstance(other, ast.FunctionDef) and other is not method
            and other.name in members
            for child in ast.walk(other)):
        raise ValueError('Basic reference serializer is required by a selected method')
    assignments = [
        statement for statement in ast.walk(method)
        if isinstance(statement, ast.Assign)
        and len(statement.targets) == 1
        and isinstance(statement.targets[0], ast.Attribute)
        and statement.targets[0].attr == attribute
        and isinstance(statement.targets[0].value, ast.Name)
        and statement.targets[0].value.id == 'self'
        and isinstance(statement.value, ast.Name)
        and statement.value.id == parameter
    ]
    if len(assignments) != 1 or assignments[0] not in method.body:
        raise ValueError(f'CadContext {callback} assignment needs an explicit source plan')
    method.body.remove(assignments[0])
    if any(isinstance(child, ast.Name) and child.id == parameter
           for child in ast.walk(method)):
        raise ValueError(f'Pinned {callback} argument is still used')
    argument = arguments[names.index(parameter)]
    index = arguments.index(argument)
    defaults = method.args.defaults
    default_start = len(arguments) - len(defaults)
    if argument in method.args.posonlyargs:
        method.args.posonlyargs.remove(argument)
    else:
        method.args.args.remove(argument)
    if index >= default_start:
        del defaults[index - default_start]


def project_class(node, members, bindings, overloads, typing_members=(),
                  type_checking_names=(), type_only=False,
                  type_only_class_name=None, type_only_protocol=False,
                  protocol_names=()):
    if (not isinstance(node, ast.ClassDef) or not members and not typing_members
            or len(set(members)) != len(members)
            or len(set(typing_members)) != len(typing_members)):
        raise ValueError('Expected a class and unique requested methods')
    if node.decorator_list or node.keywords:
        raise ValueError('Class decorators and keywords need an explicit source plan')
    if type_only_class_name is not None and (
            not type_only or not isinstance(type_only_class_name, str)
            or not type_only_class_name.isidentifier()):
        raise ValueError('Invalid type-only class name')
    if type_only_protocol and not type_only:
        raise ValueError('A projected Protocol must be type-only')
    if set(bindings) - set(members):
        raise ValueError('Bindings for unselected class method')
    if typing_members and not type_only:
        raise ValueError('Type-only class members require a type-only source')
    methods = []
    implemented = set()
    typed = set()
    for method in node.body:
        if isinstance(method, ast.Expr) and isinstance(method.value, ast.Constant) and isinstance(method.value.value, str):
            continue
        if isinstance(method, ast.If):
            if (not isinstance(method.test, ast.Name)
                    or method.test.id not in type_checking_names or method.orelse):
                raise ValueError('Class initialization needs an explicit source plan')
            if any(not isinstance(declaration, ast.FunctionDef)
                   for declaration in method.body):
                raise ValueError('Class initialization needs an explicit source plan')
            if type_only:
                for declaration in method.body:
                    if declaration.name not in typing_members:
                        continue
                    if (len(declaration.body) != 1
                            or not isinstance(declaration.body[0], ast.Expr)
                            or not isinstance(declaration.body[0].value, ast.Constant)
                            or declaration.body[0].value.value is not Ellipsis):
                        raise ValueError('Type-only class member must be a declaration')
                    if any(not isinstance(decorator, ast.Name)
                           or decorator.id not in overloads
                           for decorator in declaration.decorator_list):
                        raise ValueError('Unsupported type-only class member decorator')
                    methods.append(declaration)
                    typed.add(declaration.name)
            continue
        if not isinstance(method, ast.FunctionDef):
            raise ValueError('Class initialization needs an explicit source plan')
        if method.name not in members:
            continue
        if method.name in implemented:
            raise ValueError('Rebound class member: ' + method.name)
        implemented.add(method.name)
        if type_only:
            if any(not isinstance(decorator, ast.Name)
                   or decorator.id != 'property' and decorator.id not in overloads
                   for decorator in method.decorator_list):
                raise ValueError('Unsupported type-only class member decorator')
            names = dict(bindings.get(method.name, {}))
            for callback in ('resolver', 'serializer'):
                parameter = 'basic_reference_' + callback
                if parameter in names:
                    omit_basic_reference_callback(node, method, callback, members)
                    del names[parameter]
            if names:
                parameters = {arg.arg for arg in method.args.posonlyargs + method.args.args}
                if not set(names) <= parameters or any(v is not None for v in names.values()):
                    raise ValueError('Only known null arguments are supported')
                positional_args = method.args.posonlyargs + method.args.args
                defaults = method.args.defaults
                for argument in tuple(positional_args):
                    if argument.arg not in names:
                        continue
                    index = positional_args.index(argument)
                    default_start = len(positional_args) - len(defaults)
                    if index < default_start:
                        raise ValueError('Bound class-method argument is not optional')
                    default = defaults[index - default_start]
                    if not isinstance(default, ast.Constant):
                        raise ValueError('Bound class-method argument is not optional')
                    if argument in method.args.posonlyargs:
                        method.args.posonlyargs.remove(argument)
                    else:
                        method.args.args.remove(argument)
                    del defaults[index - default_start]
            method.body = [ast.Expr(value=ast.Constant(value=Ellipsis))]
        else:
            if method.decorator_list:
                raise ValueError('Runtime class member decorators need an explicit source plan')
            names = dict(bindings.get(method.name, {}))
            if names:
                parameters = {arg.arg for arg in method.args.posonlyargs + method.args.args + method.args.kwonlyargs}
                if not set(names) <= parameters or any(v is not None for v in names.values()):
                    raise ValueError('Only known null arguments are supported')
                for child in ast.walk(method):
                    if child is not method and isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
                        raise ValueError('Cannot project arguments through nested scopes')
                    if (isinstance(child, ast.Name) and child.id in names and not isinstance(child.ctx, ast.Load)
                            or isinstance(child, (ast.ExceptHandler, ast.MatchAs, ast.MatchStar)) and child.name in names
                            or isinstance(child, ast.MatchMapping) and child.rest in names
                            or isinstance(child, ast.alias) and (child.asname or child.name.split('.')[0]) in names):
                        raise ValueError('Pinned argument is rebound')
                for callback in ('resolver', 'serializer'):
                    parameter = 'basic_reference_' + callback
                    if parameter in names:
                        omit_basic_reference_callback(node, method, callback, members)
                        del names[parameter]
                method = NullSpecializer(names).visit(method)
                if not method.body:
                    method.body = [ast.Pass()]
                positional_args = method.args.posonlyargs + method.args.args
                defaults = method.args.defaults
                default_start = len(positional_args) - len(defaults)
                removable = []
                for index, argument in enumerate(positional_args):
                    if argument.arg not in names or index < default_start:
                        continue
                    default = defaults[index - default_start]
                    if not isinstance(default, ast.Constant):
                        continue
                    if any(isinstance(child, ast.Name) and child.id == argument.arg
                           for statement in method.body for child in ast.walk(statement)):
                        continue
                    removable.append(argument)
                for argument in removable:
                    positional_args = method.args.posonlyargs + method.args.args
                    index = positional_args.index(argument)
                    default_start = len(positional_args) - len(defaults)
                    if index < default_start:
                        raise ValueError('Bound class-method argument is not optional')
                    if argument in method.args.posonlyargs:
                        method.args.posonlyargs.remove(argument)
                    else:
                        method.args.args.remove(argument)
                    del defaults[index - default_start]
        methods.append(method)
    if implemented != set(members) or typed != set(typing_members):
        raise ValueError('Missing or ambiguous class member')
    if type_only_class_name is not None:
        node.name = type_only_class_name
    if type_only_protocol:
        if len(protocol_names) != 1:
            raise ValueError('Type-only Protocol base must be unambiguous')
        protocol = next(iter(protocol_names))
        if not any(isinstance(base, ast.Name) and base.id == protocol
                   for base in node.bases):
            node.bases.append(ast.Name(id=protocol, ctx=ast.Load()))
    node.body = methods
    return ast.unparse(node) + '\n'


def extract_definition(source, symbol, import_name=None, guard=None, members=None,
                       bindings_plan=None, type_only=False, null_arguments=None,
                       typing_members=(), type_only_class_name=None,
                       type_only_protocol=False):
    tree = ast.parse(source)
    if bindings_plan is not None and members is None or members is not None and import_name is not None:
        raise ValueError('Invalid class projection reference')
    if (type_only_class_name is not None or type_only_protocol) and (
            members is None or not type_only or guard is not None
            or import_name is not None):
        raise ValueError('Invalid type-only class projection')
    statements = tree.body
    if guard is not None:
        statements = [child for statement in statements
                      if isinstance(statement, ast.If)
                      and isinstance(statement.test, ast.Name)
                      and statement.test.id == guard and not statement.orelse
                      for child in statement.body]
    if import_name is not None:
        matches = []
        matched_statements = []
        for statement in statements:
            if isinstance(statement, (ast.Import, ast.ImportFrom)):
                for alias in statement.names:
                    path = alias.name if isinstance(statement, ast.Import) else (
                        (statement.module or '') + '.' + alias.name)
                    bound = alias.asname or (alias.name.split('.')[0]
                            if isinstance(statement, ast.Import) else alias.name)
                    if path == import_name and bound == symbol:
                        if isinstance(statement, ast.Import):
                            matches.append(ast.Import(names=[alias]))
                            matched_statements.append(statement)
                        elif statement.level == 0:
                            matches.append(ast.ImportFrom(module=statement.module,
                                                          names=[alias], level=0))
                            matched_statements.append(statement)
        if len(matches) != 1:
            raise ValueError('Expected one exact canonical import: ' + import_name)
        selected = ast.unparse(matches[0]) + '\n'
        if guard is not None and not type_only:
            line = source.splitlines(keepends=True)[matched_statements[0].lineno - 1].encode('utf-8')
            indentation = line[:len(line) - len(line.lstrip(b' \t'))].decode('utf-8')
            selected = indentation + selected
    else:
        matches = [node for node in statements if symbol in bindings(node)]
        if len(matches) != 1 or bindings(matches[0]) != [symbol]:
            raise ValueError('Expected one unambiguous canonical definition: ' + symbol)
        node = matches[0]
        if null_arguments is not None:
            if not isinstance(node, ast.FunctionDef) or not null_arguments or members or guard or node.decorator_list:
                raise ValueError('Invalid null-argument projection')
            count = len(null_arguments)
            if ([arg.arg for arg in node.args.args[-count:]] != null_arguments
                    or len(node.args.defaults) < count or node.args.vararg or node.args.kwarg
                    or any(not isinstance(v, ast.Constant) or v.value is not None for v in node.args.defaults[-count:])):
                raise ValueError('Only trailing null defaults can be projected')
            if any(isinstance(v, ast.Name) and v.id in null_arguments and not isinstance(v.ctx, ast.Load) for v in ast.walk(node)):
                raise ValueError('Null argument was reassigned')
            node = NullSpecializer(null_arguments).visit(node)
            if any(isinstance(v, ast.Name) and v.id in null_arguments for v in ast.walk(node)):
                raise ValueError('Projected argument is still used')
            del node.args.args[-count:]
            del node.args.defaults[-count:]
            return ast.unparse(node) + '\n'
        if members is not None:
            overloads = {alias.asname or 'overload' for statement in tree.body
                         if isinstance(statement, ast.ImportFrom) and statement.level == 0
                         and statement.module == 'typing' for alias in statement.names if alias.name == 'overload'}
            type_checking_names = {alias.asname or alias.name for statement in tree.body
                                   if isinstance(statement, ast.ImportFrom) and statement.level == 0
                                   and statement.module == 'typing' for alias in statement.names
                                   if alias.name == 'TYPE_CHECKING'}
            protocol_names = {alias.asname or alias.name for statement in tree.body
                              if isinstance(statement, ast.ImportFrom) and statement.level == 0
                              and statement.module == 'typing' for alias in statement.names
                              if alias.name == 'Protocol'}
            return project_class(
                node,
                members,
                bindings_plan or {},
                overloads,
                typing_members,
                type_checking_names,
                type_only,
                type_only_class_name,
                type_only_protocol,
                protocol_names)
        lines = source.splitlines(keepends=True)
        decorators = getattr(node, 'decorator_list', [])
        if decorators:
            first = decorators[0].lineno
            first_line = lines[first - 1].encode('utf-8')
            start_col = first_line.rfind(b'@', 0, decorators[0].col_offset)
            if start_col < 0:
                raise ValueError('Could not locate canonical decorator')
        else:
            first = node.lineno
            start_col = node.col_offset
            first_line = lines[first - 1].encode('utf-8')
        indentation = b''
        if guard is not None:
            indentation = first_line[:len(first_line) - len(first_line.lstrip(b' \t'))]
        end_line = lines[node.end_lineno - 1].encode('utf-8')
        if first == node.end_lineno:
            selected = (indentation + first_line[start_col:node.end_col_offset]).decode('utf-8') + '\n'
        else:
            selected = (indentation + first_line[start_col:]).decode('utf-8')
            selected += ''.join(lines[first:node.end_lineno - 1])
            selected += end_line[:node.end_col_offset].decode('utf-8') + '\n'
    if guard is not None and not type_only:
        return 'if ' + guard + ':\n' + selected
    if type_only:
        return textwrap.dedent(selected.replace('\r\n', '\n'))
    return selected


def specialize_annotations(source, plan, canonical_source):
    """Bind declared type variables in one canonical function's annotations only."""
    tree = ast.parse(source)
    if not plan or len(tree.body) != 1 or not isinstance(tree.body[0], ast.FunctionDef):
        raise ValueError('Annotation bindings require one runtime function')
    function = tree.body[0]
    if function.decorator_list or any(
            n is not function and isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda))
            for n in ast.walk(function)):
        raise ValueError('Annotation bindings cannot cross decorated or nested scopes')
    replacements = {}
    canonical = ast.parse(canonical_source)
    typevars = {alias.asname or alias.name for n in ast.walk(canonical)
                if isinstance(n, ast.ImportFrom) and n.module == 'typing' and n.level == 0
                for alias in n.names if alias.name == 'TypeVar'}
    type_checking_names = {alias.asname or alias.name for n in canonical.body
                           if isinstance(n, ast.ImportFrom) and n.module == 'typing' and n.level == 0
                           for alias in n.names if alias.name == 'TYPE_CHECKING'}
    canonical_typevar_scope = list(canonical.body)
    for statement in canonical.body:
        if (isinstance(statement, ast.If) and isinstance(statement.test, ast.Name)
                and statement.test.id in type_checking_names):
            canonical_typevar_scope.extend(statement.body)
    canonical_typevars = {alias.asname or alias.name for n in canonical_typevar_scope
                          if isinstance(n, ast.ImportFrom) and n.module == 'typing' and n.level == 0
                          for alias in n.names if alias.name == 'TypeVar'}
    canonical_bindings = {}
    for statement in canonical_typevar_scope:
        for name in bindings(statement):
            canonical_bindings[name] = canonical_bindings.get(name, 0) + 1
    for binding in plan:
        if not isinstance(binding, dict):
            raise ValueError('Invalid annotation binding')
        symbol, replacement = binding.get('symbol'), binding.get('replacement')
        specialization = binding.get('kind')
        expected_keys = {'symbol', 'replacement'} | (
            {'kind'} if specialization is not None else set())
        if (set(binding) != expected_keys or not isinstance(symbol, str)
                or not isinstance(replacement, str) or not symbol.isidentifier()
                or symbol in replacements or specialization not in (
                    None, 'concrete', 'concreteBound')):
            raise ValueError('Invalid annotation binding')
        if specialization in ('concrete', 'concreteBound'):
            try:
                expression = ast.parse(replacement, mode='eval').body
            except SyntaxError:
                raise ValueError('Concrete annotation must be a simple type name') from None
            type_expression = expression
            while isinstance(expression, ast.Attribute):
                expression = expression.value
            if (not isinstance(expression, ast.Name)
                    or any(isinstance(n, ast.Name) and n.id == symbol
                           or isinstance(n, ast.Attribute) and n.attr == symbol
                           for n in ast.walk(type_expression))):
                raise ValueError('Concrete annotation must be a simple type name')
        elif not replacement.isidentifier() or symbol == replacement:
            raise ValueError('Invalid annotation binding')
        canonical_statements = (
            canonical_typevar_scope if specialization == 'concreteBound'
            else canonical.body if specialization == 'concrete'
            else ast.walk(canonical))
        declarations = [n for n in canonical_statements if isinstance(n, ast.Assign)
                        and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name)
                        and n.targets[0].id == symbol]
        if len(declarations) != 1:
            raise ValueError('Expected one canonical TypeVar declaration')
        value = declarations[0].value
        if (not isinstance(value, ast.Call) or not isinstance(value.func, ast.Name)
                or value.func.id not in (
                    canonical_typevars
                    if specialization in ('concrete', 'concreteBound')
                    else typevars)
                or len(value.args) != 1
                or not isinstance(value.args[0], ast.Constant) or value.args[0].value != symbol):
            raise ValueError('Annotation binding must use the canonical TypeVar declaration')
        if specialization == 'concrete':
            if value.keywords:
                raise ValueError('Concrete annotation requires an unbound TypeVar')
        elif specialization == 'concreteBound':
            bounds = [kw for kw in value.keywords if kw.arg == 'bound']
            variance = [kw for kw in value.keywords
                        if kw.arg in ('covariant', 'contravariant')]
            if (len(bounds) != 1 or not isinstance(bounds[0].value, ast.Name)
                    or len(variance) > 1
                    or any(kw.arg not in ('bound', 'covariant', 'contravariant')
                           for kw in value.keywords)
                    or any(not isinstance(kw.value, ast.Constant)
                           or not isinstance(kw.value.value, bool)
                           for kw in variance)):
                raise ValueError(
                    'Concrete bounded annotation requires one named bound TypeVar')
            bound_name = bounds[0].value.id
            if (bound_name == symbol
                    or canonical_bindings.get(bound_name) != 1):
                raise ValueError(
                    'Concrete bounded annotation requires one canonical named bound')
        elif len([kw for kw in value.keywords if kw.arg == 'bound'
                  and isinstance(kw.value, ast.Name) and kw.value.id == replacement]) != 1:
            raise ValueError('Annotation binding must use the canonical TypeVar bound')
        replacements[symbol] = replacement
    if set(replacements) & set(replacements.values()):
        raise ValueError('Overlapping annotation bindings')
    annotations = [(node, 'annotation') for node in ast.walk(function)
                   if isinstance(node, (ast.arg, ast.AnnAssign)) and node.annotation is not None]
    if function.returns is not None:
        annotations.append((function, 'returns'))
    annotation_nodes = {node for owner, field in annotations for node in ast.walk(getattr(owner, field))}
    if any(isinstance(n, ast.Name) and n.id in replacements and n not in annotation_nodes
           for n in ast.walk(function)):
        raise ValueError('Annotation type variable is used by runtime statements')
    seen = set()

    class Bind(ast.NodeTransformer):
        def visit_Name(self, node):
            if node.id in replacements:
                seen.add(node.id)
                return ast.parse(replacements[node.id], mode='eval').body
            return node

    for owner, field in annotations:
        annotation = getattr(owner, field)
        if isinstance(annotation, ast.Constant) and isinstance(annotation.value, str):
            expression = ast.parse(annotation.value, mode='eval')
            transformed = Bind().visit(expression)
            if ast.dump(expression) != ast.dump(ast.parse(annotation.value, mode='eval')):
                annotation.value = ast.unparse(transformed.body)
        else:
            setattr(owner, field, Bind().visit(annotation))
    if seen != set(replacements):
        raise ValueError('Annotation binding did not match a declared type variable')
    return ast.unparse(tree) + '\n'


def json_literal(node):
    """Resolve only a Python literal whose value is exactly JSON data."""
    try:
        value = ast.literal_eval(node)
    except (ValueError, TypeError, SyntaxError):
        raise ValueError('File method operation and data must be literal JSON') from None

    def validate(item):
        if item is None or isinstance(item, (str, bool)):
            return
        if isinstance(item, int):
            if abs(item) > 9007199254740991:
                raise ValueError('File method integers must be exactly representable in JSON')
            return
        if isinstance(item, float):
            if not math.isfinite(item):
                raise ValueError('File method data must be finite JSON data')
            return
        if isinstance(item, list):
            for child in item:
                validate(child)
            return
        if isinstance(item, dict):
            if any(not isinstance(key, str) for key in item):
                raise ValueError('File method data object keys must be strings')
            for child in item.values():
                validate(child)
            return
        raise ValueError('File method data must be JSON data')

    validate(value)
    return value


def local_json_binding(name, call, tree, parents):
    scope_types = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)
    scope = parents.get(call)
    while scope is not None and not isinstance(scope, scope_types):
        scope = parents.get(scope)
    if scope is None:
        raise ValueError('File method data must be literal JSON or a local literal binding')

    def in_scope(node):
        yield node
        for child in ast.iter_child_nodes(node):
            if isinstance(child, scope_types) and child is not scope:
                yield child
                continue
            yield from in_scope(child)

    def simple_assignment(statement):
        if (isinstance(statement, ast.Assign) and len(statement.targets) == 1
                and isinstance(statement.targets[0], ast.Name)
                and statement.targets[0].id == name):
            return statement.targets[0], statement.value
        if (isinstance(statement, ast.AnnAssign)
                and isinstance(statement.target, ast.Name)
                and statement.target.id == name and statement.value is not None):
            return statement.target, statement.value
        return None

    body = getattr(scope, 'body', None)
    if not isinstance(body, list):
        raise ValueError('File method data requires a direct local JSON assignment')
    candidates = [
        (statement, *assignment)
        for statement in body
        if (assignment := simple_assignment(statement)) is not None
    ]
    if not candidates:
        raise ValueError('File method data requires one direct local JSON assignment')
    if len(candidates) > 1:
        raise ValueError('File method data binding may not be reassigned or deleted')
    statement, target, value_node = candidates[0]

    scope_nodes = [node for child in body for node in in_scope(child)]
    stores = [
        node for node in scope_nodes
        if isinstance(node, ast.Name) and node.id == name
        and isinstance(node.ctx, (ast.Store, ast.Del))
    ]
    if stores != [target]:
        raise ValueError('File method data binding may not be reassigned or deleted')
    arguments = getattr(scope, 'args', None)
    if (arguments is not None and any(
            isinstance(node, ast.arg) and node.arg == name
            for node in arguments.posonlyargs + arguments.args
            + arguments.kwonlyargs)):
        raise ValueError('File method data may not come from a function argument')
    if any(isinstance(node, (ast.Global, ast.Nonlocal)) and name in node.names
           for node in scope_nodes):
        raise ValueError('File method data binding may not be global or nonlocal')

    def statement_in_scope(node):
        current = node
        while current in parents and parents[current] is not scope:
            current = parents[current]
        return current if current in body else None

    call_statement = statement_in_scope(call)
    if (call_statement is None or body.index(statement) >= body.index(call_statement)):
        raise ValueError('File method data must be assigned before its call')
    try:
        return json_literal(value_node), target
    except ValueError:
        raise ValueError(
            'File method data binding must contain literal JSON data'
        ) from None


def analyze_cad_file(request):
    source = request.get('source')
    facade_name = request.get('facadeName')
    module_name = request.get('moduleName')
    helpers = request.get('helpers')
    reserved_names = request.get('reservedNames')
    reserved_prefix = request.get('reservedPrefix')
    if (not isinstance(source, str) or not source.strip()
            or not isinstance(facade_name, str) or not facade_name.isidentifier()
            or not isinstance(module_name, str) or not module_name.isidentifier()
            or not isinstance(helpers, list)
            or any(not isinstance(helper, dict)
                   or set(helper) != {'name', 'kind'}
                   or not isinstance(helper['name'], str)
                   or not helper['name'].isidentifier()
                   or helper['kind'] not in ('value', 'property', 'callable', 'dispatch')
                   for helper in helpers)
            or not isinstance(reserved_names, list)
            or any(not isinstance(name, str) or not name.isidentifier()
                   for name in reserved_names)
            or not isinstance(reserved_prefix, str)
            or not reserved_prefix.isidentifier()):
        raise ValueError('Invalid registered CAD file analysis request')
    helper_names = [helper['name'] for helper in helpers]
    if len(set(helper_names)) != len(helper_names):
        raise ValueError('Duplicate registered CAD file helper')
    helper_kinds = {helper['name']: helper['kind'] for helper in helpers}
    dispatch_names = {name for name, kind in helper_kinds.items()
                      if kind == 'dispatch'}

    tree = ast.parse(source)
    parents = {child: parent for parent in ast.walk(tree)
               for child in ast.iter_child_nodes(parent)}
    import_nodes = []
    aliases = set()
    for statement in tree.body:
        if isinstance(statement, ast.ImportFrom) and statement.module == module_name:
            raise ValueError('from fmcad imports are unsupported')
        if not isinstance(statement, ast.Import):
            continue
        imports_facade = any(
            alias.name == module_name or alias.name.startswith(module_name + '.')
            for alias in statement.names)
        if imports_facade:
            if (len(statement.names) != 1
                    or statement.names[0].name != module_name
                    or statement.col_offset != 0
                    or statement.end_lineno != statement.lineno):
                raise ValueError('Only a standalone top-level fmcad import is supported')
            alias = statement.names[0]
            name = alias.asname or module_name
            if name == facade_name:
                raise ValueError('The fmcad import alias conflicts with the injected facade')
            aliases.add(name)
            import_nodes.append((statement, name))
    for statement in ast.walk(tree):
        if isinstance(statement, (ast.Import, ast.ImportFrom)):
            for alias in statement.names:
                if (alias.name == module_name or
                        alias.name.startswith(module_name + '.')) and not (
                        isinstance(statement, ast.Import)
                        and statement in tree.body
                        and len(statement.names) == 1
                        and statement.names[0].name == module_name):
                    raise ValueError('Nested fmcad imports are unsupported')
                imported_name = alias.asname or (
                    alias.name.split('.')[0]
                    if isinstance(statement, ast.Import) else alias.name)
                if imported_name in aliases | {facade_name} and not (
                        isinstance(statement, ast.Import)
                        and statement in tree.body
                        and len(statement.names) == 1
                        and statement.names[0].name == module_name):
                    raise ValueError('The injected fmcad facade cannot be rebound')
        if isinstance(statement, ast.Name):
            if statement.id in aliases | {facade_name} and isinstance(statement.ctx, ast.Store):
                raise ValueError('The injected fmcad facade cannot be rebound')
        elif isinstance(statement, ast.arg) and statement.arg in aliases | {facade_name}:
            raise ValueError('The injected fmcad facade cannot be shadowed')
        elif isinstance(statement, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            if statement.name in aliases | {facade_name}:
                raise ValueError('The injected fmcad facade cannot be shadowed')
        elif isinstance(statement, (ast.Global, ast.Nonlocal)):
            if set(statement.names) & (aliases | {facade_name}):
                raise ValueError('The injected fmcad facade cannot be rebound')
        elif isinstance(statement, ast.ExceptHandler) and statement.name in aliases | {facade_name}:
            raise ValueError('The injected fmcad facade cannot be rebound')
        elif isinstance(statement, (ast.MatchAs, ast.MatchStar)) and statement.name in aliases | {facade_name}:
            raise ValueError('The injected fmcad facade cannot be rebound')
        elif isinstance(statement, ast.MatchMapping) and statement.rest in aliases | {facade_name}:
            raise ValueError('The injected fmcad facade cannot be rebound')

    reserved = set(reserved_names) | {facade_name}
    for statement in ast.walk(tree):
        if isinstance(statement, ast.Name):
            if ((isinstance(statement.ctx, ast.Store) and statement.id in reserved)
                    or statement.id.startswith(reserved_prefix)):
                raise ValueError('CAD file source rebinds a generated payload name')
        elif isinstance(statement, ast.arg):
            if statement.arg in reserved or statement.arg.startswith(reserved_prefix):
                raise ValueError('CAD file source shadows a generated payload name')
        elif isinstance(statement, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            if statement.name in reserved or statement.name.startswith(reserved_prefix):
                raise ValueError('CAD file source shadows a generated payload name')
        elif isinstance(statement, ast.alias):
            name = statement.asname or statement.name.split('.')[0]
            if name in reserved or name.startswith(reserved_prefix):
                raise ValueError('CAD file source shadows a generated payload name')

    facade_names = aliases | {facade_name}
    for node in ast.walk(tree):
        if not isinstance(node, ast.Name) or node.id not in facade_names:
            continue
        if not isinstance(node.ctx, ast.Load):
            continue
        parent = parents.get(node)
        if not isinstance(parent, ast.Attribute) or parent.value is not node:
            raise ValueError('fmcad facade aliases and dynamic lookup are unsupported')

    helper_names_set = set(helper_names)
    members = set()
    calls = []
    constant_json_bindings = {}
    constant_json_uses = {}
    for node in ast.walk(tree):
        if not isinstance(node, ast.Attribute) or not isinstance(node.value, ast.Name):
            continue
        if node.value.id not in facade_names:
            continue
        name = node.attr
        if name not in helper_names_set:
            raise ValueError('Unregistered fmcad helper: ' + name)
        members.add(name)
        parent = parents.get(node)
        if (isinstance(parent, ast.Call) and parent.func is node
                and helper_kinds[name] not in ('callable', 'dispatch')):
            raise ValueError('FMCAD helper is not callable: ' + name)
        if name in dispatch_names:
            if not isinstance(parent, ast.Call) or parent.func is not node:
                raise ValueError('Aliased fmcad operation dispatch is unsupported')
            if parent.keywords or len(parent.args) != 2:
                raise ValueError('FMCAD.call requires literal operation and data arguments')
            operation = parent.args[0]
            if not isinstance(operation, ast.Constant) or not isinstance(operation.value, str):
                raise ValueError('FMCAD.call operation must be a literal registered name')
            data_node = parent.args[1]
            if isinstance(data_node, ast.Name):
                data, binding = local_json_binding(
                    data_node.id, parent, tree, parents)
                previous = constant_json_bindings.get(data_node.id)
                if previous is not None and previous is not binding:
                    raise ValueError('File method data name has conflicting JSON bindings')
                constant_json_bindings[data_node.id] = binding
                constant_json_uses.setdefault(data_node.id, set()).add(data_node)
            else:
                data = json_literal(data_node)
            calls.append({
                'operation': operation.value,
                'data': data,
                'line': parent.lineno,
                'column': parent.col_offset,
            })

    for name, binding in constant_json_bindings.items():
        allowed = {binding, *constant_json_uses[name]}
        scope = parents.get(binding)
        while scope is not None and not isinstance(
                scope, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            scope = parents.get(scope)
        for node in ast.walk(tree):
            if isinstance(node, ast.Name) and node.id == name and node not in allowed:
                current = parents.get(node)
                while current is not None and not isinstance(
                        current, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                    current = parents.get(current)
                ancestor = parents.get(node)
                while ancestor is not None and ancestor is not scope:
                    ancestor = parents.get(ancestor)
                if current is scope or ancestor is scope:
                    raise ValueError(
                        'File method data binding may only be used as registered call data')

    # Dynamic Python execution can hide unregistered helper calls. Preserve the
    # source unchanged only when its API reachability is statically visible.
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id in ('exec', 'eval', '__import__'):
                raise ValueError('Dynamic Python execution or import is unsupported')
            if isinstance(node.func, ast.Name) and node.func.id in ('globals', 'locals', 'vars'):
                raise ValueError('Runtime namespace inspection is unsupported')
            if isinstance(node.func, ast.Attribute) and node.func.attr in ('run_path', 'exec_module'):
                raise ValueError('Dynamic Python execution or import is unsupported')

    run_functions = [node for node in ast.walk(tree)
                     if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
                     and node.name == 'run']
    if (len(run_functions) != 1 or run_functions[0] not in tree.body
            or not isinstance(run_functions[0], ast.FunctionDef)
            or run_functions[0].decorator_list
            or len(run_functions[0].args.posonlyargs + run_functions[0].args.args) != 1
            or run_functions[0].args.defaults
            or run_functions[0].args.vararg or run_functions[0].args.kwarg
            or run_functions[0].args.kwonlyargs):
        raise ValueError('CAD file requires one undecorated run(context) entrypoint')
    if any(isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
           and node.func.id == 'run' for node in ast.walk(tree)):
        raise ValueError('CAD file must not invoke run(context) itself')
    if any(isinstance(node, ast.Name) and node.id == 'context'
           and isinstance(node.ctx, ast.Load)
           for node in ast.walk(run_functions[0])):
        raise ValueError('CAD file run(context) may not depend on an unavailable host context')

    header_end = 0
    if tree.body:
        first = tree.body[0]
        if (isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant)
                and isinstance(first.value.value, str)):
            header_end = first.end_lineno
    for node in tree.body:
        if isinstance(node, ast.ImportFrom) and node.module == '__future__':
            if node.col_offset != 0 or node.end_lineno != node.lineno:
                raise ValueError('Multiline future imports are unsupported in CAD files')
            header_end = max(header_end, node.end_lineno)
    lines = source.splitlines(keepends=True)
    header = ''.join(lines[:header_end])
    body_lines = lines[header_end:]
    for node, alias_name in import_nodes:
        line_index = node.lineno - header_end - 1
        if line_index < 0:
            raise ValueError('fmcad import cannot appear in the file header')
        line = body_lines[line_index]
        if not line.startswith('import ' + module_name, node.col_offset):
            raise ValueError('Could not bind the exact fmcad import')
        end = node.end_col_offset
        suffix = line[end:]
        if suffix.strip() and not suffix.lstrip().startswith('#'):
            raise ValueError('Compound fmcad import statements are unsupported')
        body_lines[line_index] = (
            ' ' * node.col_offset + alias_name + ' = ' + facade_name + suffix
        )

    rewritten = header + ''.join(body_lines)
    rewritten_tree = ast.parse(rewritten)
    rewritten_calls = []
    for node in ast.walk(rewritten_tree):
        if (not isinstance(node, ast.Call) or
                not isinstance(node.func, ast.Attribute) or
                node.func.attr not in dispatch_names or
                not isinstance(node.func.value, ast.Name) or
                node.func.value.id not in facade_names):
            continue
        prefix = rewritten.splitlines(keepends=True)
        start = sum(len(line) for line in prefix[:node.lineno - 1])
        end = sum(len(line) for line in prefix[:node.end_lineno - 1])
        start_line = prefix[node.lineno - 1]
        end_line = prefix[node.end_lineno - 1]
        start += len(start_line.encode('utf-8')[:node.col_offset].decode('utf-8'))
        end += len(end_line.encode('utf-8')[:node.end_col_offset].decode('utf-8'))
        rewritten_calls.append((node.lineno, node.col_offset, start, end))
    if len(rewritten_calls) != len(calls):
        raise ValueError('Could not preserve statically resolved FMCAD.call sites')
    call_spans = {(line, column): (start, end)
                  for line, column, start, end in rewritten_calls}
    for call in calls:
        span = call_spans.get((call['line'], call['column']))
        if span is None:
            raise ValueError('Could not resolve a generated FMCAD.call source span')
        call['startByte'] = len(rewritten[:span[0]].encode('utf-8'))
        call['endByte'] = len(rewritten[:span[1]].encode('utf-8'))

    lines = rewritten.splitlines(keepends=True)
    line_offsets = []
    offset = 0
    for line in lines:
        line_offsets.append(offset)
        offset += len(line.encode('utf-8'))
    removed_bindings = []
    for binding in constant_json_bindings.values():
        statement = parents[binding]
        scope = parents[statement]
        siblings = scope.body
        index = siblings.index(statement)
        previous = siblings[index - 1] if index > 0 else None
        following = siblings[index + 1] if index + 1 < len(siblings) else None
        if previous is not None and previous.end_lineno != statement.lineno:
            previous = None
        if following is not None and following.lineno != statement.end_lineno:
            following = None
        start_line = statement.lineno - 1
        end_line = statement.end_lineno - 1
        first = lines[start_line].encode('utf-8')
        last = lines[end_line].encode('utf-8')
        if previous is None and following is None:
            prefix = first[:statement.col_offset].decode('utf-8')
            suffix = last[statement.end_col_offset:].decode('utf-8')
        else:
            prefix = ''
            suffix = ''
        if previous is None and following is None and (
                prefix.strip() or (suffix.strip() and not suffix.lstrip().startswith('#'))):
            raise ValueError('File method data binding must be a standalone statement')
        start = (line_offsets[start_line] + previous.end_col_offset
                 if previous is not None else
                 line_offsets[start_line] + statement.col_offset
                 if following is not None else line_offsets[start_line])
        end = (line_offsets[end_line] + statement.end_col_offset
               if previous is not None else
               line_offsets[end_line] + following.col_offset
               if following is not None else
               line_offsets[end_line] + len(last))
        removed_bindings.append((start, end))

    merged_bindings = []
    for start, end in sorted(removed_bindings):
        if merged_bindings and start <= merged_bindings[-1][1]:
            merged_bindings[-1] = (merged_bindings[-1][0],
                                   max(merged_bindings[-1][1], end))
        else:
            merged_bindings.append((start, end))

    rewritten_bytes = rewritten.encode('utf-8')
    for start, end in reversed(merged_bindings):
        rewritten_bytes = rewritten_bytes[:start] + rewritten_bytes[end:]
    for call in calls:
        start = call['startByte']
        end = call['endByte']
        call['startByte'] = start - sum(
            removed_end - removed_start
            for removed_start, removed_end in merged_bindings
            if removed_end <= start)
        call['endByte'] = end - sum(
            removed_end - removed_start
            for removed_start, removed_end in merged_bindings
            if removed_end <= end)
    rewritten = rewritten_bytes.decode('utf-8')

    return {
        'header': header,
        'body': rewritten[len(header):],
        'members': sorted(members),
        'calls': calls,
        'facadeAliases': sorted(aliases),
    }


def merge_cad_file_type_check_preludes(request):
    runtime_type_sources = request.get('runtimeTypeSources')
    type_check_sources = request.get('typeCheckSources')
    runtime_sources = request.get('runtimeSources')
    wrapper_imports = request.get('wrapperImports')
    if (not isinstance(runtime_type_sources, list)
            or not isinstance(type_check_sources, list)
            or not isinstance(runtime_sources, list)
            or not isinstance(wrapper_imports, list)
            or any(not isinstance(value, str) for value in
                   runtime_type_sources + type_check_sources
                   + runtime_sources + wrapper_imports)):
        raise ValueError('Invalid CAD file type-check prelude request')

    def import_key(statement, alias):
        if isinstance(statement, ast.Import):
            return ('import', alias.name, alias.asname)
        return ('from', statement.level, statement.module, alias.name, alias.asname)

    def imported_name(statement, alias):
        return alias.asname or (
            alias.name.split('.')[0]
            if isinstance(statement, ast.Import) else alias.name)

    def register_import(statement, alias, imports_by_name, label):
        name = imported_name(statement, alias)
        key = import_key(statement, alias)
        previous = imports_by_name.get(name)
        if previous is not None and previous != key:
            raise ValueError('Conflicting CAD file ' + label + ' import: ' + name)
        imports_by_name[name] = key
        return previous is None

    def module_imports(source):
        result = {}
        for statement in ast.parse(source).body:
            if isinstance(statement, (ast.Import, ast.ImportFrom)):
                for alias in statement.names:
                    register_import(statement, alias, result, 'runtime')
        return result

    runtime_imports = {}
    for source in runtime_sources:
        for name, key in module_imports(source).items():
            previous = runtime_imports.get(name)
            if previous is not None and previous != key:
                raise ValueError('Conflicting CAD file runtime import: ' + name)
            runtime_imports[name] = key

    selected_wrapper_imports = []
    for source in wrapper_imports:
        tree = ast.parse(source)
        if (len(tree.body) != 1 or
                not isinstance(tree.body[0], (ast.Import, ast.ImportFrom))):
            raise ValueError('Invalid CAD wrapper import')
        statement = tree.body[0]
        for alias in statement.names:
            if register_import(statement, alias, runtime_imports, 'wrapper'):
                selected = (
                    ast.Import(names=[alias]) if isinstance(statement, ast.Import)
                    else ast.ImportFrom(
                        module=statement.module,
                        names=[alias],
                        level=statement.level))
                selected_wrapper_imports.append(ast.unparse(selected))

    def merge(sources, available_imports, label, available_declarations=None):
        declarations = []
        declaration_bindings = dict(available_declarations or {})
        imports_by_name = dict(available_imports)
        seen_unbound = set()

        def add_statement(statement):
            if isinstance(statement, (ast.Import, ast.ImportFrom)):
                for alias in statement.names:
                    name = imported_name(statement, alias)
                    if not register_import(statement, alias, imports_by_name, label):
                        continue
                    if isinstance(statement, ast.Import):
                        declarations.append(ast.Import(names=[alias]))
                    else:
                        declarations.append(ast.ImportFrom(
                            module=statement.module,
                            names=[alias],
                            level=statement.level))
                return

            names = bindings(statement)
            value = ast.dump(statement, include_attributes=False)
            if names:
                previous = [declaration_bindings.get(name) for name in names]
                if any(previous):
                    if not all(item == value for item in previous):
                        raise ValueError(
                            'Conflicting CAD file ' + label + ' declaration: ' +
                            names[0])
                    return
                for name in names:
                    declaration_bindings[name] = value
            elif value in seen_unbound:
                return
            else:
                seen_unbound.add(value)
            declarations.append(statement)

        for source in sources:
            tree = ast.parse(source)
            if not tree.body:
                continue
            if (len(tree.body) != 2 or
                    not isinstance(tree.body[0], ast.ImportFrom) or
                    tree.body[0].module != 'typing' or tree.body[0].level != 0 or
                    len(tree.body[0].names) != 1 or
                    tree.body[0].names[0].name != 'TYPE_CHECKING' or
                    tree.body[0].names[0].asname is not None or
                    not isinstance(tree.body[1], ast.If) or
                    not isinstance(tree.body[1].test, ast.Name) or
                    tree.body[1].test.id != 'TYPE_CHECKING' or
                    tree.body[1].orelse):
                raise ValueError('Unexpected CAD type-check prelude shape')
            for statement in tree.body[1].body:
                add_statement(statement)

        if not declarations:
            return '', imports_by_name, declaration_bindings
        type_checking_key = ('from', 0, 'typing', 'TYPE_CHECKING', None)
        if ('TYPE_CHECKING' in imports_by_name
                and imports_by_name['TYPE_CHECKING'] != type_checking_key):
            raise ValueError('Conflicting CAD type-check TYPE_CHECKING import')
        guarded_body = []
        if 'TYPE_CHECKING' not in imports_by_name:
            guarded_body.append(ast.ImportFrom(
                module='typing',
                names=[ast.alias(name='TYPE_CHECKING')],
                level=0))
            imports_by_name['TYPE_CHECKING'] = type_checking_key
        guarded_body.append(ast.If(
            test=ast.Name(id='TYPE_CHECKING', ctx=ast.Load()),
            body=declarations,
            orelse=[]))
        source = ast.unparse(ast.fix_missing_locations(ast.Module(
            body=guarded_body,
            type_ignores=[]))) + '\n'
        return source, imports_by_name, declaration_bindings

    runtime_prelude, merged_runtime_imports, runtime_declarations = merge(
        runtime_type_sources, runtime_imports, 'runtime type')
    type_check_prelude, _, _ = merge(
        type_check_sources, merged_runtime_imports, 'type-check',
        runtime_declarations)
    return {
        'runtimePrelude': runtime_prelude,
        'typeCheckPrelude': type_check_prelude,
        'wrapperImports': selected_wrapper_imports,
    }


def compile_cad_file_call_wrappers(request):
    wrappers = request.get('wrappers')
    if not isinstance(wrappers, list):
        raise ValueError('Invalid CAD file operation wrapper request')
    result = []
    names = set()
    for item in wrappers:
        if (not isinstance(item, dict) or set(item) != {'name', 'source'}
                or not isinstance(item['name'], str) or not item['name'].isidentifier()
                or not isinstance(item['source'], str) or not item['source'].strip()
                or item['name'] in names):
            raise ValueError('Invalid CAD file operation wrapper')
        names.add(item['name'])
        tree = ast.parse(item['source'])
        if any(isinstance(node, ast.ImportFrom) and node.module == '__future__'
               for node in tree.body):
            raise ValueError('Operation wrappers with future imports are unsupported')
        if (not tree.body or not isinstance(tree.body[-1], ast.Expr)
                or not isinstance(tree.body[-1].value, ast.Call)
                or not isinstance(tree.body[-1].value.func, ast.Name)
                or tree.body[-1].value.func.id != 'print'
                or len(tree.body[-1].value.args) != 1
                or tree.body[-1].value.keywords):
            raise ValueError('Registered operation wrapper must end in one JSON result print')
        prints = [node for node in ast.walk(tree)
                  if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
                  and node.func.id == 'print']
        if len(prints) != 1 or prints[0] is not tree.body[-1].value:
            raise ValueError('Operation wrapper has unsupported output behavior')
        serialized = tree.body[-1].value.args[0]
        if (not isinstance(serialized, ast.Call)
                or not isinstance(serialized.func, ast.Attribute)
                or serialized.func.attr != 'dumps'
                or not isinstance(serialized.func.value, ast.Name)
                or len(serialized.args) != 1):
            raise ValueError('Registered operation wrapper must JSON-serialize one result')
        # Return the same JSON-compatible value exposed by a standalone method
        # call, rather than its printed representation.
        decoded = ast.Call(
            func=ast.Attribute(
                value=ast.Name(id=serialized.func.value.id, ctx=ast.Load()),
                attr='loads',
                ctx=ast.Load()),
            args=[serialized],
            keywords=[])
        function = ast.FunctionDef(
            name=item['name'],
            args=ast.arguments(
                posonlyargs=[], args=[], vararg=None, kwonlyargs=[],
                kw_defaults=[], kwarg=None, defaults=[]),
            body=[
                ast.ImportFrom(
                    module='typing',
                    names=[ast.alias(name='cast', asname='_swarm_file_call_cast')],
                    level=0),
                *tree.body[:-1],
                ast.Return(value=ast.Call(
                    func=ast.Name(id='_swarm_file_call_cast', ctx=ast.Load()),
                    args=[ast.Name(id='object', ctx=ast.Load()), decoded],
                    keywords=[])),
            ],
            decorator_list=[])
        function.returns = ast.Name(id='object', ctx=ast.Load())
        imports = []
        for statement in tree.body:
            if not isinstance(statement, (ast.Import, ast.ImportFrom)):
                continue
            for alias in statement.names:
                imported = (
                    ast.Import(names=[alias]) if isinstance(statement, ast.Import)
                    else ast.ImportFrom(
                        module=statement.module,
                        names=[alias],
                        level=statement.level))
                imports.append(ast.unparse(imported))
        result.append({
            'name': item['name'],
            'source': ast.unparse(ast.fix_missing_locations(function)),
            'imports': imports,
        })
    return result


def validate_cad_file_bindings(request):
    source = request.get('source')
    generated_sources = request.get('generatedSources')
    if (not isinstance(source, str) or not isinstance(generated_sources, list)
            or any(not isinstance(item, str) for item in generated_sources)):
        raise ValueError('Invalid CAD file binding validation request')
    tree = ast.parse(source)
    reserved = set()

    def target_names(node):
        if isinstance(node, ast.Name):
            reserved.add(node.id)
        elif isinstance(node, (ast.Tuple, ast.List)):
            for item in node.elts:
                target_names(item)
        elif isinstance(node, ast.Starred):
            target_names(node.value)

    def module_bindings(node):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            reserved.add(node.name)
            return
        if isinstance(node, ast.Import):
            for alias in node.names:
                reserved.add(alias.asname or alias.name.split('.')[0])
            return
        if isinstance(node, ast.ImportFrom):
            for alias in node.names:
                if alias.name != '*':
                    reserved.add(alias.asname or alias.name)
            return
        if isinstance(node, (ast.Assign, ast.AnnAssign, ast.AugAssign)):
            for target in (node.targets if isinstance(node, ast.Assign)
                           else [node.target]):
                target_names(target)
        elif isinstance(node, (ast.For, ast.AsyncFor)):
            target_names(node.target)
        elif isinstance(node, (ast.With, ast.AsyncWith)):
            for item in node.items:
                if item.optional_vars:
                    target_names(item.optional_vars)
        elif isinstance(node, ast.ExceptHandler) and node.name:
            reserved.add(node.name)
        for child in ast.iter_child_nodes(node):
            if isinstance(child, ast.stmt):
                module_bindings(child)
            elif isinstance(child, ast.ExceptHandler):
                module_bindings(child)
            elif isinstance(child, ast.match_case):
                if child.pattern:
                    for pattern in ast.walk(child.pattern):
                        if isinstance(pattern, ast.MatchAs) and pattern.name:
                            reserved.add(pattern.name)
                        elif isinstance(pattern, ast.MatchStar) and pattern.name:
                            reserved.add(pattern.name)
                        elif isinstance(pattern, ast.MatchMapping) and pattern.rest:
                            reserved.add(pattern.rest)
                for statement in child.body:
                    module_bindings(statement)

    for generated_source in generated_sources:
        generated_tree = ast.parse(generated_source)
        for statement in generated_tree.body:
            module_bindings(statement)

    bindings = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store):
            bindings.add(node.id)
        if isinstance(node, ast.arg):
            bindings.add(node.arg)
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            bindings.add(node.name)
        if isinstance(node, ast.alias):
            name = node.asname or node.name.split('.')[0]
            bindings.add(name)
        if isinstance(node, (ast.Global, ast.Nonlocal)):
            bindings.update(node.names)
        if isinstance(node, ast.ExceptHandler) and node.name:
            bindings.add(node.name)
        if isinstance(node, (ast.MatchAs, ast.MatchStar)) and node.name:
            bindings.add(node.name)
        if isinstance(node, ast.MatchMapping) and node.rest:
            bindings.add(node.rest)
    conflicts = bindings & reserved
    if conflicts:
        raise ValueError('CAD file source shadows a generated payload name: ' +
                         sorted(conflicts)[0])
    return True


def main():
    request = json.load(sys.stdin)
    if 'cadFileAnalysis' in request:
        if set(request) != {'cadFileAnalysis'} or not isinstance(request['cadFileAnalysis'], dict):
            raise ValueError('Invalid CAD file analysis request')
        json.dump(analyze_cad_file(request['cadFileAnalysis']), sys.stdout)
        return
    if 'cadFileCallWrappers' in request:
        if set(request) != {'cadFileCallWrappers'} or not isinstance(request['cadFileCallWrappers'], dict):
            raise ValueError('Invalid CAD file operation wrapper request')
        json.dump(compile_cad_file_call_wrappers(request['cadFileCallWrappers']), sys.stdout)
        return
    if 'cadFileTypeCheckPreludes' in request:
        if (set(request) != {'cadFileTypeCheckPreludes'}
                or not isinstance(request['cadFileTypeCheckPreludes'], dict)):
            raise ValueError('Invalid CAD file type-check prelude request')
        json.dump(merge_cad_file_type_check_preludes(
            request['cadFileTypeCheckPreludes']), sys.stdout)
        return
    if 'cadFileBindings' in request:
        if set(request) != {'cadFileBindings'} or not isinstance(request['cadFileBindings'], dict):
            raise ValueError('Invalid CAD file binding validation request')
        json.dump(validate_cad_file_bindings(request['cadFileBindings']), sys.stdout)
        return
    if request.get('typingClosure') is True:
        types = request['types']
        def references(src):
            tree = ast.parse(src)
            found = {n.id for n in ast.walk(tree) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load)}
            expressions = []
            for node in ast.walk(tree):
                if isinstance(node, ast.arg) and node.annotation:
                    expressions.append(node.annotation)
                if isinstance(node, ast.FunctionDef) and node.returns:
                    expressions.append(node.returns)
                if isinstance(node, ast.AnnAssign):
                    expressions.append(node.annotation)
                    if isinstance(node.annotation, ast.Name) and node.annotation.id.endswith('TypeAlias') and node.value:
                        expressions.append(node.value)
                if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id.endswith('cast') and node.args:
                    expressions.append(node.args[0])
            for expr in expressions:
                for n in ast.walk(expr):
                    if isinstance(n, ast.Constant) and isinstance(n.value, str):
                        try:
                            found.update(v.id for v in ast.walk(ast.parse(n.value, mode='eval')) if isinstance(v, ast.Name))
                        except SyntaxError:
                            pass
            return found
        reachable = set().union(*(references(src) for src in request['runtime']))
        active = set()
        while True:
            new = [i for i, ref in enumerate(types) if i not in active and ref['symbol'] in reachable]
            if not new:
                break
            for i in new:
                reachable.update(references(types[i]['source']))
                active.add(i)
        json.dump(sorted(active), sys.stdout)
        return
    units = []
    for item in request['definitions']:
        source = extract_definition(item['source'], item['symbol'],
                                    item.get('importName'), item.get('guard'),
                                    item.get('members'), item.get('bindings'), item.get('typeOnly', False),
                                    item.get('nullArguments'), item.get('typingMembers', []),
                                    item.get('typeOnlyClassName'),
                                    item.get('typeOnlyProtocol', False))
        if 'annotationBindings' in item:
            if any(item.get(key) for key in ('typeOnly', 'importName', 'guard', 'members', 'bindings',
                                             'nullArguments', 'typingMembers', 'importBindings')):
                raise ValueError('Annotation bindings require an unprojected runtime function')
            source = specialize_annotations(source, item['annotationBindings'], item['source'])
        units.append({'id': item['id'], 'source': source})
    json.dump(units, sys.stdout)


if __name__ == '__main__':
    main()
