import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from gamesync_core import index, restore_engine, sync_engine, sync as sync_core


class FakeProvider:
    def __init__(self):
        self.uploads = []
        self.deleted = []

    def upload_file(self, file_path, remote_dir=None, remote_name=None):
        remote = f"{remote_dir}/{remote_name}"
        self.uploads.append(remote)
        return remote

    def list_files(self, folder_name="GameSync"):
        return []

    def delete_file(self, file_id):
        self.deleted.append(file_id)
        return True

    def download_file(self, file_id, save_path):
        return False


class RoundTripTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.saves = self.root / "saves"
        self.saves.mkdir()
        (self.saves / "slot1.sav").write_text("progress-1")
        (self.saves / "slot2.sav").write_text("progress-2")
        (self.saves / "game.log").write_text("log")

    def tearDown(self):
        self._tmp.cleanup()

    def test_archive_manifest_and_restore(self):
        archive = sync_engine.create_backup("TestGame", [str(self.saves)], output_dir=str(self.root))
        self.assertIsNotNone(archive)
        manifest = restore_engine.read_manifest(archive)
        self.assertEqual(manifest["version"], 2)
        self.assertEqual(manifest["game"], "TestGame")
        self.assertIn("slot1.sav", " ".join(manifest["files"]))
        self.assertNotIn("game.log", " ".join(manifest["files"]))

        destination = self.root / "restored" / "saves"
        destination.mkdir(parents=True)
        rewritten = dict(manifest)
        rewritten["paths"] = [
            {**item, "path": str(destination)} for item in manifest["paths"]
        ]
        result = restore_engine.restore_archive(
            archive, rewritten, allowed_root=self.root / "restored", remove_extra=False
        )
        self.assertEqual((destination / "slot1.sav").read_text(), "progress-1")
        self.assertEqual(result["verified"], 2)

    def test_sync_game_uploads_latest_and_version(self):
        provider = FakeProvider()
        backups_file = self.root / "backups.json"
        with patch.object(index, "BACKUPS_FILE", backups_file):
            result = sync_core.sync_game(
                "TestGame", [str(self.saves)], max_versions=1, provider=provider
            )
        self.assertTrue(result["success"], result)
        self.assertEqual(len(provider.uploads), 2)
        self.assertTrue(provider.uploads[0].endswith("GameSync/TestGame.tar.gz"))
        self.assertIn("GameSync/TestGame/backup-", provider.uploads[1])
        self.assertGreater(result["size"], 0)
        self.assertEqual(len(result["sha256"]), 64)


if __name__ == "__main__":
    unittest.main()
