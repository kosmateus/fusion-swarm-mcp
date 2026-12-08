def _fixture_file_echo(value: dict[str, int]) -> dict[str, dict[str, int]]:
    return {"echo": value}


def _fixture_file_double(value: int) -> int:
    return value * 2


def _fixture_file_unused(value: object) -> object:
    return value
