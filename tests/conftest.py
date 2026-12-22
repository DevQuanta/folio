"""Shared test configuration.

The vault and index are pointed at a throwaway directory *before* the app is
imported, so tests never touch a real vault.
"""
from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path

_TMP = Path(tempfile.mkdtemp(prefix="folio-tests-"))
os.environ["FOLIO_VAULT"] = str(_TMP / "vault")
os.environ["FOLIO_DATA"] = str(_TMP / "data")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app import vault  # noqa: E402


@pytest.fixture()
def clean_vault() -> None:
    directory = vault.vault_dir()
    for path in directory.glob("*.md"):
        path.unlink()
    for asset in (directory / "assets").glob("*"):
        asset.unlink()
    yield


@pytest.fixture()
def client(clean_vault) -> TestClient:  # noqa: ARG001
    with TestClient(app) as test_client:
        yield test_client
