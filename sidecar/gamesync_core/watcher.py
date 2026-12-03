"""Фоновый монитор запущенных Steam-игр (Windows)."""

from __future__ import annotations

import logging
import threading
import time
from typing import Any, Callable, Dict, List, Optional

from .steam import scan_running_games

logger = logging.getLogger(__name__)

Game = Dict[str, Any]


def collect_processes() -> List[Dict[str, Any]]:
    try:
        import psutil  # type: ignore[import-not-found]
    except Exception:
        return []

    result = []
    for process in psutil.process_iter(["pid", "name", "exe"]):
        try:
            info = process.info
            if info.get("exe"):
                result.append({"pid": info["pid"], "name": info.get("name"), "exe": info["exe"]})
        except Exception:
            continue
    return result


class GameWatcher(threading.Thread):
    def __init__(
        self,
        games_provider: Callable[[], List[Game]],
        on_start: Callable[[Game], None],
        on_exit: Callable[[Game], None],
        interval: float = 3.0,
    ):
        super().__init__(daemon=True, name="gamesync-watcher")
        self.games_provider = games_provider
        self.on_start = on_start
        self.on_exit = on_exit
        self.interval = interval
        self._stop = threading.Event()
        self._previous: Dict[int, int] = {}
        self._games: Dict[int, Game] = {}

    def stop(self) -> None:
        self._stop.set()

    def run(self) -> None:
        while not self._stop.is_set():
            try:
                games = self.games_provider()
                self._games = {game["appid"]: game for game in games}
                current = scan_running_games(collect_processes(), games)
                for appid in current:
                    if appid not in self._previous:
                        self._safe(self.on_start, self._games.get(appid))
                for appid in self._previous:
                    if appid not in current:
                        self._safe(self.on_exit, self._games.get(appid))
                self._previous = current
            except Exception as error:  # noqa: BLE001 - монитор не должен падать
                logger.warning(f"Watcher poll failed: {error}")
            self._stop.wait(self.interval)

    @staticmethod
    def _safe(callback: Optional[Callable[[Game], None]], game: Optional[Game]) -> None:
        if not game:
            return
        try:
            callback(game)
        except Exception as error:  # noqa: BLE001
            logger.warning(f"Watcher callback failed: {error}")
