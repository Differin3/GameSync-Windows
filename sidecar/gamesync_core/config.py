"""Локальная конфигурация Windows-клиента.

MVP: JSON в %APPDATA%\\GameSync. Пароли пока лежат там же; в M4 переедем
на Windows Credential Manager/DPAPI (см. docs/SECURITY.md).
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Dict


def _base_dir() -> Path:
    appdata = os.environ.get("APPDATA")
    if appdata:
        return Path(appdata)
    return Path.home() / "AppData" / "Roaming"


CONFIG_DIR = _base_dir() / "GameSync"
STORAGE_FILE = CONFIG_DIR / "storage.json"
BACKUPS_FILE = CONFIG_DIR / "backups.json"
SETTINGS_FILE = CONFIG_DIR / "settings.json"
GAMES_FILE = CONFIG_DIR / "games.json"

DEFAULT_STORAGE: Dict[str, Any] = {
    "provider": "webdav",
    "url": "",
    "username": "",
    "password": "",
    "webdav_provider": "custom",
}

DEFAULT_SETTINGS: Dict[str, Any] = {
    "max_backup_versions": 10,
    "auto_sync": False,
    "pull_on_launch": False,
}


def ensure_config_dir() -> None:
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)


def _load_json(path: Path, default: Dict[str, Any]) -> Dict[str, Any]:
    if not path.exists():
        return dict(default)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return dict(default)
    if not isinstance(data, dict):
        return dict(default)
    merged = dict(default)
    merged.update(data)
    return merged


def _save_json(path: Path, data: Dict[str, Any]) -> None:
    ensure_config_dir()
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def load_storage() -> Dict[str, Any]:
    return _load_json(STORAGE_FILE, DEFAULT_STORAGE)


def save_storage(**updates: Any) -> Dict[str, Any]:
    data = load_storage()
    data.update(updates)
    _save_json(STORAGE_FILE, data)
    return data


def load_settings() -> Dict[str, Any]:
    return _load_json(SETTINGS_FILE, DEFAULT_SETTINGS)


def save_settings(**updates: Any) -> Dict[str, Any]:
    data = load_settings()
    data.update(updates)
    _save_json(SETTINGS_FILE, data)
    return data


def load_games_config() -> Dict[str, Any]:
    return _load_json(GAMES_FILE, {})


def save_game_config(appid: int, **updates: Any) -> Dict[str, Any]:
    data = load_games_config()
    key = str(appid)
    game = dict(data.get(key) or {})
    game.update(updates)
    data[key] = game
    _save_json(GAMES_FILE, data)
    return game
