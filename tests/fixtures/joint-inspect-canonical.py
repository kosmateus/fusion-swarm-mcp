"""Pinned historical oracle extracted from the canonical runtime commit."""

from typing import cast as _assembly_fusion_cast



class _AssemblyRotationLimits: ...

class _AssemblySlideLimits: ...



def _cad_type(entity: 'adsk.core.Base') -> str:
    return entity.objectType.split('::')[-1]

def _cad_fields(data: 'Mapping[str, object]', required: tuple[str, ...]=(), optional: tuple[str, ...]=()) -> None:
    missing = set(required) - data.keys()
    unknown = data.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError('Missing inputs: %s; unsupported inputs: %s' % (sorted(missing), sorted(unknown)))
    for key in ('confirm', 'overwrite', 'unique', 'replace', 'includeModel'):
        if key in data and type(data[key]) is not bool:
            raise ValueError(key + ' must be boolean')

def _datum_version(data: "JsonObject") -> None:
    if 'schemaVersion' in data and (type(data['schemaVersion']) is not int or data['schemaVersion'] != 1):
        raise ValueError('GM04 schemaVersion must be 1')

def _assembly_limits_read(motion: 'adsk.fusion.JointMotion') -> 'dict[str, _AssemblyLimitRead]':
    result: dict[str, _AssemblyLimitRead] = {}
    for axis, units in (('rotation', 'rad'), ('slide', 'cm')):
        if axis == 'rotation':
            if not hasattr(motion, 'rotationLimits'):
                continue
            limits = _assembly_fusion_cast(_AssemblyRotationLimits, motion).rotationLimits
        else:
            if not hasattr(motion, 'slideLimits'):
                continue
            limits = _assembly_fusion_cast(_AssemblySlideLimits, motion).slideLimits
        result[axis] = {
            'minimumValue': limits.minimumValue,
            'maximumValue': limits.maximumValue,
            'restValue': limits.restValue,
            'isMinimumValueEnabled': limits.isMinimumValueEnabled,
            'isMaximumValueEnabled': limits.isMaximumValueEnabled,
            'isRestValueEnabled': limits.isRestValueEnabled,
            'units': units,
        }
    return result

def _assembly_joint(ctx: "CadContext", data: "JsonObject",
                    mode: str) -> "JsonObject":
    _datum_version(data)
    if mode == 'rigid':
        rigid_mode = data.get('mode', 'asBuilt')
        if rigid_mode == 'regular':
            return _assembly_joint_rigid_regular(ctx, data)
        if rigid_mode != 'asBuilt':
            raise ValueError('joint.rigid mode must be asBuilt or regular')
    if mode in ('inspect', 'edit', 'drive', 'limits'):
        _cad_fields(data, ('joint',), () if mode == 'inspect' else (
            ('name', 'suppressed') if mode == 'edit' else (
                ('limits', 'confirm') if mode == 'limits' else ('rotation', 'slide'))))
        # Core tokens are authoritative and support Joint/AsBuiltJoint without kind enumeration.
        joint_entity = ctx.resolve(data['joint'])
        joint_kind = _cad_type(joint_entity)
        if joint_kind not in ('Joint', 'AsBuiltJoint'):
            raise ValueError('joint must resolve to a Joint or AsBuiltJoint token reference')
        joint = _assembly_fusion_cast(
            'adsk.fusion.Joint | adsk.fusion.AsBuiltJoint', joint_entity)
        if mode != 'inspect':
            if getattr(joint, 'assemblyContext', None) is not None:
                raise ValueError('Mutations require a native joint, not an occurrence proxy')
            owner = _cad_owner(joint)
            if owner not in _cad_items(ctx.design.allComponents):
                raise ValueError('Joint must belong to a native component in this design')
            if any(o.component == owner and o.isReferencedComponent for o in _cad_items(ctx.root.allOccurrences)):
                raise ValueError('External referenced joints are unsupported')
        if mode == 'edit':
            if not any(k in data for k in ('name', 'suppressed')):
                raise ValueError('Specify name or suppressed')
            if 'name' in data:
                _assembly_name(data['name'])
            if 'suppressed' in data and type(data['suppressed']) is not bool:
                raise ValueError('suppressed must be boolean')
            if 'suppressed' in data:
                if _assembly_fusion_cast(object, ctx.design.designType) != adsk.fusion.DesignTypes.ParametricDesignType:
                    raise ValueError('Suppression requires parametric history')
                suppressed = _assembly_fusion_cast(bool, data['suppressed'])
                if joint_kind == 'Joint':
                    _assembly_fusion_cast('adsk.fusion.Joint', joint).isSuppressed = suppressed
                else:
                    _assembly_fusion_cast('adsk.fusion.AsBuiltJoint', joint).isSuppressed = suppressed
            if 'name' in data:
                joint_name = _assembly_name(data['name'])
                if joint_kind == 'Joint':
                    _assembly_fusion_cast('adsk.fusion.Joint', joint).name = joint_name
                else:
                    _assembly_fusion_cast('adsk.fusion.AsBuiltJoint', joint).name = joint_name
        motion = joint.jointMotion
        if mode == 'limits':
            ctx.require_confirm(data)
            if 'limits' not in data:
                raise ValueError('Specify limits; use joint.inspect for read-only inspection')
            plan = _assembly_limits_plan(
                ctx, motion, _assembly_fusion_cast('JsonObject', data['limits']))
            _assembly_capture_ready(ctx)
            _assembly_limits_apply(motion, plan)
        snapshot: "JsonValue" = None
        coordinate_readback: "JsonObject" = {}
        if mode == 'drive':
            if not any(k in data for k in ('rotation', 'slide')):
                raise ValueError('Specify rotation or slide')
            values: dict[str, float] = {}
            for key, prop, evaluator in (('rotation', 'rotationValue', ctx.angle), ('slide', 'slideValue', ctx.length)):
                if key in data:
                    if not hasattr(motion, prop):
                        raise ValueError('Joint motion does not support ' + key)
                    value = evaluator(data[key])
                    if not math.isfinite(value):
                        raise ValueError(key + ' must be finite')
                    limits = (_assembly_fusion_cast(_AssemblyRotationLimits, motion).rotationLimits
                              if key == 'rotation' else
                              _assembly_fusion_cast(_AssemblySlideLimits, motion).slideLimits)
                    if (limits.isMinimumValueEnabled and value < limits.minimumValue) or (limits.isMaximumValueEnabled and value > limits.maximumValue):
                        raise ValueError(key + ' is outside joint limits')
                    values[prop] = value
            parametric = _assembly_capture_ready(ctx)
            for prop, value in values.items():
                setattr(motion, prop, value)
            coordinate_readback = {'evaluated': dict(values), 'beforeCapture': {
                prop: _assembly_fusion_cast(float, getattr(motion, prop)) for prop in values}}
            snapshot = _assembly_capture(ctx, parametric)
        result: "JsonObject" = _assembly_fusion_cast('JsonObject', {
                  'joint': ctx.describe(joint), 'motionType': _cad_type(motion),
                  'occurrences': [ctx.ref(o) if o else None
                                  for o in (joint.occurrenceOne, joint.occurrenceTwo)],
                  'limits': _assembly_limits_read(motion), 'units': 'cm/rad',
                  'parametricExpressions': False,
                  'scope': 'occurrence proxy' if getattr(joint, 'assemblyContext', None) is not None else
                           'native component definition; affects all instances'})
        if hasattr(motion, 'rotationValue'):
            result['rotationValue'] = _assembly_fusion_cast(
                float, getattr(motion, 'rotationValue'))
        if hasattr(motion, 'slideValue'):
            result['slideValue'] = _assembly_fusion_cast(
                float, getattr(motion, 'slideValue'))
        if mode == 'drive':
            result.update(snapshot=snapshot, units='cm/rad', parametricExpressions=False,
                          coordinateReadback=coordinate_readback)
        return result
    optional = ('limits', 'confirm', 'point', 'axis', 'frame', 'associativity', 'schemaVersion')
    if mode == 'rigid':
        optional += ('mode',)
    _cad_fields(data, ('name', 'occurrenceOne', 'occurrenceTwo'), optional)
    if 'frame' in data:
        return _datum_joint_create(ctx, data, mode)
    if 'associativity' in data:
        raise ValueError('associativity is only an input for frame-derived joint helpers')
    if mode != 'rigid' and not all(k in data for k in ('point', 'axis')):
        raise ValueError('Joint requires point and axis, or an explicit frame')
    if mode == 'rigid' and any(k in data for k in ('point', 'axis')):
        raise ValueError('Rigid joint does not accept point or axis')
    if 'limits' in data:
        ctx.require_confirm(data)
        if mode == 'rigid':
            raise ValueError('Rigid joints do not support limits')
    elif 'confirm' in data:
        ctx.require_confirm(data)
    name = _assembly_name(data['name'])
    one, two = [_datum_occurrence_ref(ctx, data[k])
                for k in ('occurrenceOne', 'occurrenceTwo')]
    if one == two:
        raise ValueError('Joint requires distinct occurrences')
    if one.fullPathName.startswith(two.fullPathName + '+') or two.fullPathName.startswith(one.fullPathName + '+'):
        raise ValueError('Joint cannot connect an occurrence to its ancestor')
    if any(j.name == name for j in _cad_items(ctx.root.asBuiltJoints)):
        raise ValueError('Joint name already exists: ' + name)
    geometry: 'adsk.fusion.JointGeometry | None' = None
    custom_axis: 'adsk.fusion.ConstructionAxis | None' = None
    requested_axis: list[float] | None = None
    axis_origin_root: list[int | float] | None = None
    states: list[tuple[str, dict[str, float | bool]]] = []
    helpers_one: "JsonObject" = {}
    helpers_two: "JsonObject" = {}
    if mode != 'rigid':
        if isinstance(data['axis'], dict):
            axis_data = data['axis']
            if 'vector' in axis_data:
                raise ValueError('custom vectors are unsupported; create a datum axis first')
            _cad_fields(axis_data, ('ref',))
            custom_axis_entity = ctx.resolve(axis_data['ref'])
            if _cad_type(custom_axis_entity) != 'ConstructionAxis':
                raise ValueError('Custom joint axis must be an explicit ConstructionAxis reference')
            custom_axis = _assembly_fusion_cast('adsk.fusion.ConstructionAxis', custom_axis_entity)
            axis_context = _assembly_fusion_cast(
                'adsk.fusion.Occurrence | None', custom_axis.assemblyContext)
            if not ((_cad_owner(custom_axis) == ctx.root and axis_context is None) or axis_context in (one, two)):
                raise ValueError('Custom axis must belong to root or an input occurrence context')
            native_axis = (_assembly_fusion_cast(
                'adsk.fusion.ConstructionAxis | None',
                getattr(custom_axis, 'nativeObject', None)) or custom_axis)
            axis_geometry = _assembly_fusion_cast(
                'adsk.core.InfiniteLine3D | adsk.core.Line3D | None', native_axis.geometry)
            if axis_geometry is None or _cad_type(axis_geometry) not in ('InfiniteLine3D', 'Line3D'):
                raise ValueError('Custom joint axis requires line geometry (InfiniteLine3D)')
            axis_geometry = _assembly_fusion_cast(_AssemblyLinearCurve, axis_geometry)
            conversion = _entity_owner_matrix(ctx, _cad_owner(custom_axis), axis_context)
            requested_axis = _cad_direction(
                _entity_xyz(conversion, _cad_xyz(axis_geometry.direction), True))
            axis_origin_root = _entity_xyz(conversion, _cad_xyz(axis_geometry.origin))
        elif data['axis'] not in ('X', 'Y', 'Z'):
            raise ValueError('custom vectors are unsupported; axis must be X, Y, Z or {ref:constructionAxis}')
        point_entity = (ctx.root.originConstructionPoint if data['point'] == 'origin'
                        else ctx.resolve(data['point']))
        if _cad_type(point_entity) not in ('ConstructionPoint', 'SketchPoint', 'BRepVertex'):
            raise ValueError('point must be a construction/sketch point or BRep vertex')
        point = _assembly_fusion_cast(
            'adsk.fusion.ConstructionPoint | adsk.fusion.SketchPoint | adsk.fusion.BRepVertex',
            point_entity)
        context = _assembly_fusion_cast('adsk.fusion.Occurrence | None', point.assemblyContext)
        if not ((_cad_owner(point) == ctx.root and context is None) or
                (context in (one, two) and _cad_owner(point) == context.component)):
            raise ValueError('Joint point must be in root or one of the two occurrence contexts')
        if custom_axis is None:
            geometry = _cad_require_result(adsk.fusion.JointGeometry.createByPoint(point), 'Joint geometry')
    _assembly_capture_ready(ctx)
    if custom_axis is not None:
        # Full (non-as-built) Joint via two explicit JointOrigins whose primary
        # (Z) axis is pinned to the requested direction. A full Joint MOVES
        # occurrenceTwo to mate with occurrenceOne (per angle/offset/isFlipped),
        # unlike the pose-preserving AsBuiltJoint used for X/Y/Z axes.
        point_on_axis = _assembly_fusion_cast('list[int | float]', axis_origin_root)
        axis_direction = _assembly_fusion_cast('list[int | float]', requested_axis)
        origin_one, helpers_one = _assembly_joint_origin(
            ctx, name + '__one', one, point_on_axis, axis_direction)
        origin_two, helpers_two = _assembly_joint_origin(
            ctx, name + '__two', two, point_on_axis, axis_direction)
        joint_one = _cad_require_result(origin_one.createForAssemblyContext(one), 'Create joint origin context')
        joint_two = _cad_require_result(origin_two.createForAssemblyContext(two), 'Create joint origin context')
        joints = ctx.root.joints
        inp = _cad_require_result(joints.createInput(joint_one, joint_two), 'Joint input')
        _cad_require_result(_assembly_set_joint_motion(
            _assembly_fusion_cast(_AssemblyJointInput, inp),
            _assembly_fusion_cast("_assembly_fusion_Literal['revolute', 'slider', 'cylindrical']", mode),
            _assembly_fusion_cast('adsk.fusion.JointDirections',
                                  adsk.fusion.JointDirections.ZAxisJointDirection)),
            'Define joint motion')
        if 'limits' in data:
            limits_data = _assembly_fusion_cast('JsonObject', data['limits'])
            plan = _assembly_limits_plan(
                ctx, inp.jointMotion, limits_data)
            states = [(axis, state) for axis, (_, state) in zip(limits_data, plan)]
        joint = _cad_require_result(joints.add(inp), 'Create joint')
    else:
        joints = ctx.root.asBuiltJoints
        inp = _cad_require_result(joints.createInput(
            one, two, _assembly_fusion_cast('adsk.fusion.JointGeometry', geometry)),
            'As-built joint input')
        direction = (_assembly_joint_direction('Z') if mode == 'rigid' else
                     _assembly_joint_direction(_assembly_fusion_cast(str, data['axis'])))
        _cad_require_result(_assembly_set_joint_motion(
            _assembly_fusion_cast(_AssemblyJointInput, inp),
            _assembly_fusion_cast("_assembly_fusion_Literal['rigid', 'revolute', 'slider', 'cylindrical']", mode),
            direction), 'Define joint motion')
        if 'limits' in data:
            # Validate against input defaults before add, but never rely on native limit transfer.
            limits_data = _assembly_fusion_cast('JsonObject', data['limits'])
            plan = _assembly_limits_plan(
                ctx, inp.jointMotion, limits_data)
            states = [(axis, state) for axis, (_, state) in zip(limits_data, plan)]
        joint = _cad_require_result(joints.add(inp), 'Create as-built joint')
    ctx.created.append(ctx.ref(joint))
    joint.name = name
    if 'limits' in data:
        motion = joint.jointMotion
        try:
            _assembly_limits_apply(motion, [(
                _assembly_fusion_cast(_AssemblyRotationLimits, motion).rotationLimits
                if axis == 'rotation' else
                _assembly_fusion_cast(_AssemblySlideLimits, motion).slideLimits, state)
                for axis, state in states])
        except Exception as error:
            raise RuntimeError('Created joint limit application failed: ' + json.dumps({
                'joint': ctx.ref(joint), 'atomic': False, 'createdJointRetained': True,
                'error': str(error)})) from error
    result = _assembly_joint(ctx, {'joint': ctx.ref(joint)}, 'inspect')
    actual_limits = _assembly_fusion_cast('dict[str, dict[str, float | bool | str]]', result['limits'])
    if 'limits' in data and any(actual_limits[axis][prop] != value
                              for axis, state in states for prop, value in state.items()):
        raise RuntimeError('Created joint limits differ from input: ' + json.dumps({
            'joint': ctx.ref(joint), 'limits': actual_limits, 'atomic': False,
            'rollback': {'restored': False, 'errors': ['Created joint retained; inspect before continuing']}}))
    result.update(type=mode, asBuilt=custom_axis is None)
    if custom_axis is not None:
        result['directionEntity'] = [helpers_one, helpers_two]
    if 'schemaVersion' not in data and custom_axis is None and '+' not in one.fullPathName and '+' not in two.fullPathName:
        return result
    result['frameDiagnostics'] = _assembly_fusion_cast(
        'JsonValue', _datum_joint_frame(ctx, {'joint': ctx.ref(joint)}))
    result = _datum_contract(
        ctx, 'joint.' + mode, result, 'nativeReference', frame='root',
                             limitations=['As-built joint preserves current pose; motion limits are evaluated snapshots.' if custom_axis is None else
                                          'Custom-axis joints use a full Joint: occurrenceTwo is moved to mate with occurrenceOne (pose is not preserved), and each joint origin is placed on the requested axis line.'])
    if requested_axis is not None:
        # Read the motion axis back from the CREATED joint (never from the input,
        # where it is null). Fusion has no supported way to orient a point-based
        # AsBuiltJoint origin, so a full Joint with Z-axis-pinned JointOrigins is
        # used instead; still verify rotationAxisVector/slideDirectionVector after
        # create and treat signedDot < 1 as a fail.
        warnings = _assembly_fusion_cast(list[str], result.get('warnings', []))
        result.update(posePreserved=False,
                      warnings=warnings + [
                          'Custom-axis joints are full Joints: occurrenceTwo is repositioned to mate with occurrenceOne (pose is not preserved).'])
        frame_diagnostics = _assembly_fusion_cast('JsonObject', result['frameDiagnostics'])
        motion_axes = _assembly_fusion_cast('JsonObject', frame_diagnostics['motionAxes'])
        actual_axis = _assembly_fusion_cast(
            list[float] | None,
            motion_axes.get('slideDirectionVector' if mode == 'slider' else 'rotationAxisVector'))
        dot = sum(a*b for a, b in zip(requested_axis, actual_axis)) if actual_axis is not None else None
        result['directionDiagnostics'] = {'requestedRoot': requested_axis, 'actualRoot': actual_axis, 'signedDot': dot}
        if dot is None:
            warnings = _assembly_fusion_cast(list[str], result.get('warnings', []))
            result.update(status='unknown',
                          warnings=warnings + ['Native motion axis is unavailable; sign has not been verified.'])
            _assembly_fusion_cast('JsonObject', result['provenance'])['nativeAcceptance'] = 'unverified'
        elif dot < 1 - 1e-8:
            warnings = _assembly_fusion_cast(list[str], result.get('warnings', []))
            result.update(success=False, status='fail',
                          warnings=warnings + ['Created joint axis/sign differs from the requested datum axis; joint retained for inspection.'])
            _assembly_fusion_cast('JsonObject', result['provenance'])['nativeAcceptance'] = 'failed'
    return result
