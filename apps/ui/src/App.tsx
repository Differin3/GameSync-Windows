import { useEffect, useState } from "react";
import { CLOUD_ROOT } from "@gamesync/protocol";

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

  useEffect(() => {
    void checkCore();
    void loadStorage();
    void loadGames();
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
        .split(";")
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
          <button className="primary" onClick={() => void checkCore()}>
            Проверить ядро
          </button>
        </header>

        {error && <p className="error">{error}</p>}

        {page === "games" && (
          <section className="grid">
            <article className="card wide">
              <h2>Синхронизировать игру вручную</h2>
              <p className="muted">
                Укажите название и папки сохранений (несколько путей — через «;»). Архив уйдёт в
                <span className="mono"> {CLOUD_ROOT}/&lt;Игра&gt;.tar.gz</span>.
              </p>
              <div className="form">
                <input
                  className="input"
                  placeholder="Название игры, например Darksiders2"
                  value={gameName}
                  onChange={(e) => setGameName(e.target.value)}
                />
                <input
                  className="input"
                  placeholder="C:\\Users\\...\\Documents\\My Games\\Game"
                  value={gamePath}
                  onChange={(e) => setGamePath(e.target.value)}
                />
                <button className="primary" onClick={() => void manualSync()} disabled={syncBusy || !gameName || !gamePath}>
                  {syncBusy ? "Синхронизация…" : "Синхронизировать"}
                </button>
              </div>
              {syncMessage && <p className={syncMessage.ok ? "ok" : "error"}>{syncMessage.text}</p>}
            </article>

            <article className="card wide">
              <div className="card-head">
                <h2>В облаке</h2>
                <button className="ghost" onClick={() => void loadGames()}>Обновить</button>
              </div>
              {games.length === 0 ? (
                <p className="muted">Пока пусто. Синхронизируйте первую игру.</p>
              ) : (
                <div className="list">
                  {games.map((game) => (
                    <div className="list-row" key={game.game}>
                      <div>
                        <div className="list-title">{game.game}</div>
                        <div className="muted">{game.paths?.join(" · ") || "—"}</div>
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
            </article>
          </section>
        )}

        {page === "settings" && (
          <section className="grid">
            <article className="card wide">
              <h2>WebDAV</h2>
              <p className="muted">
                Для Облака Mail.ru: URL <span className="mono">https://webdav.cloud.mail.ru/</span>,
                логин — полный адрес, пароль — пароль приложения.
              </p>
              <div className="form column">
                <input
                  className="input"
                  placeholder="https://webdav.cloud.mail.ru/"
                  value={storage.url}
                  onChange={(e) => setStorage({ ...storage, url: e.target.value })}
                />
                <input
                  className="input"
                  placeholder="Логин (email)"
                  value={storage.username}
                  onChange={(e) => setStorage({ ...storage, username: e.target.value })}
                />
                <input
                  className="input"
                  type="password"
                  placeholder="Пароль приложения"
                  value={storage.password}
                  onChange={(e) => setStorage({ ...storage, password: e.target.value })}
                />
                <div className="row-actions">
                  <button className="primary" onClick={() => void saveStorage()} disabled={storageBusy}>
                    Сохранить
                  </button>
                  <button className="ghost" onClick={() => void testStorage()} disabled={storageBusy}>
                    Проверить подключение
                  </button>
                </div>
              </div>
              {storageMessage && <p className={storageMessage.ok ? "ok" : "error"}>{storageMessage.text}</p>}
            </article>

            <article className="card">
              <h2>Ядро</h2>
              <dl className="meta">
                <dt>Версия</dt>
                <dd>{info?.version || "—"}</dd>
                <dt>Платформа</dt>
                <dd>{info?.platform || "—"}</dd>
                <dt>Python</dt>
                <dd>{info?.python || "—"}</dd>
                <dt>Конфиг</dt>
                <dd className="mono">{info?.config_dir || "%APPDATA%\\GameSync"}</dd>
              </dl>
            </article>

            <article className="card">
              <h2>Статус M1</h2>
              <ul className="checklist">
                <li className="done">WebDAV и тест подключения</li>
                <li className="done">Архив + манифест v2</li>
                <li className="done">Загрузка последней и версионной копии</li>
                <li className="done">Локальная история бэкапов</li>
                <li>Поиск игр Steam и путей</li>
                <li>Восстановление из UI</li>
              </ul>
            </article>
          </section>
        )}
      </main>
    </div>
  );
}
