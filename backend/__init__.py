"""NEXUS VISION AI backend package."""

import os
import sys
from pathlib import Path

# Ensure Windows virtualenv MSVC runtime DLLs (from `msvc-runtime`) are searchable
if sys.platform == "win32" and hasattr(os, "add_dll_directory"):
    _venv_root = Path(sys.prefix)
    for _cand in (_venv_root, _venv_root / "Scripts"):
        if _cand.exists():
            try:
                os.add_dll_directory(str(_cand))
            except OSError:
                pass

