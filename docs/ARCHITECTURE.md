# Архитектура

## Компоненты

```
┌──────────────────────────────┐
│ React UI (renderer)          │
│  • игры, версии, настройки   │
└──────────────┬───────────────┘
               │ contextBridge
┌──────────────▼───────────────┐
│ Electron main (Node)         │
│  • окно, трей, автозапуск    │
│  • IPC-валидация             │
│  • процесс-вотчер            │
└──────────────┬───────────────┘
               │ JSON-RPC (stdin/stdout)
┌──────────────▼───────────────┐
│ Python sidecar               │
│  • архивы и манифест v2      │
│  • WebDAV/S3/FTP/SFTP        │
│  • SHA256, restore, карантин │
│  • локальный индекс версий   │
└──────────────────────────────┘
```

## Почему sidecar

Decky-плагин уже содержит проверенные `sync_engine`, `restore_engine`,
`integrity`, `quarantine` и провайдеры. Переписывание на TypeScript сразу
создаёт риск разойтись в формате архива/облака.

План:

1. **MVP** — sidecar с минимальным протоколом, затем перенос модулей ядра
   (vendor copy) и тесты совместимости на реальных архивах.
2. Когда формат стабилизирован — при желании переносим ядро на TypeScript,
   оставляя `packages/protocol` источником истины.

## Процессы и IPC

- Renderer не имеет доступа к Node (`contextIsolation: true`, `nodeIntegration: false`).
- `preload.ts` отдаёт только `window.gamesync.invoke(channel, payload)`.
- Main валидирует канал и проксирует вызовы sidecar:
  - `sidecar:call` `{ method, params }` → `{ ok, result | error }`.
- Sidecar общается построчным JSON: `{ "id", "method", "params" }` →
  `{ "id", "result" | "error" }`.

## Данные на диске

| Что | Где |
|---|---|
| Настройки, история | `%APPDATA%\GameSync\` |
| Пароли | Windows Credential Manager / DPAPI |
| Временные архивы | `%TEMP%\GameSync\` |
| Логи | `%APPDATA%\GameSync\logs\` |

## Жизненный цикл

1. Electron стартует sidecar (dev: `python sidecar/main.py`, prod: EXE из `resources`).
2. UI проверяет `ping` и показывает статус.
3. Вотчер процессов сообщает о старте/выходе игры.
4. Sidecar выполняет pull/backup/restore по контракту облака.
5. При выходе — страховка, синхронизация, уведомление.

## Этапы

| Этап | Содержание |
|---|---|
| M0 | Каркас, протокол, sidecar, CI (сейчас) |
| M1 | Перенос ядра, WebDAV, архивы и манифест |
| M2 | Steam: библиотеки, appid, пути сохранений |
| M3 | Автосинхронизация, pull, версии, restore |
| M4 | S3/FTP/SFTP, DPAPI, трей, автозапуск |
| M5 | Установщик, подпись, автообновление, бета |
