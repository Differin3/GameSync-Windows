import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from gamesync_core import steam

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
result = steam.parse_vdf(text)
Path("_debug_vdf_out.txt").write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
