"""Runtime path helpers for development and PyInstaller frozen builds."""
from __future__ import annotations

import os
import sys
from pathlib import Path

APP_DIR_NAME = "TreasuryRadar"


def get_resource_dir() -> Path:
    """Return the root directory containing bundled read-only resources."""
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)
    return Path(__file__).resolve().parent.parent


def get_data_dir() -> Path:
    """Return the writable per-user Windows AppData directory for cache and logs."""
    local_app_data = os.environ.get("LOCALAPPDATA")
    base = Path(local_app_data) if local_app_data else (Path.home() / "AppData" / "Local")
    data_dir = base / APP_DIR_NAME
    data_dir.mkdir(parents=True, exist_ok=True)
    return data_dir
