"""Safe Markdown rendering for the reading and print views.

The vault stores Markdown; this module turns it into HTML for display. Raw HTML
is never trusted — ``html=False`` makes Markdown-it escape it as text — and the
only custom syntaxes (wiki-links, relative images, Mermaid fences) are handled
by rules that escape their own content.
"""
from __future__ import annotations

import html
import re
from urllib.parse import quote

from markdown_it import MarkdownIt
from mdit_py_plugins.footnote import footnote_plugin
from mdit_py_plugins.tasklists import tasklists_plugin

from .vault import slugify

_md: MarkdownIt | None = None


def _media_url(src: str) -> str:
    src = (src or "").strip()
    if not src:
        return src
    lowered = src.lower()
    if lowered.startswith(("http://", "https://", "data:", "//")) or src.startswith("/"):
        return src
    # Assets live flat under the vault's assets/ directory.
    return "/media/" + src.split("/")[-1]


def _wikilink_rule(state, silent: bool) -> bool:
    src, pos, maximum = state.src, state.pos, state.posMax
    if pos + 1 >= maximum or src[pos] != "[" or src[pos + 1] != "[":
        return False
    end = src.find("]]", pos + 2)
    if end < 0 or end > maximum:
        return False
    inner = src[pos + 2:end]
    if not inner.strip() or "\n" in inner:
        return False
    if not silent:
        target, _, label = inner.partition("|")
        target, label = target.strip(), label.strip()
        token = state.push("wikilink", "", 0)
        token.content = label or target
        token.meta = {"target": target}
    state.pos = end + 2
    return True


def _render_wikilink(self, tokens, idx, options, env):
    token = tokens[idx]
    target = (token.meta or {}).get("target", "")
    label = token.content or target
    slug = slugify(target)
    known = env.get("slugs")
    exists = (not known) or (slug in known)
    cls = "wikilink" if exists else "wikilink wikilink--missing"
    return (
        f'<a class="{cls}" href="/note/{quote(slug)}" '
        f'data-wikilink="{html.escape(target)}">{html.escape(label)}</a>'
    )


def _render_image(self, tokens, idx, options, env):
    token = tokens[idx]
    alt = self.renderInlineAsText(token.children, options, env) if token.children else (token.content or "")
    src = _media_url(token.attrGet("src") or "")
    title = token.attrGet("title") or ""
    extra = f' title="{html.escape(title)}"' if title else ""
    return (
        f'<img class="folio-image" src="{html.escape(src)}" alt="{html.escape(alt)}"'
        f'{extra} loading="lazy" decoding="async">'
    )


def _render_fence(self, tokens, idx, options, env):
    token = tokens[idx]
    info = (token.info or "").strip()
    lang = info.split()[0] if info else ""
    code = token.content or ""
    if lang == "mermaid":
        return f'<div class="mermaid">{html.escape(code)}</div>\n'
    cls = f' class="language-{html.escape(lang)}"' if lang else ""
    return f"<pre><code{cls}>{html.escape(code)}</code></pre>\n"


def _engine() -> MarkdownIt:
    global _md
    if _md is None:
        md = MarkdownIt(
            "gfm-like",
            {"html": False, "linkify": False, "typographer": False, "breaks": False},
        )
        md.use(tasklists_plugin, enabled=True)
        md.use(footnote_plugin)
        md.inline.ruler.before("link", "wikilink", _wikilink_rule)
        md.add_render_rule("wikilink", _render_wikilink)
        md.add_render_rule("image", _render_image)
        md.add_render_rule("fence", _render_fence)
        _md = md
    return _md


def render_markdown(text: str, slugs: set[str] | None = None) -> str:
    rendered = _engine().render(text or "", {"slugs": slugs})
    return _label_task_checkboxes(rendered)


_TASK_INPUT_RE = re.compile(r'<input class="task-list-item-checkbox"[^>]*>')


def _label_task_checkboxes(markup: str) -> str:
    """Wrap each task checkbox in a <label>, matching the editor's structure so a
    single stylesheet aligns the checkbox identically in both views. The reading
    checkbox stays enabled (so it keeps the theme accent colour) but is removed
    from the tab order and made inert by CSS."""
    def wrap(match: re.Match[str]) -> str:
        tag = match.group(0)
        if "tabindex" not in tag:
            tag = tag[:-1] + ' tabindex="-1">'
        return f'<label class="task-checkbox">{tag}</label>'

    return _TASK_INPUT_RE.sub(wrap, markup)
