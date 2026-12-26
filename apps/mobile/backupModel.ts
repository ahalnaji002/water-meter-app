import type { AppState } from "@water-meter/core";
import { restoreState } from "@water-meter/core";
export const BACKUP_FORMAT = "water-meter-backup";
export const BACKUP_VERSION = 1;
export function createBackup(state: AppState, createdAt = new Date().toISOString()) {
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt, data: state }, null, 2);
}
export function parseBackup(raw: string): AppState {
  const envelope = JSON.parse(raw);
  if (!envelope || envelope.format !== BACKUP_FORMAT || envelope.version !== BACKUP_VERSION || typeof envelope.createdAt !== "string") throw new Error("هذا الملف ليس نسخة احتياطية صالحة للتطبيق.");
  return restoreState(JSON.stringify(envelope.data));
}
