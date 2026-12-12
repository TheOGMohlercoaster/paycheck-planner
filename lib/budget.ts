// Pure budgeting logic: pay periods, what is due, savings suggestion, debt avalanche plan.
// No React or database code here, so it runs in the browser, on the server and in tests.

export type Freq = "monthly" | "paycheck" | "weekly" | "once";
export interface Expense {
  id: string; name: string; amount: number; cat: string; freq: Freq;
  day?: number | null; due_date?: string | null; bal?: number | null; apr?: number | null; bal_at?: string | null;
}
export interface Earner { n: string; a: number }
export interface Settings { earners: Earner[]; payday: string | null; freq: number; savings: number; pct: number }
export interface Period { start: string; paid: Record<string, string | boolean>; amt: Record<string, number>; saved: number | null }

export const CATS = ["Housing", "Debt", "Utilities", "Insurance", "Subscriptions", "Living", "Savings", "Other"];

export const r2 = (n: number) => Math.round(n * 100) / 100;
export const pd = (s: string) => { const [a, b, c] = s.split("-").map(Number); return new Date(a, b - 1, c); };
export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const dn = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
export const add = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const today = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };
export const fmt = (n: number) => (n < 0 ? "-" : "") + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const f0 = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
export const md = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const my = (d: Date | null) => d ? d.toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "Not on track";

export const plen = (s: Settings) => (s.freq === 7 ? 7 : 14);
export const income = (s: Settings) => r2(s.earners.reduce((t, e) => t + (+e.a || 0), 0));
const anchor = (s: Settings) => pd(s.payday || iso(today()));
export const kFor = (s: Settings, d: Date) => Math.floor((dn(d) - dn(anchor(s))) / plen(s));
export const pStart = (s: Settings, k: number) => add(anchor(s), k * plen(s));

/** Dates an expense falls on in [start, end). */
export function occ(e: Expense, start: Date, end: Date): Date[] {
  if (e.freq === "paycheck") return [start];
  if (e.freq === "weekly") { const o: Date[] = []; for (let d = start; d < end; d = add(d, 7)) o.push(d); return o; }
  if (e.freq === "once") { const d = e.due_date ? pd(e.due_date) : null; return d && d >= start && d < end ? [d] : []; }
  const out: Date[] = []; let y = start.getFullYear(), m = start.getMonth();
  for (let i = 0; i < 3; i++) {
    const last = new Date(y, m + 1, 0).getDate(), d = new Date(y, m, Math.min(e.day || 1, last));
    if (d >= start && d < end) out.push(d);
    if (++m > 11) { m = 0; y++; }
  }
  return out;
}

export interface DueRow { key: string; e: Expense; d: Date; amt: number; ov: boolean; paid: boolean; by: string | null }
export const emptyPeriod = (start: string): Period => ({ start, paid: {}, amt: {}, saved: null });

export function suggestSavings(left: number, pct: number) { return left > 0 ? Math.floor(left * (pct || 0) / 100 / 5) * 5 : 0; }

export interface DebtLine { id: string; name: string; e: Expense; bal0: number; bal: number; apr: number; off: Date | null }
export interface Sim { order: DebtLine[]; alloc: Record<number, { id: string; name: string; amt: number; off: boolean }[]>; int: number; k0: number }

/** Avalanche plan: minimums on everything, each paycheck's extra (left after bills and savings) to the highest APR. */
export function simulate(s: Settings, E: Expense[], P: Record<string, Period>, bonus = 0): Sim {
  const debts: DebtLine[] = E.filter(e => e.cat === "Debt" && +(e.bal || 0) > 0)
    .map(e => ({ id: e.id, e, name: e.name, bal0: +e.bal!, bal: +e.bal!, apr: (+(e.apr || 0)) / 100, off: null }));
  const order = [...debts].sort((a, b) => b.apr - a.apr || a.bal - b.bal);
  const byId = Object.fromEntries(debts.map(d => [d.id, d]));
  const alloc: Sim["alloc"] = {}; const L = plen(s); const inc = income(s) + bonus;
  let k = kFor(s, today()), int = 0; const k0 = k;
  for (let n = 0; n < 780 && debts.some(d => d.bal > 0.005); n++, k++) {
    const st = pStart(s, k), end = add(st, L), p = P[iso(st)] || emptyPeriod(iso(st));
    let bills = 0;
    for (const e of E) for (const d of occ(e, st, end)) {
      if (byId[e.id] && byId[e.id].bal <= 0.005) continue;
      const key = e.id + "|" + iso(d); bills += key in p.amt ? +p.amt[key] : +e.amount;
    }
    const left = inc - bills;
    let extra = r2(left - (p.saved != null ? +p.saved : suggestSavings(left, s.pct)));
    for (let i = 0; i < L; i++) {
      const day = add(st, i);
      if (day.getDate() === 1) for (const d of debts) if (d.bal > 0.005) { const it = d.bal * d.apr / 12; d.bal += it; int += it; }
      if (i === 0) {
        const a: Sim["alloc"][number] = [];
        for (const d of order) {
          if (extra <= 0.005) break;
          if (d.bal > 0.005) { const x = Math.min(extra, d.bal); d.bal -= x; extra -= x; if (x >= 1) a.push({ id: d.id, name: d.name, amt: r2(x), off: d.bal <= 0.005 }); if (d.bal <= 0.005) d.off = day; }
        }
        if (a.length) alloc[k] = a;
      }
      for (const d of debts) if (d.bal > 0.005 && occ(d.e, day, add(day, 1)).length) { const x = Math.min(+d.e.amount, d.bal); d.bal -= x; if (d.bal <= 0.005) d.off = day; }
    }
  }
  return { order, alloc, int: r2(int), k0 };
}

/** Everything due in pay period k, minus debts the plan has already paid off. */
export function dueRows(s: Settings, E: Expense[], P: Record<string, Period>, k: number, sim?: Sim): DueRow[] {
  const st = pStart(s, k), end = add(st, plen(s)), p = P[iso(st)] || emptyPeriod(iso(st)), rows: DueRow[] = [];
  const off: Record<string, Date | null> = sim ? Object.fromEntries(sim.order.map(d => [d.id, d.off])) : {};
  for (const e of E) for (const d of occ(e, st, end)) {
    if (off[e.id] && d > off[e.id]!) continue;
    const key = e.id + "|" + iso(d), ov = key in p.amt;
    const pv = p.paid[key];
    rows.push({ key, e, d, amt: ov ? +p.amt[key] : +e.amount, ov, paid: !!pv, by: typeof pv === "string" ? pv : null });
  }
  const rank = (e: Expense) => (e.freq === "paycheck" ? 1 : e.freq === "weekly" ? 2 : 0);
  return rows.sort((a, b) => rank(a.e) - rank(b.e) || +a.d - +b.d || a.e.name.localeCompare(b.e.name));
}

export function periodSummary(s: Settings, rows: DueRow[]) {
  const inc = income(s), tot = r2(rows.reduce((t, r) => t + r.amt, 0)), paid = r2(rows.filter(r => r.paid).reduce((t, r) => t + r.amt, 0));
  return { inc, tot, paid, open: r2(tot - paid), left: r2(inc - tot) };
}

export const fv = (pm: number, yrs: number, rate = 0.07) => { const r = rate / 12, n = yrs * 12; return pm * ((1 + r) ** n - 1) / r; };
export const monthly = (e: Expense, L: number) => e.freq === "monthly" ? +e.amount : e.freq === "paycheck" ? +e.amount * (365 / L) / 12 : e.freq === "weekly" ? +e.amount * 52 / 12 : 0;

export const TIPS = [
  "Paying off a card at 20%+ interest works like earning a guaranteed 20%+ return. Few investments reliably beat that.",
  "Call each card company and ask for a lower interest rate. It takes ten minutes, and even a few points saves money while you pay it down.",
  "Keep putting something toward retirement. Time in the market does more of the work than any single big deposit.",
  "Use cash or debit for everyday spending while you pay the cards off, so the balances only go one direction: down.",
  "An emergency fund keeps a surprise bill off your credit cards. A common goal is 3 to 6 months of expenses.",
  "When a debt is gone, keep making its payment. Send it to the next debt on the list and the snowball gets bigger.",
  "Tax refund, bonus or side income? Sending even part of it to the top debt can cut months off the plan.",
  "Celebrate each payoff with something small. Seeing progress is what keeps a plan going.",
  "Update your balances when statements arrive. Watching the numbers drop is the best motivation there is.",
  "After the last debt, keep the habit: the same payments can build savings and investments instead.",
];

/** Plain-text snapshot of a household's budget, given to the AI assistant as context. */
export function contextFor(s: Settings, E: Expense[], P: Record<string, Period>): string {
  const sim = simulate(s, E, P), k = kFor(s, today()), L = plen(s);
  const lines: string[] = [];
  lines.push(`Today: ${iso(today())}. Paid every ${L === 7 ? "week" : "2 weeks"}. Take-home per paycheck: ${fmt(income(s))} (${s.earners.map(e => `${e.n} ${fmt(+e.a)}`).join(", ")}).`);
  lines.push(`Savings balance: ${fmt(r2((+s.savings || 0) + Object.values(P).reduce((t, p) => t + (+(p.saved || 0)), 0)))}. Savings suggestion setting: ${s.pct}% of what's left each check.`);
  const mo = r2(E.reduce((t, e) => t + monthly(e, L), 0));
  lines.push(`Monthly expenses total about ${fmt(mo)}. Expenses:`);
  for (const e of E) lines.push(`- ${e.name} [${e.cat}] ${fmt(+e.amount)} ${e.freq === "monthly" ? `monthly on day ${e.day}` : e.freq === "once" ? `one time on ${e.due_date}` : e.freq === "weekly" ? "every week" : "every paycheck"}${e.cat === "Debt" && e.bal ? `; balance ${fmt(+e.bal)} at ${e.apr}% APR${e.bal_at ? ` (as of ${e.bal_at})` : ""}` : ""}`);
  for (const kk of [k, k + 1]) {
    const rows = dueRows(s, E, P, kk, sim), sm = periodSummary(s, rows), st = pStart(s, kk);
    lines.push(`Pay period starting ${iso(st)}${kk === k ? " (current)" : " (next)"}: due ${fmt(sm.tot)}, paid so far ${fmt(sm.paid)}, still unpaid ${fmt(sm.open)}, left over ${fmt(sm.left)}.`);
    lines.push("  Unpaid: " + (rows.filter(r => !r.paid).map(r => `${r.e.name} ${fmt(r.amt)} (${iso(r.d)})`).join("; ") || "none"));
    const al = sim.alloc[kk]; if (al) lines.push("  Planned extra to debt: " + al.map(a => `${a.name} ${fmt(a.amt)}`).join("; "));
  }
  if (sim.order.length) {
    const last = sim.order.every(d => d.off) ? new Date(Math.max(...sim.order.map(d => +d.off!))) : null;
    lines.push(`Debt plan (avalanche, highest APR first): debt-free ${my(last)}, interest still to pay about ${fmt(sim.int)}.`);
    sim.order.forEach((d, i) => lines.push(`  ${i + 1}. ${d.name}: ${fmt(d.bal0)} at ${(d.apr * 100).toFixed(2)}%, minimum ${fmt(+d.e.amount)}, paid off ${my(d.off)}`));
  }
  return lines.join("\n");
}
