"""The vault: Markdown notes with YAML frontmatter.

Every note is a single ``.md`` file. Frontmatter carries the title, tags and
timestamps; the body is GFM-style Markdown. The file on disk is canonical, so a
note can be edited in any other tool and Folio will simply see the change.
"""
from __future__ import annotations

import os
import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Optional

import yaml

from .config import ASSETS_DIRNAME, VAULT_DIR

_FRONT_RE = re.compile(r"\A---\r?\n(.*?)\r?\n---\r?\n?", re.DOTALL)
_SLUG_RE = re.compile(r"[a-z0-9][a-z0-9-]*")


class Conflict(Exception):
    """The note changed on disk since the editor last loaded it."""


class InvalidSlug(Exception):
    """A slug that would escape the vault or name an invalid note."""


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", text or "")
    text = text.encode("ascii", "ignore").decode("ascii")
    text = re.sub(r"[^\w\s-]", "", text).strip().lower()
    text = re.sub(r"[\s_]+", "-", text)
    text = re.sub(r"-{2,}", "-", text).strip("-")
    return text or "untitled"


def vault_dir() -> Path:
    VAULT_DIR.mkdir(parents=True, exist_ok=True)
    return VAULT_DIR


def assets_dir() -> Path:
    path = vault_dir() / ASSETS_DIRNAME
    path.mkdir(parents=True, exist_ok=True)
    return path


def note_path(slug: str) -> Path:
    if not slug or not _SLUG_RE.fullmatch(slug):
        raise InvalidSlug(slug)
    return vault_dir() / f"{slug}.md"


# --- frontmatter -----------------------------------------------------------

def split_front(text: str) -> tuple[dict, str]:
    match = _FRONT_RE.match(text or "")
    if not match:
        return {}, (text or "")
    try:
        meta = yaml.safe_load(match.group(1)) or {}
    except yaml.YAMLError:
        meta = {}
    if not isinstance(meta, dict):
        meta = {}
    return meta, text[match.end():]


def compose(meta: dict, body: str) -> str:
    front = yaml.safe_dump(
        meta, allow_unicode=True, sort_keys=False, default_flow_style=False
    ).strip()
    return f"---\n{front}\n---\n\n{(body or '').strip()}\n"


def _etag(stat: os.stat_result) -> str:
    return f"{stat.st_mtime_ns}-{stat.st_size}"


def _title_from_body(body: str) -> Optional[str]:
    for line in (body or "").splitlines():
        line = line.strip()
        if line.startswith("# "):
            return line[2:].strip()
    return None


def excerpt(body: str, limit: int = 170) -> str:
    text = re.sub(r"```.*?```", " ", body or "", flags=re.DOTALL)
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", text)
    text = re.sub(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", lambda m: m.group(2) or m.group(1), text)
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"[#>*_`~]+", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return (text[: limit - 1] + "…") if len(text) > limit else text


# --- notes -----------------------------------------------------------------

def read_note(slug: str) -> dict:
    path = note_path(slug)
    if not path.exists():
        raise FileNotFoundError(slug)
    raw = path.read_text(encoding="utf-8")
    meta, body = split_front(raw)
    stat = path.stat()
    title = str(meta.get("title") or _title_from_body(body) or slug.replace("-", " ").title())
    tags = meta.get("tags") or []
    if isinstance(tags, str):
        tags = [tags]
    return {
        "slug": slug,
        "title": title,
        "tags": [str(t) for t in tags],
        "body": body.strip("\n"),
        "mtime": stat.st_mtime,
        "etag": _etag(stat),
    }


def all_slugs() -> list[str]:
    return sorted(p.stem for p in vault_dir().glob("*.md"))


def list_notes() -> list[dict]:
    notes = []
    for slug in all_slugs():
        try:
            note = read_note(slug)
        except (OSError, UnicodeDecodeError):
            continue
        notes.append({
            "slug": note["slug"],
            "title": note["title"],
            "tags": note["tags"],
            "excerpt": excerpt(note["body"]),
            "mtime": note["mtime"],
            "updated": datetime.fromtimestamp(note["mtime"], tz=timezone.utc).isoformat(),
        })
    notes.sort(key=lambda n: n["mtime"], reverse=True)
    return notes


def titles() -> list[dict]:
    return [{"slug": s, "title": read_note(s)["title"]} for s in all_slugs()]


def index_documents() -> list[dict]:
    documents = []
    for slug in all_slugs():
        try:
            note = read_note(slug)
        except (OSError, UnicodeDecodeError):
            continue
        documents.append({"slug": note["slug"], "title": note["title"], "body": note["body"]})
    return documents


def unique_slug(title: str) -> str:
    base = slugify(title)
    slug, n = base, 2
    while note_path(slug).exists():
        slug, n = f"{base}-{n}", n + 1
    return slug


def create_note(title: str = "Untitled", body: str = "", tags: Iterable[str] | None = None) -> dict:
    title = (title or "Untitled").strip() or "Untitled"
    slug = unique_slug(title)
    meta = {
        "title": title,
        "tags": list(tags or []),
        "created": now_iso(),
        "updated": now_iso(),
    }
    note_path(slug).write_text(compose(meta, body), encoding="utf-8")
    return read_note(slug)


def write_note(
    slug: str,
    *,
    title: str,
    body: str,
    tags: Iterable[str] | None = None,
    expected_etag: str | None = None,
) -> dict:
    path = note_path(slug)
    if not path.exists():
        raise FileNotFoundError(slug)
    stat = path.stat()
    if expected_etag is not None and expected_etag != _etag(stat):
        raise Conflict(slug)
    meta, _ = split_front(path.read_text(encoding="utf-8"))
    meta["title"] = (title or "").strip() or "Untitled"
    meta.setdefault("created", now_iso())
    meta["updated"] = now_iso()
    if tags is not None:
        meta["tags"] = list(tags)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    tmp.write_text(compose(meta, body), encoding="utf-8")
    os.replace(tmp, path)
    return read_note(slug)


def delete_note(slug: str) -> None:
    note_path(slug).unlink(missing_ok=True)


def rename_note(slug: str, new_title: str) -> dict:
    new_title = (new_title or "").strip() or "Untitled"
    note = read_note(slug)
    old_title = note["title"]
    old_path = note_path(slug)
    new_slug = slugify(new_title)
    meta, body = split_front(old_path.read_text(encoding="utf-8"))
    meta["title"] = new_title
    meta.setdefault("created", now_iso())
    meta["updated"] = now_iso()

    if new_slug != slug and not note_path(new_slug).exists():
        note_path(new_slug).write_text(compose(meta, body), encoding="utf-8")
        old_path.unlink()
        _rewrite_links(old_title, new_title, exclude=new_slug)
        return read_note(new_slug)

    old_path.write_text(compose(meta, body), encoding="utf-8")
    if old_title != new_title:
        _rewrite_links(old_title, new_title, exclude=slug)
    return read_note(slug)


def _rewrite_links(old_title: str, new_title: str, *, exclude: str | None = None) -> None:
    if not old_title or old_title == new_title:
        return
    pattern = re.compile(r"\[\[" + re.escape(old_title) + r"(\s*\|[^\]]*)?\]\]")
    for slug in all_slugs():
        if slug == exclude:
            continue
        note = read_note(slug)
        updated = pattern.sub(lambda m: f"[[{new_title}{m.group(1) or ''}]]", note["body"])
        if updated != note["body"]:
            meta, _ = split_front(note_path(slug).read_text(encoding="utf-8"))
            meta.setdefault("created", now_iso())
            meta["updated"] = now_iso()
            note_path(slug).write_text(compose(meta, updated), encoding="utf-8")
