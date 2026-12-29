"""HTTP- und WebSocket-Schnittstelle für die Seite in der Seitenleiste."""

from __future__ import annotations

from collections import OrderedDict
from http import HTTPStatus
from pathlib import Path
import re
from typing import TYPE_CHECKING, Any
from urllib.parse import quote
import uuid

from aiohttp import web
import voluptuous as vol

from homeassistant.auth.models import User
from homeassistant.components import websocket_api
from homeassistant.components.http import KEY_HASS, KEY_HASS_USER, HomeAssistantView
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError, Unauthorized

from . import drive
from .book import Book
from .const import (
    CONF_ADMIN_ONLY,
    DOMAIN,
    EXT_MIME,
    MAX_DOWNLOAD,
    MAX_FILE,
    MIME_EXT,
    TABLES,
)
from .reminders import async_send

if TYPE_CHECKING:
    from . import FahrtenbuchEntry

CHUNK = 256 * 1024
SAFE = {"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600"}
_TEMP: OrderedDict[str, tuple[str, bytes]] = OrderedDict()


def _entry(hass: HomeAssistant, user: User | None) -> FahrtenbuchEntry:
    """Geladene Integration liefern und die Berechtigung prüfen."""
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    if not entries:
        raise HomeAssistantError("Das Fahrtenbuch ist nicht geladen.")
    if user is None or (entries[0].options.get(CONF_ADMIN_ONLY, True) and not user.is_admin):
        raise Unauthorized
    return entries[0]


def _book(request: web.Request) -> Book:
    try:
        return _entry(request.app[KEY_HASS], request.get(KEY_HASS_USER)).runtime_data.book
    except Unauthorized as err:
        raise web.HTTPForbidden from err
    except HomeAssistantError as err:
        raise web.HTTPServiceUnavailable from err


def _disposition(name: str, inline: bool = False) -> str:
    kind = "inline" if inline else "attachment"
    return f"{kind}; filename*=UTF-8''{quote(name, safe='')}"


def _sniff(head: bytes) -> str | None:
    """Dateityp am Inhalt erkennen, nicht an der Angabe des Browsers."""
    if head.startswith(b"%PDF-"):
        return "application/pdf"
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if head.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    return None


class UploadView(HomeAssistantView):
    """Beleg hochladen."""

    url = "/api/fahrtenbuch/files"
    name = "api:fahrtenbuch:files"

    async def post(self, request: web.Request) -> web.Response:
        """Beleg aus dem Anfragekörper speichern."""
        book = _book(request)
        body = bytearray()
        async for chunk in request.content.iter_chunked(CHUNK):
            body.extend(chunk)
            if len(body) > MAX_FILE:
                return self.json_message(
                    "Die Datei ist zu groß.", HTTPStatus.REQUEST_ENTITY_TOO_LARGE
                )
        mime = _sniff(bytes(body[:16]))
        if mime is None:
            return self.json_message(
                "Dieser Dateityp geht nicht. Möglich sind Fotos und PDF.",
                HTTPStatus.UNSUPPORTED_MEDIA_TYPE,
            )
        path = book.new_file(MIME_EXT[mime])
        await book.hass.async_add_executor_job(path.write_bytes, bytes(body))
        return self.json({"id": path.stem, "sizeBytes": len(body), "contentType": mime})


class FileView(HomeAssistantView):
    """Beleg anzeigen oder herunterladen."""

    url = "/api/fahrtenbuch/files/{file_id}/{mode}/{filename}"
    name = "api:fahrtenbuch:file"

    async def get(
        self, request: web.Request, file_id: str, mode: str, filename: str
    ) -> web.StreamResponse:
        """Beleg ausliefern."""
        book = _book(request)
        path = await book.hass.async_add_executor_job(book.file_path, file_id)
        if path is None:
            raise web.HTTPNotFound
        return web.FileResponse(
            path,
            headers=SAFE
            | {
                "Content-Type": EXT_MIME[path.suffix[1:]],
                "Content-Disposition": _disposition(filename, mode == "view"),
            },
        )


class ExportView(HomeAssistantView):
    """Alles als ZIP."""

    url = "/api/fahrtenbuch/export/{filename}"
    name = "api:fahrtenbuch:export"

    async def get(self, request: web.Request, filename: str) -> web.StreamResponse:
        """ZIP erstellen und senden."""
        book = _book(request)
        run = book.hass.async_add_executor_job
        target: Path = await run(book.build_zip, book.snapshot())
        try:
            response = web.StreamResponse(
                headers={
                    "Content-Type": "application/zip",
                    "Content-Length": str((await run(target.stat)).st_size),
                    "Content-Disposition": _disposition(filename),
                }
            )
            await response.prepare(request)
            handle = await run(target.open, "rb")
            try:
                while chunk := await run(handle.read, CHUNK):
                    await response.write(chunk)
            finally:
                await run(handle.close)
            await response.write_eof()
        finally:
            await run(Path.unlink, target, True)
        return response


class TempView(HomeAssistantView):
    """Im Browser erzeugte Dateien (CSV, Kalender) zum Herunterladen anbieten.

    Die Home-Assistant-App am Handy lädt nur echte Adressen zuverlässig herunter.
    """

    url = "/api/fahrtenbuch/temp/{filename}"
    name = "api:fahrtenbuch:temp"

    async def post(self, request: web.Request, filename: str) -> web.Response:
        """Datei kurz im Arbeitsspeicher ablegen."""
        _book(request)
        body = await request.read()
        key = uuid.uuid4().hex
        _TEMP[key] = (filename, body)
        while len(_TEMP) > 4:
            _TEMP.popitem(last=False)
        return self.json({"path": f"/api/fahrtenbuch/temp/{key}"})

    async def get(self, request: web.Request, filename: str) -> web.Response:
        """Abgelegte Datei senden."""
        _book(request)
        if (found := _TEMP.get(filename)) is None:
            raise web.HTTPNotFound
        name, body = found
        return web.Response(
            body=body,
            headers={
                "Content-Type": "text/calendar" if name.endswith(".ics") else "text/csv",
                "Content-Disposition": _disposition(name),
                "X-Content-Type-Options": "nosniff",
            },
        )


class DriveView(HomeAssistantView):
    """Sicherung aus Google Drive holen."""

    url = "/api/fahrtenbuch/drive/{file_id}"
    name = "api:fahrtenbuch:drive"

    async def get(self, request: web.Request, file_id: str) -> web.StreamResponse:
        """Datei durchreichen."""
        book = _book(request)
        if not re.fullmatch(r"[\w-]{5,200}", file_id, re.ASCII):
            raise web.HTTPNotFound
        try:
            source = await drive.async_open(book.hass, file_id)
        except HomeAssistantError as err:
            return self.json_message(str(err), HTTPStatus.BAD_GATEWAY)
        try:
            response = web.StreamResponse(headers={"Content-Type": "application/zip"})
            await response.prepare(request)
            sent = 0
            async for chunk in source.content.iter_chunked(CHUNK):
                sent += len(chunk)
                if sent > MAX_DOWNLOAD:
                    break
                await response.write(chunk)
            await response.write_eof()
        finally:
            source.close()
        return response


@websocket_api.websocket_command({vol.Required("type"): "fahrtenbuch/subscribe"})
@callback
def ws_subscribe(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Gesamten Stand senden, danach nur noch Änderungen."""
    book = _entry(hass, connection.user).runtime_data.book

    @callback
    def forward(table: str, items: dict[str, Any]) -> None:
        connection.send_event(msg["id"], {"table": table, "items": items})

    connection.subscriptions[msg["id"]] = book.async_listen(forward)
    connection.send_result(msg["id"])
    connection.send_event(msg["id"], {"full": book.data})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "fahrtenbuch/write",
        vol.Required("table"): vol.In(TABLES),
        vol.Required("items"): dict,
    }
)
@callback
def ws_write(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Datensätze speichern oder löschen."""
    _entry(hass, connection.user).runtime_data.book.async_write(msg["table"], msg["items"])
    connection.send_result(msg["id"])


@websocket_api.websocket_command({vol.Required("type"): "fahrtenbuch/files"})
@websocket_api.async_response
async def ws_files(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Kennungen der vorhandenen Belege."""
    book = _entry(hass, connection.user).runtime_data.book
    connection.send_result(msg["id"], await hass.async_add_executor_job(book.file_ids))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "fahrtenbuch/drive",
        vol.Required("action"): vol.In(("status", "save", "list")),
    }
)
@websocket_api.async_response
async def ws_drive(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Google Drive: Status, sichern, Sicherungen auflisten."""
    book = _entry(hass, connection.user).runtime_data.book
    result: Any = None
    if msg["action"] == "status":
        result = drive.available(hass)
    elif msg["action"] == "list":
        result = await drive.async_list(hass)
    else:
        await drive.async_save(hass, book)
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command({vol.Required("type"): "fahrtenbuch/test_notify"})
@websocket_api.async_response
async def ws_test_notify(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Probenachricht an die gewählten Geräte."""
    book = _entry(hass, connection.user).runtime_data.book
    await async_send(hass, book, "Fahrtenbuch", "So sehen deine Erinnerungen aus.")
    connection.send_result(msg["id"])


@callback
def async_register(hass: HomeAssistant) -> None:
    """Schnittstellen einmal je Start anmelden."""
    for view in (UploadView, FileView, ExportView, TempView, DriveView):
        hass.http.register_view(view)
    for command in (ws_subscribe, ws_write, ws_files, ws_drive, ws_test_notify):
        websocket_api.async_register_command(hass, command)
