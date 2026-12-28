"""Security primitives: Argon2id hashing, token digests, file signature checks, and sanitization."""

from __future__ import annotations

import hashlib
import re
import secrets
from pathlib import Path
from typing import Tuple

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError

_ph = PasswordHasher(time_cost=2, memory_cost=65536, parallelism=2)

# Magic byte signatures for safe upload verification
_IMAGE_MAGIC: Tuple[Tuple[bytes, str], ...] = (
    (b"\xff\xd8\xff", "image/jpeg"),
    (b"\x89PNG\r\n\x1a\n", "image/png"),
)


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2id."""
    return _ph.hash(password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a password against an Argon2id hash in constant time."""
    if not plain_password or not password_hash:
        return False
    try:
        return _ph.verify(password_hash, plain_password)
    except (VerifyMismatchError, InvalidHashError, Exception):
        return False


def validate_password_strength(password: str) -> Tuple[bool, str]:
    if len(password) < 8:
        return False, "Password must be at least 8 characters long."
    if not re.search(r"[A-Za-z]", password):
        return False, "Password must include at least one letter."
    if not re.search(r"\d", password):
        return False, "Password must include at least one number."
    return True, ""


def generate_token(nbytes: int = 32) -> str:
    """Generate a cryptographically secure URL-safe token."""
    return secrets.token_urlsafe(nbytes)


def hash_token(token: str) -> str:
    """Return SHA-256 hex digest of a session or reset token (never store raw tokens in DB)."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def sanitize_filename(filename: str) -> str:
    """Strip directory traversal characters and restrict to safe ASCII characters."""
    raw = Path(filename or "upload").name
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", raw).strip("._")
    return (cleaned[:120] or "upload")


def safe_resolve_within(base_dir: Path, target: Path) -> Path:
    """Guarantee a resolved path stays strictly inside base_dir (prevents path traversal)."""
    base_resolved = base_dir.resolve()
    target_resolved = target.resolve()
    if base_resolved != target_resolved and base_resolved not in target_resolved.parents:
        raise ValueError("Path escapes allowed storage directory.")
    return target_resolved


def validate_image_signature(data: bytes) -> Tuple[bool, str]:
    """Validate actual image file magic bytes (prevents renamed executables/scripts)."""
    if len(data) < 12:
        return False, ""
    for magic, mime in _IMAGE_MAGIC:
        if data.startswith(magic):
            return True, mime
    # WEBP: RIFF....WEBP
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return True, "image/webp"
    return False, ""


def validate_video_signature(header: bytes) -> bool:
    """Check common video container magic bytes (MP4/MOV ftyp, AVI RIFF, MKV/WEBM EBML)."""
    if len(header) < 12:
        return False
    if header[4:8] == b"ftyp":
        return True  # MP4 / MOV / M4V
    if header[:4] == b"\x1a\x45\xdf\xa3":
        return True  # MKV / WEBM (EBML)
    if header[:4] == b"RIFF" and header[8:12] == b"AVI ":
        return True  # AVI
    return False


def csv_safe_cell(value: object) -> str:
    """Neutralize spreadsheet formula injection in CSV exports."""
    text = str(value if value is not None else "")
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{text}"
    return text


def redact_sensitive(text: str) -> str:
    """Scrub likely tokens/passwords from strings before logging."""
    return re.sub(
        r"(password|token|secret|authorization|cookie)=([^&\s,;]+)",
        r"\1=[REDACTED]",
        text,
        flags=re.IGNORECASE,
    )
