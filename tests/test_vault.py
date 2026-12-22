from app import vault


def test_slugify_normalises_titles():
    assert vault.slugify("Hello, World!") == "hello-world"
    assert vault.slugify("  Café — déjà vu  ") == "cafe-deja-vu"
    assert vault.slugify("") == "untitled"


def test_create_read_roundtrip(clean_vault):
    note = vault.create_note("First Note", "Hello **world**", tags=["a", "b"])
    assert note["slug"] == "first-note"
    assert note["title"] == "First Note"
    assert note["tags"] == ["a", "b"]

    again = vault.read_note("first-note")
    assert again["body"] == "Hello **world**"
    assert again["etag"] == note["etag"]


def test_unique_slugs_on_collision(clean_vault):
    vault.create_note("Notes")
    second = vault.create_note("Notes")
    assert second["slug"] == "notes-2"


def test_write_updates_and_bumps_etag(clean_vault):
    note = vault.create_note("Draft", "one")
    updated = vault.write_note(note["slug"], title="Draft", body="two", expected_etag=note["etag"])
    assert updated["body"] == "two"
    assert updated["etag"] != note["etag"]


def test_stale_etag_conflicts(clean_vault):
    note = vault.create_note("Draft", "one")
    vault.write_note(note["slug"], title="Draft", body="two", expected_etag=note["etag"])
    try:
        vault.write_note(note["slug"], title="Draft", body="three", expected_etag=note["etag"])
    except vault.Conflict:
        pass
    else:  # pragma: no cover
        raise AssertionError("expected a Conflict on a stale etag")


def test_rename_rewrites_inbound_links(clean_vault):
    target = vault.create_note("Old Name", "body")
    source = vault.create_note("Source", "See [[Old Name]] and [[Old Name|alias]].")
    renamed = vault.rename_note(target["slug"], "New Name")
    assert renamed["slug"] == "new-name"
    assert not vault.note_path("old-name").exists()
    body = vault.read_note(source["slug"])["body"]
    assert "[[New Name]]" in body
    assert "[[New Name|alias]]" in body


def test_delete_removes_file(clean_vault):
    note = vault.create_note("Gone", "x")
    vault.delete_note(note["slug"])
    assert not vault.note_path(note["slug"]).exists()


def test_invalid_slug_is_rejected():
    for bad in ("../escape", "with space", "", "a/b"):
        try:
            vault.note_path(bad)
        except vault.InvalidSlug:
            continue
        raise AssertionError(f"{bad!r} should be rejected")
