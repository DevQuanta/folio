"""Folio — a local-first writing studio and note vault.

A thin local server owns the Markdown vault on disk; the browser is the client.
There is no account, no database of record and no network dependency: the files
in the vault are the single source of truth.
"""
from __future__ import annotations

import json
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, UploadFile, File, Form
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel

from . import vault
from .assets import save_upload
from .config import DATA_DIR, HOST, PORT, STATIC_DIR, TEMPLATES_DIR, VAULT_DIR
from .index import SearchIndex
from .markdown_render import render_markdown

templates = Jinja2Templates(directory=str(TEMPLATES_DIR))
index = SearchIndex(DATA_DIR / "index.sqlite3")


WELCOME = """Folio is a **local-first** writing studio. Every note is a plain Markdown file in your vault — yours to read, back up, or edit in any other tool.

## Writing here

The editor is full-screen and calm. Saving happens on its own: the status beside the name tells you when. Press **Focus** (⌘\\) to hide everything but the page, and **Panel** to open the outline and backlinks.

- [ ] Try the task list
- [ ] Link notes with `[[`
- [x] Enjoy the calm

## Linking

Type `[[` to link to another note. Links and **backlinks** appear in the side panel — for example [[Markdown reference]].

## More than text

Maths and diagrams render right here as you write: $e^{i\\pi} + 1 = 0$. A fenced block can hold a diagram:

```mermaid
graph LR
  idea --> draft --> publish
```

| Feature | Stored as |
| --- | --- |
| Notes | `.md` files |
| Images | `assets/` |
| Search | a rebuildable index |
"""

REFERENCE = """Folio stores GFM-style Markdown, with a couple of additions. Everything below round-trips losslessly through the editor.

## Text

**Bold**, *italic*, ~~strikethrough~~ and `inline code`.

## Lists

- Bullets
- With a second line

1. Numbered
2. Items

- [ ] Task lists
- [x] Work too

## Links and images

An [external link](https://example.com), a note link like [[Welcome to Folio]], and images with `![alt](assets/file.jpg)`.

## Blocks

> A quote, then a divider.

---

## Maths and diagrams

Inline maths $a^2 + b^2 = c^2$ and a display block:

$$ \\int_0^1 x^2 \\, dx = \\tfrac{1}{3} $$

```mermaid
flowchart TD
  A[Start] --> B{Choice}
  B --> C[Done]
```
"""


def _seed() -> None:
    vault.create_note("Welcome to Folio", WELCOME)
    vault.create_note("Markdown reference", REFERENCE)


@asynccontextmanager
async def lifespan(_: FastAPI):
    vault.vault_dir()
    vault.assets_dir()
    if not vault.all_slugs():
        _seed()
    index.rebuild(vault.index_documents())
    yield


app = FastAPI(title="Folio", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
app.mount("/media", StaticFiles(directory=str(VAULT_DIR / "assets"), check_dir=False), name="media")


@app.middleware("http")
async def harden_media(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/media/"):
        response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.exception_handler(404)
async def not_found(request: Request, exc):
    if request.url.path.startswith("/api/"):
        return JSONResponse({"detail": "Not found"}, status_code=404)
    return templates.TemplateResponse(request, "not_found.html", {"active": None}, status_code=404)


class NoteIn(BaseModel):
    title: str = ""
    body: str = ""
    tags: list[str] | None = None
    etag: str | None = None


class TitleIn(BaseModel):
    title: str = ""


def _load(slug: str) -> dict:
    try:
        return vault.read_note(slug)
    except vault.InvalidSlug:
        raise HTTPException(status_code=404, detail="Unknown note.")
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Unknown note.")


def _script_json(payload: dict) -> str:
    return json.dumps(payload, ensure_ascii=False).replace("<", "\\u003c")


# --- pages -----------------------------------------------------------------

@app.get("/", response_class=HTMLResponse)
async def library(request: Request):
    return templates.TemplateResponse(
        request, "library.html", {"notes": vault.list_notes(), "active": "library"}
    )


@app.get("/note/{slug}", response_class=HTMLResponse)
async def editor(request: Request, slug: str):
    note = _load(slug)
    initial = _script_json({"slug": note["slug"], "title": note["title"], "body": note["body"], "etag": note["etag"]})
    return templates.TemplateResponse(
        request, "editor.html", {"note": note, "initial_json": initial, "active": None}
    )


@app.get("/note/{slug}/read", response_class=HTMLResponse)
async def reading(request: Request, slug: str):
    note = _load(slug)
    body_html = render_markdown(note["body"], set(vault.all_slugs()))
    return templates.TemplateResponse(
        request, "reading.html",
        {"note": note, "body_html": body_html, "print": False, "active": None},
    )


@app.get("/print/{slug}", response_class=HTMLResponse)
async def print_view(request: Request, slug: str):
    note = _load(slug)
    body_html = render_markdown(note["body"], set(vault.all_slugs()))
    return templates.TemplateResponse(
        request, "reading.html",
        {"note": note, "body_html": body_html, "print": True, "active": None},
    )


# --- notes API -------------------------------------------------------------

@app.get("/api/notes")
async def api_notes():
    return vault.list_notes()


@app.post("/api/notes")
async def api_create(payload: TitleIn):
    note = vault.create_note(payload.title or "Untitled")
    index.upsert(note)
    return {"slug": note["slug"], "title": note["title"]}


@app.get("/api/notes/{slug}")
async def api_get(slug: str):
    note = _load(slug)
    return {"slug": note["slug"], "title": note["title"], "tags": note["tags"],
            "body": note["body"], "etag": note["etag"]}


@app.put("/api/notes/{slug}")
async def api_save(slug: str, payload: NoteIn):
    try:
        note = vault.write_note(
            slug, title=payload.title, body=payload.body,
            tags=payload.tags, expected_etag=payload.etag,
        )
    except vault.InvalidSlug:
        raise HTTPException(status_code=404, detail="Unknown note.")
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Unknown note.")
    except vault.Conflict:
        return JSONResponse({"error": "This note changed on disk. Reload to see the current file."}, status_code=409)
    index.upsert(note)
    return {"slug": note["slug"], "title": note["title"], "etag": note["etag"], "updated": vault.now_iso()}


@app.delete("/api/notes/{slug}")
async def api_delete(slug: str):
    try:
        vault.delete_note(slug)
    except vault.InvalidSlug:
        raise HTTPException(status_code=404, detail="Unknown note.")
    index.delete(slug)
    return {"deleted": slug}


@app.post("/api/notes/{slug}/rename")
async def api_rename(slug: str, payload: TitleIn):
    _load(slug)
    note = vault.rename_note(slug, payload.title)
    # The title change touches inbound links across the vault, so reindex all.
    index.rebuild(vault.index_documents())
    return {"slug": note["slug"], "title": note["title"]}


# --- search, backlinks, wikilinks ------------------------------------------

@app.get("/api/search")
async def api_search(q: str = ""):
    return index.search(q)


@app.get("/api/notes/{slug}/backlinks")
async def api_backlinks(slug: str):
    note = _load(slug)
    return index.backlinks(slug, note["title"])


@app.get("/api/titles")
async def api_titles():
    return index.titles()


# --- media -----------------------------------------------------------------

@app.post("/api/assets")
async def api_upload(image: UploadFile = File(...), alt: str = Form("")):
    return save_upload(image)


def run() -> None:
    import uvicorn

    uvicorn.run("app.main:app", host=HOST, port=PORT, reload=False)


if __name__ == "__main__":
    run()
