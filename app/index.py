"""A rebuildable SQLite FTS5 index for search and backlinks.

The vault is always the source of truth; this index is a derived cache that can
be thrown away and rebuilt from the files at any time.
"""
from __future__ import annotations

import re
import sqlite3
import threading
from pathlib import Path

_SCHEMA = """
CREATE TABLE IF NOT EXISTS notes(slug TEXT PRIMARY KEY, title TEXT, body TEXT);
CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(slug UNINDEXED, title, body);
"""


class SearchIndex:
    def __init__(self, db_path: Path):
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(db_path), check_same_thread=False)
        self._lock = threading.Lock()
        with self._lock:
            self._conn.executescript(_SCHEMA)
            self._conn.commit()

    def rebuild(self, notes: list[dict]) -> None:
        rows = [(n["slug"], n["title"], n["body"]) for n in notes]
        with self._lock:
            self._conn.execute("DELETE FROM notes")
            self._conn.execute("DELETE FROM notes_fts")
            self._conn.executemany("INSERT INTO notes(slug,title,body) VALUES(?,?,?)", rows)
            self._conn.executemany("INSERT INTO notes_fts(slug,title,body) VALUES(?,?,?)", rows)
            self._conn.commit()

    def upsert(self, note: dict) -> None:
        row = (note["slug"], note["title"], note["body"])
        with self._lock:
            self._conn.execute(
                "INSERT INTO notes(slug,title,body) VALUES(?,?,?) "
                "ON CONFLICT(slug) DO UPDATE SET title=excluded.title, body=excluded.body",
                row,
            )
            self._conn.execute("DELETE FROM notes_fts WHERE slug=?", (note["slug"],))
            self._conn.execute("INSERT INTO notes_fts(slug,title,body) VALUES(?,?,?)", row)
            self._conn.commit()

    def delete(self, slug: str) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM notes WHERE slug=?", (slug,))
            self._conn.execute("DELETE FROM notes_fts WHERE slug=?", (slug,))
            self._conn.commit()

    def titles(self) -> list[dict]:
        with self._lock:
            rows = self._conn.execute("SELECT slug, title FROM notes ORDER BY title").fetchall()
        return [{"slug": r[0], "title": r[1]} for r in rows]

    def search(self, query: str, limit: int = 30) -> list[dict]:
        terms = re.findall(r"\w+", query or "")
        if not terms:
            return []
        match = " ".join(f'"{t}"*' for t in terms)
        with self._lock:
            try:
                rows = self._conn.execute(
                    "SELECT slug, title, snippet(notes_fts, 2, '', '', ' … ', 12) "
                    "FROM notes_fts WHERE notes_fts MATCH ? ORDER BY rank LIMIT ?",
                    (match, limit),
                ).fetchall()
            except sqlite3.OperationalError:
                return []
        return [{"slug": r[0], "title": r[1], "snippet": r[2]} for r in rows]

    def backlinks(self, slug: str, title: str) -> list[dict]:
        patterns: list[str] = []
        for target in {title, slug}:
            if not target:
                continue
            patterns.append(f"%[[{target}]]%")
            patterns.append(f"%[[{target}|%")
        found: dict[str, str] = {}
        with self._lock:
            for pattern in patterns:
                for s, t in self._conn.execute(
                    "SELECT slug, title FROM notes WHERE body LIKE ?", (pattern,)
                ):
                    if s != slug:
                        found[s] = t
        return [{"slug": s, "title": t} for s, t in sorted(found.items())]
