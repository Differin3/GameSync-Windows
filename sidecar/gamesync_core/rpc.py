"""Минимальный JSON-RPC-сервер sidecar: одна строка — один запрос."""

from __future__ import annotations

import json
import platform
import sys
from typing import Any, Dict

from . import __version__
from . import index, storage, sync as sync_core
from .config import load_settings, load_storage, save_settings, save_storage
from .protocol import config_dir, contract_info


def dispatch(method: str, params: Dict[str, Any]) -> Any:
    if method == "ping":
        return {"pong": True, "version": __version__}

    if method == "info":
        return {
            "version": __version__,
            "platform": "windows" if sys.platform.startswith("win") else sys.platform,
            "python": platform.python_version(),
            "config_dir": str(config_dir()),
        }

    if method == "contract":
        return contract_info()

    if method == "storage_get":
        return {"storage": load_storage(), "settings": load_settings()}

    if method == "storage_set":
        allowed = {"url", "username", "password", "webdav_provider", "provider"}
        updates = {key: params[key] for key in allowed if key in params}
        if params.get("max_backup_versions") is not None:
            save_settings(max_backup_versions=int(params["max_backup_versions"]))
        return {"success": True, "storage": save_storage(**updates)}

    if method == "storage_test":
        return storage.test_storage()

    if method == "sync_game":
        settings = load_settings()
        return sync_core.sync_game(
            game=str(params.get("game") or ""),
            save_paths=list(params.get("paths") or []),
            max_versions=int(settings.get("max_backup_versions") or 10),
        )

    if method == "list_games":
        return {"games": index.list_games()}

    if method == "restore_latest":
        return sync_core.restore_latest(
            game=str(params.get("game") or ""),
            targets=dict(params.get("targets") or {}),
        )

    raise ValueError(f"Неизвестный метод: {method}")


def _send(payload: Dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def serve() -> None:
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        request_id: Any = None
        try:
            request = json.loads(line)
            request_id = request.get("id")
            method = request.get("method")
            params = request.get("params") or {}
            if not isinstance(method, str):
                raise ValueError("Не указан method")
            _send({"id": request_id, "result": dispatch(method, params)})
        except Exception as error:  # noqa: BLE001 - граница протокола
            _send({"id": request_id, "error": str(error)})
