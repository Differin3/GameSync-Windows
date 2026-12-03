export interface SidecarResult<T = unknown> {
  ok: boolean;
  result?: T;
  error?: string;
}

export interface GameSyncApi {
  invoke<T = unknown>(channel: string, payload?: unknown): Promise<SidecarResult<T>>;
  platform: string;
  version: string;
}

declare global {
  interface Window {
    gamesync?: GameSyncApi;
  }
}

export {};
