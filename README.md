# Folio

A local-first, Markdown-first writing studio — quiet, full-screen, and yours on disk.

## Run

```bash
./scripts/setup.sh    # once: deps, editor bundle, vendored KaTeX + Mermaid
./run.sh              # http://127.0.0.1:8765
```

## What it is

- Every note is a plain `.md` file in `vault/` — edit it in any other tool.
- A full-screen editor: a thin bar, a quiet toolbar, one centred column.
- **Focus** (⌘\\) hides everything but the page; **Panel** opens the outline and backlinks.
- Maths (`$…$`, `$$…$$`) and Mermaid diagrams render **inline as you write** — click a formula to edit its LaTeX in place.
- Diagrams use a restrained, traditional style (hairline rules, straight edges) and follow the theme.
- **Drag an image file in, or paste one**, to upload it; images are draggable and click-to-edit (alt text).
- `[[note links]]` with backlinks, an outline, ⌘K search, tables, task lists.
- **Light and dark themes**, following your system until you choose otherwise.
- A reading/print view for export. No account, no cloud, no sync.

## Markdown

GFM plus `[[wiki links]]`, `assets/…` images, `$…$`/`$$…$$` maths, ` ```mermaid `
fences and footnotes. Raw HTML is always escaped.

## Develop

```bash
./scripts/setup.sh   # rebuild the editor bundle after editing editor/src
uv run pyright       # type check
uv run pytest        # tests
```

`app/` is the FastAPI + Jinja server; `editor/` is the TipTap editor (esbuild).
Set `FOLIO_VAULT`, `FOLIO_DATA`, `FOLIO_HOST` or `FOLIO_PORT` to relocate the
vault, index, or binding.
