# GameSync for Windows

**Сохранения Steam-игр — в том же облаке, что и GameSync PortProton на Steam Deck.**

[![CI](https://img.shields.io/github/actions/workflow/status/Differin3/GameSync-Windows/windows.yml?label=CI)](https://github.com/Differin3/GameSync-Windows/actions)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

> Статус: **M3 готов**. Работают: WebDAV, архивы с манифестом v2, поиск
> Steam-игр, монитор запуска/выхода, автосинхронизация и pull, история версий,
> восстановление выбранной версии и удаление, сборка установщика.

### Что уже работает

- тест и сохранение WebDAV-хранилища;
- поиск Steam: `libraryfolders.vdf`, `appmanifest`, `userdata`, эвристики путей;
- ручная синхронизация папки сохранений в `GameSync/<Игра>.tar.gz` + версия;
- локальная история версий и SHA256;
- выбор версии и восстановление с проверкой хешей;
- удаление версии из облака и истории;
- монитор процессов: старт/выход игры;
- автосинхронизация после выхода и pull перед запуском;
- **не-Steam игры**: автопоиск ярлыков Steam и Epic Games + ручное добавление;
- **настройки как в плагине**: глобальные пути, лимит версий, автопоиск;
- **список из облака**: существующие бэкапы подгружаются и связываются с локальными путями;
- **статус подключения к облаку** в шапке (подключено / ошибка / не настроено);
- **трей**: закрытие окна сворачивает приложение, автосинхронизация продолжает работать;
- **автозапуск при входе в Windows** (по желанию);
- иконка приложения и установщика;
- установщик NSIS (`scripts/package.ps1`).

## Идея

- 🎮 Играете на ПК — сейвы уходят в облако.
- 🕹 Продолжаете на Steam Deck — GameSync PortProton подтягивает их перед запуском.
- 🔁 И наоборот: облачные сейвы с Deck доступны на Windows.

Формат облака **не меняется**: архив `.tar.gz`, внутри `.gamesync/manifest.json`
версии 2 — тот же, что создаёт Decky-плагин.

## Стек

| Слой | Технология |
|---|---|
| UI | React 19 + TypeScript + Vite |
| Оболочка | Electron |
| Ядро синхронизации | Python sidecar (JSON-RPC), совместимое с Decky-ядром |
| Упаковка | electron-builder (NSIS) + PyInstaller |

## Структура

```
apps/
  desktop/   Electron main/preload, lifecycle, sidecar-клиент
  ui/        React-интерфейс
packages/
  protocol/  Манифест v2, пути облака, JSON Schema, тесты
sidecar/
  gamesync_core/  Python-ядро (MVP: ping/info/contract)
docs/        Архитектура, контракт облака, маппинг игр, безопасность
scripts/     Сборка, копирование UI, сборка sidecar
```

## Быстрый старт (Windows)

```powershell
npm install
npm run build
node scripts/copy-ui.mjs
npm start            # запустить Electron
```

Режим разработки с горячей перезагрузкой UI:

```powershell
npm run dev:ui       # Vite на http://localhost:5173
npm run dev:desktop  # Electron, подхватывает dev-сервер
```

Проверки:

```powershell
npm run typecheck
python -m unittest discover -s sidecar/tests -v
```

Установщик:

```powershell
npm run build
scripts\build-sidecar.ps1
powershell -ExecutionPolicy Bypass -File scripts\package.ps1
```

Готовый файл: `release2\GameSync-Windows-Setup-0.1.0.exe`
(portable-версия: `release2\win-unpacked\GameSync.exe`).

## Документация

- [Архитектура](docs/ARCHITECTURE.md)
- [Контракт облака](docs/CLOUD-CONTRACT.md)
- [Сопоставление игр Deck ↔ Windows](docs/GAME-MAPPING.md)
- [Безопасность](docs/SECURITY.md)

## Совместимость

Windows-клиент обязан писать и читать те же облачные пути и манифест, что
Decky-плагин `GameSync PortProton`. Любое изменение формата — только с
обратной совместимостью и тестами round-trip.

## Лицензия

MIT.
