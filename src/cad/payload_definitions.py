"""Offline extraction of exact canonical definitions, never source execution."""
import ast
import json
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


def main():
    request = json.load(sys.stdin)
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
