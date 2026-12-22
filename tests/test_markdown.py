from app.markdown_render import render_markdown


def test_wikilink_known_and_missing():
    html = render_markdown("See [[Alpha]] and [[Beta]].", {"alpha"})
    assert 'href="/note/alpha"' in html
    assert 'data-wikilink="Alpha"' in html
    assert "wikilink--missing" in html


def test_raw_html_is_escaped():
    html = render_markdown("<script>alert(1)</script>\n\n<b>bold</b>")
    assert "<script>" not in html
    assert "&lt;script&gt;" in html


def test_relative_image_is_served_from_media():
    html = render_markdown("![a picture](assets/photo.jpg)")
    assert 'src="/media/photo.jpg"' in html
    assert 'alt="a picture"' in html


def test_table_and_tasklist_render():
    html = render_markdown("| a | b |\n| - | - |\n| 1 | 2 |\n\n- [ ] todo\n- [x] done\n")
    assert "<table>" in html
    assert 'type="checkbox"' in html


def test_mermaid_fence_becomes_a_diagram_container():
    html = render_markdown("```mermaid\ngraph TD; A-->B;\n```")
    assert 'class="mermaid"' in html
    assert "A--&gt;B" in html


def test_footnotes_render():
    html = render_markdown("Text[^1]\n\n[^1]: the note\n")
    assert "footnote" in html


def test_external_links_are_preserved():
    html = render_markdown("[site](https://example.com)")
    assert 'href="https://example.com"' in html


def test_task_checkboxes_get_a_label_and_are_non_interactive():
    html = render_markdown("- [ ] todo\n- [x] done\n")
    assert html.count('<label class="task-checkbox">') == 2
    assert 'tabindex="-1"' in html
    assert "disabled" not in html
