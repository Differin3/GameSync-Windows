import { useEffect, useState } from "react";

interface CoreInfo {
  version?: string;
  platform?: string;
  python?: string;
  config_dir?: string;
}

interface GameSummary {
  game: string;
  last_sync?: string;
  size?: number;
  versions?: number;
  paths?: string[];
}

interface SteamGame {
  appid: number;
  name: string;
  cloud_name: string;
  install_dir: string;
  save_paths: string[];
}

interface WatchSettings {
  auto_sync: boolean;
  pull_on_launch: boolean;
  scan_nonsteam: boolean;
  max_backup_versions: number;
  default_save_paths: string[];
}

interface NonSteamGame {
  source: string;
  name: string;
  exe: string;
  install_dir: string;
  save_paths: string[];
}

interface VersionEntry {
  remote: string;
  created: string;
  size: number;
  sha256?: string;
  kind?: string;
}

interface CloudGame {
  game: string;
  remote: string;
  size?: number;
  modified?: string;
}

interface ManualGame {
  key: string;
  name: string;
  cloud_name: string;
  paths: string[];
}

interface StorageStatus {
  configured: boolean;
  connected: boolean;
  provider: string;
  message?: string;
  error?: string;
}

function baseName(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts[parts.length - 1] || "saves";
}

interface StorageForm {
  url: string;
  username: string;
  password: string;
}

type CoreStatus = "checking" | "online" | "offline";
type Page = "games" | "settings";

async function call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  if (!window.gamesync) throw new Error("Приложение запущено вне Electron");
  const response = await window.gamesync.invoke<T>("sidecar:call", { method, params });
  if (!response.ok) throw new Error(response.error || "Ошибка ядра");
  return response.result as T;
}

function formatBytes(value?: number): string {
  if (!value || value <= 0) return "—";
  const units = ["Б", "КБ", "МБ", "ГБ"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${Math.round((value / 1024 ** index) * 10) / 10} ${units[index]}`;
}

function formatDate(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("ru-RU");
}

export default function App() {
  const [page, setPage] = useState<Page>("games");
  const [gamesTab, setGamesTab] = useState<"steam" | "cloud" | "backups" | "manual">("steam");
  const [status, setStatus] = useState<CoreStatus>("checking");
  const [info, setInfo] = useState<CoreInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [storage, setStorage] = useState<StorageForm>({ url: "", username: "", password: "" });
  const [storageMessage, setStorageMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);

  const [games, setGames] = useState<GameSummary[]>([]);
  const [gameName, setGameName] = useState("");
  const [gamePath, setGamePath] = useState("");
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMessage, setSyncMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const [steamGames, setSteamGames] = useState<SteamGame[]>([]);
  const [steamFound, setSteamFound] = useState<boolean | null>(null);
  const [steamBusy, setSteamBusy] = useState(false);
  const [watchSettings, setWatchSettings] = useState<WatchSettings>({
    auto_sync: false,
    pull_on_launch: false,
    scan_nonsteam: true,
    max_backup_versions: 10,
    default_save_paths: [],
  });
  const [nonsteamGames, setNonsteamGames] = useState<NonSteamGame[]>([]);
  const [newDefaultPath, setNewDefaultPath] = useState("");
  const [maxVersionsInput, setMaxVersionsInput] = useState("10");
  const [toast, setToast] = useState<string | null>(null);
  const [cloudGames, setCloudGames] = useState<CloudGame[]>([]);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [manualGames, setManualGames] = useState<ManualGame[]>([]);
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);
  const [autostart, setAutostart] = useState(false);

  const [selectedGame, setSelectedGame] = useState<string | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [versions, setVersions] = useState<VersionEntry[]>([]);
  const [versionBusy, setVersionBusy] = useState<string | null>(null);

  const [editAppid, setEditAppid] = useState<number | null>(null);
  const [editCloudName, setEditCloudName] = useState("");
  const [editPathsText, setEditPathsText] = useState("");

  const checkCore = async () => {
    setStatus("checking");
    setError(null);
    try {
      await call<{ pong: boolean }>("ping");
      setInfo(await call<CoreInfo>("info"));
      setStatus("online");
    } catch (e) {
      setStatus("offline");
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const loadStorage = async () => {
    try {
      const data = await call<{ storage: StorageForm }>("storage_get");
      setStorage({
        url: data.storage.url || "",
        username: data.storage.username || "",
        password: data.storage.password || "",
      });
    } catch {
      /* ядро ещё стартует — повторим при сохранении */
    }
  };

  const loadGames = async () => {
    try {
      const data = await call<{ games: GameSummary[] }>("list_games");
      setGames(data.games || []);
    } catch (e) {
      setSyncMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  const loadSteam = async () => {
    setSteamBusy(true);
    try {
      const data = await call<{ games: SteamGame[]; steam_found: boolean }>("steam_games");
      setSteamGames(data.games || []);
      setSteamFound(Boolean(data.steam_found));
    } catch (e) {
      setSyncMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSteamBusy(false);
    }
  };

  const loadCloudGames = async () => {
    setCloudLoading(true);
    try {
      const data = await call<{ success: boolean; games: CloudGame[]; error?: string }>("cloud_games");
      setCloudGames(data.games || []);
      if (!data.success) setToast(data.error || "Не удалось получить список облака");
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
    } finally {
      setCloudLoading(false);
    }
  };

  const loadManualGames = async () => {
    try {
      const data = await call<{ games: ManualGame[] }>("manual_games");
      setManualGames(data.games || []);
    } catch {
      /* ядро стартует */
    }
  };

  const loadNonSteam = async () => {
    try {
      const data = await call<{ success: boolean; games: NonSteamGame[]; disabled?: boolean }>("nonsteam_scan");
      setNonsteamGames(data.games || []);
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
    }
  };

  const addNonSteamGame = async (game: NonSteamGame) => {
    try {
      await call("manual_save", {
        name: game.name,
        cloud_name: game.name,
        paths: game.save_paths,
      });
      await loadManualGames();
      setToast(`Добавлено: ${game.name}`);
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
    }
  };

  const saveMaxVersions = async () => {
    const value = Math.max(1, Math.min(100, Number(maxVersionsInput) || 10));
    setMaxVersionsInput(String(value));
    await call("settings_set", { max_backup_versions: value });
    await loadWatchSettings();
  };

  const addDefaultPath = async () => {
    const path = newDefaultPath.trim();
    if (!path) return;
    const paths = [...watchSettings.default_save_paths, path];
    await call("settings_set", { default_save_paths: paths });
    setNewDefaultPath("");
    await loadWatchSettings();
  };

  const removeDefaultPath = async (path: string) => {
    const paths = watchSettings.default_save_paths.filter((item) => item !== path);
    await call("settings_set", { default_save_paths: paths });
    await loadWatchSettings();
  };

  const loadStorageStatus = async (force = false) => {
    try {
      const data = await call<StorageStatus>("storage_status", { force });
      setStorageStatus(data);
    } catch (e) {
      setStorageStatus({
        configured: false,
        connected: false,
        provider: "WebDAV",
        error: e instanceof Error ? e.message : String(e),
      });
    }
  };

  const saveManualGame = async () => {
    if (!gameName.trim()) {
      setSyncMessage({ ok: false, text: "Укажите название игры" });
      return;
    }
    const paths = gamePath
      .split(/\r?\n|;/)
      .map((item) => item.trim())
      .filter(Boolean);
    try {
      await call("manual_save", {
        name: gameName.trim(),
        cloud_name: gameName.trim(),
        paths,
      });
      setSyncMessage({ ok: true, text: "Игра добавлена в список" });
      await loadManualGames();
    } catch (e) {
      setSyncMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  const syncManualGame = async (game: ManualGame) => {
    if (game.paths.length === 0) {
      setToast("Сначала укажите пути в настройке игры");
      return;
    }
    setSyncBusy(true);
    try {
      const result = await call<{ success: boolean; error?: string; size?: number }>("sync_game", {
        game: game.cloud_name || game.name,
        paths: game.paths,
      });
      setToast(
        result.success
          ? `Сохранено: ${game.name} (${formatBytes(result.size)})`
          : `Ошибка: ${result.error || "неизвестно"}`
      );
      await loadGames();
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncBusy(false);
    }
  };

  const deleteManualGame = async (game: ManualGame) => {
    if (!window.confirm(`Удалить «${game.name}» из списка?`)) return;
    try {
      await call("manual_delete", { key: game.key });
      await loadManualGames();
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
    }
  };

  const syncSteamGame = async (game: SteamGame) => {
    setSyncBusy(true);
    setSyncMessage(null);
    try {
      const result = await call<{ success: boolean; error?: string; size?: number; sha256?: string }>("sync_game", {
        game: game.cloud_name || game.name,
        paths: game.save_paths,
      });
      if (result.success) {
        setSyncMessage({
          ok: true,
          text: `${game.name}: загружено ${formatBytes(result.size)} · SHA256 ${result.sha256?.slice(0, 12)}…`,
        });
        await loadGames();
      } else {
        setSyncMessage({ ok: false, text: `${game.name}: ${result.error || "ошибка синхронизации"}` });
      }
    } catch (e) {
      setSyncMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSyncBusy(false);
    }
  };

  const startEditGame = (game: SteamGame) => {
    setEditAppid(game.appid);
    setEditCloudName(game.cloud_name || game.name);
    setEditPathsText((game.save_paths || []).join("\n"));
  };

  const saveGamePaths = async () => {
    if (!editAppid) return;
    const paths = editPathsText
      .split(/\r?\n|;/)
      .map((item) => item.trim())
      .filter(Boolean);
    try {
      await call("game_set_paths", {
        appid: editAppid,
        paths,
        cloud_name: editCloudName.trim() || undefined,
      });
      setEditAppid(null);
      setToast("Пути сохранены");
      await loadSteam();
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
    }
  };

  const toggleAutostart = async (enabled: boolean) => {
    setAutostart(enabled);
    try {
      const applied = await window.gamesync?.invoke<boolean>("app:set-login", enabled);
      setAutostart(Boolean(applied));
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
      setAutostart(!enabled);
    }
  };

  const loadWatchSettings = async () => {
    try {
      const data = await call<{ settings: WatchSettings }>("settings_get");
      setWatchSettings({
        auto_sync: Boolean(data.settings.auto_sync),
        pull_on_launch: Boolean(data.settings.pull_on_launch),
        scan_nonsteam: data.settings.scan_nonsteam !== false,
        max_backup_versions: Number(data.settings.max_backup_versions || 10),
        default_save_paths: Array.isArray(data.settings.default_save_paths)
          ? data.settings.default_save_paths
          : [],
      });
      setMaxVersionsInput(String(data.settings.max_backup_versions || 10));
    } catch {
      /* ядро ещё стартует */
    }
  };

  const toggleWatch = async (key: keyof WatchSettings, value: boolean) => {
    setWatchSettings((prev) => ({ ...prev, [key]: value }));
    try {
      await call("settings_set", { [key]: value });
      if (key === "scan_nonsteam") await loadNonSteam();
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
      await loadWatchSettings();
    }
  };

  const openVersions = async (game: string, paths: string[] = []) => {
    setSelectedGame(game);
    setSelectedPaths(paths);
    setVersions([]);
    try {
      const data = await call<{ versions: VersionEntry[] }>("list_versions", { game });
      setVersions(data.versions || []);
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
    }
  };

  const restoreVersion = async (version: VersionEntry) => {
    if (!selectedGame) return;
    if (selectedPaths.length === 0) {
      setToast("Нет известных путей сохранений — сначала синхронизируйте игру");
      return;
    }
    setVersionBusy(version.remote);
    try {
      const targets = Object.fromEntries(selectedPaths.map((path) => [baseName(path), path]));
      const result = await call<{ success: boolean; files?: number; verified?: number; error?: string }>(
        "restore_version",
        {
          game: selectedGame,
          remote: version.remote,
          sha256: version.sha256,
          targets,
        }
      );
      setToast(
        result.success
          ? `Восстановлено ${result.files ?? 0} файлов (${result.verified ?? 0} проверено)`
          : `Ошибка восстановления: ${result.error || "неизвестно"}`
      );
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
    } finally {
      setVersionBusy(null);
    }
  };

  const deleteVersion = async (version: VersionEntry) => {
    if (!selectedGame) return;
    if (!window.confirm(`Удалить версию от ${formatDate(version.created)} из облака?`)) return;
    setVersionBusy(version.remote);
    try {
      const result = await call<{ success: boolean; error?: string }>("delete_version", {
        game: selectedGame,
        remote: version.remote,
      });
      setToast(result.success ? "Версия удалена" : `Не удалось удалить: ${result.error || "ошибка"}`);
      await openVersions(selectedGame, selectedPaths);
      await loadGames();
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
    } finally {
      setVersionBusy(null);
    }
  };

  useEffect(() => {
    void checkCore();
    void loadStorage();
    void loadGames();
    void loadSteam();
    void loadWatchSettings();
    void loadCloudGames();
    void loadManualGames();
    void loadNonSteam();
    void loadStorageStatus();
    if (window.gamesync) {
      window.gamesync
        .invoke<boolean>("app:get-login")
        .then((enabled) => setAutostart(Boolean(enabled)))
        .catch(() => {});
    }
    const timer = setInterval(() => void loadStorageStatus(true), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!window.gamesync?.onEvent) return;
    return window.gamesync.onEvent((raw: unknown) => {
      const event = raw as { event?: string; payload?: Record<string, unknown> } | null;
      const payload = event?.payload || {};
      const game = String(payload.game || "игра");
      if (event?.event === "auto_sync_done") {
        setToast(
          payload.success
            ? `Сохранено после выхода: ${game}`
            : `Ошибка автосинхронизации ${game}: ${payload.error || "неизвестно"}`
        );
        void loadGames();
      } else if (event?.event === "pull_done") {
        setToast(
          payload.success
            ? `Загружено перед запуском: ${game} (${payload.files || 0} файлов)`
            : `Pull пропущен/не удался: ${game} — ${payload.error || "нет бэкапа"}`
        );
      } else if (event?.event === "pull_started" || event?.event === "auto_sync_started") {
        setToast(`${event.event === "pull_started" ? "Загрузка" : "Сохранение"}: ${game}…`);
      }
    });
  }, []);

  const saveStorage = async () => {
    setStorageBusy(true);
    setStorageMessage(null);
    try {
      await call("storage_set", {
        url: storage.url.trim(),
        username: storage.username,
        password: storage.password,
      });
      setStorageMessage({ ok: true, text: "Настройки хранилища сохранены" });
    } catch (e) {
      setStorageMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setStorageBusy(false);
    }
  };

  const testStorage = async () => {
    setStorageBusy(true);
    setStorageMessage(null);
    try {
      await call("storage_set", {
        url: storage.url.trim(),
        username: storage.username,
        password: storage.password,
      });
      const result = await call<{ success: boolean; message?: string; error?: string }>("storage_test");
      setStorageMessage({
        ok: Boolean(result.success),
        text: result.success ? result.message || "Подключение успешно" : result.error || "Ошибка подключения",
      });
    } catch (e) {
      setStorageMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setStorageBusy(false);
    }
  };

  const manualSync = async () => {
    setSyncBusy(true);
    setSyncMessage(null);
    try {
      const paths = gamePath
        .split(/\r?\n|;/)
        .map((item) => item.trim())
        .filter(Boolean);
      const result = await call<{ success: boolean; error?: string; size?: number; sha256?: string }>("sync_game", {
        game: gameName.trim(),
        paths,
      });
      if (result.success) {
        setSyncMessage({
          ok: true,
          text: `Загружено в облако: ${formatBytes(result.size)} · SHA256 ${result.sha256?.slice(0, 12)}…`,
        });
        await loadGames();
      } else {
        setSyncMessage({ ok: false, text: result.error || "Ошибка синхронизации" });
      }
    } catch (e) {
      setSyncMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSyncBusy(false);
    }
  };

  const dotColor = status === "online" ? "#4ade80" : status === "checking" ? "#fbbf24" : "#f87171";

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">GS</div>
          <div>
            <div className="brand-title">GameSync</div>
            <div className="brand-sub">Windows</div>
          </div>
        </div>

        <nav className="nav">
          <button className={`nav-item ${page === "games" ? "active" : ""}`} onClick={() => setPage("games")}>
            Игры
          </button>
          <button className={`nav-item ${page === "settings" ? "active" : ""}`} onClick={() => setPage("settings")}>
            Хранилище
          </button>
        </nav>

        <div className="sidebar-footer">
          <span className="status-dot" style={{ background: dotColor }} />
          <span>
            {status === "online" ? "Ядро на связи" : status === "checking" ? "Проверка…" : "Ядро недоступно"}
          </span>
        </div>
      </aside>

      <main className="content">
        <header className="page-header">
          <div>
            <h1>{page === "games" ? "Игры" : "Хранилище"}</h1>
            <p>
              {page === "games"
                ? "Ручная синхронизация сохранений в облако, общее с GameSync PortProton."
                : "WebDAV-хранилище: то же, что используется на Steam Deck."}
            </p>
          </div>
          <div className="header-actions">
            <span
              className={`cloud-pill ${
                storageStatus?.connected ? "ok" : storageStatus?.configured ? "err" : "idle"
              }`}
              title={storageStatus?.error || storageStatus?.message || ""}
            >
              {storageStatus
                ? storageStatus.connected
                  ? "Облако: подключено"
                  : storageStatus.configured
                    ? "Облако: ошибка"
                    : "Облако: не настроено"
                : "Облако: проверка…"}
            </span>
            <button className="primary" onClick={() => void checkCore()}>
              Проверить ядро
            </button>
          </div>
        </header>

        {error && <p className="error">{error}</p>}
        {toast && <div className="toast">{toast}</div>}

        {page === "games" && (
          <section className="grid">
            <div className="segmented">
              <button
                className={`seg-btn ${gamesTab === "steam" ? "active" : ""}`}
                onClick={() => setGamesTab("steam")}
              >
                Steam
              </button>
              <button
                className={`seg-btn ${gamesTab === "cloud" ? "active" : ""}`}
                onClick={() => {
                  setGamesTab("cloud");
                  void loadCloudGames();
                }}
              >
                Облако
              </button>
              <button
                className={`seg-btn ${gamesTab === "backups" ? "active" : ""}`}
                onClick={() => setGamesTab("backups")}
              >
                Бэкапы
              </button>
              <button
                className={`seg-btn ${gamesTab === "manual" ? "active" : ""}`}
                onClick={() => setGamesTab("manual")}
              >
                Другие
              </button>
            </div>

            <article className="card wide" style={{ display: gamesTab === "steam" ? undefined : "none" }}>
              <div className="card-head">
                <h2>Steam</h2>
                <button className="ghost" onClick={() => void loadSteam()} disabled={steamBusy}>
                  {steamBusy ? "Поиск…" : "Найти игры"}
                </button>
              </div>

              <div className="form">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={watchSettings.auto_sync}
                    onChange={(e) => void toggleWatch("auto_sync", e.target.checked)}
                  />
                  Сохранять после выхода
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={watchSettings.pull_on_launch}
                    onChange={(e) => void toggleWatch("pull_on_launch", e.target.checked)}
                  />
                  Загружать перед запуском
                </label>
              </div>

              {steamFound === false && (
                <p className="muted">Steam не найден. Укажите игру и путь вручную ниже.</p>
              )}
              {steamGames.length > 0 && (
                <div className="list scroll-list">
                  {steamGames.map((game) => (
                    <div className="row-stack" key={game.appid}>
                      <div className="list-row">
                        <div>
                          <div className="list-title">
                            {game.name} <span className="muted">· appid {game.appid}</span>
                          </div>
                          <div className="muted path-preview" title={game.save_paths.join("\n")}>
                            {game.save_paths.length > 0
                              ? `${game.save_paths[0]}${game.save_paths.length > 1 ? ` · ещё ${game.save_paths.length - 1}` : ""}`
                              : "пути сохранений не найдены — добавьте вручную"}
                          </div>
                        </div>
                        <div className="row-actions">
                          <button className="ghost" onClick={() => startEditGame(game)}>
                            Настроить
                          </button>
                          <button
                            className="ghost"
                            onClick={() => void syncSteamGame(game)}
                            disabled={syncBusy || game.save_paths.length === 0}
                          >
                            Синхронизировать
                          </button>
                        </div>
                      </div>

                      {editAppid === game.appid && (
                        <div className="editor">
                          <label className="field">
                            <span>Имя в облаке</span>
                            <input
                              className="input"
                              value={editCloudName}
                              onChange={(e) => setEditCloudName(e.target.value)}
                            />
                          </label>
                          <label className="field">
                            <span>Пути сохранений — по одному в строке</span>
                            <textarea
                              className="input textarea"
                              value={editPathsText}
                              onChange={(e) => setEditPathsText(e.target.value)}
                              rows={3}
                            />
                          </label>
                          <div className="row-actions">
                            <button className="primary" onClick={() => void saveGamePaths()}>
                              Сохранить
                            </button>
                            <button className="ghost" onClick={() => setEditAppid(null)}>
                              Отмена
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {!steamBusy && steamGames.length === 0 && steamFound !== false && (
                <p className="muted">Игры не найдены. Нажмите «Найти игры».</p>
              )}
            </article>

            <article className="card wide" style={{ display: gamesTab === "cloud" ? undefined : "none" }}>
              <div className="card-head">
                <h2>Список из облака</h2>
                <button className="ghost" onClick={() => void loadCloudGames()} disabled={cloudLoading}>
                  {cloudLoading ? "Загрузка…" : "Обновить"}
                </button>
              </div>
              <p className="muted">Бэкапы, уже лежащие в облаке. Можно связать с локальной папкой.</p>
              {cloudGames.length === 0 ? (
                <p className="muted">{cloudLoading ? "Читаю облако…" : "В облаке пока нет сохранений."}</p>
              ) : (
                <div className="list scroll-list">
                  {cloudGames.map((game) => (
                    <div className="list-row" key={game.remote}>
                      <div>
                        <div className="list-title">{game.game}</div>
                        <div className="muted path-preview">
                          {formatBytes(game.size)} · {game.modified || "—"}
                        </div>
                      </div>
                      <button
                        className="ghost"
                        onClick={() => {
                          setGameName(game.game);
                          setGamePath("");
                          setGamesTab("manual");
                        }}
                      >
                        Добавить
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </article>

            <article className="card wide" style={{ display: gamesTab === "manual" ? undefined : "none" }}>
              <h2>Не-Steam игра</h2>
              <p className="muted">
                Добавьте игру вручную: название, пути сохранений и имя в облаке. После этого она
                появится в списке и будет доступна для синхронизации.
              </p>

              <div className="section-sub">Найдено автоматически</div>
              {nonsteamGames.length === 0 ? (
                <div className="row-actions">
                  <p className="muted">Ничего не найдено или автопоиск выключен.</p>
                  <button className="ghost" onClick={() => void loadNonSteam()}>
                    Искать
                  </button>
                </div>
              ) : (
                <div className="list">
                  {nonsteamGames.map((game) => (
                    <div className="list-row" key={`${game.source}:${game.name}`}>
                      <div>
                        <div className="list-title">
                          {game.name} <span className="muted">· {game.source}</span>
                        </div>
                        <div className="muted path-preview" title={game.save_paths.join("\n")}>
                          {game.save_paths.length > 0
                            ? game.save_paths.join(" · ")
                            : "пути не найдены — добавьте вручную"}
                        </div>
                      </div>
                      <button className="ghost" onClick={() => void addNonSteamGame(game)}>
                        Добавить
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="form column">
                <input
                  className="input"
                  placeholder="Название игры, например Darksiders2"
                  value={gameName}
                  onChange={(e) => setGameName(e.target.value)}
                />
                <textarea
                  className="input textarea"
                  placeholder={"Пути сохранений — по одному в строке:\nC:\\Users\\...\\Documents\\My Games\\Game"}
                  value={gamePath}
                  onChange={(e) => setGamePath(e.target.value)}
                  rows={3}
                />
              </div>
              <div className="row-actions">
                <button className="primary" onClick={() => void saveManualGame()}>
                  Добавить в список
                </button>
                <button
                  className="ghost"
                  onClick={() => void manualSync()}
                  disabled={syncBusy || !gameName || !gamePath}
                >
                  {syncBusy ? "Синхронизация…" : "Синхронизировать сейчас"}
                </button>
              </div>
              {syncMessage && <p className={syncMessage.ok ? "ok" : "error"}>{syncMessage.text}</p>}

              <div className="section-sub">Мои игры</div>
              {manualGames.length === 0 ? (
                <p className="muted">Пока нет добавленных игр.</p>
              ) : (
                <div className="list">
                  {manualGames.map((game) => (
                    <div className="list-row" key={game.key}>
                      <div>
                        <div className="list-title">{game.name}</div>
                        <div className="muted path-preview" title={game.paths.join("\n")}>
                          {game.paths.length > 0 ? game.paths.join(" · ") : "пути не заданы"}
                        </div>
                      </div>
                      <div className="row-actions">
                        <button className="ghost" onClick={() => void syncManualGame(game)} disabled={syncBusy}>
                          Синхронизировать
                        </button>
                        <button className="ghost" onClick={() => void deleteManualGame(game)}>
                          Удалить
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>

            <article className="card wide" style={{ display: gamesTab === "backups" ? undefined : "none" }}>
              <div className="card-head">
                <h2>В облаке</h2>
                <button className="ghost" onClick={() => void loadGames()}>Обновить</button>
              </div>
              {games.length === 0 ? (
                <p className="muted">Пока пусто. Синхронизируйте первую игру.</p>
              ) : (
                <div className="list scroll-list">
                  {games.map((game) => (
                    <div
                      className="list-row clickable"
                      key={game.game}
                      onClick={() => void openVersions(game.game, game.paths || [])}
                    >
                      <div>
                        <div className="list-title">{game.game}</div>
                        <div className="muted path-preview" title={(game.paths || []).join("\n")}>
                          {game.paths && game.paths.length > 0
                            ? `${game.paths[0]}${game.paths.length > 1 ? ` · ещё ${game.paths.length - 1}` : ""}`
                            : "—"}
                        </div>
                      </div>
                      <div className="list-meta">
                        <span>{formatDate(game.last_sync)}</span>
                        <span>{formatBytes(game.size)}</span>
                        <span>{game.versions ?? 0} версий</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {selectedGame && (
                <div className="versions">
                  <div className="card-head">
                    <h2>Версии: {selectedGame}</h2>
                    <button className="ghost" onClick={() => void openVersions(selectedGame, selectedPaths)}>
                      Обновить
                    </button>
                  </div>
                  {versions.length === 0 ? (
                    <p className="muted">Версий нет.</p>
                  ) : (
                    <div className="list">
                      {versions.map((version) => (
                        <div className="list-row" key={version.remote}>
                          <div>
                            <div className="list-title">{formatDate(version.created)}</div>
                            <div className="muted">
                              {formatBytes(version.size)} · {version.remote}
                            </div>
                          </div>
                          <div className="row-actions">
                            <button
                              className="primary"
                              onClick={() => void restoreVersion(version)}
                              disabled={versionBusy === version.remote}
                            >
                              {versionBusy === version.remote ? "…" : "Восстановить"}
                            </button>
                            <button
                              className="ghost"
                              onClick={() => void deleteVersion(version)}
                              disabled={versionBusy === version.remote}
                            >
                              Удалить
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </article>
          </section>
        )}

        {page === "settings" && (
          <section className="grid">
            <article className="card wide">
              <div className="card-head">
                <h2>Хранилище</h2>
                <span className="pill">WebDAV</span>
              </div>
              <p className="muted">
                Облако Mail.ru: логин — полный адрес почты, пароль —{" "}
                <b>пароль приложения</b> (не основной пароль). Для Яндекс Диска нужна подписка
                Яндекс 360.
              </p>
              <div className="field-grid">
                <label className="field full">
                  <span>URL WebDAV</span>
                  <input
                    className="input"
                    placeholder="https://webdav.cloud.mail.ru/"
                    value={storage.url}
                    onChange={(e) => setStorage({ ...storage, url: e.target.value })}
                  />
                </label>
                <label className="field">
                  <span>Логин</span>
                  <input
                    className="input"
                    placeholder="name@mail.ru"
                    value={storage.username}
                    onChange={(e) => setStorage({ ...storage, username: e.target.value })}
                  />
                </label>
                <label className="field">
                  <span>Пароль приложения</span>
                  <input
                    className="input"
                    type="password"
                    placeholder="••••••••"
                    value={storage.password}
                    onChange={(e) => setStorage({ ...storage, password: e.target.value })}
                  />
                </label>
              </div>
              <div className="row-actions">
                <button className="primary" onClick={() => void saveStorage()} disabled={storageBusy}>
                  Сохранить
                </button>
                <button className="ghost" onClick={() => void testStorage()} disabled={storageBusy}>
                  {storageBusy ? "Проверка…" : "Проверить подключение"}
                </button>
              </div>
              {storageMessage && <p className={storageMessage.ok ? "ok" : "error"}>{storageMessage.text}</p>}
            </article>

            <article className="card wide">
              <h2>Автопоиск и пути</h2>
              <div className="settings-col">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={watchSettings.scan_nonsteam}
                    onChange={(e) => void toggleWatch("scan_nonsteam", e.target.checked)}
                  />
                  Искать не-Steam игры (ярлыки Steam, Epic Games)
                </label>
              </div>

              <div className="section-sub">Глобальные пути сохранений</div>
              {watchSettings.default_save_paths.length === 0 ? (
                <p className="muted">Не добавлены.</p>
              ) : (
                <div className="list">
                  {watchSettings.default_save_paths.map((path) => (
                    <div className="list-row" key={path}>
                      <div className="muted mono path-preview">{path}</div>
                      <button className="ghost" onClick={() => void removeDefaultPath(path)}>
                        Удалить
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="form">
                <input
                  className="input"
                  placeholder="C:\\Games\\Saves"
                  value={newDefaultPath}
                  onChange={(e) => setNewDefaultPath(e.target.value)}
                />
                <button className="ghost" onClick={() => void addDefaultPath()}>
                  Добавить путь
                </button>
              </div>

              <div className="field">
                <span>Максимум версий в облаке</span>
                <div className="row-actions">
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={100}
                    value={maxVersionsInput}
                    onChange={(e) => setMaxVersionsInput(e.target.value)}
                    style={{ maxWidth: "120px" }}
                  />
                  <button className="ghost" onClick={() => void saveMaxVersions()}>
                    Сохранить
                  </button>
                </div>
              </div>
            </article>

            <article className="card">
              <h2>Синхронизация</h2>
              <div className="settings-col">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={watchSettings.auto_sync}
                    onChange={(e) => void toggleWatch("auto_sync", e.target.checked)}
                  />
                  Сохранять после выхода из игры
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={watchSettings.pull_on_launch}
                    onChange={(e) => void toggleWatch("pull_on_launch", e.target.checked)}
                  />
                  Загружать облачные сейвы перед запуском
                </label>
              </div>
              <p className="muted">Хранится до 10 версий, старые удаляются автоматически.</p>
            </article>

            <article className="card">
              <h2>О приложении</h2>
              <dl className="meta">
                <dt>Версия</dt>
                <dd>{info?.version || "—"}</dd>
                <dt>Платформа</dt>
                <dd>{info?.platform || "—"}</dd>
                <dt>Python</dt>
                <dd>{info?.python || "—"}</dd>
                <dt>Конфиг</dt>
                <dd className="mono">{info?.config_dir || "%APPDATA%\\GameSync"}</dd>
                <dt>Облако</dt>
                <dd className="mono">GameSync/&lt;Игра&gt;.tar.gz</dd>
              </dl>
              <div className="settings-col">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={autostart}
                    onChange={(e) => void toggleAutostart(e.target.checked)}
                  />
                  Запускать при входе в Windows
                </label>
                <p className="muted">Закрытие окна сворачивает приложение в трей.</p>
              </div>
            </article>
          </section>
        )}
      </main>
    </div>
  );
}
