"""Ladungen zu Hause eintragen, gemessen am Energiezähler der Wallbox."""

from __future__ import annotations

from datetime import timedelta
from typing import Any
import uuid

from homeassistant.const import ATTR_UNIT_OF_MEASUREMENT, UnitOfEnergy
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HomeAssistant,
    callback,
)
from homeassistant.helpers.event import async_call_later, async_track_state_change_event
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import EnergyConverter

from .book import Book
from .calc import ELECTRIC, live_odo, num
from .const import DOMAIN

QUIET = 1800  # Sekunden ohne neue Energie, bis eine Ladung eingetragen wird
SAME = timedelta(hours=6)  # so lange gilt eine Pause als dieselbe Ladung, z. B. bei PV
MIN_KWH = 0.5  # weniger ist Eigenverbrauch oder ein Nachlauf des Zählers
FULL = 98  # Prozent; ab hier gilt der Akku als voll
MOVED = 1  # km; danach ist es eine neue Ladung


def charge_tank(vehicle: dict[str, Any]) -> int | None:
    """Welcher Tank ist der Akku?"""
    if vehicle.get("fuel") == ELECTRIC:
        return 1
    return 2 if vehicle.get("fuel2") == ELECTRIC else None


class ChargeWatcher:
    """Zählt die Energie je Fahrzeug und schreibt fertige Ladungen ins Buch.

    Der Zählerstand liegt in einem eigenen Speicher. So geht eine Ladung während
    eines Neustarts nicht verloren und ein Import bringt den Zähler nicht durcheinander.
    """

    def __init__(self, hass: HomeAssistant, book: Book) -> None:
        """Speicher vorbereiten."""
        self.hass, self.book = hass, book
        self._store: Store[dict[str, Any]] = Store(hass, 1, f"{DOMAIN}.charging")
        self._state: dict[str, dict[str, Any]] = {}
        self._wanted: dict[str, str] = {}
        self._timers: dict[str, CALLBACK_TYPE] = {}
        self._unsub: CALLBACK_TYPE | None = None

    async def async_load(self) -> None:
        """Zählerstände lesen und Beobachtung starten."""
        self._state = await self._store.async_load() or {}
        self.sync()

    @callback
    def sync(self) -> None:
        """An geänderte Fahrzeuge anpassen."""
        vehicles = self.book.data["vehicles"]
        wanted = {
            key: rec["chargeEntity"]
            for key, rec in vehicles.items()
            if rec.get("chargeEntity") and charge_tank(rec)
        }
        # Erst nach dem laufenden Schreibvorgang, damit die Reihenfolge stimmt
        self.hass.loop.call_soon(self._fill_prices)
        if wanted == self._wanted:
            return
        self._detach()
        self._wanted = wanted
        for key in [k for k in self._state if k not in wanted]:
            self._state.pop(key)
            self._save()
        if wanted:
            self._unsub = async_track_state_change_event(
                self.hass, list(set(wanted.values())), self._changed
            )
        for key in wanted:
            self._read(key)
            if self._state.get(key, {}).get("acc"):
                self._arm(key)

    @callback
    def _detach(self) -> None:
        if self._unsub:
            self._unsub()
            self._unsub = None
        for cancel in self._timers.values():
            cancel()
        self._timers.clear()

    async def async_stop(self) -> None:
        """Beobachtung beenden und Zählerstände sichern."""
        self._detach()
        self._wanted = {}
        await self._store.async_save(self._state)

    def _save(self) -> None:
        self._store.async_delay_save(lambda: self._state, 2)

    @callback
    def _changed(self, event: Event[EventStateChangedData]) -> None:
        for key, entity in self._wanted.items():
            if entity == event.data["entity_id"]:
                self._read(key)

    def _meter(self, entity: str) -> float | None:
        state = self.hass.states.get(entity)
        try:
            value = float(state.state) if state else -1.0
        except ValueError:
            return None
        if state is None or not 0 <= value < float("inf"):
            return None
        unit = state.attributes.get(ATTR_UNIT_OF_MEASUREMENT)
        if unit not in EnergyConverter.VALID_UNITS:
            return None
        return EnergyConverter.convert(value, unit, UnitOfEnergy.KILO_WATT_HOUR)

    @callback
    def _read(self, key: str) -> None:
        entity = self._wanted[key]
        if (value := self._meter(entity)) is None:
            return
        st = self._state.get(key)
        if st is None or st["src"] != entity:
            # Ab jetzt zählen; was vorher geladen wurde, gehört nicht ins Buch
            self._state[key] = {"src": entity, "last": value, "acc": 0.0}
            self._save()
            return
        if value == st["last"]:
            return
        if value < st["last"]:
            # Zähler neu gestartet oder kurz falsch gemeldet: alten Stand merken
            st["high"] = max(st["last"], st.get("high") or 0)
            st["last"] = value
            self._save()
            return
        high = st.pop("high", None)
        delta = max(0.0, value - (high if high and value >= high else st["last"]))
        st["last"] = value
        if delta:
            self._add(key, st, delta)
        self._save()

    @callback
    def _add(self, key: str, st: dict[str, Any], delta: float) -> None:
        vehicle = self.book.data["vehicles"][key]
        now, odo = dt_util.now(), live_odo(vehicle)
        before = dt_util.parse_datetime(st["at"]) if st.get("at") else None
        moved = odo and st.get("odo") and odo - st["odo"] > MOVED
        if before is None or now - before > SAME or moved:
            if moved and st["acc"]:
                self._book(key)
            st |= {"start": now.strftime("%Y-%m-%dT%H:%M"), "entry": None, "level": 0}
        level = (vehicle.get("live") or {}).get("level") if vehicle.get("fuelEntity") else 0
        st |= {
            "acc": st["acc"] + delta,
            "at": now.isoformat(),
            "odo": odo or None,
            "level": max(num(st.get("level")), num(level)),
        }
        self._arm(key)

    @callback
    def _arm(self, key: str) -> None:
        if cancel := self._timers.pop(key, None):
            cancel()

        @callback
        def done(_now: Any) -> None:
            self._timers.pop(key, None)
            self._book(key)

        self._timers[key] = async_call_later(self.hass, QUIET, done)

    @callback
    def _book(self, key: str) -> None:
        """Geladene Energie eintragen oder den Eintrag derselben Ladung ergänzen."""
        st, vehicle = self._state.get(key), self.book.data["vehicles"].get(key)
        if st is None or vehicle is None or (tank := charge_tank(vehicle)) is None:
            return
        entry, energy = st.get("entry"), st["acc"]
        if not entry and energy < MIN_KWH:
            return
        old = self.book.data["entries"].get(entry) if entry else None
        if entry and old is None:
            # Von Hand gelöscht: auch der Rest dieser Ladung soll nicht erscheinen
            st["acc"] = 0.0
            self._save()
            return
        level = num(st.get("level"))
        odo = live_odo(vehicle)
        if tank == 1 and vehicle.get("fuelEntity") and odo - num(st.get("odo")) <= MOVED:
            level = max(level, num((vehicle.get("live") or {}).get("level")))
        rec = dict(old) if old else {
            "k": "fuel",
            "v": key,
            "d": st["start"],
            "tank": tank,
            "ft": ELECTRIC,
            "station": "Zu Hause",
            "odo": round(st["odo"]) if st.get("odo") else None,
            "l": 0,
            "full": False,
            "ppl": num(vehicle.get("chargePrice")) or None,
            "total": None,
            "charge": True,
            "note": "Automatisch eingetragen",
            "files": [],
        }
        rec["l"] = round(num(rec.get("l")) + energy, 2)
        if rec.get("ppl"):
            rec["total"] = round(rec["l"] * rec["ppl"], 2)
        if tank == 1 and level >= FULL:
            rec["full"] = True
        entry = entry or uuid.uuid4().hex[:16]
        st |= {"acc": 0.0, "entry": entry}
        self._save()
        self.book.async_write("entries", {entry: rec})

    @callback
    def _fill_prices(self) -> None:
        """Ladungen ohne Preis ergänzen, sobald ein Strompreis eingetragen ist."""
        items = {}
        for key, rec in self.book.data["entries"].items():
            if not rec.get("charge") or rec.get("ppl") or rec.get("total") is not None:
                continue
            vehicle = self.book.data["vehicles"].get(rec.get("v")) or {}
            if price := num(vehicle.get("chargePrice")):
                items[key] = rec | {"ppl": price, "total": round(num(rec.get("l")) * price, 2)}
        if items:
            self.book.async_write("entries", items)
