"""Image import: re-encode on the way in and never trust the file's metadata.

A trimmed port of Phoenix's image pipeline — EXIF-transposed, thumbnailed,
flattened onto white and re-encoded as JPEG, so no original metadata survives.
"""
from __future__ import annotations

from io import BytesIO
from uuid import uuid4

from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

from .vault import assets_dir

MAX_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 24_000_000
MAX_EDGE = 2000
_ACCEPTED = {"JPEG", "PNG", "WEBP", "GIF", "BMP", "TIFF"}


def save_upload(upload: UploadFile) -> dict:
    data = upload.file.read(MAX_BYTES + 1)
    if not data:
        raise HTTPException(status_code=422, detail="No image was uploaded.")
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="Choose an image under 8 MB.")
    try:
        with Image.open(BytesIO(data)) as image:
            if image.format not in _ACCEPTED:
                raise HTTPException(status_code=422, detail="Choose a JPEG, PNG or WebP image.")
            if getattr(image, "n_frames", 1) != 1:
                raise HTTPException(status_code=422, detail="Animated images are not supported.")
            if image.width * image.height > MAX_PIXELS:
                raise HTTPException(status_code=422, detail="This image is too large.")
            fixed = ImageOps.exif_transpose(image)
            fixed.thumbnail((MAX_EDGE, MAX_EDGE))
            rgba = fixed.convert("RGBA")
            clean = Image.new("RGB", rgba.size, "white")
            clean.paste(rgba, mask=rgba.getchannel("A"))
            name = f"{uuid4().hex}.jpg"
            clean.save(assets_dir() / name, format="JPEG", quality=86, optimize=True)
    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError, ValueError):
        raise HTTPException(status_code=422, detail="That file could not be read as an image.") from None
    return {"name": name, "path": f"assets/{name}", "url": f"/media/{name}"}
