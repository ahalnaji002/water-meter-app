import test from "node:test";
import assert from "node:assert/strict";
import { createInitialState, calculate, canClosePeriod, closePeriod, numberValue, restoreState, createSaveQueue, updateSavedPeriod, validatePeriod } from "../src/index.ts";

function fixture() {
  return { ...createInitialState(), readingDate: "2026-08-31", electricityPrevious: 3311,
    electricityCurrent: "3369", electricityPrice: "35", discount: "672",
    residents: [{ id: 1, name: "اختبار", previous: 0, current: "90.5879" }] };
}
test("invoice matches workbook and rolls over without mutating source", () => {
  const state = fixture(), result = calculate(state);
  assert.equal(result.electricityUsage, 58);
  assert.equal(result.netCost, 1358);
  assert.equal(canClosePeriod(state), null);
  const next = closePeriod(state);
  assert.equal(next.electricityPrevious, 3369);
  assert.equal(next.residents[0].previous, 90.5879);
  assert.equal(next.history[0].residents[0].amount, 1358);
  assert.equal(state.history.length, 0);
});
test("decimal drafts and Arabic digits parse without altering input", () => {
  assert.equal(numberValue("35."), 35);
  assert.equal(numberValue("٣٥٫٥"), 35.5);
  for (const value of ["", " ", "abc", "Infinity", "-2", "1e4", "."]) assert.ok(Number.isNaN(numberValue(value)));
});
test("reject invalid price, discount, date and readings", () => {
  for (const override of [
    { electricityPrice: 0 }, { electricityPrice: -1 }, { discount: -1 }, { discount: 3000 },
    { electricityCurrent: "abc" }, { electricityCurrent: "" }, { electricityCurrent: "3000" },
    { readingDate: "2026-02-30" }, { readingDate: "" },
    { residents: [{ id: 1, name: "اختبار", previous: 5, current: "bad" }] }
  ]) assert.ok(canClosePeriod({ ...fixture(), ...override }));
});
test("rounded allocations reconcile", () => {
  const state = { ...fixture(), electricityPrevious: 0, electricityCurrent: "1", electricityPrice: "1", discount: "0",
    residents: [1,2,3].map(id => ({ id, name: String(id), previous: 0, current: "1" })) };
  assert.equal(Math.round(calculate(state).rows.reduce((sum, r) => sum + r.amount, 0) * 100), 100);
});
test("saved period edits recalculate totals without changing the current draft", () => {
  const current = closePeriod(fixture());
  const originalDraftPrevious = current.electricityPrevious;
  const period = {
    ...current.history[0],
    discount: 0,
    residents: current.history[0].residents.map(row => ({ ...row, current: 100 }))
  };
  const updated = updateSavedPeriod(current, period);
  assert.equal(updated.history[0].netCost, 2030);
  assert.equal(updated.history[0].waterUsage, 100);
  assert.equal(updated.electricityPrevious, originalDraftPrevious);
  assert.equal(validatePeriod({ ...period, electricityCurrent: 3000 }), "قراءة الكهرباء الحالية أقل من السابقة.");
  assert.throws(() => updateSavedPeriod(current, { ...period, id: "missing" }));
});
test("legacy summaries preserved and identified without invented readings", () => {
  const summary = { date: "2026-08-31", netCost: 1358, waterUsage: 90.5879 };
  const restored = restoreState(JSON.stringify({ ...fixture(), history: [summary] }));
  assert.ok(restored.history[0].id);
  assert.equal(restored.history[0].legacy, true);
  assert.deepEqual(restored.history[0].residents, []);
  assert.equal(restored.history[0].electricityPrevious, undefined);
  assert.throws(() => restoreState("{"));
  assert.throws(() => restoreState('{"residents":null}'));
});
test("save queue serializes snapshots and recovers after failure", async () => {
  const writes = [];
  let rejectFirst;
  const queue = createSaveQueue(value => {
    writes.push(JSON.parse(value).discount);
    if (writes.length === 1) return new Promise((_, reject) => { rejectFirst = reject; });
    return Promise.resolve();
  });
  const draft = fixture();
  const first = queue(draft);
  const rejection = assert.rejects(first);
  draft.discount = "10";
  const second = queue(draft);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(writes, ["672"]);
  rejectFirst(new Error("storage full"));
  await rejection;
  await second;
  assert.deepEqual(writes, ["672", "10"]);
});
