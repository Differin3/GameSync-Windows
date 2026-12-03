/** Пути в облаке, совместимые с Decky-плагином GameSync PortProton. */

export const CLOUD_ROOT = "GameSync";

/** Имя папки/архива: без слэшей и управляющих символов. */
export function safeGameName(name: string): string {
  const cleaned = (name || "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "unknown-game";
}

/** `GameSync/<Игра>.tar.gz` — последняя версия. */
export function latestArchivePath(game: string): string {
  return `${CLOUD_ROOT}/${safeGameName(game)}.tar.gz`;
}

/** `GameSync/<Игра>/backup-YYYYMMDD-HHMMSS.tar.gz` — версия. */
export function versionedArchivePath(game: string, timestamp: Date = new Date()): string {
  return `${CLOUD_ROOT}/${safeGameName(game)}/backup-${formatTimestamp(timestamp)}.tar.gz`;
}

export function formatTimestamp(timestamp: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return (
    `${timestamp.getUTCFullYear()}${pad(timestamp.getUTCMonth() + 1)}${pad(timestamp.getUTCDate())}-` +
    `${pad(timestamp.getUTCHours())}${pad(timestamp.getUTCMinutes())}${pad(timestamp.getUTCSeconds())}`
  );
}

export function gameFolder(game: string): string {
  return `${CLOUD_ROOT}/${safeGameName(game)}`;
}
