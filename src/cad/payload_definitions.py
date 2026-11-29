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


def project_class(node, members, bindings, overloads, typing_members=()):
    if not isinstance(node, ast.ClassDef) or not members or len(set(members)) != len(members):
        raise ValueError('Expected a class and unique requested methods')
    if set(bindings) - set(members) or set(members) & set(typing_members) or len(set(typing_members)) != len(typing_members):
        raise ValueError('Bindings for unselected class method')
    methods = []
    typing_methods = []
    implemented = set()
    for method in node.body:
        if isinstance(method, ast.Expr) and isinstance(method.value, ast.Constant) and isinstance(method.value.value, str):
            continue
        if not isinstance(method, ast.FunctionDef):
            raise ValueError('Class initialization needs an explicit source plan')
        if method.name not in members and method.name not in typing_members:
            continue
        stub = (len(method.decorator_list) == 1
                and isinstance(method.decorator_list[0], ast.Name)
                and method.decorator_list[0].id in overloads
                and len(method.body) == 1 and isinstance(method.body[0], ast.Expr)
                and isinstance(method.body[0].value, ast.Constant)
                and method.body[0].value.value is Ellipsis)
        if method.name in implemented:
            raise ValueError('Rebound class member: ' + method.name)
        if stub:
            # Preserved for the checker. Only a real typing.overload stub may
            # precede the unique implementation; erasure removes these stubs.
            (typing_methods if method.name in typing_members else methods).append(method)
            continue
        implemented.add(method.name)
        if method.name in typing_members:
            method.body = [ast.Expr(value=ast.Constant(value=Ellipsis))]
            typing_methods.append(method)
            continue
        names = bindings.get(method.name, {})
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
            method = NullSpecializer(names).visit(method)
            if not method.body:
                method.body = [ast.Pass()]
        methods.append(method)
    if implemented != set(members) | set(typing_members):
        raise ValueError('Missing or ambiguous class member')
    node.body = methods
    if typing_methods:
        node.body.append(ast.If(test=ast.Name(id='TYPE_CHECKING', ctx=ast.Load()),body=typing_methods,orelse=[]))
    return ast.unparse(node) + '\n'


def extract_definition(source, symbol, import_name=None, guard=None, members=None, bindings_plan=None, type_only=False, null_arguments=None, typing_members=()):
    tree = ast.parse(source)
    if bindings_plan is not None and members is None or members is not None and import_name is not None:
        raise ValueError('Invalid class projection reference')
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
            return project_class(node, members, bindings_plan or {}, overloads, typing_members)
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


def bind_function_imports(source, plan, global_sources):
    """Project only declared, equivalent imports; never infer a minimization plan."""
    tree = ast.parse(source)
    if (not plan or len(tree.body) != 1 or not isinstance(tree.body[0], ast.FunctionDef)
            or tree.body[0].decorator_list):
        raise ValueError('Import bindings require one undecorated function')
    function = tree.body[0]
    for child in ast.walk(function):
        if (child is not function and isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda))
                or isinstance(child, (ast.Global, ast.Nonlocal))):
            raise ValueError('Import bindings cannot cross nested or dynamic scopes')
        if (isinstance(child, ast.Call) and isinstance(child.func, ast.Name)
                and child.func.id in ('exec', 'eval', 'locals', 'globals', 'vars')):
            raise ValueError('Import bindings cannot project dynamic name access')
    initial = []
    for statement in function.body:
        if isinstance(statement, ast.Expr) and isinstance(statement.value, ast.Constant) and isinstance(statement.value.value, str):
            continue
        if not isinstance(statement, (ast.Import, ast.ImportFrom)):
            break
        initial.append(statement)
    replacements = {}
    removed = set()
    globals_tree = ast.parse('\n'.join(global_sources))
    if any(isinstance(n, ast.Name) and n.id in ('exec', 'eval', 'locals', 'globals', 'vars', '__builtins__', '__import__')
           or isinstance(n, ast.alias) and n.name in ('builtins', 'exec', 'eval', 'locals', 'globals', 'vars')
           or isinstance(n, ast.Attribute) and n.attr in ('exec', 'eval', 'locals', 'globals', 'vars')
           for n in ast.walk(globals_tree)):
        raise ValueError('Import bindings require static global name access')
    for binding in plan:
        module = binding['module']
        member = binding.get('member')
        local = binding['localName']
        target = binding['globalName']
        if (not all(part.isidentifier() for part in module.split('.'))
                or member is not None and not member.isidentifier()
                or not local.isidentifier() or not target.isidentifier() or local in replacements):
            raise ValueError('Invalid or duplicate import binding')

        def equivalent(statement, alias, name):
            if member is not None:
                return (isinstance(statement, ast.ImportFrom) and statement.level == 0
                        and statement.module == module and alias.name == member
                        and (alias.asname or alias.name) == name)
            return (isinstance(statement, ast.Import) and alias.name == module
                    and (alias.asname or alias.name.split('.')[0]) == name
                    # An aliased dotted import binds the submodule, not its root.
                    and ('.' not in module or bool(alias.asname) == (name != module.split('.')[0])))

        matches = [(statement, alias) for statement in initial for alias in statement.names
                   if equivalent(statement, alias, local)]
        if len(matches) != 1 or len(matches[0][0].names) != 1:
            raise ValueError('Expected one initial single-name local import')
        statement, _ = matches[0]
        parameters = function.args.posonlyargs + function.args.args + function.args.kwonlyargs
        if function.args.vararg:
            parameters.append(function.args.vararg)
        if function.args.kwarg:
            parameters.append(function.args.kwarg)
        if any(arg.arg in (local, target) for arg in parameters):
            raise ValueError('Import binding collides with a parameter')
        for child in ast.walk(function):
            if (isinstance(child, ast.Name) and child.id in (local, target) and not isinstance(child.ctx, ast.Load)
                    or isinstance(child, (ast.ExceptHandler, ast.MatchAs, ast.MatchStar)) and child.name in (local, target)
                    or isinstance(child, ast.MatchMapping) and child.rest in (local, target)
                    or isinstance(child, ast.alias) and child is not statement.names[0]
                    and (child.asname or child.name.split('.')[0]) in (local, target)):
                raise ValueError('Import binding is rebound in the function')
        supplied = False
        for top in globals_tree.body:
            if isinstance(top, (ast.FunctionDef, ast.AsyncFunctionDef)):
                evaluated = top.decorator_list + top.args.defaults + [v for v in top.args.kw_defaults if v is not None]
                evaluated += [arg.annotation for arg in top.args.posonlyargs + top.args.args + top.args.kwonlyargs if arg.annotation]
                if top.returns:
                    evaluated.append(top.returns)
                if any(isinstance(n, ast.Name) and n.id == target and not isinstance(n.ctx, ast.Load)
                       or not supplied and isinstance(n, ast.Call) for expr in evaluated for n in ast.walk(expr)):
                    raise ValueError('Global import provider follows evaluated definition code')
            if (not supplied and not isinstance(top, (ast.Import, ast.ImportFrom, ast.FunctionDef, ast.AsyncFunctionDef))
                    and any(isinstance(n, ast.Call) for n in ast.walk(top))):
                raise ValueError('Global import provider follows executable code')
            if isinstance(top, (ast.Import, ast.ImportFrom)):
                for alias in top.names:
                    if (alias.asname or (alias.name.split('.')[0] if isinstance(top, ast.Import) else alias.name)) != target:
                        continue
                    if equivalent(top, alias, target):
                        supplied = True
                    elif not (member is None and isinstance(top, ast.Import) and not alias.asname
                              and target == module.split('.')[0] == alias.name.split('.')[0]):
                        raise ValueError('Conflicting global import binding')
            elif target in bindings(top):
                raise ValueError('Global import binding is reassigned')
            elif not isinstance(top, (ast.FunctionDef, ast.AsyncFunctionDef)):
                for child in ast.walk(top):
                    if target in bindings(child):
                        raise ValueError('Global import binding is conditional or reassigned')
                    if (isinstance(child, (ast.ExceptHandler, ast.MatchAs, ast.MatchStar)) and child.name == target
                            or isinstance(child, ast.MatchMapping) and child.rest == target):
                        raise ValueError('Global import binding is conditionally rebound')
                    if isinstance(child, ast.Name) and child.id == target:
                        if not isinstance(child.ctx, ast.Load) or not supplied:
                            raise ValueError('Global import binding is conditional or used before import')
        if not supplied:
            raise ValueError('Missing equivalent unconditional global import')
        if any(isinstance(n, ast.Global) and target in n.names for n in ast.walk(globals_tree)):
            raise ValueError('Global import binding can be mutated by a function')
        replacements[local] = target
        removed.add(statement)

    class Rename(ast.NodeTransformer):
        def visit_Name(self, node):
            if node.id in replacements:
                node.id = replacements[node.id]
            return node

    function.body = [Rename().visit(statement) for statement in function.body if statement not in removed]
    if not function.body:
        raise ValueError('Import projection left an empty function')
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
    definitions = request['definitions']
    units = [{'id': item['id'],
              'source': extract_definition(item['source'], item['symbol'],
                                           item.get('importName'), item.get('guard'),
                                           item.get('members'), item.get('bindings'), item.get('typeOnly', False), item.get('nullArguments'), item.get('typingMembers', []))}
             for item in definitions]
    global_sources = [unit['source'] for unit in units] + [request.get('wrapperSource', '')]
    for item, unit in zip(definitions, units):
        if 'importBindings' in item:
            if any(item.get(key) for key in ('typeOnly', 'importName', 'guard', 'members', 'bindings', 'nullArguments', 'typingMembers')):
                raise ValueError('Import bindings require an unprojected runtime function')
            unit['source'] = bind_function_imports(unit['source'], item['importBindings'], global_sources)
    json.dump(units, sys.stdout)


if __name__ == '__main__':
    main()
