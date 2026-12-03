"""Автопоиск не-Steam игр: ярлыки Steam, Epic Games, типовые пути."""

from __future__ import annotations

import json
import logging
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

from . import steam

logger = logging.getLogger(__name__)

_NAME_RE = re.compile(rb"\x01AppName\x00([^\x00]*)\x00")
_EXE_RE = re.compile(rb"\x01Exe\x00([^\x00]*)\x00")
_DIR_RE = re.compile(rb"\x01StartDir\x00([^\x00]*)\x00")


def _clean(value: bytes | str) -> str:
    text = value.decode("utf-8", errors="replace") if isinstance(value, bytes) else value
    return text.strip().strip('"')


def scan_steam_shortcuts(steam_root: Optional[Path] = None) -> List[Dict[str, Any]]:
    root = steam_root or steam.find_steam_root()
    if not root:
        return []

    result: List[Dict[str, Any]] = []
    userdata = root / "userdata"
    if not userdata.is_dir():
        return result

    for account in userdata.iterdir():
        shortcuts = account / "config" / "shortcuts.vdf"
        if not shortcuts.is_file():
            continue
        try:
            blob = shortcuts.read_bytes()
        except OSError:
            continue
        names = _NAME_RE.findall(blob)
        exes = _EXE_RE.findall(blob)
        dirs = _DIR_RE.findall(blob)
        for index, name in enumerate(names):
            title = _clean(name)
            if not title:
                continue
            exe = _clean(exes[index]) if index < len(exes) else ""
            start_dir = _clean(dirs[index]) if index < len(dirs) else ""
            install = start_dir or (str(Path(exe).parent) if exe else "")
            result.append(
                {
                    "source": "steam-shortcut",
                    "name": title,
                    "exe": exe,
                    "install_dir": install,
                    "save_paths": find_paths_for_title(title, install),
                }
            )
    return result


def scan_epic_games() -> List[Dict[str, Any]]:
    program_data = os.environ.get("PROGRAMDATA") or r"C:\ProgramData"
    manifests = Path(program_data) / "Epic" / "EpicGamesLauncher" / "Data" / "Manifests"
    if not manifests.is_dir():
        return []

    result = []
    for item in manifests.glob("*.item"):
        try:
            data = json.loads(item.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        name = str(data.get("DisplayName") or "").strip()
        location = str(data.get("InstallLocation") or "").strip()
        if not name or not location:
            continue
        result.append(
            {
                "source": "epic",
                "name": name,
                "exe": "",
                "install_dir": location,
                "save_paths": find_paths_for_title(name, location),
            }
        )
    return result


def _title_variants(title: str) -> List[str]:
    return steam._title_variants(title)


def find_paths_for_title(title: str, install_dir: str = "", extra_roots: Optional[List[str]] = None) -> List[str]:
    paths: List[str] = []
    for variant in _title_variants(title):
        for root in steam._iter_appdata_dirs():
            candidate = root / variant
            if candidate.is_dir():
                paths.append(str(candidate))
        for root in extra_roots or []:
            base = Path(root)
            if not base.is_dir():
                continue
            for candidate in (base / variant, base / variant.replace(" ", ""), base / variant.replace(" ", "_")):
                if candidate.is_dir():
                    paths.append(str(candidate))

    install = Path(install_dir) if install_dir else None
    if install and install.is_dir():
        for sub in ("saves", "save", "SaveGames", "SaveData", "userdata"):
            candidate = install / sub
            if candidate.is_dir():
                paths.append(str(candidate))

    return list(dict.fromkeys(paths))


def scan_nonsteam(extra_roots: Optional[List[str]] = None) -> List[Dict[str, Any]]:
    found: Dict[str, Dict[str, Any]] = {}

    def add(item: Dict[str, Any]) -> None:
        key = item["name"].strip().lower()
        if not key:
            return
        if extra_roots and not item.get("save_paths"):
            item["save_paths"] = find_paths_for_title(
                item["name"], item.get("install_dir") or "", extra_roots
            )
        if key not in found:
            found[key] = item
        elif not found[key].get("save_paths") and item.get("save_paths"):
            found[key]["save_paths"] = item["save_paths"]

    for item in scan_steam_shortcuts():
        add(item)
    for item in scan_epic_games():
        add(item)

    return sorted(found.values(), key=lambda item: item["name"].lower())
