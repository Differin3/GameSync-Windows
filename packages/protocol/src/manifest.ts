/**
 * Формат манифеста GameSync (v2), совместимый с Decky-плагином
 * GameSync PortProton. Архив: `.gamesync/manifest.json`.
 */
export const MANIFEST_VERSION = 2 as const;

export interface ManifestFile {
  sha256: string;
  size: number;
}

export interface ManifestV2 {
  version: number;
  game: string;
  /** ISO-8601, UTC. */
  created: string;
  files: Record<string, ManifestFile>;
  /** Необязательные поля; старые клиенты их игнорируют. */
  device?: string;
  appid?: number;
  platform?: string;
}

const SHA256_RE = /^[a-f0-9]{64}$/i;

export function isManifestFile(value: unknown): value is ManifestFile {
  if (!value || typeof value !== "object") return false;
  const file = value as Record<string, unknown>;
  return (
    typeof file.sha256 === "string" &&
    SHA256_RE.test(file.sha256) &&
    typeof file.size === "number" &&
    Number.isFinite(file.size) &&
    file.size >= 0
  );
}

export function isManifestV2(value: unknown): value is ManifestV2 {
  if (!value || typeof value !== "object") return false;
  const manifest = value as Record<string, unknown>;
  if (manifest.version !== MANIFEST_VERSION) return false;
  if (typeof manifest.game !== "string" || !manifest.game) return false;
  if (typeof manifest.created !== "string" || !manifest.created) return false;
  if (!manifest.files || typeof manifest.files !== "object") return false;
  return Object.values(manifest.files as Record<string, unknown>).every(isManifestFile);
}

export function parseManifest(value: unknown): ManifestV2 {
  if (!isManifestV2(value)) {
    throw new Error("Некорректный манифест GameSync v2");
  }
  return value;
}
