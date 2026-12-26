import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { buildPeriodWorkbook, periodPdfHtml, summaryRows } from "./exportModel.ts";

const period = {
  id:"test", date:"2026-08-31", electricityPrevious:3311, electricityCurrent:3369,
  electricityUsage:58, price:35, discount:672, grossCost:2030, netCost:1358,
  waterUsage:90.5879, cupPrice:1358/90.5879,
  residents:[{ id:1, name:'=SUM(A1) <script>alert("x")</script>', previous:0,
    current:90.5879, usage:90.5879, amount:1358 }]
};
test("Excel export preserves snapshot numbers and treats names as text", () => {
  const workbook = buildPeriodWorkbook(period);
  assert.deepEqual(workbook.SheetNames, ["ملخص الدورة", "المشتركين"]);
  assert.equal(workbook.Sheets["المشتركين"].F2.v, 1358);
  assert.equal(workbook.Sheets["المشتركين"].F2.t, "n");
  assert.equal(workbook.Sheets["المشتركين"].B2.f, undefined);
  assert.equal(workbook.Sheets["المشتركين"].B2.t, "s");
  const encoded = XLSX.write(workbook, {type:"base64", bookType:"xlsx"});
  const restored = XLSX.read(encoded, {type:"base64"});
  assert.equal(restored.Sheets["المشتركين"].F2.v, 1358);
  assert.equal(restored.Sheets["المشتركين"].B2.v, period.residents[0].name);
});
test("PDF markup is RTL, escapes names and includes amounts", () => {
  const html = periodPdfHtml(period);
  assert.ok(html.startsWith("<!DOCTYPE html>"));
  assert.ok(html.includes('dir="rtl"'));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("1358.00"));
  assert.ok(html.includes("90.5879"));
});
test("legacy exports do not invent meter readings", () => {
  const legacy = { id:"old", date:"2026-01-01", netCost:20, waterUsage:2, residents:[], legacy:true };
  assert.equal(buildPeriodWorkbook(legacy).SheetNames.length, 1);
  assert.equal(summaryRows(legacy)[1][1], "غير متاح");
  assert.ok(periodPdfHtml(legacy).includes("دورة قديمة"));
});
