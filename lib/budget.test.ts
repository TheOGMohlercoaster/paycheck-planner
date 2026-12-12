import { test } from "node:test";
import assert from "node:assert/strict";
import { occ, pd, simulate, dueRows, periodSummary, type Expense, type Settings } from "./budget.ts";

const S: Settings = { earners: [{ n: "A", a: 3300 }, { n: "B", a: 1470 }], payday: "2026-12-04", freq: 14, savings: 0, pct: 0 };
const mk = (o: Partial<Expense> & { id: string; name: string; amount: number }): Expense => ({ cat: "Other", freq: "monthly", day: 1, ...o });

test("monthly on the 31st falls on the last day of short months", () => {
  const d = occ(mk({ id: "a", name: "x", amount: 1, day: 31 }), pd("2027-02-20"), pd("2027-03-06"));
  assert.deepEqual(d.map(x => x.getDate()), [28]);
});
test("weekly items fall twice in a two-week period", () => {
  assert.equal(occ(mk({ id: "g", name: "g", amount: 1, freq: "weekly" }), pd("2026-12-04"), pd("2026-12-18")).length, 2);
});
test("period summary adds up and paid items count", () => {
  const E = [mk({ id: "m", name: "Mortgage", amount: 900, day: 5 }), mk({ id: "g", name: "Groceries", amount: 275, freq: "weekly" })];
  const P = { "2026-12-04": { start: "2026-12-04", paid: { "m|2026-12-05": "u1" }, amt: {}, saved: null } };
  const rows = dueRows(S, E, P, 0);
  const s = periodSummary(S, rows);
  assert.equal(s.tot, 1450); assert.equal(s.paid, 900); assert.equal(s.left, 3320); assert.equal(rows[0].by, "u1");
});
test("avalanche pays the highest APR first and rolls payments", () => {
  const E = [mk({ id: "low", name: "Low", amount: 50, cat: "Debt", bal: 1000, apr: 5, day: 10 }), mk({ id: "hi", name: "Hi", amount: 50, cat: "Debt", bal: 1000, apr: 25, day: 10 })];
  const sim = simulate({ ...S, earners: [{ n: "A", a: 600 }] }, E, {});
  assert.equal(sim.order[0].id, "hi");
  assert.ok(sim.order[0].off! < sim.order[1].off!);
  assert.ok(sim.order.every(d => d.off));
});
