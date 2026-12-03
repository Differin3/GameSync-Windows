import unittest
from datetime import datetime, timezone
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from gamesync_core.protocol import (  # noqa: E402
    latest_archive_path,
    safe_game_name,
    versioned_archive_path,
)


class ProtocolTest(unittest.TestCase):
    def test_safe_name(self):
        self.assertEqual(safe_game_name('Bad/Name:*?"<>|'), "Bad_Name_______")
        self.assertEqual(safe_game_name("   "), "unknown-game")

    def test_latest_path(self):
        self.assertEqual(latest_archive_path("Rise of the Tomb Raider"), "GameSync/Rise of the Tomb Raider.tar.gz")

    def test_versioned_path(self):
        stamp = datetime(2026, 11, 18, 1, 2, 3, tzinfo=timezone.utc)
        self.assertEqual(
            versioned_archive_path("Darksiders2", stamp),
            "GameSync/Darksiders2/backup-20261118-010203.tar.gz",
        )


if __name__ == "__main__":
    unittest.main()
