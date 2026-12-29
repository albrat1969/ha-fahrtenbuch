"""Messwerte aus dem Auto übernehmen, zum Beispiel aus der Škoda-Integration."""

from __future__ import annotations

from typing import Any

from homeassistant.const import ATTR_UNIT_OF_MEASUREMENT, UnitOfLength
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HomeAssistant,
    callback,
)
from homeassistant.helpers.event import async_track_state_change_event
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import DistanceConverter

from .book import Book

# Feld am Fahrzeug mit der gewählten Entität -> Name des Messwerts in "live"
SOURCES = {"odoEntity": "odo", "fuelEntity": "level", "rangeEntity": "range"}
MAX_RANGE = 5000


class CarData:
    """Merkt sich je Fahrzeug den letzten Kilometerstand, Füllstand und die Reichweite.

    Die Werte liegen beim Fahrzeug im Speicher. So bleiben sie erhalten, wenn
    der Dienst des Herstellers gerade nicht erreichbar ist.
    """

    def __init__(self, hass: HomeAssistant, book: Book) -> None:
        """Beobachtung starten."""
        self.hass, self.book = hass, book
        self._wanted: dict[str, dict[str, str]] = {}
        self._unsub: CALLBACK_TYPE | None = None
        self.sync()

    @callback
    def sync(self) -> None:
        """An geänderte Fahrzeuge anpassen."""
        wanted = {
            key: {field: rec[field] for field in SOURCES if rec.get(field)}
            for key, rec in self.book.data["vehicles"].items()
        }
        # Immer nachlesen: ein Import oder das Formular kann die Messwerte überschrieben
        # haben. Erst nach dem laufenden Schreibvorgang, damit die Reihenfolge stimmt.
        self.hass.loop.call_soon(self._read)
        if wanted == self._wanted:
            return
        self.stop()
        self._wanted = wanted
        entities = {entity for fields in wanted.values() for entity in fields.values()}
        if entities:
            self._unsub = async_track_state_change_event(
                self.hass, list(entities), self._changed
            )

    @callback
    def stop(self) -> None:
        """Beobachtung beenden."""
        self._wanted = {}
        if self._unsub:
            self._unsub()
            self._unsub = None

    @callback
    def _changed(self, _event: Event[EventStateChangedData]) -> None:
        self._read()

    def _value(self, entity: str, name: str) -> float | None:
        state = self.hass.states.get(entity)
        try:
            value = float(state.state) if state else 0.0
        except ValueError:
            return None
        if name == "level":
            return round(value, 1) if state and 0 <= value <= 100 else None
        if state and state.attributes.get(ATTR_UNIT_OF_MEASUREMENT) == UnitOfLength.MILES:
            value = DistanceConverter.convert(
                value, UnitOfLength.MILES, UnitOfLength.KILOMETERS
            )
        if name == "range":
            return round(value) if state and 0 <= value <= MAX_RANGE else None
        if not 0 < value < 10_000_000:
            return None
        value = round(value, 1)
        return int(value) if value.is_integer() else value

    @callback
    def _read(self) -> None:
        now = dt_util.now().strftime("%Y-%m-%dT%H:%M")
        for key, fields in self._wanted.items():
            if (rec := self.book.data["vehicles"].get(key)) is None:
                continue
            old: dict[str, Any] = rec.get("live") or {}
            live: dict[str, Any] = {}
            for field, name in SOURCES.items():
                if (entity := fields.get(field)) is None:
                    continue
                if old.get(f"{name}Src") == entity:
                    live |= {k: old[k] for k in (name, f"{name}At", f"{name}Src") if k in old}
                value = self._value(entity, name)
                if value is not None and value != live.get(name):
                    live |= {name: value, f"{name}At": now, f"{name}Src": entity}
            if live != old:
                self.book.async_write("vehicles", {key: rec | {"live": live}})
