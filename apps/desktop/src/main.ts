import { app, BrowserWindow, ipcMain, Menu, nativeImage, shell, Tray } from "electron";
import path from "node:path";
import { SidecarClient } from "./sidecar";

const sidecar = new SidecarClient();
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let hideHintShown = false;

function assetPath(name: string): string {
  return app.isPackaged
    ? path.join(app.getAppPath(), "assets", name)
    : path.join(__dirname, "..", "assets", name);
}

function showWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  mainWindow.show();
  mainWindow.focus();
}

function createTray(): void {
  if (tray) return;
  const image = nativeImage.createFromPath(assetPath("icon.png"));
  tray = new Tray(image.resize({ width: 16, height: 16 }));
  tray.setToolTip("GameSync");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Открыть GameSync", click: showWindow },
      {
        label: "Свернуть в трей",
        click: () => {
          mainWindow?.hide();
        },
      },
      { type: "separator" },
      {
        label: "Выход",
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ])
  );
  tray.on("double-click", showWindow);
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#0d1117",
    autoHideMenuBar: true,
    title: "GameSync",
    icon: assetPath("icon.png"),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  mainWindow.webContents.on("did-fail-load", (_event, code, description, url) => {
    console.error("[window] failed to load", code, description, url);
    const message = `UI не загрузился (${code}): ${description}`;
    void mainWindow?.loadURL(
      "data:text/html;charset=utf-8," +
        encodeURIComponent(
          `<body style="background:#0d1117;color:#e6edf3;font-family:Segoe UI,sans-serif;padding:40px">
             <h2>GameSync</h2><p>${message}</p>
             <p style="color:#8b949e">Попробуйте перезапустить приложение.</p>
           </body>`
        )
    );
  });

  mainWindow.on("close", (event) => {
    if (!quitting) {
      event.preventDefault();
      mainWindow?.hide();
      if (!hideHintShown) {
        hideHintShown = true;
        try {
          tray?.displayBalloon({
            title: "GameSync",
            content: "Свёрнуто в трей. Автосинхронизация продолжает работать.",
          });
        } catch {
          /* трей может не поддерживать balloon */
        }
      }
    }
  });

  const dev = process.env.GAMESYNC_DEV === "1";
  if (dev) {
    void mainWindow.loadURL("http://localhost:5173");
  } else if (app.isPackaged) {
    void mainWindow.loadFile(path.join(app.getAppPath(), "ui-dist", "index.html"));
  } else {
    void mainWindow.loadFile(path.join(__dirname, "../../ui/dist/index.html"));
  }
}

ipcMain.handle("sidecar:call", async (_event, payload: unknown) => {
  try {
    const request = (payload || {}) as { method?: string; params?: Record<string, unknown> };
    if (!request.method) throw new Error("Не указан метод ядра");
    const result = await sidecar.call(request.method, request.params || {});
    return { ok: true, result };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("app:info", () => ({
  version: app.getVersion(),
  platform: process.platform,
  packaged: app.isPackaged,
  resources: process.resourcesPath,
}));

ipcMain.handle("app:get-login", () => app.getLoginItemSettings().openAtLogin);

ipcMain.handle("app:set-login", (_event, enabled: unknown) => {
  app.setLoginItemSettings({
    openAtLogin: Boolean(enabled),
    path: process.execPath,
  });
  return app.getLoginItemSettings().openAtLogin;
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", showWindow);

  app.whenReady().then(() => {
    createWindow();
    createTray();
    sidecar.onEvent((event) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("sidecar:event", event);
      }
    });
    sidecar.start().catch((error) => {
      console.error("[sidecar] failed to start:", error);
    });

    app.on("activate", showWindow);
  });

  app.on("window-all-closed", () => {
    // Приложение живёт в трее и продолжает автосинхронизацию.
  });

  app.on("before-quit", () => {
    quitting = true;
    sidecar.stop();
  });
}
