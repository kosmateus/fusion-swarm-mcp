def _route_motion_states_required_radius(
    length: float, pan: float, tilt: float
) -> float:
    sweep = abs(pan) + abs(tilt)
    if sweep < 1e-9:
        return float("inf")
    return length / sweep
