import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("gamesync", {
  invoke: (channel: string, payload?: unknown) => ipcRenderer.invoke(channel, payload),
  platform: process.platform,
  version: "0.1.0",
});
