import type { PeriodSummary } from "@water-meter/core";
import * as XLSX from "xlsx";
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { buildPeriodWorkbook, periodPdfHtml } from "./exportModel";

export async function exportPeriod(period: PeriodSummary, format: "xlsx" | "pdf") {
  if (!await Sharing.isAvailableAsync()) throw new Error("المشاركة غير متاحة على هذا الجهاز.");
  if (!FileSystem.cacheDirectory) throw new Error("مجلد التصدير غير متاح.");
  const date = period.date.replace(/[^0-9-]/g, "_");
  const target = FileSystem.cacheDirectory + `water-${date}-${Date.now()}.${format}`;
  if (format === "xlsx") {
    const base64 = XLSX.write(buildPeriodWorkbook(period), { type: "base64", bookType: "xlsx" });
    await FileSystem.writeAsStringAsync(target, base64, { encoding: FileSystem.EncodingType.Base64 });
  } else {
    const file = await Print.printToFileAsync({ html: periodPdfHtml(period), width: 595, height: 842 });
    await FileSystem.copyAsync({ from: file.uri, to: target });
  }
  await Sharing.shareAsync(target, {
    mimeType: format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    UTI: format === "pdf" ? "com.adobe.pdf" : "org.openxmlformats.spreadsheetml.sheet",
    dialogTitle: "حفظ أو مشاركة كشف الدورة"
  });
}
