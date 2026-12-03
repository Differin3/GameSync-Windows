"""JSON-RPC sidecar: storage, sync, Steam games и автосинхронизация."""

from __future__ import annotations

import json
import platform
import sys
import threading
import time
from pathlib import Path
from typing import Any, Dict, List

from . import __version__
from . import index, nonsteam, steam, storage, sync as sync_core, watcher
from .config import (
    delete_manual_game,
    list_manual_games,
    load_games_config,
    load_settings,
    load_storage,
    save_game_config,
    save_manual_game,
    save_settings,
    save_storage,
)
from .protocol import config_dir, contract_info

_emit_lock = threading.Lock()
_watcher_lock = threading.Lock()
_watcher: watcher.GameWatcher | None = None
_cache_lock = threading.Lock()
_games_cache: List[Dict[str, Any]] = []
_games_cache_ts = 0.0
_storage_cache: Dict[str, Any] = {"ts": 0.0, "result": None}
CACHE_TTL = 30.0


def _send(payload: Dict[str, Any]) -> None:
    data = (json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8")
    with _emit_lock:
        sys.stdout.buffer.write(data)
        sys.stdout.buffer.flush()


def emit(event: str, payload: Dict[str, Any]) -> None:
    _send({"event": event, "payload": payload})


def _games_with_overrides(force: bool = False) -> List[Dict[str, Any]]:
    global _games_cache, _games_cache_ts
    with _cache_lock:
        if not force and _games_cache and time.time() - _games_cache_ts < CACHE_TTL:
            return _games_cache
        games = steam.scan_steam_games()
        overrides = load_games_config()
        result = []
        for game in games:
            override = overrides.get(str(game["appid"])) or {}
            merged = dict(game)
            merged["cloud_name"] = override.get("cloud_name") or game["name"]
            if override.get("paths"):
                merged["save_paths"] = list(override["paths"])
            result.append(merged)
        _games_cache = result
        _games_cache_ts = time.time()
        return result


def _targets_for(paths: List[str]) -> Dict[str, str]:
    """Сопоставление корней архива с локальными папками по имени папки."""
    return {Path(path).name: path for path in paths if path}


def _storage_status(force: bool = False) -> Dict[str, Any]:
    global _storage_cache
    if not force and _storage_cache["result"] and time.time() - _storage_cache["ts"] < 60:
        return _storage_cache["result"]

    config = load_storage()
    if not (config.get("url") or "").strip():
        result = {
            "configured": False,
            "connected": False,
            "provider": "WebDAV",
            "error": "URL хранилища не задан",
        }
    else:
        checked = storage.test_storage()
        result = {
            "configured": True,
            "connected": bool(checked.get("success")),
            "provider": "WebDAV",
            "message": checked.get("message"),
            "error": checked.get("error"),
        }
    _storage_cache = {"ts": time.time(), "result": result}
    return result


def _cloud_games() -> Dict[str, Any]:
    try:
        provider = storage.build_provider()
    except Exception as error:  # noqa: BLE001
        return {"success": False, "games": [], "error": str(error)}

    files = provider.list_files("GameSync") or []
    games: List[Dict[str, Any]] = []
    for item in files:
        name = str(item.get("name") or "")
        if not name.endswith(".tar.gz"):
            continue
        remote = str(item.get("path") or f"GameSync/{name}")
        info = provider.get_file_info(remote) or {}
        games.append(
            {
                "game": name[: -len(".tar.gz")],
                "remote": remote,
                "size": info.get("size"),
                "modified": info.get("modifiedTime") or info.get("createdTime"),
            }
        )
    games.sort(key=lambda item: item["game"].lower())
    return {"success": True, "games": games}


def _pull_on_start(game: Dict[str, Any]) -> None:
    settings = load_settings()
    emit("game_started", {"game": game.get("cloud_name") or game.get("name"), "appid": game.get("appid")})
    if not settings.get("pull_on_launch"):
        return
    paths = game.get("save_paths") or []
    if not paths:
        emit("pull_skipped", {"game": game.get("name"), "error": "Не найдены пути сохранений"})
        return
    cloud_name = game.get("cloud_name") or game["name"]
    emit("pull_started", {"game": cloud_name})
    try:
        result = sync_core.restore_latest(cloud_name, _targets_for(paths))
    except Exception as error:  # noqa: BLE001
        result = {"success": False, "error": str(error)}
    emit(
        "pull_done",
        {
            "game": cloud_name,
            "success": bool(result.get("success")),
            "files": result.get("files", 0),
            "error": result.get("error"),
        },
    )


def _sync_on_exit(game: Dict[str, Any]) -> None:
    settings = load_settings()
    emit("game_exited", {"game": game.get("name"), "appid": game.get("appid")})
    if not settings.get("auto_sync"):
        return
    paths = game.get("save_paths") or []
    cloud_name = game.get("cloud_name") or game["name"]
    if not paths:
        emit("auto_sync_done", {"game": cloud_name, "success": False, "error": "Не найдены пути сохранений"})
        return
    emit("auto_sync_started", {"game": cloud_name})
    try:
        result = sync_core.sync_game(
            cloud_name,
            paths,
            max_versions=int(settings.get("max_backup_versions") or 10),
        )
    except Exception as error:  # noqa: BLE001
        result = {"success": False, "error": str(error)}
    emit(
        "auto_sync_done",
        {
            "game": cloud_name,
            "success": bool(result.get("success")),
            "size": result.get("size", 0),
            "error": result.get("error"),
        },
    )


def ensure_watcher() -> bool:
    """Запустить/остановить монитор по текущим настройкам."""
    global _watcher
    settings = load_settings()
    wanted = bool(settings.get("auto_sync") or settings.get("pull_on_launch"))
    with _watcher_lock:
        if not wanted:
            if _watcher is not None:
                _watcher.stop()
                _watcher = None
            return False
        if _watcher is not None and _watcher.is_alive():
            return True
        _watcher = watcher.GameWatcher(
            games_provider=lambda: _games_with_overrides(),
            on_start=_pull_on_start,
            on_exit=_sync_on_exit,
        )
        _watcher.start()
        return True


def dispatch(method: str, params: Dict[str, Any]) -> Any:
    global _watcher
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
        _storage_cache["result"] = None
        return {"success": True, "storage": save_storage(**updates)}

    if method == "storage_test":
        result = storage.test_storage()
        _storage_cache["result"] = None
        return result

    if method == "storage_status":
        return _storage_status(force=bool(params.get("force")))

    if method == "cloud_games":
        return _cloud_games()

    if method == "nonsteam_scan":
        settings = load_settings()
        if not settings.get("scan_nonsteam", True):
            return {"success": True, "games": [], "disabled": True}
        return {
            "success": True,
            "games": nonsteam.scan_nonsteam(settings.get("default_save_paths") or []),
        }

    if method == "manual_games":
        return {"games": list_manual_games()}

    if method == "manual_save":
        name = str(params.get("name") or "").strip()
        if not name:
            return {"success": False, "error": "Укажите название игры"}
        paths = [str(item) for item in (params.get("paths") or []) if item]
        game = save_manual_game(name, paths, str(params.get("cloud_name") or ""))
        return {"success": True, "game": game}

    if method == "manual_delete":
        key = str(params.get("key") or "")
        return {"success": delete_manual_game(key)}

    if method == "settings_get":
        return {"settings": load_settings(), "watching": bool(_watcher and _watcher.is_alive())}

    if method == "settings_set":
        updates: Dict[str, Any] = {}
        for key in ("auto_sync", "pull_on_launch", "scan_nonsteam"):
            if key in params:
                updates[key] = bool(params[key])
        if params.get("max_backup_versions") is not None:
            updates["max_backup_versions"] = max(1, min(100, int(params["max_backup_versions"])))
        if params.get("default_save_paths") is not None:
            updates["default_save_paths"] = [
                str(item) for item in params["default_save_paths"] if item
            ]
        settings = save_settings(**updates)
        watching = ensure_watcher()
        return {"success": True, "settings": settings, "watching": watching}

    if method == "steam_games":
        return {"games": _games_with_overrides(force=True), "steam_found": bool(steam.find_steam_root())}

    if method == "game_set_paths":
        appid = int(params.get("appid") or 0)
        if not appid:
            return {"success": False, "error": "Не указан appid"}
        updates: Dict[str, Any] = {}
        if params.get("paths") is not None:
            updates["paths"] = [str(item) for item in params["paths"] if item]
        if params.get("cloud_name"):
            updates["cloud_name"] = str(params["cloud_name"]).strip()
        save_game_config(appid, **updates)
        _games_with_overrides(force=True)
        return {"success": True}

    if method == "sync_game":
        settings = load_settings()
        return sync_core.sync_game(
            game=str(params.get("game") or ""),
            save_paths=list(params.get("paths") or []),
            max_versions=int(settings.get("max_backup_versions") or 10),
        )

    if method == "list_games":
        return {"games": index.list_games()}

    if method == "list_versions":
        game = str(params.get("game") or "")
        return {"game": game, "versions": index.list_entries(game)}

    if method == "restore_version":
        return sync_core.restore_remote(
            game=str(params.get("game") or ""),
            remote=str(params.get("remote") or ""),
            expected_sha=params.get("sha256") or None,
            targets=dict(params.get("targets") or {}),
        )

    if method == "delete_version":
        game = str(params.get("game") or "")
        remote = str(params.get("remote") or "")
        if not game or not remote:
            return {"success": False, "error": "Нужны game и remote"}
        try:
            provider = storage.build_provider()
            deleted = provider.delete_file(remote)
        except Exception as error:  # noqa: BLE001
            return {"success": False, "error": str(error)}
        index.remove_entry(game, remote)
        return {"success": bool(deleted)}

    if method == "restore_latest":
        return sync_core.restore_latest(
            game=str(params.get("game") or ""),
            targets=dict(params.get("targets") or {}),
        )

    if method == "watch_start":
        return {"success": True, "watching": ensure_watcher()}

    if method == "watch_stop":
        with _watcher_lock:
            if _watcher is not None:
                _watcher.stop()
                _watcher = None
        return {"success": True, "watching": False}

    raise ValueError(f"Неизвестный метод: {method}")


def serve() -> None:
    ensure_watcher()
    for raw in sys.stdin.buffer:
        line = raw.decode("utf-8", errors="replace").strip()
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
