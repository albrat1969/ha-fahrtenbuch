"""Sensoren je Fahrzeug."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorEntityDescription,
    SensorStateClass,
)
from homeassistant.const import PERCENTAGE, UnitOfLength
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.event import async_track_time_change
from homeassistant.util import dt as dt_util

from . import FahrtenbuchEntry, calc
from .book import Book
from .const import DOMAIN


@dataclass(frozen=True)
class Context:
    """Daten eines Fahrzeugs zum Rechnen."""

    vehicle: dict[str, Any]
    entries: list[dict[str, Any]]
    fixed: list[dict[str, Any]]
    reminders: list[dict[str, Any]]
    today: str


def _pending(ctx: Context) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    odo = calc.last_odo(ctx.entries, ctx.vehicle)
    rows = [(r, calc.reminder_state(r, odo, ctx.today)) for r in ctx.reminders]
    order = {"late": 0, "soon": 1, "ok": 2}
    return sorted(
        (row for row in rows if row[1]["state"] != "done"),
        key=lambda row: (
            order[row[1]["state"]],
            row[1]["days"] if row[1]["days"] is not None else 99999,
            row[1]["km"] if row[1]["km"] is not None else 9999999,
        ),
    )


def _next(ctx: Context) -> str | None:
    rows = _pending(ctx)
    return str(rows[0][0].get("title"))[:250] if rows else None


def _next_attributes(ctx: Context) -> dict[str, Any]:
    if not (rows := _pending(ctx)):
        return {}
    rec, state = rows[0]
    return {
        "faellig_am": rec.get("date"),
        "faellig_bei_km": rec.get("odo"),
        "tage": state["days"],
        "km": state["km"],
    }


def _last_consumption(ctx: Context) -> float | None:
    cons = calc.consumption(ctx.entries)
    return cons[-1]["per100"] if cons else None


@dataclass(frozen=True, kw_only=True)
class BookSensorDescription(SensorEntityDescription):
    """Beschreibung mit Rechenfunktion."""

    value: Callable[[Context], Any]
    attributes: Callable[[Context], dict[str, Any]] | None = None
    unit: Callable[[str], str] | None = None
    reset: Callable[[datetime], datetime] | None = None
    needed: Callable[[dict[str, Any]], bool] = lambda vehicle: True


def _tank(tank: int, field: str) -> Callable[[Context], Any]:
    def value(ctx: Context) -> Any:
        state = calc.tank_state(ctx.entries, ctx.vehicle, tank)
        return state[field] if state else None

    return value


def _has_adblue(vehicle: dict[str, Any]) -> bool:
    return vehicle.get("fuel2") == calc.ADBLUE and bool(vehicle.get("tankSize2"))


def _is_electric(vehicle: dict[str, Any]) -> bool:
    return vehicle.get("fuel") == calc.ELECTRIC


def _has_level(vehicle: dict[str, Any]) -> bool:
    return bool(vehicle.get("tankSize") or vehicle.get("fuelEntity"))


def _day_start(now: datetime) -> datetime:
    return now.replace(hour=0, minute=0, second=0, microsecond=0)


SENSORS = (
    BookSensorDescription(
        key="odometer",
        translation_key="odometer",
        device_class=SensorDeviceClass.DISTANCE,
        native_unit_of_measurement=UnitOfLength.KILOMETERS,
        state_class=SensorStateClass.TOTAL,
        suggested_display_precision=0,
        value=lambda ctx: calc.last_odo(ctx.entries, ctx.vehicle) or None,
    ),
    BookSensorDescription(
        key="average_consumption",
        translation_key="average_consumption",
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=1,
        value=lambda ctx: calc.average(calc.consumption(ctx.entries)),
        unit=lambda u: f"{u}/100 km",
    ),
    BookSensorDescription(
        key="last_consumption",
        translation_key="last_consumption",
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=1,
        value=_last_consumption,
        unit=lambda u: f"{u}/100 km",
    ),
    BookSensorDescription(
        key="last_price",
        translation_key="last_price",
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=3,
        value=lambda ctx: calc.last_price(ctx.entries),
        unit=lambda u: f"€/{u}",
    ),
    BookSensorDescription(
        key="costs_month",
        translation_key="costs_month",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement="EUR",
        state_class=SensorStateClass.TOTAL,
        suggested_display_precision=2,
        value=lambda ctx: calc.costs(ctx.entries, ctx.fixed, ctx.today[:7], ctx.today),
        reset=lambda now: _day_start(now).replace(day=1),
    ),
    BookSensorDescription(
        key="costs_year",
        translation_key="costs_year",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement="EUR",
        state_class=SensorStateClass.TOTAL,
        suggested_display_precision=2,
        value=lambda ctx: calc.costs(ctx.entries, ctx.fixed, ctx.today[:4], ctx.today),
        reset=lambda now: _day_start(now).replace(month=1, day=1),
    ),
    BookSensorDescription(
        key="tank_level",
        translation_key="tank_level",
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=0,
        value=_tank(1, "l"),
        unit=lambda u: u,
        needed=lambda vehicle: bool(vehicle.get("tankSize")) and not _is_electric(vehicle),
    ),
    BookSensorDescription(
        key="battery_level",
        translation_key="battery_level",
        device_class=SensorDeviceClass.BATTERY,
        native_unit_of_measurement=PERCENTAGE,
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=0,
        value=_tank(1, "pct"),
        needed=lambda vehicle: _is_electric(vehicle) and _has_level(vehicle),
    ),
    BookSensorDescription(
        key="range",
        translation_key="range",
        device_class=SensorDeviceClass.DISTANCE,
        native_unit_of_measurement=UnitOfLength.KILOMETERS,
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=0,
        value=_tank(1, "range"),
        needed=lambda vehicle: bool(vehicle.get("rangeEntity"))
        or (_is_electric(vehicle) and _has_level(vehicle)),
    ),
    BookSensorDescription(
        key="adblue_level",
        translation_key="adblue_level",
        native_unit_of_measurement="l",
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=1,
        value=_tank(2, "l"),
        needed=_has_adblue,
    ),
    BookSensorDescription(
        key="adblue_range",
        translation_key="adblue_range",
        device_class=SensorDeviceClass.DISTANCE,
        native_unit_of_measurement=UnitOfLength.KILOMETERS,
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=0,
        value=_tank(2, "range"),
        needed=_has_adblue,
    ),
    BookSensorDescription(
        key="next_reminder",
        translation_key="next_reminder",
        value=_next,
        attributes=_next_attributes,
    ),
    BookSensorDescription(
        key="due_reminders",
        translation_key="due_reminders",
        state_class=SensorStateClass.MEASUREMENT,
        value=lambda ctx: sum(s["state"] in ("late", "soon") for _, s in _pending(ctx)),
    ),
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: FahrtenbuchEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Sensoren für alle Fahrzeuge anlegen, auch für später hinzugefügte."""
    book = entry.runtime_data.book
    known: set[tuple[str, str]] = set()

    @callback
    def sync(table: str = "vehicles", items: dict[str, Any] | None = None) -> None:
        if table != "vehicles":
            return
        vehicles = book.data["vehicles"]
        hidden = {key for key, rec in vehicles.items() if rec.get("noSensors")}
        known.difference_update(
            [item for item in known if item[0] not in vehicles or item[0] in hidden]
        )
        new = [
            (key, desc)
            for key, rec in vehicles.items()
            for desc in SENSORS
            if key not in hidden and (key, desc.key) not in known and desc.needed(rec)
        ]
        known.update((key, desc.key) for key, desc in new)
        if new:
            async_add_entities(BookSensor(book, key, desc) for key, desc in new)

    entry.async_on_unload(book.async_listen(sync))
    sync()


class BookSensor(SensorEntity):
    """Ein berechneter Wert eines Fahrzeugs."""

    entity_description: BookSensorDescription
    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, book: Book, vehicle: str, description: BookSensorDescription) -> None:
        """Sensor vorbereiten."""
        self.entity_description = description
        self._book, self._vehicle = book, vehicle
        rec = book.data["vehicles"][vehicle]
        self._attr_unique_id = f"{vehicle}_{description.key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, vehicle)},
            name=rec.get("name") or "Fahrzeug",
            manufacturer=rec.get("make"),
            model=rec.get("model"),
            entry_type=DeviceEntryType.SERVICE,
        )
        self._calculate()

    @callback
    def _calculate(self) -> None:
        vehicle = self._book.data["vehicles"].get(self._vehicle)
        if vehicle is None:
            self._attr_available = False
            return
        self._attr_available = True
        now = dt_util.now()
        ctx = Context(
            vehicle,
            self._book.of("entries", self._vehicle),
            self._book.of("fixed", self._vehicle),
            self._book.of("reminders", self._vehicle),
            now.date().isoformat(),
        )
        desc = self.entity_description
        self._attr_native_value = desc.value(ctx)
        if desc.attributes:
            self._attr_extra_state_attributes = desc.attributes(ctx)
        if desc.unit:
            fuel = vehicle.get("fuel")
            base = {"Strom": "kWh", "Erdgas (CNG)": "kg"}.get(fuel, "l")
            self._attr_native_unit_of_measurement = desc.unit(base)
        if desc.reset:
            self._attr_last_reset = desc.reset(now)

    @callback
    def _changed(self, table: str, items: dict[str, Any]) -> None:
        # Nur neu rechnen, wenn dieses Fahrzeug betroffen sein kann
        if table in ("docs", "settings"):
            return
        if table == "vehicles":
            if self._vehicle not in items:
                return
        elif all(rec and rec.get("v") != self._vehicle for rec in items.values()):
            return
        self._calculate()
        self.async_write_ha_state()

    async def async_added_to_hass(self) -> None:
        """Auf Änderungen und den Tageswechsel hören."""
        self.async_on_remove(self._book.async_listen(self._changed))

        @callback
        def midnight(_now: datetime) -> None:
            self._calculate()
            self.async_write_ha_state()

        self.async_on_remove(async_track_time_change(self.hass, midnight, 0, 0, 5))
