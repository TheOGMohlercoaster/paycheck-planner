"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb } from "@/lib/supabase";
import * as B from "@/lib/budget";

type HH = { id: string; name: string; settings: B.Settings; invite_code: string };
type Member = { user_id: string; display_name: string; role: string };
type Tab = "period" | "expenses" | "debt" | "ask" | "setup";

const errText = (e: unknown) => (e && typeof e === "object" && "message" in e ? String((e as { message: string }).message) : "Something went wrong");

function Strip({ status }: { status?: string }) {
  return <header className="strip"><div className="wrap"><h1>Paycheck Planner</h1><small>{status}</small></div></header>;
}

export default function Planner() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [recovering, setRecovering] = useState(false);
  useEffect(() => {
    const s = sb();
    s.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = s.auth.onAuthStateChange((ev, ss) => { setSession(ss); if (ev === "PASSWORD_RECOVERY") setRecovering(true); });
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <Strip status="Loading…" />;
  if (recovering && session) return <NewPassword onDone={() => setRecovering(false)} />;
  if (!session) return <SignIn />;
  return <Home session={session} />;
}

/* ---------- sign in with email + password ---------- */
function SignIn() {
  const [mode, setMode] = useState<"in" | "up" | "forgot">("in");
  const [email, setEmail] = useState(""), [pw, setPw] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [note, setNote] = useState("");
  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(""); setNote("");
    const a = sb().auth, em = email.trim();
    if (mode === "in") {
      const { error } = await a.signInWithPassword({ email: em, password: pw });
      if (error) setErr(error.message === "Invalid login credentials" ? "That email and password don't match. Try again, or create an account." : error.message);
    } else if (mode === "up") {
      const { data, error } = await a.signUp({ email: em, password: pw });
      if (error) setErr(error.message);
      else if (!data.session) setNote("Check your email to confirm your account, then come back and sign in.");
    } else {
      const { error } = await a.resetPasswordForEmail(em, { redirectTo: window.location.origin });
      if (error) setErr(error.message); else setNote("If that email has an account, a reset link is on its way.");
    }
    setBusy(false);
  }
  return (<>
    <Strip />
    <div className="gate">
      <h2 style={{ fontSize: 32, margin: "0 0 8px" }}>Every paycheck, planned.</h2>
      <p className="note" style={{ marginBottom: 18 }}>See what to pay from each check, tick bills off together with your partner, and get a debt payoff plan with an AI assistant to answer money questions.</p>
      <div className="srow" style={{ marginBottom: 12 }}>
        <button className={"btn" + (mode === "in" ? "" : " ghost")} onClick={() => { setMode("in"); setErr(""); setNote(""); }}>Sign in</button>
        <button className={"btn" + (mode === "up" ? "" : " ghost")} onClick={() => { setMode("up"); setErr(""); setNote(""); }}>Create account</button>
      </div>
      <form className="card" onSubmit={go}>
        <label className="fld">Email<input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
        {mode !== "forgot" && <label className="fld">Password{mode === "up" ? " (at least 8 characters)" : ""}
          <input type="password" required minLength={mode === "up" ? 8 : 1} autoComplete={mode === "up" ? "new-password" : "current-password"} value={pw} onChange={e => setPw(e.target.value)} /></label>}
        <button className="btn" disabled={busy}>{busy ? "One moment…" : mode === "in" ? "Sign in" : mode === "up" ? "Create account" : "Email me a reset link"}</button>
        {mode === "in" && <button type="button" className="lk" onClick={() => { setMode("forgot"); setErr(""); }}>Forgot password?</button>}
        {mode === "forgot" && <button type="button" className="lk" onClick={() => setMode("in")}>Back to sign in</button>}
        {err && <p className="err">{err}</p>}
        {note && <p className="note" style={{ margin: 0 }}>{note}</p>}
      </form>
    </div>
  </>);
}

/* ---------- set a new password after a reset link ---------- */
function NewPassword({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const { error } = await sb().auth.updateUser({ password: pw });
    setBusy(false); if (error) setErr(error.message); else onDone();
  }
  return (<><Strip /><div className="gate"><form className="card" onSubmit={go}>
    <h2 style={{ margin: 0 }}>Choose a new password</h2>
    <label className="fld">New password (at least 8 characters)<input type="password" required minLength={8} autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></label>
    <button className="btn" disabled={busy}>Save password</button>{err && <p className="err">{err}</p>}
  </form></div></>);
}

/* ---------- create or join a household ---------- */
function Onboard({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<"create" | "join">("create"), [name, setName] = useState("Our budget"), [me, setMe] = useState(""), [code, setCode] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const { error } = mode === "create"
      ? await sb().rpc("create_household", { p_name: name, p_display_name: me.trim() })
      : await sb().rpc("join_household", { p_code: code, p_display_name: me.trim() });
    if (error) { setBusy(false); setErr(error.message); } else onDone();
  }
  return (<>
    <Strip />
    <div className="gate">
      <h2 style={{ fontSize: 28, margin: "0 0 14px" }}>Set up your budget</h2>
      <div className="srow" style={{ marginBottom: 12 }}>
        <button className={"btn" + (mode === "create" ? "" : " ghost")} onClick={() => setMode("create")}>Start a new budget</button>
        <button className={"btn" + (mode === "join" ? "" : " ghost")} onClick={() => setMode("join")}>Join my partner's</button>
      </div>
      <form className="card" onSubmit={go}>
        <label className="fld">Your first name<input required maxLength={40} value={me} onChange={e => setMe(e.target.value)} /></label>
        {mode === "create"
          ? <label className="fld">Budget name<input maxLength={40} value={name} onChange={e => setName(e.target.value)} /></label>
          : <label className="fld">Invite code from your partner<input required maxLength={12} value={code} onChange={e => setCode(e.target.value.toUpperCase())} style={{ letterSpacing: 2 }} /></label>}
        <button className="btn" disabled={busy}>{busy ? "One moment…" : mode === "create" ? "Create budget" : "Join budget"}</button>
        {err && <p className="err">{err}</p>}
        <p className="fine" style={{ margin: 0 }}>{mode === "create" ? "You'll get an invite code in Setup to share with your partner." : "Your partner finds the code in Setup."}</p>
      </form>
    </div>
  </>);
}

/* ---------- the app ---------- */
function Home({ session }: { session: Session }) {
  const uid = session.user.id;
  const [hh, setHH] = useState<HH | null | undefined>(undefined);
  const [members, setMembers] = useState<Member[]>([]);
  const [E, setE] = useState<B.Expense[]>([]);
  const [P, setP] = useState<Record<string, B.Period>>({});
  const [status, setStatus] = useState("Loading…");
  const [tab, setTab] = useState<Tab>("period");

  const loadAll = useCallback(async () => {
    const s = sb();
    const { data: m, error: me } = await s.from("household_members").select("household_id").eq("user_id", uid).order("joined_at", { ascending: true }).limit(1);
    if (me) { setStatus("Couldn't load your budget: " + me.message); return; }
    if (!m || !m.length) { setHH(null); setStatus(""); return; }
    const id = m[0].household_id as string;
    const [h, mm, ex, pe] = await Promise.all([
      s.from("households").select("id,name,settings,invite_code").eq("id", id).single(),
      s.from("household_members").select("user_id,display_name,role").eq("household_id", id),
      s.from("expenses").select("*").eq("household_id", id),
      s.from("periods").select("*").eq("household_id", id),
    ]);
    if (h.error) { setStatus("Couldn't load. Pull to refresh."); return; }
    setHH(h.data as HH); setMembers((mm.data || []) as Member[]);
    setE((ex.data || []).map(normExp)); setP(Object.fromEntries((pe.data || []).map(normPer).map(p => [p.start, p])));
    setStatus("Up to date");
  }, [uid]);

  useEffect(() => { loadAll(); }, [loadAll]);

  // Live updates from your partner's phone.
  useEffect(() => {
    if (!hh) return;
    const s = sb(), f = `household_id=eq.${hh.id}`;
    const reloadE = async () => { const { data } = await s.from("expenses").select("*").eq("household_id", hh.id); if (data) setE(data.map(normExp)); };
    const ch = s.channel("hh-" + hh.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "expenses", filter: f }, reloadE)
      .on("postgres_changes", { event: "*", schema: "public", table: "periods", filter: f }, (pl) => {
        const row = (pl.new && Object.keys(pl.new).length ? pl.new : null) as Record<string, unknown> | null;
        if (row) { const p = normPer(row); setP(prev => ({ ...prev, [p.start]: p })); }
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "households", filter: `id=eq.${hh.id}` }, (pl) => {
        const n = pl.new as HH; setHH(prev => prev ? { ...prev, name: n.name, settings: n.settings, invite_code: n.invite_code } : prev);
      })
      .subscribe();
    const onVis = () => { if (document.visibilityState === "visible") loadAll(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { s.removeChannel(ch); document.removeEventListener("visibilitychange", onVis); };
  }, [hh?.id, loadAll]); // eslint-disable-line react-hooks/exhaustive-deps

  if (hh === undefined) return <><Strip status={status} />{status.startsWith("Couldn't") && <div className="gate"><div className="card"><p style={{ margin: 0 }}>{status}</p><button className="btn" onClick={loadAll}>Try again</button></div></div>}</>;
  if (hh === null) return <Onboard onDone={loadAll} />;

  const S = withDefaults(hh.settings);
  const run = async (p: PromiseLike<{ error: unknown }>) => { setStatus("Saving…"); const { error } = await p; setStatus(error ? "Couldn't save: " + errText(error) : "Saved"); return !error; };
  const api = {
    uid, hh, S, E, P, members, run,
    setE, setP,
    async saveSettings(next: B.Settings) { setHH({ ...hh, settings: next }); await run(sb().from("households").update({ settings: next }).eq("id", hh.id)); },
    async upsertExpense(e: B.Expense) {
      const row = { ...e, household_id: hh.id, updated_at: new Date().toISOString() };
      setE(prev => [...prev.filter(x => x.id !== e.id), e]);
      await run(sb().from("expenses").upsert(row));
    },
    async deleteExpense(id: string) { setE(prev => prev.filter(x => x.id !== id)); await run(sb().from("expenses").delete().eq("id", id)); },
  };

  const tabs: [Tab, string][] = [["period", "Pay period"], ["expenses", "Expenses"], ["debt", "Debt plan"], ["ask", "Ask AI"], ["setup", "Setup"]];
  return (<>
    <Strip status={status} />
    <nav><div className="wrap">{tabs.map(([t, l]) => <button key={t} aria-current={tab === t} onClick={() => setTab(t)}>{l}</button>)}</div></nav>
    <main className="wrap">
      {tab === "period" && <PeriodView api={api} />}
      {tab === "expenses" && <ExpensesView api={api} />}
      {tab === "debt" && <DebtView api={api} />}
      {tab === "ask" && <AskView api={api} session={session} />}
      {tab === "setup" && <SetupView api={api} reload={loadAll} />}
    </main>
  </>);
}
type Api = {
  uid: string; hh: HH; S: B.Settings; E: B.Expense[]; P: Record<string, B.Period>; members: Member[];
  run: (p: PromiseLike<{ error: unknown }>) => Promise<boolean>;
  setE: React.Dispatch<React.SetStateAction<B.Expense[]>>; setP: React.Dispatch<React.SetStateAction<Record<string, B.Period>>>;
  saveSettings: (s: B.Settings) => Promise<void>; upsertExpense: (e: B.Expense) => Promise<void>; deleteExpense: (id: string) => Promise<void>;
};

function withDefaults(s: Partial<B.Settings> | null): B.Settings {
  return { earners: s?.earners?.length ? s.earners : [{ n: "Paycheck 1", a: 0 }], payday: s?.payday || B.iso(B.today()), freq: s?.freq === 7 ? 7 : 14, savings: +(s?.savings || 0), pct: s?.pct ?? 10 };
}
function normExp(e: Record<string, unknown>): B.Expense {
  return { id: String(e.id), name: String(e.name), amount: +(e.amount as number), cat: String(e.cat), freq: e.freq as B.Freq, day: (e.day as number) ?? null, due_date: (e.due_date as string) ?? null,
    bal: e.bal == null ? null : +(e.bal as number), apr: e.apr == null ? null : +(e.apr as number), bal_at: (e.bal_at as string) ?? null };
}
function normPer(p: Record<string, unknown>): B.Period {
  return { start: String(p.start), paid: (p.paid as Record<string, string>) || {}, amt: Object.fromEntries(Object.entries((p.amt as Record<string, number>) || {}).map(([k, v]) => [k, +v])), saved: p.saved == null ? null : +(p.saved as number) };
}
const useSim = (api: Api) => useMemo(() => B.simulate(api.S, api.E, api.P), [api.S, api.E, api.P]);

/* ---------- pay period ---------- */
function PeriodView({ api }: { api: Api }) {
  const { S, E, P, hh, members, uid } = api;
  const sim = useSim(api);
  const k0 = B.kFor(S, B.today());
  const [k, setK] = useState(k0);
  const [editKey, setEditKey] = useState<string | null>(null);
  const [savAmt, setSavAmt] = useState<string>("");
  const st = B.pStart(S, k), end = B.add(st, B.plen(S) - 1), sk = B.iso(st);
  const rows = B.dueRows(S, E, P, k, sim), sm = B.periodSummary(S, rows), p = P[sk] || B.emptyPeriod(sk);
  const sug = B.suggestSavings(sm.left, S.pct);
  useEffect(() => { setSavAmt(String(sug)); }, [sug, k]);
  const rel = k === k0 ? "This pay period" : k === k0 + 1 ? "Next pay period" : k < k0 ? "Past pay period" : "Upcoming";
  const who = (id: string | null) => !id ? "" : id === uid ? "you" : members.find(m => m.user_id === id)?.display_name || "your partner";
  const w = (v: number) => sm.inc > 0 ? Math.max(0, Math.min(100, v / sm.inc * 100)) : 0;
  const patch = (fn: (p: B.Period) => B.Period) => api.setP(prev => ({ ...prev, [sk]: fn(prev[sk] || B.emptyPeriod(sk)) }));

  async function toggle(key: string, paid: boolean) {
    patch(q => { const pp = { ...q.paid }; if (paid) pp[key] = uid; else delete pp[key]; return { ...q, paid: pp }; });
    await api.run(sb().rpc("set_paid", { hid: hh.id, p_start: sk, p_key: key, p_paid: paid }));
  }
  async function setAmt(key: string, v: number | null) {
    patch(q => { const a = { ...q.amt }; if (v == null) delete a[key]; else a[key] = v; return { ...q, amt: a }; });
    await api.run(sb().rpc("set_amt", { hid: hh.id, p_start: sk, p_key: key, p_amount: v }));
  }
  async function setSaved(v: number | null) {
    patch(q => ({ ...q, saved: v }));
    await api.run(sb().rpc("set_saved", { hid: hh.id, p_start: sk, p_amount: v }));
  }
  async function split(e: B.Expense) { await api.upsertExpense({ ...e, freq: "weekly", amount: B.r2(e.amount * 7 / B.plen(S)) }); }
  const savBal = B.r2(S.savings + Object.values(P).reduce((t, x) => t + (x.saved || 0), 0));
  const al = sim.alloc[k];

  return (<section>
    <div className="pnav">
      <button className="ib" aria-label="Previous pay period" onClick={() => setK(k - 1)}>‹</button>
      <b>Payday {B.md(st)}<small>{rel} · bills due {B.md(st)} – {B.md(end)}</small></b>
      <button className="ib" aria-label="Next pay period" onClick={() => setK(k + 1)}>›</button>
    </div>
    <div className="card">
      <div className="big"><div><div className="lab">{sm.open > 0 ? "Still to pay from this check" : "Everything due is paid"}</div><div className={"fig" + (sm.open > 0 ? "" : " done")}>{B.fmt(sm.open)}</div></div>
        <div className="lab">{rows.filter(r => !r.paid).length} of {rows.length} unpaid</div></div>
      <div className="bar" role="img" aria-label={`Paid ${B.fmt(sm.paid)}, unpaid ${B.fmt(sm.open)}, left ${B.fmt(sm.left)}`}><i style={{ width: w(sm.paid) + "%", background: "var(--co)" }} /><i style={{ width: w(sm.open) + "%", background: "var(--un)" }} /></div>
      <div className="key"><span><i style={{ background: "var(--co)" }} />Paid</span><span><i style={{ background: "var(--un)" }} />Unpaid</span><span><i style={{ background: "var(--line)" }} />Left over</span></div>
      <div className="stats"><div><b>{B.fmt(sm.inc)}</b><span>Paycheck</span></div><div><b>{B.fmt(sm.tot)}</b><span>Due this period</span></div><div><b>{B.fmt(sm.paid)}</b><span>Paid so far</span></div><div><b style={{ color: sm.left < 0 ? "var(--un)" : undefined }}>{B.fmt(sm.left)}</b><span>{sm.left < 0 ? "Short" : "Left over"}</span></div></div>
    </div>

    <h2>Pay from this check</h2>
    <ul className="list">
      {rows.length ? rows.map(r => (
        <li key={r.key} className={"row" + (r.paid ? " paid" : "")}>
          <button className="tick" aria-pressed={r.paid} aria-label={`${r.paid ? "Unmark" : "Mark"} ${r.e.name} paid`} onClick={() => toggle(r.key, !r.paid)}>{r.paid ? "✓" : ""}</button>
          <div className="nm"><span>{r.e.name}</span>
            <small>{r.e.freq === "paycheck" ? "Every paycheck" : r.e.freq === "weekly" ? "Week of " + B.md(r.d) : "Due " + B.md(r.d)}{r.ov ? " · changed for this check" : ""}{r.paid && r.by ? " · paid by " + who(r.by) : ""}</small>
            {r.e.freq === "paycheck" && B.plen(S) === 14 && <button className="lk" style={{ minHeight: 32, padding: 0 }} onClick={() => split(r.e)}>Split into 2 weeks</button>}
          </div>
          {editKey === r.key
            ? <input className="amt-in" type="number" inputMode="decimal" step="0.01" autoFocus defaultValue={r.amt}
                onKeyDown={ev => { if (ev.key === "Enter") (ev.target as HTMLInputElement).blur(); if (ev.key === "Escape") setEditKey(null); }}
                onBlur={ev => { const v = parseFloat(ev.target.value); setEditKey(null); if (!isNaN(v) && v >= 0) setAmt(r.key, B.r2(v) === B.r2(r.e.amount) ? null : B.r2(v)); }} />
            : <button className={"amt" + (r.ov ? " ov" : "")} aria-label="Change amount for this check" onClick={() => setEditKey(r.key)}>{B.fmt(r.amt)}</button>}
        </li>)) : <li className="empty">Nothing due this pay period. Add expenses on the Expenses tab.</li>}
    </ul>

    <div className="save">
      <h2>Savings</h2>
      {p.saved != null ? (<>
        <p style={{ margin: 0 }}>You moved <b>{B.fmt(p.saved)}</b> to savings from this check.</p>
        <p className="note">Left after bills and savings: <b>{B.fmt(B.r2(sm.left - p.saved))}</b>. Savings balance: <b>{B.fmt(savBal)}</b></p>
        <div className="srow"><button className="btn ghost" onClick={() => setSaved(null)}>Undo</button></div>
      </>) : (<>
        <p style={{ margin: 0 }}>{sm.left > 0 ? <>Suggested: <b>{B.fmt(sug)}</b> ({S.pct}% of the {B.fmt(sm.left)} left over)</> : "Nothing left over to save from this check."}</p>
        <div className="srow"><span className="money" style={{ flex: 1, minWidth: 140 }}><input type="number" inputMode="decimal" step="0.01" min="0" aria-label="Amount to move to savings" value={savAmt} onChange={e => setSavAmt(e.target.value)} /></span>
          <button className="btn" onClick={() => { const v = parseFloat(savAmt); if (!isNaN(v) && v >= 0) setSaved(B.r2(v)); }}>Moved to savings</button></div>
        <p className="note">Savings balance: <b>{B.fmt(savBal)}</b>. Whatever stays after savings goes to extra debt payments.</p>
      </>)}
    </div>

    {al && <><h2>Extra to debt</h2><ul className="list">{al.map(a => {
      const key = "x|" + a.id, done = !!p.paid[key];
      return <li key={key} className={"row" + (done ? " paid" : "")}>
        <button className="tick" aria-pressed={done} aria-label={`Mark extra to ${a.name} sent`} onClick={() => toggle(key, !done)}>{done ? "✓" : ""}</button>
        <div className="nm"><span>{a.off ? "Pay off " : "Extra to "}{a.name}</span><small>{a.off ? "This finishes it" : "Highest interest rate first"}</small></div>
        <b style={{ whiteSpace: "nowrap" }}>{B.fmt(a.amt)}</b></li>;
    })}</ul></>}

    <div className="tip"><strong>Payday tip:</strong> {B.TIPS[((k % B.TIPS.length) + B.TIPS.length) % B.TIPS.length]}</div>
  </section>);
}

/* ---------- expenses ---------- */
const blank = (): B.Expense => ({ id: "", name: "", amount: 0, cat: "Other", freq: "monthly", day: 1, due_date: null, bal: null, apr: null });
const ord = (n: number) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const freqTxt = (e: B.Expense) => e.freq === "weekly" ? "Every week" : e.freq === "paycheck" ? "Every paycheck" : e.freq === "once" ? "One time" + (e.due_date ? ", " + B.md(B.pd(e.due_date)) : "") : "Monthly on the " + ord(e.day || 1);

function ExpensesView({ api }: { api: Api }) {
  const [f, setF] = useState<B.Expense>(blank()), [arm, setArm] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const editing = !!f.id;
  const mo = B.r2(api.E.reduce((t, e) => t + B.monthly(e, B.plen(api.S)), 0));
  const set = (o: Partial<B.Expense>) => setF(x => ({ ...x, ...o }));
  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (f.freq === "once" && !f.due_date) return;
    const e: B.Expense = { ...f, id: f.id || crypto.randomUUID(), name: f.name.trim(), amount: B.r2(+f.amount || 0), day: f.freq === "monthly" ? Math.min(31, Math.max(1, f.day || 1)) : null,
      due_date: f.freq === "once" ? f.due_date : null };
    if (e.cat !== "Debt") { e.bal = null; e.apr = null; } else if (f.bal != null) { const old = api.E.find(x => x.id === e.id); if (!old || old.bal !== f.bal) e.bal_at = B.iso(B.today()); }
    await api.upsertExpense(e); setF(blank());
  }
  return (<section>
    <form className="panel" ref={formRef} onSubmit={submit}>
      <h2 style={{ margin: 0 }}>{editing ? "Edit expense" : "Add an expense"}</h2>
      <label>Name<input required maxLength={60} placeholder="Electric bill" value={f.name} onChange={e => set({ name: e.target.value })} /></label>
      <div className="two">
        <label>Amount<span className="money"><input type="number" inputMode="decimal" step="0.01" min="0" required value={f.amount || ""} onChange={e => set({ amount: +e.target.value })} /></span></label>
        <label>Category<select value={f.cat} onChange={e => set({ cat: e.target.value })}>{B.CATS.map(c => <option key={c}>{c}</option>)}</select></label>
      </div>
      {f.cat === "Debt" && <div className="two">
        <label>Balance owed<span className="money"><input type="number" inputMode="decimal" step="0.01" min="0" value={f.bal ?? ""} onChange={e => set({ bal: e.target.value === "" ? null : +e.target.value })} /></span></label>
        <label>Interest rate (APR %)<input type="number" inputMode="decimal" step="0.01" min="0" value={f.apr ?? ""} onChange={e => set({ apr: e.target.value === "" ? null : +e.target.value })} /></label>
      </div>}
      <div className="two">
        <label>How often<select value={f.freq} onChange={e => set({ freq: e.target.value as B.Freq })}>
          <option value="monthly">Monthly, on a day</option><option value="weekly">Every week</option><option value="paycheck">Every paycheck</option><option value="once">One time</option></select></label>
        {f.freq === "monthly" && <label>Due day of month<input type="number" inputMode="numeric" min={1} max={31} value={f.day ?? 1} onChange={e => set({ day: +e.target.value })} /></label>}
        {f.freq === "once" && <label>Due date<input type="date" required value={f.due_date ?? ""} onChange={e => set({ due_date: e.target.value })} /></label>}
      </div>
      <div className="srow"><button className="btn">{editing ? "Save changes" : "Add expense"}</button>{editing && <button type="button" className="btn ghost" onClick={() => setF(blank())}>Cancel</button>}</div>
    </form>
    {api.E.length ? <>
      <p className="note">{api.E.length} expenses · about <b>{B.fmt(mo)}</b> a month</p>
      {B.CATS.map(c => {
        const l = api.E.filter(e => (e.cat || "Other") === c).sort((a, b) => (a.day || 0) - (b.day || 0));
        return l.length ? <div key={c}><div className="cat">{c}</div>{l.map(e => (
          <div className="erow" key={e.id}>
            <div className="nm"><span>{e.name}</span><small>{freqTxt(e)}{e.cat === "Debt" && e.bal ? ` · owes ${B.fmt(e.bal)} at ${e.apr}%` : ""}</small></div>
            <b style={{ whiteSpace: "nowrap" }}>{B.fmt(e.amount)}</b>
            <button className="lk" onClick={() => { setArm(null); setF({ ...e }); formRef.current?.scrollIntoView({ behavior: "smooth" }); }}>Edit</button>
            <button className="lk del" onClick={() => { if (arm === e.id) { api.deleteExpense(e.id); setArm(null); if (f.id === e.id) setF(blank()); } else setArm(e.id); }}>{arm === e.id ? "Confirm" : "Delete"}</button>
          </div>))}</div> : null;
      })}
    </> : <p className="empty">No expenses yet. Add your first one above.</p>}
  </section>);
}

/* ---------- debt plan ---------- */
function DebtView({ api }: { api: Api }) {
  const sim = useSim(api);
  const [edit, setEdit] = useState<string | null>(null);
  const o = sim.order;
  const mot = useMemo(() => motivation(api, sim), [api, sim]);
  if (!o.length) return <div className="card"><p style={{ margin: 0 }}>No debts in the plan yet. On the Expenses tab, set a debt's category to <b>Debt</b> and add its balance and interest rate. Its monthly payment is the minimum.</p></div>;
  const last = o.every(d => d.off) ? new Date(Math.max(...o.map(d => +d.off!))) : null;
  const tot = B.r2(o.reduce((t, d) => t + d.bal0, 0));
  const nx = sim.alloc[sim.k0] || sim.alloc[sim.k0 + 1];
  const label = (f: string) => f === "bal" ? "balance" : f === "apr" ? "interest rate" : "minimum payment";
  const cell = (d: B.DebtLine, f: "bal" | "apr" | "amount", txt: string) => {
    const key = d.id + "|" + f;
    return edit === key
      ? <input className="amt-in" type="number" inputMode="decimal" step="0.01" min="0" autoFocus aria-label={"New " + label(f)} defaultValue={String(d.e[f] ?? "")}
          onKeyDown={ev => { if (ev.key === "Enter") (ev.target as HTMLInputElement).blur(); if (ev.key === "Escape") setEdit(null); }}
          onBlur={ev => { const v = parseFloat(ev.target.value); setEdit(null); if (!isNaN(v) && v >= 0 && B.r2(v) !== B.r2(+(d.e[f] ?? 0))) api.upsertExpense({ ...d.e, [f]: B.r2(v), ...(f === "bal" ? { bal_at: B.iso(B.today()) } : {}) }); }} />
      : <button className="amt dedit" aria-label={`Change ${label(f)} for ${d.name}`} onClick={() => setEdit(key)}>{txt}</button>;
  };
  return (<section>
    <div className="card">
      <div className="lab">Debt-free date</div><div className="fig done" style={{ marginBottom: 12 }}>{B.my(last)}</div>
      <div className="dhero"><div><b>{B.fmt(tot)}</b><span>Owed today</span></div><div><b>{B.fmt(sim.int)}</b><span>Interest still to pay</span></div>
        <div><b>{nx ? B.fmt(B.r2(nx.reduce((t, a) => t + a.amt, 0))) : "$0.00"}</b><span>Extra on the {sim.alloc[sim.k0] ? "current" : "next"} check</span></div></div>
    </div>
    <h2>Payoff order</h2>
    <p className="note" style={{ marginTop: 0 }}>Highest interest rate first. Pay the minimum on everything, put each paycheck's extra on the top debt, and when one is paid off its minimum rolls into the next.</p>
    <table className="dt"><thead><tr><th>#</th><th>Debt</th><th className="n">Balance</th><th className="n">APR</th><th className="n">Minimum</th><th>Paid off</th></tr></thead>
      <tbody>{o.map((d, i) => <tr key={d.id}>
        <td data-l="#">{i === 0 ? <span className="pill">Now</span> : i + 1}</td><td data-l="Debt">{d.name}</td>
        <td className="n" data-l="Balance">{cell(d, "bal", B.fmt(d.bal0))}{d.e.bal_at && <small className="asof">as of {B.md(B.pd(d.e.bal_at))}</small>}</td>
        <td className="n" data-l="APR">{cell(d, "apr", (d.apr * 100).toFixed(2) + "%")}</td>
        <td className="n" data-l="Minimum">{cell(d, "amount", B.fmt(d.e.amount))}</td>
        <td data-l="Paid off"><b>{B.my(d.off)}</b></td></tr>)}</tbody></table>
    <h2>Keep going</h2>
    <div className="mot">{mot.map(c => <div key={c[0]}><span className="lab">{c[0]}</span><b>{c[1]}</b><p>{c[2]}</p></div>)}
      <p className="fine" style={{ gridColumn: "1/-1", margin: 0 }}>General tips, not financial advice. Investment returns aren't guaranteed; 7% is a common long-run illustration, not a promise.</p></div>
    <p className="note">Tap a balance, rate or minimum to update it from your latest statement. Dates assume you follow the plan each payday.</p>
  </section>);
}
function motivation(api: Api, sim: B.Sim): [string, string, string][] {
  const o = sim.order, cards: [string, string, string][] = [], L = B.plen(api.S), ppm = 365 / L / 12;
  const nxt = o.filter(d => d.off).sort((a, b) => +a.off! - +b.off!)[0];
  if (nxt) { const chk = Math.max(1, Math.ceil((B.dn(nxt.off!) - B.dn(B.today())) / L)); cards.push(["Next win", `${nxt.name} in ${chk} paycheck${chk > 1 ? "s" : ""}`, `Paid off around ${B.my(nxt.off)}. Its ${B.fmt(nxt.e.amount)} minimum then rolls into the next debt.`]); }
  const all = o.every(d => d.off);
  if (all && o.length) {
    const b = B.simulate(api.S, api.E, api.P, B.r2(100 / ppm)), lastOf = (s: B.Sim) => Math.max(...s.order.map(x => +x.off!));
    const m = Math.round((lastOf(sim) - lastOf(b)) / 864e5 / 30.4), sv = B.r2(sim.int - b.int);
    if (b.order.every(d => d.off) && sv > 0) cards.push(["Extra $100 a month", m > 0 ? `${m} month${m > 1 ? "s" : ""} sooner` : "Less interest", `It would save about ${B.f0(sv)} in interest. Small cuts add up.`]);
    const freed = B.r2(o.reduce((t, d) => t + d.e.amount, 0));
    cards.push(["After the last payment", `${B.fmt(freed)}/month freed`, `That's your minimums alone. Invested for 10 years at a 7% average return, it could grow to about ${B.f0(Math.round(B.fv(freed, 10) / 1000) * 1000)}.`]);
  }
  const sv = B.r2(api.E.filter(e => e.cat === "Savings").reduce((t, e) => t + B.monthly(e, L), 0));
  if (sv > 0) cards.push(["Your steady saving", `${B.f0(sv * 12)} a year`, `At a 7% average return, ${B.f0(sv)} a month for 20 years could become about ${B.f0(Math.round(B.fv(sv, 20) / 1000) * 1000)}.`]);
  return cards;
}

/* ---------- AI assistant ---------- */
type Msg = { role: "user" | "assistant"; content: string };
const STARTERS = ["What do we still owe from this paycheck?", "Can we afford a $500 car repair this month?", "How much sooner would we be debt-free with $200 more a month?", "Should we save more or pay debt faster?"];
function AskView({ api, session }: { api: Api; session: Session }) {
  const [msgs, setMsgs] = useState<Msg[]>([]), [q, setQ] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, busy]);
  async function ask(text: string) {
    const question = text.trim(); if (!question || busy) return;
    setErr(""); setBusy(true); setQ(""); const history = msgs; setMsgs(m => [...m, { role: "user", content: question }]);
    try {
      const { data } = await sb().auth.getSession();
      const r = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session?.access_token || session.access_token) },
        body: JSON.stringify({ question, history, householdId: api.hh.id }) });
      const j = await r.json();
      if (!r.ok) setErr(j.error || "Something went wrong."); else setMsgs(m => [...m, { role: "assistant", content: j.answer }]);
    } catch { setErr("Couldn't reach the assistant. Check your connection."); }
    setBusy(false);
  }
  return (<section>
    <h2 style={{ marginTop: 0 }}>Ask about your money</h2>
    <p className="note" style={{ marginTop: 0, marginBottom: 14 }}>The assistant sees your budget, pay periods and debt plan, so it can answer with your real numbers.</p>
    {!msgs.length && <div className="chips">{STARTERS.map(s => <button key={s} className="chip" onClick={() => ask(s)}>{s}</button>)}</div>}
    <div className="chat">{msgs.map((m, i) => <div key={i} className={"msg " + (m.role === "user" ? "me" : "ai")}>{m.content}</div>)}
      {busy && <div className="msg ai">Thinking…</div>}<div ref={endRef} /></div>
    {err && <p className="err">{err}</p>}
    <form className="srow" onSubmit={e => { e.preventDefault(); ask(q); }}>
      <textarea style={{ flex: 1, minWidth: 200 }} placeholder="Ask a budgeting question…" maxLength={2000} value={q} onChange={e => setQ(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(q); } }} />
      <button className="btn" disabled={busy || !q.trim()}>Ask</button>
    </form>
    <p className="fine">General budgeting help, not financial, tax or legal advice. Your budget is sent to Claude (Anthropic) to answer each question.</p>
  </section>);
}

/* ---------- setup ---------- */
function SetupView({ api, reload }: { api: Api; reload: () => void }) {
  const [s, setS] = useState<B.Settings>(api.S), [msg, setMsg] = useState(""), [copied, setCopied] = useState(false);
  useEffect(() => { setS(api.S); }, [api.hh.settings]); // eslint-disable-line react-hooks/exhaustive-deps
  const setE = (i: number, o: Partial<B.Earner>) => setS(x => ({ ...x, earners: x.earners.map((e, j) => j === i ? { ...e, ...o } : e) }));
  async function save(ev: React.FormEvent) {
    ev.preventDefault();
    const next: B.Settings = { ...s, earners: s.earners.filter((e, i) => e.a > 0 || i === 0).map(e => ({ n: e.n.trim() || "Paycheck", a: B.r2(+e.a || 0) })), savings: B.r2(+s.savings || 0), pct: Math.min(100, Math.max(0, +s.pct || 0)) };
    await api.saveSettings(next); setMsg("Saved. Your pay periods are updated.");
  }
  async function newCode() { const { error } = await sb().rpc("new_invite_code", { hid: api.hh.id }); if (!error) reload(); }
  async function copy() { try { await navigator.clipboard.writeText(api.hh.invite_code); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* select manually */ } }
  return (<section>
    <form className="panel" onSubmit={save}>
      <h2 style={{ margin: 0 }}>Paychecks</h2>
      {s.earners.map((e, i) => <div className="two" key={i}>
        <label>Whose paycheck<input maxLength={40} value={e.n} onChange={ev => setE(i, { n: ev.target.value })} /></label>
        <label>Take-home per check<span className="money"><input type="number" inputMode="decimal" step="0.01" min="0" value={e.a || ""} onChange={ev => setE(i, { a: +ev.target.value })} /></span></label></div>)}
      <button type="button" className="lk" style={{ justifySelf: "start" }} onClick={() => setS(x => ({ ...x, earners: [...x.earners, { n: "Paycheck " + (x.earners.length + 1), a: 0 }] }))}>+ Add another paycheck</button>
      <div className="two">
        <label>A recent or upcoming payday<input type="date" required value={s.payday || ""} onChange={ev => setS({ ...s, payday: ev.target.value })} /></label>
        <label>How often you're paid<select value={s.freq} onChange={ev => setS({ ...s, freq: +ev.target.value })}><option value={14}>Every 2 weeks</option><option value={7}>Every week</option></select></label>
      </div>
      <h2 style={{ margin: "6px 0 0" }}>Savings</h2>
      <div className="two">
        <label>Savings balance today<span className="money"><input type="number" inputMode="decimal" step="0.01" min="0" value={s.savings} onChange={ev => setS({ ...s, savings: +ev.target.value })} /></span></label>
        <label>Suggest saving this % of what's left<input type="number" inputMode="numeric" min={0} max={100} value={s.pct} onChange={ev => setS({ ...s, pct: +ev.target.value })} /></label>
      </div>
      <div className="srow"><button className="btn">Save setup</button><span className="note" style={{ margin: 0 }}>{msg}</span></div>
    </form>

    <div className="card" style={{ marginTop: 18 }}>
      <h2 style={{ margin: "0 0 6px" }}>Share with your partner</h2>
      <p className="note" style={{ marginTop: 0 }}>They sign in with their own email, choose "Join my partner's", and enter this code. You'll both see the same budget, live.</p>
      <div className="srow"><b style={{ fontFamily: "var(--font-grotesk)", fontSize: 30, letterSpacing: 3 }}>{api.hh.invite_code}</b>
        <button className="btn ghost" onClick={copy}>{copied ? "Copied" : "Copy code"}</button><button className="lk" onClick={newCode}>Make a new code</button></div>
      <p className="note">In this budget: {api.members.map(m => m.user_id === api.uid ? `${m.display_name || "You"} (you)` : m.display_name || "Partner").join(", ")}</p>
    </div>

    <div className="srow" style={{ marginTop: 18 }}><button className="btn ghost" onClick={() => sb().auth.signOut()}>Sign out</button></div>
    <p className="fine">Add to your home screen: in Safari tap Share, then Add to Home Screen. On Android, tap ⋮ then Add to Home screen.</p>
  </section>);
}
