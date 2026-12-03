"""Поиск установленных Steam-игр и их сохранений на Windows."""

from __future__ import annotations

import logging
import os
import re
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

logger = logging.getLogger(__name__)

_QUOTED = re.compile(r'"((?:\\.|[^"])*)"|([{}])')


def _unescape(value: str) -> str:
    return value.replace("\\\\", "\\").replace('\\"', '"')


def parse_vdf(text: str) -> Dict[str, Any]:
    """Минимальный парсер Valve VDF/ACF (ключи, строки, вложенные объекты)."""
    tokens: List[str] = []
    for match in _QUOTED.finditer(text):
        tokens.append(match.group(1) if match.group(1) is not None else match.group(2))

    position = 0

    def parse_object() -> Dict[str, Any]:
        nonlocal position
        result: Dict[str, Any] = {}
        while position < len(tokens):
            token = tokens[position]
            if token == "}":
                position += 1
                return result
            if token in ("{", "}"):
                position += 1
                continue
            key = token
            position += 1
            if position >= len(tokens):
                break
            value = tokens[position]
            if value == "{":
                position += 1
                result[key] = parse_object()
            else:
                position += 1
                result[key] = _unescape(value)
        return result

    while position < len(tokens) and tokens[position] != "{":
        position += 1
    if position < len(tokens):
        root_key = tokens[0] if position > 0 else ""
        position += 1
        parsed = parse_object()
        return {root_key: parsed} if root_key else parsed
    return {}


def find_steam_root() -> Optional[Path]:
    """Найти корень Steam: реестр → типовые папки."""
    candidates: List[Path] = []
    try:
        import winreg  # type: ignore[import-not-found]

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam") as key:
            value, _ = winreg.QueryValueEx(key, "SteamPath")
            if value:
                candidates.append(Path(str(value)))
    except Exception:
        pass

    for env in ("PROGRAMFILES(X86)", "PROGRAMFILES"):
        base = os.environ.get(env)
        if base:
            candidates.append(Path(base) / "Steam")
    candidates.append(Path.home() / "Steam")

    for candidate in candidates:
        if (candidate / "steamapps").is_dir():
            return candidate
    return None


def read_library_folders(steam_root: Path) -> List[Path]:
    libraries = [steam_root]
    vdf = steam_root / "steamapps" / "libraryfolders.vdf"
    if not vdf.is_file():
        return libraries
    try:
        data = parse_vdf(vdf.read_text(encoding="utf-8", errors="ignore"))
    except OSError:
        return libraries

    folder = data.get("libraryfolders") or data.get("LibraryFolders") or {}
    for value in folder.values():
        if isinstance(value, dict) and value.get("path"):
            path = Path(str(value["path"]))
            if path.is_dir() and path not in libraries:
                libraries.append(path)
    return libraries


def _read_manifest(path: Path) -> Optional[Dict[str, Any]]:
    try:
        data = parse_vdf(path.read_text(encoding="utf-8", errors="ignore"))
    except OSError:
        return None
    app_state = data.get("AppState") or data.get("appstate")
    if not isinstance(app_state, dict):
        return None
    try:
        appid = int(app_state.get("appid") or path.stem.split("_")[-1])
    except ValueError:
        return None
    name = str(app_state.get("name") or "").strip()
    installdir = str(app_state.get("installdir") or "").strip()
    if not name:
        return None
    return {"appid": appid, "name": name, "installdir": installdir}


def _title_variants(title: str) -> List[str]:
    clean = re.sub(r"[™®©]", "", title).strip()
    variants = [clean]
    variants.append(clean.replace(":", ""))
    variants.append(re.sub(r"\s+", " ", clean))
    variants.append(clean.replace("'", ""))
    return [item for item in dict.fromkeys(variants) if item]


def _iter_appdata_dirs() -> List[Path]:
    home = Path.home()
    roots = [
        home / "Documents" / "My Games",
        home / "Documents",
        home / "Saved Games",
    ]
    for env in ("LOCALAPPDATA", "APPDATA"):
        base = os.environ.get(env)
        if base:
            roots.append(Path(base))
            roots.append(Path(base) / "Low")
    return roots


def find_save_candidates(game: Dict[str, Any], steam_root: Path) -> List[str]:
    """Эвристики: userdata, Documents/My Games, Saved Games, AppData, папка игры."""
    appid = game["appid"]
    title = game["name"]
    candidates: List[str] = []

    if steam_root:
        userdata = steam_root / "userdata"
        if userdata.is_dir():
            for account in userdata.iterdir():
                remote = account / str(appid) / "remote"
                if remote.is_dir():
                    candidates.append(str(remote))

    for variant in _title_variants(title):
        for root in _iter_appdata_dirs():
            candidate = root / variant
            if candidate.is_dir():
                candidates.append(str(candidate))

    install = game.get("install_dir")
    if install:
        install_path = Path(install)
        for sub in ("saves", "save", "SaveGames", "SaveData", "userdata"):
            candidate = install_path / sub
            if candidate.is_dir():
                candidates.append(str(candidate))

    return list(dict.fromkeys(candidates))


def scan_steam_games(steam_root: Optional[Path] = None) -> List[Dict[str, Any]]:
    root = steam_root or find_steam_root()
    if not root:
        logger.info("Steam not found")
        return []

    games: Dict[int, Dict[str, Any]] = {}
    for library in read_library_folders(root):
        steamapps = library / "steamapps"
        if not steamapps.is_dir():
            continue
        for manifest in steamapps.glob("appmanifest_*.acf"):
            info = _read_manifest(manifest)
            if not info:
                continue
            install = steamapps / "common" / info["installdir"] if info["installdir"] else None
            if install and not install.is_dir():
                continue
            info["install_dir"] = str(install) if install else ""
            info["library"] = str(library)
            games[info["appid"]] = info

    result = []
    for info in games.values():
        paths = find_save_candidates(info, root)
        result.append({**info, "save_paths": paths})
    return sorted(result, key=lambda item: item["name"].lower())


def scan_running_games(processes: Iterable[Dict[str, Any]], games: List[Dict[str, Any]]) -> Dict[int, int]:
    """appid -> количество процессов, запущенных из папки установки игры."""
    installs = []
    for game in games:
        install = game.get("install_dir")
        if install:
            installs.append((game["appid"], os.path.normcase(os.path.abspath(install))))

    running: Dict[int, int] = {}
    for process in processes:
        exe = process.get("exe") or ""
        if not exe:
            continue
        exe_norm = os.path.normcase(os.path.abspath(exe))
        for appid, install in installs:
            if exe_norm.startswith(install + os.sep):
                running[appid] = running.get(appid, 0) + 1
                break
    return running
