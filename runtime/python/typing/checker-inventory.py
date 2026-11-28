"""AST-only source inventory. Invoked with -I -S; never imports input modules."""
import ast
import json
import sys
import io
import tokenize
import re
import hashlib
import pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from source_codec import decoded_envelope


def literal(node):
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
            and node.func.attr == 'loads' and len(node.args) == 1
            and isinstance(node.func.value, ast.Call)
            and isinstance(node.func.value.func, ast.Name)
            and node.func.value.func.id == '__import__'
            and len(node.func.value.args) == 1
            and isinstance(node.func.value.args[0], ast.Constant)
            and node.func.value.args[0].value == 'json'):
        text = literal(node.args[0])
        value = json.loads(text) if text is not None else None
        return value if isinstance(value, str) else None
    return None


def builtin_reference(node, builtin_modules):
    if isinstance(node, ast.Name):
        return node.id == '__builtins__' or node.id in builtin_modules
    if isinstance(node, ast.Attribute) and node.attr == '__dict__':
        return builtin_reference(node.value, builtin_modules)
    if isinstance(node, ast.Call):
        if (isinstance(node.func, ast.Name) and node.func.id == '__import__'
                and node.args and literal(node.args[0]) == 'builtins'):
            return True
        if (builtin_function_name(node.func, {}, builtin_modules) == 'vars'
                and node.args and builtin_reference(node.args[0], builtin_modules)):
            return True
    return False


def builtin_function_name(node, aliases, builtin_modules):
    names = ('exec', 'compile', 'eval', 'getattr', 'vars', 'get', '__getitem__')
    if isinstance(node, ast.Name):
        name = aliases.get(node.id, node.id)
        return name if name in names else None
    if isinstance(node, ast.Attribute) and node.attr in names:
        if builtin_reference(node.value, builtin_modules):
            return node.attr
    return None


def dynamic_code_name(node, aliases, builtin_modules):
    names = ('exec', 'compile', 'eval')
    if isinstance(node, ast.Name):
        return node.id if node.id in names else aliases.get(node.id)
    if isinstance(node, ast.Attribute) and node.attr in names:
        if builtin_reference(node.value, builtin_modules):
            return node.attr
    if isinstance(node, ast.Subscript) and builtin_reference(node.value, builtin_modules):
        name = literal(node.slice)
        if name in names:
            return name
    if isinstance(node, ast.Call):
        function = builtin_function_name(node.func, aliases, builtin_modules)
        if function == 'getattr' and node.args and builtin_reference(node.args[0], builtin_modules):
            name = literal(node.args[1]) if len(node.args) > 1 else None
            return name if name in names else 'dynamic'
        if function in ('get', '__getitem__') and node.args and builtin_reference(node.func.value, builtin_modules):
            name = literal(node.args[0])
            return name if name in names else 'dynamic'
        if function == 'vars' and node.args and builtin_reference(node.args[0], builtin_modules):
            return 'dynamic'
    return None


def compilation_mode(name, node):
    if name == 'exec':
        return 'exec'
    if name == 'eval':
        return 'eval'
    if name != 'compile':
        return None
    positional = node.args[2] if len(node.args) > 2 else None
    keywords = [keyword.value for keyword in node.keywords
                if keyword.arg == 'mode']
    if len(keywords) > 1 or (positional is not None and keywords):
        return None
    mode = positional if positional is not None else (keywords[0] if keywords else None)
    return literal(mode) if mode is not None else None


def assigned_values(target, value):
    if isinstance(target, ast.Name):
        return [(target.id, value)]
    if (isinstance(target, (ast.Tuple, ast.List))
            and isinstance(value, (ast.Tuple, ast.List))
            and len(target.elts) == len(value.elts)):
        return [
            binding
            for target_item, value_item in zip(target.elts, value.elts)
            for binding in assigned_values(target_item, value_item)
        ]
    return []


def propagate_builtin_aliases(tree, builtin_modules, dynamic_aliases):
    nodes = list(ast.walk(tree))
    for _ in range(len(nodes) + 1):
        changed = False
        for node in nodes:
            if isinstance(node, ast.Assign):
                value = node.value
                targets = node.targets
            elif isinstance(node, ast.AnnAssign) and node.value is not None:
                value = node.value
                targets = [node.target]
            elif isinstance(node, ast.NamedExpr):
                value = node.value
                targets = [node.target]
            else:
                continue

            bindings = [
                binding
                for target in targets
                for binding in assigned_values(target, value)
            ]
            if not bindings:
                continue
            for name, assigned_value in bindings:
                if builtin_reference(assigned_value, builtin_modules):
                    if name not in builtin_modules:
                        builtin_modules.add(name)
                        changed = True
                dynamic_name = dynamic_code_name(
                    assigned_value, dynamic_aliases, builtin_modules
                )
                if dynamic_name in ('exec', 'compile', 'eval'):
                    if dynamic_aliases.get(name) != dynamic_name:
                        dynamic_aliases[name] = dynamic_name
                        changed = True
        if not changed:
            break


def inspect(unit, declared_units):
    source = unit['source']
    original_source = source
    unit = dict(unit, sha256=hashlib.sha256(source.encode('utf-8')).hexdigest())
    # Suppression directives cannot downgrade the submitted source. Blanking
    # comments preserves every position and all executable bytes/AST semantics.
    lines = source.splitlines(keepends=True)
    directives = []
    try:
        for token in tokenize.generate_tokens(io.StringIO(source).readline):
            if token.type == tokenize.COMMENT and re.search(r'(?:based)?pyright\s*:|type\s*:\s*ignore', token.string, re.I):
                row, column = token.start
                directives.append(row)
                lines[row - 1] = lines[row - 1][:column] + ' ' * len(token.string) + lines[row - 1][column + len(token.string):]
    except (tokenize.TokenError, IndentationError):
        pass
    source = ''.join(lines)
    unit = dict(unit, source=source, directives=directives)
    try:
        tree = ast.parse(source, filename=unit['filename'])
    except SyntaxError:
        # The real typechecker owns syntax diagnostics and positions.
        return dict(
            unit,
            originalSource=original_source,
            embedded=[],
            gaps=[],
            executionModeGaps=[],
            executionModeErrors=[],
        )
    envelope = decoded_envelope(original_source, tree)
    decoded = envelope['source'] if envelope is not None else None
    embedded, gaps, replacements = [], [], []
    execution_mode_gaps, execution_mode_errors = [], []
    parents = {child: parent for parent in ast.walk(tree) for child in ast.iter_child_nodes(parent)}
    builtin_modules = set()
    dynamic_aliases = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            builtin_modules.update(
                alias.asname or alias.name
                for alias in node.names
                if alias.name == 'builtins'
            )
        elif isinstance(node, ast.ImportFrom) and node.module == 'builtins':
            for alias in node.names:
                if alias.name in ('exec', 'compile', 'eval', 'getattr', 'vars'):
                    dynamic_aliases[alias.asname or alias.name] = alias.name
    propagate_builtin_aliases(tree, builtin_modules, dynamic_aliases)
    for node in ast.walk(tree):
        dynamic_name = dynamic_code_name(node, dynamic_aliases, builtin_modules)
        if dynamic_name == 'dynamic':
            gaps.append(node.lineno)
        elif dynamic_name is not None:
            parent = parents.get(node)
            if not isinstance(parent, ast.Call) or parent.func is not node:
                gaps.append(node.lineno)
        if ((isinstance(node, ast.Name) and node.id == 'no_type_check')
                or (isinstance(node, ast.Attribute) and node.attr in ('no_type_check', 'no_type_check_decorator'))
                or (isinstance(node, ast.alias) and node.name in ('no_type_check', 'no_type_check_decorator'))):
            gaps.append(node.lineno)
        if not isinstance(node, ast.Call):
            continue
        name = dynamic_code_name(node.func, dynamic_aliases, builtin_modules)
        if name not in ('exec', 'compile', 'eval'):
            continue
        if (name in ('exec', 'eval') and node.args
                and isinstance(node.args[0], ast.Call)
                and dynamic_code_name(node.args[0].func, dynamic_aliases, builtin_modules) == 'compile'):
            continue  # compile is visited independently
        code = (decoded if decoded is not None and node is tree.body[-1].value.args[0]
                else literal(node.args[0]) if node.args else None)
        filename = literal(node.args[1]) if name == 'compile' and len(node.args) > 1 else None
        if code is None:
            gaps.append(node.lineno)
        else:
            embedded.append({'filename': filename or unit['filename'] + ':literal:' + str(node.lineno), 'source': code})
            mode = compilation_mode(name, node)
            if mode not in ('exec', 'eval', 'single'):
                execution_mode_gaps.append(node.lineno)
            elif mode in ('eval', 'single'):
                try:
                    ast.parse(
                        code,
                        filename=filename or unit['filename'],
                        mode=mode,
                    )
                except SyntaxError as error:
                    execution_mode_errors.append({
                        'line': node.lineno,
                        'column': node.col_offset + 1,
                        'mode': mode,
                        'message': (
                            f"source line {error.lineno or 1}, "
                            f"column {error.offset or 1}: {error.msg}"
                        ),
                    })
            parent = parents.get(node)
            declared = declared_units.get(filename)
            expression = node.args[0] if node.args else None
            if (unit.get('id') == 'wire' and filename is not None and
                    declared is not None and declared['source'] == code and
                    isinstance(parent, ast.Call) and
                    dynamic_code_name(parent.func, dynamic_aliases, builtin_modules) == 'exec' and
                    parent.args and parent.args[0] is node and
                    len(node.args) > 2 and literal(node.args[2]) == 'exec' and
                    isinstance(expression, ast.Constant) and isinstance(expression.value, str) and
                    expression.lineno == expression.end_lineno and
                    expression.end_col_offset - expression.col_offset > 2):
                lines_for_offsets = source.splitlines(keepends=True)
                line_start = sum(len(line.encode('utf-8')) for line in lines_for_offsets[:expression.lineno - 1])
                start = line_start + expression.col_offset
                end = line_start + expression.end_col_offset
                replacements.append({
                    'start': start,
                    'end': end,
                    'line': expression.lineno,
                    'startColumn': expression.col_offset,
                    'expressionBytes': source.encode('utf-8')[start:end],
                    'filename': filename,
                    'seedId': declared['id'],
                    'sourceHash': hashlib.sha256(code.encode('utf-8')).hexdigest(),
                })
    unit = dict(
        unit,
        originalSource=original_source,
        embedded=embedded,
        gaps=sorted(set(gaps)),
        executionModeGaps=sorted(set(execution_mode_gaps)),
        executionModeErrors=execution_mode_errors,
    )
    if decoded is not None:
        unit['decodedSource'] = {'filename': tree.body[-1].value.args[0].args[1].value,
                                 'sha256': hashlib.sha256(decoded.encode('utf-8')).hexdigest(),
                                 'entrypoint': envelope['entrypoint']}
    if replacements:
        source_bytes = source.encode('utf-8')
        analysis_bytes = source_bytes
        for replacement in sorted(replacements, key=lambda item: item['start'], reverse=True):
            analysis_bytes = (analysis_bytes[:replacement['start']] + b"''" +
                              analysis_bytes[replacement['end']:])
        adjustments, refs = [], []
        removed_utf16 = {}
        for replacement in sorted(replacements, key=lambda item: item['start']):
            row = replacement['line']
            prefix = source_bytes[:replacement['start']].split(b'\n')[-1].decode('utf-8')
            prefix_utf16 = len(prefix.encode('utf-16-le')) // 2
            expression_utf16 = len(replacement['expressionBytes'].decode('utf-8').encode('utf-16-le')) // 2
            delta = expression_utf16 - 2
            after_column = prefix_utf16 - removed_utf16.get(row, 0) + 3
            adjustments.append({'line': row, 'afterColumn': after_column, 'delta': delta})
            refs.append({
                'filename': replacement['filename'],
                'unitId': replacement['seedId'],
                'sourceHash': replacement['sourceHash'],
            })
            removed_utf16[row] = removed_utf16.get(row, 0) + delta
        unit['analysisSource'] = analysis_bytes.decode('utf-8')
        unit['analysisColumnAdjustments'] = adjustments
        unit['sanitizedLiterals'] = refs
    return unit


if __name__ == '__main__':
    request = json.load(sys.stdin)
    result = []
    source_bytes = 0
    pending = request['units']
    declared_units = {unit['filename']: unit for unit in pending if unit.get('id') != 'wire'}
    seen = {unit['filename']: unit['source'] for unit in pending}
    while pending:
        if len(result) >= 256:
            raise ValueError('Literal source inventory exceeds 256 units')
        unit = inspect(pending.pop(0), declared_units)
        for child in unit.pop('embedded'):
            filename, source = child['filename'], child['source']
            if filename in seen:
                if seen[filename] != source:
                    raise ValueError('Conflicting literal filename: ' + filename)
                continue
            seen[filename] = source
            pending.append(dict(child, id='literal:' + str(len(seen)), context={'kind': 'raw'}))
        original = unit.pop('originalSource').encode('utf-8')
        source = unit.pop('source').encode('utf-8')
        analyzed_text = unit.pop('analysisSource', None)
        analyzed = analyzed_text.encode('utf-8') if analyzed_text is not None else source
        source_bytes += len(original)
        if source_bytes > 16 * 1024 * 1024:
            raise ValueError('Analyzed source inventory exceeds 16 MiB')
        source_index = len(result)
        with open('source-' + str(source_index) + '.txt', 'xb') as stream:
            stream.write(analyzed)
        unit['analysisSourceHash'] = hashlib.sha256(analyzed).hexdigest()
        unit['originalSourceHash'] = hashlib.sha256(original).hexdigest()
        result.append(unit)
    json.dump({'pythonVersion': sys.version, 'units': result}, sys.stdout, ensure_ascii=True)
