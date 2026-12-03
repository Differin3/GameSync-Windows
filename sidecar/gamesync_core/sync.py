"""Оркестрация синхронизации: архив -> WebDAV -> история; restore."""

from __future__ import annotations

import hashlib
import logging
import os
import shutil
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from . import index, restore_engine, storage, sync_engine
from .protocol import safe_game_name

logger = logging.getLogger(__name__)


def sha256_file(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _prune_versions(provider, game: str, max_versions: int) -> int:
    if max_versions <= 0:
        return 0
    folder = f"GameSync/{safe_game_name(game)}"
    files = provider.list_files(folder) or []
    versions = sorted(
        (
            item
            for item in files
            if str(item.get("name", "")).startswith("backup-")
            and str(item.get("name", "")).endswith(".tar.gz")
        ),
        key=lambda item: item.get("name", ""),
    )
    excess = len(versions) - max_versions
    removed = 0
    for item in versions[: max(0, excess)]:
        remote = item.get("path") or item.get("name")
        if remote and provider.delete_file(remote):
            removed += 1
    return removed


def sync_game(
    game: str,
    save_paths: List[str],
    max_versions: int = 10,
    provider=None,
) -> Dict[str, Any]:
    game = (game or "").strip()
    if not game:
        return {"success": False, "error": "Не указано название игры"}
    paths = [str(Path(path)) for path in (save_paths or []) if path]
    if not paths:
        return {"success": False, "error": "Не указаны пути сохранений"}

    if sync_engine.count_meaningful_files(paths) == 0:
        return {
            "success": False,
            "error": "В путях только служебные файлы (логи/кэш) — сохранений не найдено",
        }

    try:
        provider = provider or storage.build_provider()
    except Exception as error:  # noqa: BLE001
        return {"success": False, "error": str(error)}

    workdir = tempfile.mkdtemp(prefix="gamesync-win-")
    try:
        archive = sync_engine.create_backup(game, paths, output_dir=workdir)
        if not archive:
            return {"success": False, "error": "Не удалось создать архив сохранений"}

        size = os.path.getsize(archive)
        checksum = sha256_file(archive)
        safe = safe_game_name(game)
        stamp = datetime.now(timezone.utc)

        remote_latest = provider.upload_file(archive, "GameSync", f"{safe}.tar.gz")
        remote_version = provider.upload_file(
            archive,
            f"GameSync/{safe}",
            f"backup-{stamp:%Y%m%d-%H%M%S}.tar.gz",
        )
        if not remote_latest or not remote_version:
            return {"success": False, "error": "Не удалось загрузить архив в облако"}

        entry = index.add_entry(
            game=game,
            remote=remote_latest,
            size=size,
            sha256=checksum,
            paths=paths,
        )
        removed = _prune_versions(provider, game, max_versions)
        return {
            "success": True,
            "game": game,
            "size": size,
            "sha256": checksum,
            "remote_latest": remote_latest,
            "remote_version": remote_version,
            "created": entry["created"],
            "versions_removed": removed,
        }
    finally:
        shutil.rmtree(workdir, ignore_errors=True)


def restore_latest(game: str, targets: Dict[str, str], provider=None) -> Dict[str, Any]:
    """Восстановить последнюю версию, сопоставив корни архива с папками Windows.

    ``targets``: имя корня из манифеста -> локальная папка.
    """
    game = (game or "").strip()
    if not game:
        return {"success": False, "error": "Не указано название игры"}
    if not targets:
        return {"success": False, "error": "Не указаны папки назначения"}

    try:
        provider = provider or storage.build_provider()
    except Exception as error:  # noqa: BLE001
        return {"success": False, "error": str(error)}

    entry = index.latest_entry(game)
    remote = (entry or {}).get("remote") or provider.find_file(
        f"{safe_game_name(game)}.tar.gz", "GameSync"
    )
    if not remote:
        return {"success": False, "error": "В облаке нет бэкапа этой игры"}

    workdir = tempfile.mkdtemp(prefix="gamesync-win-restore-")
    try:
        archive_path = os.path.join(workdir, "backup.tar.gz")
        if not provider.download_file(remote, archive_path):
            return {"success": False, "error": "Не удалось скачать архив из облака"}

        expected = (entry or {}).get("sha256")
        if expected and sha256_file(archive_path) != expected:
            return {"success": False, "error": "Архив повреждён: SHA256 не совпал"}

        manifest = restore_engine.read_manifest(archive_path)
        if not manifest:
            return {"success": False, "error": "В архиве нет манифеста GameSync"}

        rewritten = dict(manifest)
        rewritten_paths = []
        fallback = next(iter(targets.values())) if len(targets) == 1 else None
        for item in manifest.get("paths") or []:
            root = str(item.get("root") or "")
            destination = targets.get(root) or fallback
            if not destination:
                return {
                    "success": False,
                    "error": f"Не задана папка назначения для корня «{root}»",
                }
            rewritten_paths.append({**item, "path": str(Path(destination))})
        rewritten["paths"] = rewritten_paths

        common = Path(os.path.commonpath([str(Path(p).parent) for p in targets.values()]))
        result = restore_engine.restore_archive(
            archive_path,
            rewritten,
            allowed_root=common,
            remove_extra=False,
        )
        mismatched = result.get("mismatched") or []
        return {
            "success": not mismatched,
            "game": game,
            "files": int(result.get("files") or 0),
            "verified": int(result.get("verified") or 0),
            "mismatched": mismatched[:20],
            "error": "Проверка SHA256 не пройдена" if mismatched else None,
        }
    finally:
        shutil.rmtree(workdir, ignore_errors=True)


def restore_remote(
    game: str,
    remote: str,
    expected_sha: Optional[str] = None,
    targets: Optional[Dict[str, str]] = None,
    provider=None,
) -> Dict[str, Any]:
    """Восстановить конкретную облачную версию (по remote-пути)."""
    game = (game or "").strip()
    targets = targets or {}
    if not game:
        return {"success": False, "error": "Не указано название игры"}
    if not remote:
        return {"success": False, "error": "Не указана версия"}
    if not targets:
        return {"success": False, "error": "Не указаны папки назначения"}

    try:
        provider = provider or storage.build_provider()
    except Exception as error:  # noqa: BLE001
        return {"success": False, "error": str(error)}

    workdir = tempfile.mkdtemp(prefix="gamesync-win-restore-")
    try:
        archive_path = os.path.join(workdir, "backup.tar.gz")
        if not provider.download_file(remote, archive_path):
            return {"success": False, "error": "Не удалось скачать версию из облака"}

        if expected_sha and sha256_file(archive_path) != expected_sha:
            return {"success": False, "error": "Архив повреждён: SHA256 не совпал"}

        manifest = restore_engine.read_manifest(archive_path)
        if not manifest:
            return {"success": False, "error": "В архиве нет манифеста GameSync"}

        rewritten = dict(manifest)
        rewritten_paths = []
        fallback = next(iter(targets.values())) if len(targets) == 1 else None
        for item in manifest.get("paths") or []:
            root = str(item.get("root") or "")
            destination = targets.get(root) or fallback
            if not destination:
                return {
                    "success": False,
                    "error": f"Не задана папка назначения для корня «{root}»",
                }
            rewritten_paths.append({**item, "path": str(Path(destination))})
        rewritten["paths"] = rewritten_paths

        common = Path(os.path.commonpath([str(Path(p).parent) for p in targets.values()]))
        result = restore_engine.restore_archive(
            archive_path,
            rewritten,
            allowed_root=common,
            remove_extra=False,
        )
        mismatched = result.get("mismatched") or []
        return {
            "success": not mismatched,
            "game": game,
            "files": int(result.get("files") or 0),
            "verified": int(result.get("verified") or 0),
            "mismatched": mismatched[:20],
            "error": "Проверка SHA256 не пройдена" if mismatched else None,
        }
    finally:
        shutil.rmtree(workdir, ignore_errors=True)
