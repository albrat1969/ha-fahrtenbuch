"""Fällige Erinnerungen als Benachrichtigung aufs Handy."""

from __future__ import annotations

import logging
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.util import dt as dt_util

from .book import Book
from .calc import last_odo, reminder_state

_LOGGER = logging.getLogger(__name__)


async def async_send(hass: HomeAssistant, book: Book, title: str, message: str) -> None:
    """An alle in der App gewählten Geräte senden."""
    targets = [
        entity_id
        for entity_id in (book.data["settings"].get("main") or {}).get("notify") or []
        if hass.states.get(entity_id)
    ]
    if not targets:
        raise HomeAssistantError("Es ist kein Gerät für Benachrichtigungen ausgewählt.")
    await hass.services.async_call(
        "notify",
        "send_message",
        {"entity_id": targets, "title": title, "message": message},
        blocking=True,
    )


def _text(rec: dict[str, Any], state: dict[str, Any]) -> str:
    parts = []
    if (days := state["days"]) is not None:
        when = dt_util.parse_date(rec["date"][:10])
        assert when
        if days < 0:
            parts.append(f"war am {when:%d.%m.%Y} fällig")
        elif days == 0:
            parts.append("ist heute fällig")
        else:
            parts.append(f"ist am {when:%d.%m.%Y} fällig")
    if (km := state["km"]) is not None:
        amount = f"{abs(round(km)):,}".replace(",", ".")
        parts.append(f"seit {amount} km überfällig" if km < 0 else f"noch {amount} km")
    return ", ".join(parts)


async def async_check(hass: HomeAssistant, book: Book) -> None:
    """Jede Erinnerung einmal melden, wenn sie näher rückt, und einmal, wenn sie überfällig ist."""
    if not (book.data["settings"].get("main") or {}).get("notify"):
        return
    today = dt_util.now().date().isoformat()
    for key, rec in list(book.data["reminders"].items()):
        vehicle = book.data["vehicles"].get(rec.get("v"))
        if not vehicle:
            continue
        odo = last_odo(book.of("entries", rec["v"]), vehicle)
        state = reminder_state(rec, odo, today)
        if state["state"] not in ("late", "soon"):
            continue
        mark = f"{rec.get('date')}|{rec.get('odo')}|{state['state']}"
        if rec.get("notified") == mark:
            continue
        # Vor dem Senden merken, damit parallele Prüfungen nicht doppelt melden
        book.async_write("reminders", {key: rec | {"notified": mark}})
        try:
            await async_send(
                hass, book, f"{rec.get('title')} ({vehicle.get('name')})", _text(rec, state)
            )
        except (HomeAssistantError, ValueError) as err:
            _LOGGER.warning("Erinnerung konnte nicht gesendet werden: %s", err)
            if current := book.data["reminders"].get(key):
                book.async_write("reminders", {key: current | {"notified": None}})
