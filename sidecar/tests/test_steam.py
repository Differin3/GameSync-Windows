import tempfile
import unittest
from pathlib import Path

from gamesync_core import steam


class VdfTest(unittest.TestCase):
    def test_parse_nested_vdf(self):
        text = '''
        "libraryfolders"
        {
            "0"
            {
                "path" "C:\\\\Games\\\\Steam"
            }
            "1"
            {
                "path" "D:\\\\SteamLibrary"
            }
        }
        '''
        data = steam.parse_vdf(text)
        self.assertEqual(data["libraryfolders"]["0"]["path"], r"C:\Games\Steam")
        self.assertEqual(data["libraryfolders"]["1"]["path"], r"D:\SteamLibrary")


class SteamScanTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        (self.root / "steamapps" / "common" / "TestGame" / "saves").mkdir(parents=True)
        (self.root / "steamapps" / "common" / "TestGame" / "saves" / "slot1.sav").write_text("save")
        (self.root / "steamapps" / "appmanifest_123.acf").write_text(
            '''
            "AppState"
            {
                "appid" "123"
                "name" "Test Game"
                "installdir" "TestGame"
            }
            ''',
            encoding="utf-8",
        )
        (self.root / "steamapps" / "libraryfolders.vdf").write_text(
            '''
            "libraryfolders"
            {
                "0"
                {
                    "path" "%s"
                }
            }
            ''' % str(self.root).replace("\\", "\\\\"),
            encoding="utf-8",
        )
        remote = self.root / "userdata" / "111" / "123" / "remote"
        remote.mkdir(parents=True)
        (remote / "profile.sav").write_text("remote")

    def tearDown(self):
        self._tmp.cleanup()

    def test_scan_finds_game_and_paths(self):
        games = steam.scan_steam_games(self.root)
        self.assertEqual(len(games), 1)
        game = games[0]
        self.assertEqual(game["appid"], 123)
        self.assertEqual(game["name"], "Test Game")
        joined = "|".join(game["save_paths"])
        self.assertIn("userdata", joined)
        self.assertIn("saves", joined)

    def test_scan_running_counts_processes(self):
        games = steam.scan_steam_games(self.root)
        exe = str(Path(games[0]["install_dir"]) / "TestGame.exe")
        running = steam.scan_running_games(
            [{"pid": 1, "exe": exe}, {"pid": 2, "exe": "C:\\\\Other\\\\app.exe"}],
            games,
        )
        self.assertEqual(running, {123: 1})


if __name__ == "__main__":
    unittest.main()
