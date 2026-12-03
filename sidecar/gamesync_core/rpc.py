"""Минимальный JSON-RPC-сервер sidecar: одна строка — один запрос."""

from __future__ import annotations

import json
import platform
import sys
from typing import Any, Dict

from . import __version__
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
