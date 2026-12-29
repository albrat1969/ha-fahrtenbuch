"""Rechenlogik für die Sensoren. Entspricht frontend/logic.js."""

from __future__ import annotations

import calendar
import re
from collections.abc import Iterable, Iterator
from datetime import date
from typing import Any

type Record = dict[str, Any]


ADBLUE = "AdBlue"
ELECTRIC = "Strom"
ADBLUE_RATE = 0.15  # l/100 km, Annahme bis zwei Volltankungen eingetragen sind


def num(value: Any) -> float:
    """Zahl oder 0, damit ein kaputter Eintrag keinen Sensor lahmlegt."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return 0
    return value


def _key(rec: Record) -> tuple[str, float]:
    return (str(rec.get("d") or ""), num(rec.get("odo")))


def add_months(day: str, months: int) -> str:
    """Monate addieren, am Monatsende auf den letzten Tag begrenzt."""
    year, month, dom = (int(x) for x in day[:10].split("-"))
    total = year * 12 + month - 1 + months
    year, month = divmod(total, 12)
    dom = min(dom, calendar.monthrange(year, month + 1)[1])
    return f"{year:04d}-{month + 1:02d}-{dom:02d}"


def fixed_dates(rec: Record, until: str) -> Iterator[str]:
    """Alle Fälligkeiten eines Fixkosten-Postens bis zum Stichtag."""
    start = rec.get("start")
    if not isinstance(start, str) or len(start) < 10:
        return
    end = rec.get("end")
    last = min(end, until) if end else until
    step = int(num(rec.get("every"))) or 1
    for i in range(1200):
        day = add_months(start, i * step)
        if day > last:
            return
        yield day


def live_odo(vehicle: Record) -> float:
    """Kilometerstand aus dem Auto oder 0."""
    return num((vehicle.get("live") or {}).get("odo")) if vehicle.get("odoEntity") else 0


def last_odo(entries: Iterable[Record], vehicle: Record) -> float:
    """Höchster bekannter Kilometerstand."""
    best = max(num(vehicle.get("odo")), live_odo(vehicle))
    for rec in entries:
        for field in ("odo0", "odo1") if rec.get("k") == "trip" else ("odo",):
            best = max(best, num(rec.get(field)))
    return best


def consumption(entries: Iterable[Record], tank: int = 1) -> list[dict[str, float]]:
    """Verbrauch von Volltankung zu Volltankung."""
    fills = sorted(
        (
            rec
            for rec in entries
            if rec.get("k") == "fuel"
            and (num(rec.get("tank")) or 1) == tank
            and num(rec.get("odo")) > 0
            and num(rec.get("l")) > 0
        ),
        key=_key,
    )
    out: list[dict[str, float]] = []
    last: Record | None = None
    litres = 0.0
    broken = False
    for rec in fills:
        litres += rec["l"]
        if rec.get("missed"):
            broken = True
        if not rec.get("full"):
            continue
        if last and not broken and rec["odo"] > last["odo"]:
            km = rec["odo"] - last["odo"]
            out.append({"km": km, "l": litres, "per100": litres / km * 100})
        last, litres, broken = rec, 0.0, False
    return out


def average(cons: list[dict[str, float]]) -> float | None:
    """Durchschnitt über alle gültigen Abschnitte."""
    km = sum(c["km"] for c in cons)
    return sum(c["l"] for c in cons) / km * 100 if km else None


def tank_state(entries: list[Record], vehicle: Record, tank: int) -> Record | None:
    """Inhalt und Reichweite eines Tanks, gemessen oder aus den Tankungen geschätzt."""
    second = tank == 2
    size = num(vehicle.get("tankSize2" if second else "tankSize"))
    rate = average(consumption(entries, tank))
    assumed = second and not rate and vehicle.get("fuel2") == ADBLUE
    if assumed:
        rate = ADBLUE_RATE
    live = vehicle.get("live") or {}
    measured = not second and vehicle.get("fuelEntity") and live.get("level") is not None
    # Reichweite laut Auto geht vor, sie berücksichtigt auch Temperatur und Fahrweise
    reach = live.get("range") if not second and vehicle.get("rangeEntity") else None
    level: float | None = None
    pct: float | None = None
    if measured:
        pct = num(live["level"])
        level = pct / 100 * size if size else None
    elif size and rate:
        at = 0.0
        for rec in sorted(
            (
                r
                for r in entries
                if r.get("k") == "fuel"
                and (num(r.get("tank")) or 1) == tank
                and num(r.get("odo")) > 0
                and num(r.get("l")) > 0
            ),
            key=_key,
        ):
            if level is not None:
                level = max(0, level - max(0, rec["odo"] - at) * rate / 100)
            if rec.get("full"):
                level = size
            elif rec.get("missed"):
                level = None
            elif level is not None:
                level = min(size, level + rec["l"])
            at = rec["odo"]
        if level is not None:
            level = max(0, level - max(0, last_odo(entries, vehicle) - at) * rate / 100)
            pct = level / size * 100
    if pct is None and reach is None:
        return None
    from_car = reach is not None
    if reach is None and level is not None and rate:
        reach = level / rate * 100
    return {
        "l": level,
        "pct": pct,
        "range": reach,
        "fromCar": from_car,
        "assumed": bool(assumed),
        "measured": bool(measured),
    }


# Gleiche Regel wie L.isBuy in frontend/logic.js
_BUY_CAT = re.compile(
    r"\s*(kauf|kaufpreis|autokauf|fahrzeugkauf|anschaffung|anschaffungspreis)\s*", re.I
)
_BUY_TITLE = re.compile(r"\s*(kaufpreis|autokauf|fahrzeugkauf|anschaffungspreis)(\s|$)", re.I)


def is_buy(rec: Record) -> bool:
    """Ist der Eintrag der Kaufpreis des Fahrzeugs?"""
    return (
        rec.get("k") == "cost"
        and not rec.get("income")
        and bool(
            _BUY_CAT.fullmatch(str(rec.get("cat") or ""))
            or _BUY_TITLE.match(str(rec.get("title") or ""))
        )
    )


def costs(
    entries: Iterable[Record], fixed: Iterable[Record], prefix: str, today: str
) -> float:
    """Laufende Kosten eines Monats (JJJJ-MM) oder Jahres (JJJJ), ohne Kaufpreis."""
    total = 0.0
    for rec in entries:
        if not str(rec.get("d") or "").startswith(prefix) or is_buy(rec):
            continue
        if rec.get("k") == "fuel":
            total += num(rec.get("total"))
        elif rec.get("k") == "cost":
            amount = num(rec.get("amount"))
            total += -amount if rec.get("income") else amount
    for rec in fixed:
        total += num(rec.get("amount")) * sum(
            day.startswith(prefix) for day in fixed_dates(rec, today)
        )
    return round(total, 2)


def last_price(entries: Iterable[Record]) -> float | None:
    """Zuletzt bezahlter Spritpreis je Einheit, ohne AdBlue."""
    fills = [
        r
        for r in entries
        if r.get("k") == "fuel" and r.get("ft") != ADBLUE and num(r.get("ppl")) > 0
    ]
    return max(fills, key=_key)["ppl"] if fills else None


def reminder_state(rec: Record, odo: float, today: str) -> dict[str, Any]:
    """Status einer Erinnerung: done, late, soon oder ok."""
    days = None
    if rec.get("date"):
        try:
            due = date.fromisoformat(str(rec["date"])[:10])
        except ValueError:
            due = None
        if due:
            days = (due - date.fromisoformat(today)).days
    km = num(rec.get("odo")) - odo if num(rec.get("odo")) else None
    lead = 14 if rec.get("lead") is None else num(rec["lead"])
    lead_km = 500 if rec.get("leadKm") is None else num(rec["leadKm"])
    late = (days is not None and days < 0) or (km is not None and km < 0)
    soon = (days is not None and days <= lead) or (km is not None and km <= lead_km)
    state = "done" if rec.get("done") else "late" if late else "soon" if soon else "ok"
    return {"days": days, "km": km, "state": state}
