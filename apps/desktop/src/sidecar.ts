import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import path from "node:path";
import { app } from "electron";

interface RpcResponse {
  id?: number;
  result?: unknown;
  error?: string;
  event?: string;
  payload?: unknown;
}

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * JSON-RPC поверх stdin/stdout Python-ядра.
 * В dev запускается `python sidecar/main.py`, в собранном виде — EXE.
 */
export class SidecarClient {
  private child: ChildProcessWithoutNullStreams | null = null;
  private buffer = "";
  private nextId = 1;
  private pending = new Map<number, PendingCall>();
  private listeners = new Set<(event: unknown) => void>();

  onEvent(listener: (event: unknown) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async start(): Promise<void> {
    if (this.child) return;

    const dev = !app.isPackaged;
    const command = dev ? process.env.GAMESYNC_PYTHON || "python" : path.join(process.resourcesPath, "sidecar", "gamesync-core.exe");
    const args = dev ? [path.resolve(__dirname, "../../../sidecar/main.py")] : [];

    this.child = spawn(command, args, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env: { ...process.env, GAMESYNC_SIDECAR: "1" },
    }) as ChildProcessWithoutNullStreams;

    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk: string) => this.onData(chunk));
    this.child.stderr.setEncoding("utf8");
    this.child.stderr.on("data", (chunk: string) => {
      console.error("[sidecar]", chunk.trim());
    });

    this.child.on("exit", (code) => {
      console.error(`[sidecar] exited with code ${code ?? "null"}`);
      this.child = null;
      for (const [, pending] of this.pending) {
        clearTimeout(pending.timer);
        pending.reject(new Error("Ядро синхронизации завершилось"));
      }
      this.pending.clear();
    });
  }

  async call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    await this.start();
    if (!this.child) throw new Error("Ядро синхронизации не запущено");

    const id = this.nextId++;
    const payload = JSON.stringify({ id, method, params }) + "\n";

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Таймаут вызова ${method}`));
      }, 30_000);
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer,
      });
      this.child!.stdin.write(payload);
    });
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    const lines = this.buffer.split("\n");
    this.buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const message = JSON.parse(trimmed) as RpcResponse;
        if (message.event) {
          for (const listener of this.listeners) {
            try {
              listener({ event: message.event, payload: message.payload });
            } catch (error) {
              console.error("[sidecar] event listener failed", error);
            }
          }
          continue;
        }
        if (typeof message.id !== "number") continue;
        const pending = this.pending.get(message.id);
        if (!pending) continue;
        this.pending.delete(message.id);
        clearTimeout(pending.timer);
        if (message.error) pending.reject(new Error(message.error));
        else pending.resolve(message.result);
      } catch (error) {
        console.error("[sidecar] bad JSON", trimmed, error);
      }
    }
  }

  stop(): void {
    this.child?.kill();
    this.child = null;
  }
}
