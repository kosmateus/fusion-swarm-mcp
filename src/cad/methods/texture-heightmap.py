"""Generate deterministic grayscale PNG heightmaps with the Python standard library."""

from pathlib import Path
import math as _texture_heightmap_math
import hashlib as _texture_heightmap_hashlib
import struct as _texture_heightmap_struct
import binascii as _texture_heightmap_binascii
import zlib as _texture_heightmap_zlib
from typing import cast as _texture_heightmap_cast
from collections.abc import Callable


_HEIGHTMAP_PATTERNS = ("strips", "grooves", "waves", "noise")


def _texture_heightmap_fields(data: object) -> dict[str, object]:
    if not isinstance(data, dict):
        raise ValueError("Operation data must be an object")
    record = _texture_heightmap_cast("dict[str, object]", data)
    missing = {"path"} - record.keys()
    unsupported = record.keys() - {
        "path",
        "width",
        "height",
        "seed",
        "amplitude",
        "period",
        "pattern",
        "tileable",
        "overwrite",
        "confirm",
    }
    if missing or unsupported:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unsupported))
        )
    return record


def _texture_heightmap_path(data: dict[str, object]) -> Path:
    value = data["path"]
    if not isinstance(value, str) or not value.strip():
        raise ValueError("path must be a nonempty absolute Fusion-machine path")
    path = Path(value)
    if not path.is_absolute():
        raise ValueError(
            "Use an absolute path on the machine running Fusion; the integrator maps client paths"
        )
    if path.suffix.lower() != ".png":
        raise ValueError("Expected extension: .png")
    return path


def texture_heightmap(
    data: dict[str, object],
) -> tuple[int, int, int, int | float, int | float, str, bool]:
    width_value, height_value = data.get("width", 256), data.get("height", 256)
    if (
        type(width_value) is not int
        or type(height_value) is not int
        or not 1 <= width_value <= 16384
        or not 1 <= height_value <= 16384
    ):
        raise ValueError("width/height must be integers from 1 to 16384")
    width, height = width_value, height_value

    seed_value = data.get("seed", 0)
    if type(seed_value) is not int:
        raise ValueError("seed must be an integer")
    seed = seed_value

    amplitude_value = data.get("amplitude", 1.0)
    if type(amplitude_value) not in (int, float):
        raise ValueError("amplitude must be a finite number between 0 and 1")
    amplitude = _texture_heightmap_cast("int | float", amplitude_value)
    if (
        not _texture_heightmap_math.isfinite(amplitude)
        or not 0.0 <= amplitude <= 1.0
    ):
        raise ValueError("amplitude must be a finite number between 0 and 1")

    period_value = data.get("period", 16)
    if type(period_value) not in (int, float):
        raise ValueError("period must be a positive pixel count")
    period = _texture_heightmap_cast("int | float", period_value)
    if not _texture_heightmap_math.isfinite(period) or period <= 0:
        raise ValueError("period must be a positive pixel count")

    pattern = _texture_heightmap_cast(str, data.get("pattern", "waves"))
    if pattern not in _HEIGHTMAP_PATTERNS:
        raise ValueError("pattern must be one of " + ", ".join(_HEIGHTMAP_PATTERNS))
    tileable_value = data.get("tileable", True)
    if type(tileable_value) is not bool:
        raise ValueError("tileable must be boolean")
    return width, height, seed, amplitude, period, pattern, tileable_value


def _texture_heightmap_sample_strips(
    u: float, v: float, amplitude: float
) -> float:
    return 0.5 + amplitude * (0.5 - v)


def _texture_heightmap_sample_grooves(
    u: float, v: float, amplitude: float
) -> float:
    frac = u - _texture_heightmap_math.floor(u)
    return 0.5 + amplitude * (
        0.5 - min(frac, 1.0 - frac) / 0.5
    )


def _texture_heightmap_sample_waves(
    u: float, v: float, amplitude: float
) -> float:
    return (
        0.5
        + amplitude
        * 0.5
        * _texture_heightmap_math.sin(
            2 * _texture_heightmap_math.pi * (u + v)
        )
    )


def _texture_heightmap_hash01(x: int, y: int, seed: int) -> float:
    value = seed & 0xFFFFFFFFFFFFFFFF
    value ^= (x + 0x9E3779B97F4A7C15) & 0xFFFFFFFFFFFFFFFF
    value ^= (y + 0xD1B54A32D192ED03) & 0xFFFFFFFFFFFFFFFF
    value = (value ^ (value >> 30)) * 0xBF58476D1CE4E5B9 & 0xFFFFFFFFFFFFFFFF
    value = (value ^ (value >> 27)) * 0x94D049BB133111EB & 0xFFFFFFFFFFFFFFFF
    value ^= value >> 31
    return value / 18446744073709551616.0


def _texture_heightmap_value_noise(x: float, y: float, seed: int) -> float:
    xi, yi = int(_texture_heightmap_math.floor(x)), int(
        _texture_heightmap_math.floor(y)
    )
    xf, yf = x - xi, y - yi
    u, v = xf * xf * (3 - 2 * xf), yf * yf * (3 - 2 * yf)
    a = _texture_heightmap_hash01(xi, yi, seed)
    b = _texture_heightmap_hash01(xi + 1, yi, seed)
    c = _texture_heightmap_hash01(xi, yi + 1, seed)
    d = _texture_heightmap_hash01(xi + 1, yi + 1, seed)
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v


def _texture_heightmap_sample_noise(
    u: float, v: float, seed: int, amplitude: float
) -> float:
    value = _texture_heightmap_value_noise(
        u, v, seed
    ) + 0.5 * _texture_heightmap_value_noise(2 * u, 2 * v, seed + 7)
    return 0.5 + amplitude * (value / 1.5 - 0.5)


def _texture_heightmap_rows_tiled(
    width: int,
    height: int,
    period: int | float,
    amplitude: int | float,
    sample: "Callable[[float, float, float], float]",
) -> list[list[int]]:
    scale = float(period)
    amplitude_value = float(amplitude)
    rows: list[list[int]] = []
    for y in range(height):
        v = y / scale
        row: list[int] = []
        for x in range(width):
            u = x / scale
            value = sample(u, v, amplitude_value)
            value = max(0.0, min(1.0, value))
            row.append(int(round(value * 255.0)))
        rows.append(row)
    return rows


def _texture_heightmap_rows_untiled(
    width: int,
    height: int,
    amplitude: int | float,
    sample: "Callable[[float, float, float], float]",
) -> list[list[int]]:
    amplitude_value = float(amplitude)
    rows: list[list[int]] = []
    for y in range(height):
        v = y
        row: list[int] = []
        for x in range(width):
            u = x
            value = sample(u, v, amplitude_value)
            value = max(0.0, min(1.0, value))
            row.append(int(round(value * 255.0)))
        rows.append(row)
    return rows


def _texture_heightmap_rows_tiled_noise(
    width: int,
    height: int,
    period: int | float,
    seed: int,
    amplitude: int | float,
) -> list[list[int]]:
    scale = float(period)
    amplitude_value = float(amplitude)
    rows: list[list[int]] = []
    for y in range(height):
        v = y / scale
        row: list[int] = []
        for x in range(width):
            u = x / scale
            value = _texture_heightmap_sample_noise(
                u, v, seed, amplitude_value
            )
            value = max(0.0, min(1.0, value))
            row.append(int(round(value * 255.0)))
        rows.append(row)
    return rows


def _texture_heightmap_rows_untiled_noise(
    width: int,
    height: int,
    seed: int,
    amplitude: int | float,
) -> list[list[int]]:
    amplitude_value = float(amplitude)
    rows: list[list[int]] = []
    for y in range(height):
        v = y
        row: list[int] = []
        for x in range(width):
            u = x
            value = _texture_heightmap_sample_noise(
                u, v, seed, amplitude_value
            )
            value = max(0.0, min(1.0, value))
            row.append(int(round(value * 255.0)))
        rows.append(row)
    return rows


def _texture_heightmap_png(
    width: int, height: int, rows: list[list[int]]
) -> bytes:
    def chunk(tag: bytes, payload: bytes) -> bytes:
        return (
            _texture_heightmap_struct.pack(">I", len(payload))
            + tag
            + payload
            + _texture_heightmap_struct.pack(
                ">I",
                _texture_heightmap_binascii.crc32(tag + payload) & 0xFFFFFFFF,
            )
        )

    header = _texture_heightmap_struct.pack(">IIBBBBB", width, height, 8, 0, 0, 0, 0)
    raw = b"".join(b"\x00" + bytes(row) for row in rows)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", _texture_heightmap_zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def _texture_heightmap_output(
    path: Path,
    width: int,
    height: int,
    seed: int,
    amplitude: int | float,
    period: int | float,
    pattern: str,
    tileable: bool,
    rows: list[list[int]],
) -> dict[str, object]:
    png = _texture_heightmap_png(width, height, rows)
    path.write_bytes(png)
    parameters: dict[str, object] = {
        "width": width,
        "height": height,
        "seed": seed,
        "amplitude": amplitude,
        "period": period,
        "pattern": pattern,
        "tileable": tileable,
        "valueRange": [0.0, 1.0],
        "depth": 8,
        "channels": 1,
    }
    return {
        "file": {
            "path": str(path),
            "exists": True,
            "bytes": len(png),
            "pathHost": "machine running Fusion",
            "geometryVerified": False,
        },
        "parameters": parameters,
        "sha256": _texture_heightmap_hashlib.sha256(png).hexdigest(),
        "deterministic": True,
        "limitations": [
            "8-bit single-channel grayscale heightmap; no color, alpha, or 16-bit depth.",
            "The PNG is written to the Fusion host; use appearance.texture to connect it as a bump map.",
            "Value noise is a fixed deterministic hash, not a perceptual or physics-based height field.",
        ],
    }
