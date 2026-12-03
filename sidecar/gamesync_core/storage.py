"""Фабрика облачных провайдеров (M1: WebDAV)."""

from __future__ import annotations

from typing import Any, Dict, Optional

from .config import load_storage
from .webdav_provider import WebDAVProvider


def build_provider(config: Optional[Dict[str, Any]] = None):
    data = config or load_storage()
    provider = (data.get("provider") or "webdav").lower()
    if provider != "webdav":
        raise RuntimeError(f"Провайдер {provider} появится в следующем этапе (M4)")

    url = (data.get("url") or "").strip()
    if not url:
        raise RuntimeError("Не настроен WebDAV: укажите URL хранилища")

    return WebDAVProvider(
        url=url,
        username=(data.get("username") or "").strip(),
        password=data.get("password") or "",
    )


def test_storage(config: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    try:
        provider = build_provider(config)
    except Exception as error:  # noqa: BLE001 - возвращаем в UI
        return {"success": False, "error": str(error)}
    return provider.test_connection()
