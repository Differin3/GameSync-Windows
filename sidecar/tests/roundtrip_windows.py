"""Live round-trip: Windows -> cloud -> Deck и Deck -> Windows.

Запуск: python sidecar/tests/roundtrip_windows.py upload|restore_deck
"""

import hashlib
import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from gamesync_core import index, restore_engine, storage, sync as sync_core  # noqa: E402
from gamesync_core.config import load_storage  # noqa: E402
from gamesync_core.webdav_provider import WebDAVProvider  # noqa: E402


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def upload() -> None:
    work = Path(tempfile.mkdtemp(prefix="win-roundtrip-"))
    saves = work / "saves"
    saves.mkdir()
    payload = "windows->deck round-trip"
    (saves / "slot1.sav").write_text(payload)
    (saves / "debug.log").write_text("must be excluded")
    index.BACKUPS_FILE = work / "backups.json"

    provider = storage.build_provider()
    result = sync_core.sync_game("GameSyncRoundTrip", [str(saves)], max_versions=2, provider=provider)
    print(json.dumps({
        "success": result.get("success"),
        "size": result.get("size"),
        "sha256": result.get("sha256"),
        "remote": result.get("remote_version"),
        "payload_sha": sha(saves / "slot1.sav"),
        "log_excluded": not (saves / "debug.log").exists(),
    }, ensure_ascii=False))


def restore_deck() -> None:
    config = load_storage()
    provider = WebDAVProvider(config["url"], config.get("username"), config.get("password"))
    remote = "GameSync/Darksiders2.tar.gz"
    if not provider.find_file("Darksiders2.tar.gz", "GameSync"):
        print(json.dumps({"success": False, "error": "Darksiders2 not found in cloud"}))
        return
    work = Path(tempfile.mkdtemp(prefix="win-restore-deck-"))
    archive = work / "backup.tar.gz"
    if not provider.download_file(remote, str(archive)):
        print(json.dumps({"success": False, "error": "download failed"}))
        return
    manifest = restore_engine.read_manifest(str(archive))
    if not manifest:
        print(json.dumps({"success": False, "error": "no manifest"}))
        return
    target = work / "restored"
    target.mkdir()
    rewritten = dict(manifest)
    rewritten["paths"] = []
    for item in manifest["paths"]:
        destination = target / str(item.get("root") or "root")
        destination.mkdir(parents=True, exist_ok=True)
        rewritten["paths"].append({**item, "path": str(destination)})
    result = restore_engine.restore_archive(
        str(archive), rewritten, allowed_root=target, remove_extra=False
    )
    print(json.dumps({
        "success": not (result.get("mismatched") or []),
        "game": manifest.get("game"),
        "files": result.get("files"),
        "verified": result.get("verified"),
        "mismatched": result.get("mismatched"),
        "sample": sorted(p.name for p in target.rglob("*") if p.is_file())[:5],
    }, ensure_ascii=False))


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else "upload"
    upload() if command == "upload" else restore_deck()
