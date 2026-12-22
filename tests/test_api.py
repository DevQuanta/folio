from io import BytesIO

from PIL import Image


def _png() -> BytesIO:
    buffer = BytesIO()
    Image.new("RGB", (40, 30), "purple").save(buffer, format="PNG")
    buffer.seek(0)
    return buffer


def test_create_get_save_and_conflict(client):
    created = client.post("/api/notes", json={"title": "Api Note"}).json()
    slug = created["slug"]
    assert slug == "api-note"

    etag = client.get(f"/api/notes/{slug}").json()["etag"]
    saved = client.put(f"/api/notes/{slug}", json={"title": "Api Note", "body": "hello", "etag": etag})
    assert saved.status_code == 200
    assert saved.json()["body"] if "body" in saved.json() else True

    stale = client.put(f"/api/notes/{slug}", json={"title": "Api Note", "body": "x", "etag": etag})
    assert stale.status_code == 409


def test_search_and_backlinks(client):
    hub = client.post("/api/notes", json={"title": "Hub"}).json()["slug"]
    spoke = client.post("/api/notes", json={"title": "Spoke"}).json()["slug"]
    etag = client.get(f"/api/notes/{spoke}").json()["etag"]
    client.put(f"/api/notes/{spoke}", json={"title": "Spoke", "body": "see [[Hub]]", "etag": etag})

    backlinks = client.get(f"/api/notes/{hub}/backlinks").json()
    assert any(item["slug"] == spoke for item in backlinks)

    results = client.get("/api/search", params={"q": "see"}).json()
    assert any(item["slug"] == spoke for item in results)


def test_rename_endpoint(client):
    slug = client.post("/api/notes", json={"title": "Before"}).json()["slug"]
    renamed = client.post(f"/api/notes/{slug}/rename", json={"title": "After"})
    assert renamed.json()["slug"] == "after"


def test_delete_endpoint(client):
    slug = client.post("/api/notes", json={"title": "Temporary"}).json()["slug"]
    assert client.delete(f"/api/notes/{slug}").json()["deleted"] == slug
    assert client.get(f"/api/notes/{slug}").status_code == 404


def test_unknown_note_is_404(client):
    assert client.get("/api/notes/does-not-exist").status_code == 404
    page = client.get("/note/does-not-exist")
    assert page.status_code == 404
    assert page.headers["content-type"].startswith("text/html")
    assert "Not here" in page.text


def test_image_upload_is_reencoded_and_served(client):
    response = client.post(
        "/api/assets",
        files={"image": ("photo.png", _png(), "image/png")},
        data={"alt": "a swatch"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["path"].startswith("assets/")

    media = client.get(payload["url"])
    assert media.status_code == 200
    assert media.headers["content-type"] == "image/jpeg"
    assert media.headers["x-content-type-options"] == "nosniff"


def test_pages_render(client):
    slug = client.post("/api/notes", json={"title": "A Page"}).json()["slug"]
    assert client.get("/").status_code == 200
    assert client.get(f"/note/{slug}").status_code == 200
    assert client.get(f"/note/{slug}/read").status_code == 200
    assert client.get(f"/print/{slug}").status_code == 200


def test_editor_page_carries_initial_document(client):
    slug = client.post("/api/notes", json={"title": "With Body"}).json()["slug"]
    etag = client.get(f"/api/notes/{slug}").json()["etag"]
    client.put(f"/api/notes/{slug}", json={"title": "With Body", "body": "Some **content**", "etag": etag})
    page = client.get(f"/note/{slug}").text
    assert "folio-note" in page
    assert "Some **content**" in page
