"""Upload validation, safe re-encoding and on-disk storage for images."""

from __future__ import annotations

import io
import logging
import re
import time
import uuid
from pathlib import Path

from fastapi import UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

logger = logging.getLogger(__name__)

ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp"}
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
TOKEN_RE = re.compile(r"^[0-9a-f]{32}$")
TMP_MAX_AGE_SECONDS = 60 * 60


class ImageError(Exception):
    """A problem with an uploaded image. ``status_code`` is the HTTP status to return."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


async def read_upload(file: UploadFile, max_bytes: int) -> bytes:
    """Read an upload in chunks and stop as soon as it exceeds ``max_bytes``."""
    if (file.content_type or "").lower() not in ALLOWED_MIME:
        raise ImageError("Unsupported file type. Please upload a JPG, PNG or WebP image.", 415)
    chunks: list[bytes] = []
    size = 0
    while True:
        chunk = await file.read(64 * 1024)
        if not chunk:
            break
        size += len(chunk)
        if size > max_bytes:
            raise ImageError(f"Image is too large. The limit is {max_bytes / (1024 * 1024):g} MB.", 413)
        chunks.append(chunk)
    if size == 0:
        raise ImageError("The uploaded file is empty.", 400)
    return b"".join(chunks)


def open_image(data: bytes, max_pixels: int) -> Image.Image:
    """Verify that ``data`` is a real, reasonably sized JPEG/PNG/WebP and return an RGB image."""
    try:
        probe = Image.open(io.BytesIO(data))
        if probe.format not in ALLOWED_FORMATS:
            raise ImageError("Unsupported image format. Please upload a JPG, PNG or WebP image.", 415)
        width, height = probe.size
        if width < 16 or height < 16:
            raise ImageError("Image is too small to analyse.", 422)
        if width * height > max_pixels:
            raise ImageError("Image dimensions are too large. Please upload a smaller image.", 413)
        probe.verify()  # integrity check; invalidates the object

        image = Image.open(io.BytesIO(data))
        image.load()
    except ImageError:
        raise
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError, ValueError) as exc:
        logger.info("Rejected invalid image: %s", exc)
        raise ImageError("The file is not a valid image or is corrupted.", 422) from exc

    image = ImageOps.exif_transpose(image)
    if image.mode in ("RGBA", "LA", "P"):
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, (255, 255, 255))
        background.paste(rgba, mask=rgba.split()[-1])
        return background
    return image.convert("RGB")


def to_jpeg_bytes(image: Image.Image, max_side: int, quality: int = 85) -> bytes:
    """Downscale and re-encode as JPEG. Re-encoding strips EXIF/GPS metadata."""
    copy = image.copy()
    copy.thumbnail((max_side, max_side))
    buffer = io.BytesIO()
    copy.save(buffer, format="JPEG", quality=quality, optimize=True)
    return buffer.getvalue()


class ImageStore:
    """Stores re-encoded images under ``upload_dir`` (tmp/, meals/, avatars/)."""

    def __init__(self, upload_dir: Path) -> None:
        self.root = Path(upload_dir)
        for sub in ("tmp", "meals", "avatars"):
            (self.root / sub).mkdir(parents=True, exist_ok=True)

    # -- temporary files created by /api/analyze, attached later by POST /api/meals
    def save_temp(self, jpeg: bytes) -> str:
        token = uuid.uuid4().hex
        (self.root / "tmp" / f"{token}.jpg").write_bytes(jpeg)
        return token

    def promote_temp(self, token: str) -> str | None:
        """Move a temp image into meals/. Returns the relative path, or None if the token is unknown."""
        if not TOKEN_RE.match(token or ""):
            return None
        source = self.root / "tmp" / f"{token}.jpg"
        if not source.is_file():
            return None
        relative = f"meals/{uuid.uuid4().hex}.jpg"
        source.replace(self.root / relative)
        return relative

    def save_avatar(self, image: Image.Image) -> str:
        square = ImageOps.fit(image, (256, 256), method=Image.Resampling.LANCZOS)
        buffer = io.BytesIO()
        square.save(buffer, format="JPEG", quality=88, optimize=True)
        relative = f"avatars/{uuid.uuid4().hex}.jpg"
        (self.root / relative).write_bytes(buffer.getvalue())
        return relative

    def delete(self, relative: str | None) -> None:
        if not relative:
            return
        target = (self.root / relative).resolve()
        try:
            target.relative_to(self.root.resolve())
        except ValueError:  # never delete outside the upload directory
            logger.warning("Refusing to delete path outside uploads: %s", relative)
            return
        try:
            target.unlink(missing_ok=True)
        except OSError:
            logger.warning("Could not delete %s", target, exc_info=True)

    def cleanup_temp(self) -> int:
        removed = 0
        cutoff = time.time() - TMP_MAX_AGE_SECONDS
        for path in (self.root / "tmp").glob("*.jpg"):
            try:
                if path.stat().st_mtime < cutoff:
                    path.unlink()
                    removed += 1
            except OSError:
                continue
        return removed
