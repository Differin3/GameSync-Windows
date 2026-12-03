import { useEffect, useState } from "react";
import { CLOUD_ROOT, latestArchivePath } from "@gamesync/protocol";

interface CoreInfo {
  version?: string;
  platform?: string;
  python?: string;
  config_dir?: string;
}

type CoreStatus = "checking" | "online" | "offline";

export default function App() {
  const [status, setStatus] = useState<CoreStatus>("checking");
  const [info, setInfo] = useState<CoreInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const checkCore = async () => {
    setStatus("checking");
    setError(null);
    try {
      if (!window.gamesync) {
        throw new Error("Приложение запущено вне Electron — ядро недоступно");
      }
      const ping = await window.gamesync.invoke<{ pong: boolean }>("sidecar:call", { method: "ping" });
      if (!ping.ok) throw new Error(ping.error || "Ядро не ответило");
      const infoResponse = await window.gamesync.invoke<CoreInfo>("sidecar:call", { method: "info" });
      if (!infoResponse.ok) throw new Error(infoResponse.error || "Не удалось получить информацию о ядре");
      setInfo(infoResponse.result || null);
      setStatus("online");
    } catch (e) {
      setStatus("offline");
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    void checkCore();
  }, []);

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
          <button className="nav-item active">Игры</button>
          <button className="nav-item" disabled>Бэкапы</button>
          <button className="nav-item" disabled>Настройки</button>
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
            <h1>Сохранения под контролем</h1>
            <p>То же облако, что и на Steam Deck. Продолжайте игру на ПК без ручного копирования.</p>
          </div>
          <button className="primary" onClick={() => void checkCore()}>
            Проверить ядро
          </button>
        </header>

        <section className="grid">
          <article className="card">
            <h2>Ядро синхронизации</h2>
            <div className="row">
              <span className="status-dot" style={{ background: dotColor }} />
              <span>{status === "online" ? "Работает" : status === "checking" ? "Запускается…" : "Нет связи"}</span>
            </div>
            {error && <p className="error">{error}</p>}
            {info && (
              <dl className="meta">
                <dt>Версия</dt>
                <dd>{info.version || "—"}</dd>
                <dt>Платформа</dt>
                <dd>{info.platform || "—"}</dd>
                <dt>Python</dt>
                <dd>{info.python || "—"}</dd>
                <dt>Конфиг</dt>
                <dd className="mono">{info.config_dir || "%APPDATA%\\GameSync"}</dd>
              </dl>
            )}
          </article>

          <article className="card">
            <h2>Контракт облака</h2>
            <p>Совместимость с Decky-плагином GameSync PortProton:</p>
            <pre className="code">{`${CLOUD_ROOT}/<Игра>.tar.gz\n${latestArchivePath("Example Game")}`}</pre>
            <p className="muted">
              Версии: <span className="mono">GameSync/&lt;Игра&gt;/backup-YYYYMMDD-HHMMSS.tar.gz</span>
            </p>
          </article>

          <article className="card">
            <h2>Статус MVP</h2>
            <ul className="checklist">
              <li className="done">Каркас приложения и протокол манифеста</li>
              <li className="done">Python-ядро как sidecar</li>
              <li className="done">Контракт облака и документация</li>
              <li>Поиск игр Steam и путей сохранений</li>
              <li>WebDAV-синхронизация и история версий</li>
              <li>Восстановление и защита от гонок</li>
            </ul>
          </article>

          <article className="card">
            <h2>Пути</h2>
            <dl className="meta">
              <dt>Конфиг</dt>
              <dd className="mono">%APPDATA%\GameSync</dd>
              <dt>Ядро (dev)</dt>
              <dd className="mono">sidecar\main.py</dd>
              <dt>Ядро (prod)</dt>
              <dd className="mono">resources\sidecar\gamesync-core.exe</dd>
            </dl>
          </article>
        </section>
      </main>
    </div>
  );
}
