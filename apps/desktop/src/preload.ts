import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("gamesync", {
  invoke: (channel: string, payload?: unknown) => ipcRenderer.invoke(channel, payload),
  onEvent: (callback: (event: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => callback(payload);
    ipcRenderer.on("sidecar:event", listener);
    return () => ipcRenderer.removeListener("sidecar:event", listener);
  },
  platform: process.platform,
  version: "0.1.0",
});
