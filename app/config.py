"""Filesystem locations for Folio.

Everything lives on the machine running the app. ``FOLIO_VAULT`` overrides the
vault directory, which is the single source of truth for every note.
"""
from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

VAULT_DIR = Path(os.environ.get("FOLIO_VAULT", BASE_DIR / "vault")).expanduser().resolve()
DATA_DIR = Path(os.environ.get("FOLIO_DATA", BASE_DIR / "data")).expanduser().resolve()
STATIC_DIR = BASE_DIR / "static"
TEMPLATES_DIR = BASE_DIR / "app" / "templates"

ASSETS_DIRNAME = "assets"
HOST = os.environ.get("FOLIO_HOST", "127.0.0.1")
PORT = int(os.environ.get("FOLIO_PORT", "8765"))
