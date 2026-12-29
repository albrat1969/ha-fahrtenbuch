"""Fahrten automatisch erkennen: Verbindung zum Auto plus Standort des Handys."""

from __future__ import annotations

import logging
from typing import Any
import uuid

from homeassistant.components import zone
from homeassistant.const import STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HomeAssistant,
    State,
    callback,
)
from homeassistant.helpers.event import async_call_later, async_track_state_change_event
from homeassistant.util import dt as dt_util
from homeassistant.util.location import distance

from .book import Book
from .calc import live_odo
from .track import extend, simplify

_LOGGER = logging.getLogger(__name__)

END_DELAY = 180  # Sekunden ohne Verbindung, bis eine Fahrt als beendet gilt
MIN_KM = 0.3
MIN_STEP = 50  # Meter; kleinere Sprünge sind Ungenauigkeit
MAX_ACCURACY = 150
ODO_WAIT = 1800  # Sekunden, in denen das Auto den Kilometerstand nachmelden darf


def connected(state: State | None, device: str | None) -> bool | None:
    """Ist das Handy mit dem Auto verbunden? None heißt unbekannt."""
    if state is None or state.state in (STATE_UNAVAILABLE, STATE_UNKNOWN):
        return None
    # Android Auto meldet nur an oder aus; ein Bluetooth-Name spielt dort keine Rolle
    if state.state in ("on", "off"):
        return state.state == "on"
    if device:
        listed = state.attributes.get("connected_paired_devices")
        haystack = listed if isinstance(listed, (list, tuple)) else [state.state]
        return any(device.lower() in str(item).lower() for item in haystack)
    return state.state in ("connected", "true")


def _now() -> str:
    return dt_util.now().strftime("%Y-%m-%dT%H:%M")


class TripWatcher:
    """Beobachtet die Entitäten eines Fahrzeugs."""

    def __init__(self, hass: HomeAssistant, book: Book, vehicle: str) -> None:
        """Beobachtung starten."""
        rec = book.data["vehicles"][vehicle]
        self.hass, self.book, self.vehicle = hass, book, vehicle
        self.source: str = rec["autoEntity"]
        self.device: str | None = rec.get("autoDevice")
        self.tracker: str | None = rec.get("autoTracker")
        self._ended: str | None = None
        # Zuletzt beendete Fahrt: Kennung, Datensatz, km laut Standort, Zeitpunkt
        self._last: tuple[str, dict[str, Any], float, float] | None = None
        self._cancel_end: CALLBACK_TYPE | None = None
        watched = [self.source] + ([self.tracker] if self.tracker else [])
        self._unsub = async_track_state_change_event(hass, watched, self._changed)
        self._update_connection(hass.states.get(self.source))

    @callback
    def stop(self) -> None:
        """Beobachtung beenden. Eine offene Fahrt bleibt offen."""
        self._unsub()
        if self._cancel_end:
            self._cancel_end()
            self._cancel_end = None

    def _open(self) -> tuple[str, dict[str, Any]] | None:
        for key, rec in self.book.data["entries"].items():
            if rec.get("k") == "trip" and rec.get("open") and rec.get("v") == self.vehicle:
                return key, rec
        return None

    def _place(self) -> tuple[list[float] | None, str | None]:
        state = self.hass.states.get(self.tracker) if self.tracker else None
        if state is None:
            return None, None
        lat, lon = state.attributes.get("latitude"), state.attributes.get("longitude")
        if lat is None or lon is None:
            return None, None
        accuracy = state.attributes.get("gps_accuracy") or 0
        if accuracy > MAX_ACCURACY:
            return None, None
        found = zone.async_active_zone(self.hass, lat, lon, int(accuracy))
        return [lat, lon], found.name if found else None

    @callback
    def _changed(self, event: Event[EventStateChangedData]) -> None:
        if event.data["entity_id"] == self.source:
            self._update_connection(event.data["new_state"])
        else:
            self._moved()

    @callback
    def _update_connection(self, state: State | None) -> None:
        link = connected(state, self.device)
        if link is None:
            return
        if link:
            if self._cancel_end:
                self._cancel_end()
                self._cancel_end = None
            elif self._open() is None:
                self._start()
        elif (trip := self._open()) and trip[1].get("auto") and not self._cancel_end:
            self._ended = _now()
            self._cancel_end = async_call_later(self.hass, END_DELAY, self._finish)

    def _start(self) -> None:
        pos, name = self._place()
        self._last = None
        self.book.async_write(
            "entries",
            {
                uuid.uuid4().hex[:16]: {
                    "k": "trip",
                    "v": self.vehicle,
                    "d": _now(),
                    "purpose": self.book.data["vehicles"][self.vehicle].get("autoPurpose")
                    or "private",
                    "from": name,
                    "open": True,
                    "auto": True,
                    "autoKm": 0,
                    "autoPos": pos,
                    "track": extend("", None, pos) if pos else None,
                    "odo0": self._odometer(),
                    "files": [],
                }
            },
        )

    def _advance(self, rec: dict[str, Any]) -> dict[str, Any]:
        """Strecke um die Luftlinie zum neuen Standort verlängern."""
        pos, _ = self._place()
        if pos is None:
            return rec
        last = rec.get("autoPos")
        if not last:
            return rec | {"autoPos": pos, "track": extend("", None, pos)}
        metres = distance(last[0], last[1], pos[0], pos[1]) or 0
        if metres < MIN_STEP:
            return rec
        return rec | {
            "autoPos": pos,
            "autoKm": (rec.get("autoKm") or 0) + metres / 1000,
            "track": extend(rec["track"], last, pos) if rec.get("track") else None,
        }

    @callback
    def _moved(self) -> None:
        if (trip := self._open()) and trip[1].get("auto"):
            new = self._advance(trip[1])
            if new is not trip[1]:
                self.book.async_write("entries", {trip[0]: new})

    @callback
    def _finish(self, _now_dt: Any) -> None:
        self._cancel_end = None
        if (trip := self._open()) is None or not trip[1].get("auto"):
            return
        key, rec = trip[0], self._advance(trip[1])
        km = round(rec.get("autoKm") or 0, 1)
        if km < MIN_KM and self.tracker:
            self.book.async_write("entries", {key: None})
            return
        drop = ("autoKm", "autoPos", "auto")
        done = {k: v for k, v in rec.items() if k not in drop}
        done |= {
            "track": simplify(rec["track"]) if rec.get("track") else None,
            "end": self._ended,
            "to": self._place()[1],
            "km": km,
            "open": False,
            "note": "Automatisch erkannt, Strecke aus dem Handystandort geschätzt",
        }
        self.book.async_write("entries", {key: done})
        self._last = (key, done, km, self.hass.loop.time())
        self.refine()

    def _odometer(self) -> int | None:
        return round(live_odo(self.book.data["vehicles"].get(self.vehicle) or {})) or None

    @callback
    def refine(self) -> None:
        """Strecke durch den Kilometerstand des Autos ersetzen, sobald er da ist."""
        if self._last is None:
            return
        key, rec, km, ended = self._last
        if (
            self.hass.loop.time() - ended > ODO_WAIT
            or self.book.data["entries"].get(key) != rec  # inzwischen von Hand geändert
        ):
            self._last = None
            return
        start, end = rec.get("odo0"), self._odometer()
        if not start or not end or end <= start or end == rec.get("odo1"):
            return
        # Ein veralteter Stand zu Beginn würde eine viel zu lange Strecke ergeben
        if self.tracker and not km - 2 <= end - start <= km * 1.6 + 3:
            return
        rec = rec | {
            "odo1": end,
            "km": end - start,
            "note": "Automatisch erkannt, Strecke laut Kilometerstand des Autos",
        }
        self.book.async_write("entries", {key: rec})
        self._last = (key, rec, km, ended)


class TripManager:
    """Hält für jedes Fahrzeug mit Automatik einen Beobachter."""

    def __init__(self, hass: HomeAssistant, book: Book) -> None:
        """Beobachter anlegen."""
        self.hass, self.book = hass, book
        self._watchers: dict[str, tuple[tuple[Any, ...], TripWatcher]] = {}
        self.sync()

    @callback
    def sync(self) -> None:
        """Beobachter an geänderte Fahrzeuge anpassen."""
        wanted = {
            key: (rec["autoEntity"], rec.get("autoDevice"), rec.get("autoTracker"))
            for key, rec in self.book.data["vehicles"].items()
            if rec.get("autoEntity")
        }
        for key in list(self._watchers):
            if wanted.get(key) != self._watchers[key][0]:
                self._watchers.pop(key)[1].stop()
        for key, config in wanted.items():
            if key not in self._watchers:
                self._watchers[key] = (config, TripWatcher(self.hass, self.book, key))
            self._watchers[key][1].refine()

    @callback
    def stop(self) -> None:
        """Alles beenden."""
        for _, watcher in self._watchers.values():
            watcher.stop()
        self._watchers.clear()
