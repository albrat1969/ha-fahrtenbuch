"""Wer darf welches Fahrzeug sehen und bearbeiten?

Administratoren dürfen immer alles. Für alle anderen gilt die Auswahl beim
Fahrzeug. Ohne Auswahl entscheidet die Einstellung der Integration.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from homeassistant.auth.models import User
from homeassistant.exceptions import HomeAssistantError, Unauthorized

from .book import Book
from .const import LINKED, TABLES

type Tables = dict[str, dict[str, Any]]


def panel_for_admins_only(book: Book, admin_only: bool) -> bool:
    """Braucht außer Administratoren niemand die Seite?"""
    return admin_only and not any(rec.get("users") for rec in book.data["vehicles"].values())


def file_ids(rows: Iterable[dict[str, Any]]) -> set[str]:
    """Belege, auf die Datensätze verweisen."""
    return {
        str(item["id"])
        for rec in rows
        for item in rec.get("files") or []
        if isinstance(item, dict) and item.get("id")
    }


class Access:
    """Sicht eines Benutzers auf das Fahrtenbuch."""

    def __init__(self, book: Book, user: User, admin_only: bool) -> None:
        """Sicht vorbereiten."""
        self.book, self.user, self.admin_only = book, user, admin_only

    @property
    def admin(self) -> bool:
        """Darf alles."""
        return self.user.is_admin

    def _allowed(self, rec: dict[str, Any] | None) -> bool:
        if self.admin:
            return True
        if rec is None:
            return False
        users = rec.get("users")
        return self.user.id in users if isinstance(users, list) else not self.admin_only

    def vehicles(self) -> set[str]:
        """Kennungen der erlaubten Fahrzeuge."""
        return {k for k, rec in self.book.data["vehicles"].items() if self._allowed(rec)}

    def may_open(self) -> bool:
        """Darf die Seite geöffnet werden?"""
        return self.admin or not self.admin_only or bool(self.vehicles())

    def view(self, table: str, items: dict[str, Any], allowed: set[str]) -> dict[str, Any]:
        """Nur die Datensätze, die der Benutzer sehen darf."""
        if self.admin:
            return items
        if table == "vehicles":
            return {
                key: {k: v for k, v in rec.items() if k != "users"}
                for key, rec in items.items()
                if rec and key in allowed
            }
        if table not in LINKED:
            return {}
        return {key: rec for key, rec in items.items() if rec and rec.get("v") in allowed}

    def snapshot(self) -> Tables:
        """Alle sichtbaren Daten."""
        allowed = self.vehicles()
        return {
            table: dict(self.view(table, self.book.data[table], allowed)) for table in TABLES
        }

    def may_read_file(self, file_id: str) -> bool:
        """Beleg eines erlaubten Fahrzeugs oder noch nirgends eingetragen."""
        if self.admin:
            return True
        seen = self.snapshot()
        if any(file_id in file_ids(seen[table].values()) for table in LINKED):
            return True
        return not any(
            file_id in file_ids(self.book.data[table].values()) for table in LINKED
        )

    def write(self, table: str, items: dict[str, Any]) -> None:
        """Schreiben, soweit der Benutzer darf."""
        if self.admin:
            self.book.async_write(table, items)
            return
        if any(rec is not None and not isinstance(rec, dict) for rec in items.values()):
            raise HomeAssistantError("Ungültiger Datensatz")
        old = self.book.data.get(table, {})
        allowed = self.vehicles()
        if table == "vehicles":
            items = {
                key: self._vehicle(key, rec, old.get(key), allowed)
                for key, rec in items.items()
            }
        elif table in LINKED:
            for key, rec in items.items():
                for row in (old.get(key), rec):
                    if row is not None and row.get("v") not in allowed:
                        raise Unauthorized
                if rec and not all(self.may_read_file(item) for item in file_ids([rec])):
                    raise Unauthorized
        else:
            raise Unauthorized
        self.book.async_write(table, items)

    def _vehicle(
        self,
        key: str,
        rec: dict[str, Any] | None,
        old: dict[str, Any] | None,
        allowed: set[str],
    ) -> dict[str, Any]:
        # Löschen und Freigeben bleibt Administratoren vorbehalten
        if rec is None or (key not in allowed if old else self.admin_only):
            raise Unauthorized
        rec = {k: v for k, v in rec.items() if k != "users"}
        return rec | {"users": old["users"]} if old and "users" in old else rec
