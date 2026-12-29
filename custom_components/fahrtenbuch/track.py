"""Gefahrene Strecke als kompakte Zeichenkette (Google-Polyline, 5 Nachkommastellen)."""

from __future__ import annotations

from collections.abc import Sequence
from math import cos, hypot, radians

type Point = Sequence[float]

TOLERANCE = 8  # Meter; so weit darf die vereinfachte Linie abweichen


def _number(value: int) -> str:
    value = ~(value << 1) if value < 0 else value << 1
    out = ""
    while value >= 0x20:
        out += chr((0x20 | (value & 0x1F)) + 63)
        value >>= 5
    return out + chr(value + 63)


def extend(track: str, last: Point | None, new: Point) -> str:
    """Einen Punkt anhängen. `last` ist der zuletzt angehängte Punkt."""
    for i in (0, 1):
        track += _number(round(new[i] * 1e5) - (round(last[i] * 1e5) if last else 0))
    return track


def encode(points: Sequence[Point]) -> str:
    """Punkte verpacken."""
    track, last = "", None
    for point in points:
        track = extend(track, last, point)
        last = point
    return track


def decode(track: str) -> list[tuple[float, float]]:
    """Punkte auspacken."""
    numbers, value, shift = [], 0, 0
    for char in track:
        part = ord(char) - 63
        value |= (part & 0x1F) << shift
        shift += 5
        if part < 0x20:
            numbers.append(~(value >> 1) if value & 1 else value >> 1)
            value = shift = 0
    lat = lon = 0
    points = []
    for i in range(0, len(numbers) - 1, 2):
        lat, lon = lat + numbers[i], lon + numbers[i + 1]
        points.append((lat / 1e5, lon / 1e5))
    return points


def simplify(track: str) -> str:
    """Punkte weglassen, die auf der Linie liegen (Douglas-Peucker)."""
    points = decode(track)
    if len(points) < 3:
        return track
    scale = cos(radians(points[0][0]))
    flat = [(lat * 111_320, lon * 111_320 * scale) for lat, lon in points]
    keep = {0, len(points) - 1}
    stack = [(0, len(points) - 1)]
    while stack:
        first, last = stack.pop()
        (ay, ax), (by, bx) = flat[first], flat[last]
        dy, dx = by - ay, bx - ax
        length = dx * dx + dy * dy
        worst, index = 0.0, 0
        for i in range(first + 1, last):
            py, px = flat[i][0] - ay, flat[i][1] - ax
            t = max(0, min(1, (px * dx + py * dy) / length)) if length else 0
            if (gap := hypot(px - t * dx, py - t * dy)) > worst:
                worst, index = gap, i
        if worst > TOLERANCE:
            keep.add(index)
            stack += [(first, index), (index, last)]
    return encode([points[i] for i in sorted(keep)])
