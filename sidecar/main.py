"""GameSync Windows sidecar: JSON-RPC по stdin/stdout.

В MVP здесь только ping/info и контракт облака. Дальше сюда переносится
проверенное ядро из Decky-плагина (sync_engine, restore_engine, providers),
чтобы гарантировать совместимость архивов и облака.
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from gamesync_core.rpc import serve  # noqa: E402


def main() -> int:
    serve()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
