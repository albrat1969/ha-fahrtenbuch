"""Konstanten der Fahrtenbuch-Integration."""

DOMAIN = "fahrtenbuch"
CONF_ADMIN_ONLY = "admin_only"
PANEL_URL = "fahrtenbuch"

TABLES = ("vehicles", "entries", "fixed", "reminders", "docs", "settings")
LINKED = ("entries", "fixed", "reminders", "docs")  # gehören über "v" zu einem Fahrzeug

# Belege: erlaubte Dateitypen mit Endung
MIME_EXT = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
}
EXT_MIME = {ext: mime for mime, ext in MIME_EXT.items()}
MAX_FILE = 32 * 1024 * 1024
MAX_DOWNLOAD = 500 * 1024 * 1024
