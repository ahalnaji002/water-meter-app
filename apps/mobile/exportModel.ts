import type { PeriodSummary } from "@water-meter/core";
import * as XLSX from "xlsx";

export const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const display = (value: unknown, digits = 2) => typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) : "غير متاح";
export function summaryRows(period: PeriodSummary): (string | number)[][] {
  const n = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : "غير متاح";
  return [
    ["تاريخ الدورة", period.date],
    ["قراءة الكهرباء السابقة", n(period.electricityPrevious)],
    ["قراءة الكهرباء الحالية", n(period.electricityCurrent)],
    ["استهلاك الكهرباء (كيلو)", n(period.electricityUsage)],
    ["سعر كيلو الكهرباء (شيكل)", n(period.price)],
    ["التكلفة قبل الخصم (شيكل)", n(period.grossCost)],
    ["الخصم (شيكل)", n(period.discount)],
    ["المبلغ بعد الخصم (شيكل)", n(period.netCost)],
    ["استهلاك المياه (كوب)", n(period.waterUsage)],
    ["سعر كوب الماء (شيكل)", n(period.cupPrice)]
  ];
}
const headers = ["م", "الاسم", "القراءة السابقة", "القراءة الحالية", "الاستهلاك (كوب)", "المبلغ (شيكل)"];
const legacyNote = "دورة قديمة: تفاصيل العدادات غير محفوظة؛ يحتوي التصدير على الملخص المتاح فقط.";
export function buildPeriodWorkbook(period: PeriodSummary) {
  const workbook = XLSX.utils.book_new();
  const summary = XLSX.utils.aoa_to_sheet([["كشف توزيع المياه"], ...summaryRows(period), ["ملاحظة", period.legacy ? legacyNote : "نسخة من الدورة المحفوظة؛ المبالغ تشمل تسوية التقريب."]]);
  summary["!cols"] = [{ wch: 38 }, { wch: 65 }];
  XLSX.utils.book_append_sheet(workbook, summary, "ملخص الدورة");
  if (!period.legacy) {
    const rows = period.residents.map((r, i) => [i + 1, r.name, r.previous, r.current, r.usage, r.amount]);
    const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows, ["", "الإجمالي", "", "", period.waterUsage, period.netCost]]);
    sheet["!cols"] = [{ wch: 5 }, { wch: 30 }, { wch: 19 }, { wch: 19 }, { wch: 19 }, { wch: 19 }];
    sheet["!autofilter"] = { ref: `A1:F${rows.length + 1}` };
    for (let row = 2; row <= rows.length + 2; row++) {
      for (const col of ["C", "D", "E", "F"]) {
        const cell = sheet[`${col}${row}`];
        if (cell?.t === "n") cell.z = col === "F" ? "0.00" : "0.0000";
      }
    }
    XLSX.utils.book_append_sheet(workbook, sheet, "المشتركين");
  }
  workbook.Workbook = { Views: [{ RTL: true }] };
  return workbook;
}
export function periodPdfHtml(period: PeriodSummary): string {
  const summary = summaryRows(period).map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(typeof value === "number" ? display(value, label === "سعر كوب الماء (شيكل)" ? 4 : 2) : value)}</td></tr>`).join("");
  const details = period.legacy ? `<p>${legacyNote}</p>` : `<h2>قراءات المشتركين</h2><table class="residents"><thead><tr>${headers.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${period.residents.map((r, i) => `<tr><td>${i+1}</td><td class="name">${escapeHtml(r.name)}</td><td>${display(r.previous,4)}</td><td>${display(r.current,4)}</td><td>${display(r.usage,4)}</td><td>${display(r.amount)}</td></tr>`).join("")}<tr class="total"><th colspan="4">الإجمالي</th><td>${display(period.waterUsage,4)}</td><td>${display(period.netCost)}</td></tr></tbody></table>`;
  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>
  @page { size:A4; margin:14mm; } body { font-family:Arial,sans-serif; color:#17332d; font-size:11px; direction:rtl; }
  h1 { font-size:23px; margin:0 0 8px; } h2 { font-size:16px; margin:18px 0 8px; }
  table { width:100%; border-collapse:collapse; table-layout:fixed; } th,td { border:1px solid #dbe7e3; padding:7px 5px; text-align:right; overflow-wrap:anywhere; }
  th { background:#edf5f2; } .summary { width:80%; margin-bottom:16px; } .summary th { width:65%; }
  .residents th:first-child { width:4%; } .residents th:nth-child(2) { width:27%; }
  thead { display:table-header-group; } tr { break-inside:avoid; page-break-inside:avoid; } .total { font-weight:bold; background:#edf5f2; }
  .note { color:#576e67; margin-top:14px; } </style></head><body><h1>كشف توزيع المياه</h1>
  <p>الدورة: ${escapeHtml(period.date)}</p><table class="summary">${summary}</table>${details}
  <p class="note">جميع المبالغ بالشيكل. نسخة من البيانات المحفوظة؛ مبالغ المشتركين تشمل تسوية فرق التقريب.</p></body></html>`;
}
