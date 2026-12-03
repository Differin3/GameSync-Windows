"""Ручной live-тест WebDAV (не входит в unittest discover по имени).

Запуск: python sidecar/tests/live_webdav_check.py http://127.0.0.1:8081/
"""

import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from gamesync_core import index, sync as sync_core  # noqa: E402
from gamesync_core.webdav_provider import WebDAVProvider  # noqa: E402


def main() -> int:
    url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8081/"
    work = Path(tempfile.mkdtemp(prefix="m1-webdav-"))
    saves = work / "saves"
    saves.mkdir()
    (saves / "slot1.sav").write_text("m1-progress")
    (saves / "game.log").write_text("log")
    index.BACKUPS_FILE = work / "backups.json"

    provider = WebDAVProvider(url, "", "")
    print("test:", provider.test_connection())
    result = sync_core.sync_game("M1Game", [str(saves)], max_versions=2, provider=provider)
    print("sync:", {k: result.get(k) for k in ("success", "size", "sha256", "remote_latest", "remote_version", "error")})
    print("root files:", provider.list_files("GameSync"))
    print("versions:", provider.list_files("GameSync/M1Game"))

    restore_dir = work / "restored" / "saves"
    restore_dir.mkdir(parents=True)
    restored = sync_core.restore_latest("M1Game", {"saves": str(restore_dir)}, provider=provider)
    print("restore:", {k: restored.get(k) for k in ("success", "files", "verified", "error")})
    slot = restore_dir / "slot1.sav"
    print("content:", slot.read_text() if slot.exists() else "MISSING")
    print("log excluded:", not (restore_dir / "game.log").exists())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
