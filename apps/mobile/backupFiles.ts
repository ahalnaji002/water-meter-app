import type { AppState } from "@water-meter/core";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { createBackup, parseBackup } from "./backupModel";
export async function shareBackup(state: AppState) {
  if (!await Sharing.isAvailableAsync()) throw new Error("المشاركة غير متاحة على هذا الجهاز.");
  if (!FileSystem.cacheDirectory) throw new Error("مجلد النسخ الاحتياطي غير متاح.");
  const file = `${FileSystem.cacheDirectory}water-meter-backup-${new Date().toISOString().slice(0, 10)}-${Date.now()}.json`;
  await FileSystem.writeAsStringAsync(file, createBackup(state), { encoding: FileSystem.EncodingType.UTF8 });
  await Sharing.shareAsync(file, { mimeType: "application/json", UTI: "public.json", dialogTitle: "حفظ النسخة الاحتياطية خارج التطبيق" });
}
export async function chooseBackup(): Promise<AppState | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/json", "text/plain", "application/octet-stream"], copyToCacheDirectory: true, multiple: false });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset?.uri) throw new Error("تعذر قراءة الملف المختار.");
  const raw = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.UTF8 });
  return parseBackup(raw);
}
