"""Storage adapter abstraction (local disk for dev/single-node, extensible for S3/object storage)."""

from __future__ import annotations

from pathlib import Path
from typing import Protocol

from backend.core.config import settings
from backend.core.security import safe_resolve_within, sha256_file


class StorageAdapter(Protocol):
    def save_bytes(self, bucket: str, filename: str, data: bytes) -> Path: ...
    def delete(self, path: str | Path) -> bool: ...
    def exists(self, path: str | Path) -> bool: ...
    def checksum(self, path: str | Path) -> str: ...


class LocalStorageAdapter:
    """Secure local filesystem storage with path-traversal enforcement."""

    def __init__(self) -> None:
        self._buckets = {
            "uploads": settings.UPLOAD_DIR,
            "outputs": settings.OUTPUT_DIR,
            "reports": settings.REPORTS_DIR,
        }
        for d in self._buckets.values():
            d.mkdir(parents=True, exist_ok=True)

    def _bucket_dir(self, bucket: str) -> Path:
        if bucket not in self._buckets:
            raise ValueError(f"Unknown storage bucket: {bucket}")
        return self._buckets[bucket]

    def resolve(self, bucket: str, filename: str) -> Path:
        base = self._bucket_dir(bucket)
        return safe_resolve_within(base, base / Path(filename).name)

    def save_bytes(self, bucket: str, filename: str, data: bytes) -> Path:
        target = self.resolve(bucket, filename)
        target.write_bytes(data)
        return target

    def delete(self, path: str | Path) -> bool:
        try:
            p = Path(path)
            if p.exists() and p.is_file():
                p.unlink(missing_ok=True)
                return True
        except OSError:
            pass
        return False

    def exists(self, path: str | Path) -> bool:
        try:
            p = Path(path)
            return p.exists() and p.is_file()
        except OSError:
            return False

    def checksum(self, path: str | Path) -> str:
        return sha256_file(Path(path))


storage = LocalStorageAdapter()
