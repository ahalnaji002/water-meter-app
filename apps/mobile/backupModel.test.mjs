import test from "node:test";
import assert from "node:assert/strict";
import { createInitialState } from "@water-meter/core";
import { BACKUP_FORMAT, BACKUP_VERSION, createBackup, parseBackup } from "./backupModel.ts";

test("backup round-trip preserves current draft and complete history", () => {
  const state = { ...createInitialState(), electricityCurrent: "3400.", discount: "672",
    residents: [{ id: 1, name: "مشترك", previous: 10, current: "12.5" }],
    history: [{ id: "p1", date: "2026-08-31", electricityPrevious: 1, electricityCurrent: 2,
      electricityUsage: 1, price: 35, discount: 0, grossCost: 35, netCost: 35,
      waterUsage: 2, cupPrice: 17.5, residents: [{ id: 1, name: "مشترك", previous: 8, current: 10, usage: 2, amount: 35 }] }] };
  const raw = createBackup(state, "2026-09-02T12:00:00.000Z");
  const envelope = JSON.parse(raw);
  assert.equal(envelope.format, BACKUP_FORMAT);
  assert.equal(envelope.version, BACKUP_VERSION);
  const restored = parseBackup(raw);
  assert.deepEqual({ ...restored, history: restored.history.map(({ legacy, ...period }) => period) }, state);
  assert.equal(restored.history[0].legacy, false);
});
test("backup parser rejects arbitrary, corrupt and unsupported files", () => {
  assert.throws(() => parseBackup("{"));
  assert.throws(() => parseBackup(JSON.stringify({ format: "other", version: 1, createdAt: "x", data: {} })));
  assert.throws(() => parseBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 99, createdAt: "x", data: createInitialState() })));
  assert.throws(() => parseBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 1, createdAt: "x", data: { residents: null } })));
});
