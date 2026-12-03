"""Контракт облака GameSync, общий с Decky-плагином PortProton."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict

MANIFEST_VERSION = 2
CLOUD_ROOT = "GameSync"
MANIFEST_PATH = ".gamesync/manifest.json"

_INVALID = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


def safe_game_name(name: str) -> str:
    cleaned = _INVALID.sub("_", (name or "").strip())
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned or "unknown-game"


def latest_archive_path(game: str) -> str:
    """GameSync/<Игра>.tar.gz — последняя версия."""
    return f"{CLOUD_ROOT}/{safe_game_name(game)}.tar.gz"


def versioned_archive_path(game: str, timestamp: datetime | None = None) -> str:
    """GameSync/<Игра>/backup-YYYYMMDD-HHMMSS.tar.gz — история."""
    stamp = (timestamp or datetime.now(timezone.utc)).astimezone(timezone.utc)
    return f"{CLOUD_ROOT}/{safe_game_name(game)}/backup-{stamp:%Y%m%d-%H%M%S}.tar.gz"


def config_dir() -> Path:
    import os

    base = os.environ.get("APPDATA") or str(Path.home())
    return Path(base) / "GameSync"


def contract_info() -> Dict[str, Any]:
    return {
        "manifest_version": MANIFEST_VERSION,
        "cloud_root": CLOUD_ROOT,
        "manifest_path": MANIFEST_PATH,
        "latest_example": latest_archive_path("Example Game"),
        "versioned_example": versioned_archive_path("Example Game"),
        "config_dir": str(config_dir()),
    }
