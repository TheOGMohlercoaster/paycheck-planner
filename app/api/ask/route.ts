import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import { contextFor, type Expense, type Period, type Settings } from "@/lib/budget";

export const runtime = "nodejs";

const SYSTEM = `You are the budgeting assistant inside Paycheck Planner, a household budgeting app.
You answer questions about this household's budget, bills, pay periods, savings and debt payoff, and general personal-finance questions.

How to answer:
- Be calm, warm and practical. No shame, no lectures.
- Use the household's actual numbers from the budget snapshot. Show the math briefly when it helps.
- Keep answers short enough to read on a phone: lead with the answer, then 2-5 short bullets or sentences.
- The app's debt method is the avalanche: minimums on everything, extra to the highest interest rate first.
- If something isn't in the snapshot, say so and ask for it instead of guessing.
- You give general education, not personalized investment, tax or legal advice. For specific investment picks, tax filing or legal questions, explain the general principles and suggest a licensed professional. Never recommend specific stocks, funds or crypto to buy.
- If someone seems in financial crisis (can't cover rent, utilities or food), mention free nonprofit credit counseling (NFCC.org) and local assistance (211).`;

export async function POST(req: Request) {
  try {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
    if (!token) return Response.json({ error: "Please sign in." }, { status: 401 });
    const { question, history, householdId } = await req.json();
    if (typeof question !== "string" || !question.trim() || question.length > 2000) return Response.json({ error: "Ask a question (up to 2,000 characters)." }, { status: 400 });

    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false },
    });
    const { data: u } = await db.auth.getUser(token);
    if (!u.user) return Response.json({ error: "Please sign in again." }, { status: 401 });

    const limit = Number(process.env.AI_MONTHLY_LIMIT || 60);
    const { data: ok } = await db.rpc("use_ai", { p_limit: limit });
    if (!ok) return Response.json({ error: `You've used this month's ${limit} questions. They reset on the 1st.` }, { status: 429 });

    // Row level security means these only return the household if this user is a member.
    const [{ data: hh }, { data: ex }, { data: pe }] = await Promise.all([
      db.from("households").select("settings").eq("id", householdId).single(),
      db.from("expenses").select("*").eq("household_id", householdId),
      db.from("periods").select("*").eq("household_id", householdId),
    ]);
    if (!hh) return Response.json({ error: "Budget not found." }, { status: 404 });
    const E: Expense[] = (ex || []).map((e: any) => ({ ...e, amount: +e.amount, bal: e.bal == null ? null : +e.bal, apr: e.apr == null ? null : +e.apr }));
    const P: Record<string, Period> = Object.fromEntries((pe || []).map((p: any) => [p.start, { start: p.start, paid: p.paid || {}, amt: p.amt || {}, saved: p.saved == null ? null : +p.saved }]));
    const snapshot = contextFor(hh.settings as Settings, E, P);

    const past = Array.isArray(history) ? history.slice(-8).filter((m: any) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string").map((m: any) => ({ role: m.role, content: m.content.slice(0, 4000) })) : [];
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const msg = await client.messages.create({
      model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
      max_tokens: 900,
      system: `${SYSTEM}\n\n<budget_snapshot>\n${snapshot}\n</budget_snapshot>`,
      messages: [...past, { role: "user", content: question }],
    });
    const text = msg.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n").trim();
    return Response.json({ answer: text });
  } catch (e: any) {
    console.error("ask failed", e?.message);
    return Response.json({ error: "The assistant couldn't answer right now. Try again in a minute." }, { status: 500 });
  }
}
