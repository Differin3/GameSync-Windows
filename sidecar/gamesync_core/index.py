"""Локальная история бэкапов Windows-клиента (аналог backups.json Decky)."""

from __future__ import annotations

import json
import os
import threading
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from .config import BACKUPS_FILE, ensure_config_dir

_lock = threading.Lock()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def load_index() -> Dict[str, List[Dict[str, Any]]]:
    if not BACKUPS_FILE.exists():
        return {}
    try:
        data = json.loads(BACKUPS_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _save(data: Dict[str, List[Dict[str, Any]]]) -> None:
    ensure_config_dir()
    tmp = BACKUPS_FILE.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, BACKUPS_FILE)


def add_entry(
    game: str,
    remote: str,
    size: int,
    sha256: str,
    paths: List[str],
    kind: str = "sync",
    created: Optional[str] = None,
) -> Dict[str, Any]:
    entry = {
        "kind": kind,
        "created": created or _now(),
        "size": int(size),
        "remote": remote,
        "sha256": sha256,
        "paths": list(paths),
    }
    with _lock:
        data = load_index()
        entries = [item for item in data.get(game, []) if item.get("remote") != remote]
        entries.insert(0, entry)
        data[game] = entries[:100]
        _save(data)
    return entry


def latest_entry(game: str) -> Optional[Dict[str, Any]]:
    entries = load_index().get(game) or []
    return entries[0] if entries else None


def list_entries(game: str) -> List[Dict[str, Any]]:
    return list(load_index().get(game) or [])


def remove_entry(game: str, remote: str) -> bool:
    with _lock:
        data = load_index()
        entries = data.get(game) or []
        remaining = [item for item in entries if item.get("remote") != remote]
        if len(remaining) == len(entries):
            return False
        data[game] = remaining
        _save(data)
    return True


def list_games() -> List[Dict[str, Any]]:
    data = load_index()
    result = []
    for game, entries in data.items():
        if not entries:
            continue
        newest = entries[0]
        result.append(
            {
                "game": game,
                "last_sync": newest.get("created"),
                "size": newest.get("size", 0),
                "versions": sum(1 for item in entries if item.get("kind") == "sync"),
                "paths": newest.get("paths", []),
            }
        )
    return sorted(result, key=lambda item: item.get("last_sync") or "", reverse=True)
