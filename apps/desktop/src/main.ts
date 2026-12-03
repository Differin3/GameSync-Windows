import { app, BrowserWindow, ipcMain, shell } from "electron";
import path from "node:path";
import { SidecarClient } from "./sidecar";

const sidecar = new SidecarClient();
let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#0d1117",
    autoHideMenuBar: true,
    title: "GameSync",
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

app.whenReady().then(() => {
  createWindow();
  sidecar.onEvent((event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("sidecar:event", event);
    }
  });
  sidecar.start().catch((error) => {
    console.error("[sidecar] failed to start:", error);
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  sidecar.stop();
});
