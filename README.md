# Paycheck Planner

A household budgeting app that plans every paycheck:

- **Pay periods:** every bill lands on the paycheck that covers it. Tick bills off as they're paid and watch "still to pay" count down.
- **Partners share one budget:** each person signs in with their own email. The second person joins with an invite code. Paid marks show up live on both phones, with who paid them.
- **Weekly items:** split groceries, gas or spending money into weekly amounts.
- **Savings:** a suggested amount each check, plus a running savings balance.
- **Debt payoff plan:** highest interest rate first (the avalanche method), with payoff dates, a debt-free date and editable balances.
- **AI assistant:** answers budgeting questions using the household's real numbers, powered by Claude.
- **Installable:** add it to a phone's home screen and it opens full screen like an app.

Built with Next.js (hosted on Vercel), Supabase (sign-in and database) and the Claude API.

---

## Setup (about 30 minutes, one time)

You need free accounts at **GitHub**, **Supabase** (supabase.com) and **Vercel** (vercel.com), plus a **Claude API** account at console.anthropic.com. The API is billed per use.

### 1. Supabase: database and sign-in
1. At supabase.com, click **New project**. Name it `paycheck-planner`, set a database password and save it somewhere safe, and pick the region closest to you (US Central works for Missouri).
2. When it finishes, open **SQL Editor**, click **New query**, paste the whole contents of `supabase/schema.sql` and click **Run**. You should see "Success."
3. Go to **Authentication → Sign In / Providers → Email**. Make sure **Email** is on. Turn **Confirm email** off for now and click **Save**. The app uses email + password, so nobody needs an email to get in.
4. (Later, before opening to the public) Connect an email service under **Authentication → Emails → SMTP Settings** (for example Resend, free tier). Then turn **Confirm email** back on and "Forgot password" emails will work for everyone. Supabase's built-in sender only delivers to your own team's addresses.
5. Go to **Project Settings → API** and copy the **Project URL** and the **anon public** key for step 3.

> Supabase's built-in email sender only sends a few emails per hour, which is fine for testing. Before inviting lots of people, connect a real email service under **Authentication → Emails → SMTP Settings** (for example Resend, which has a free tier).

### 2. Claude API key
1. At console.anthropic.com, go to **API Keys** and create a key. Copy it right away, because it's only shown once.
2. Under **Billing**, add credits and set a **monthly spend limit** so costs can't surprise you.

### 3. Vercel: put it online
1. At vercel.com, click **Add New → Project** and import the `paycheck-planner` GitHub repo.
2. Under **Environment Variables**, add these:
   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | Project URL from Supabase |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon public key from Supabase |
   | `ANTHROPIC_API_KEY` | your Claude API key |
   | `AI_MONTHLY_LIMIT` | `60` (questions per person per month, optional) |
   | `ANTHROPIC_MODEL` | optional; defaults to `claude-sonnet-5-5` |
3. Click **Deploy**. You'll get a link like `paycheck-planner.vercel.app`.
4. Back in Supabase, go to **Authentication → URL Configuration** and set **Site URL** to that link.

### 4. Start using it
1. Open the link on your phone and tap **Create account** (email + password).
2. Choose **Start a new budget**.
3. Add it to your home screen. On iPhone, open the link in Safari, tap Share, then **Add to Home Screen**. On Android, open it in Chrome, tap ⋮, then **Add to Home screen**.
4. Open **Setup**, enter your paychecks and a payday, and copy your **invite code**.
5. Your partner opens the same link, creates their own account, chooses **Join my partner's** and enters the code.

---

## Privacy and safety

- Every table uses Supabase row level security. A person can only read or change households they belong to. That's enforced by the database itself, not just the app.
- The Claude API key stays on the server (`/api/ask`) and is never sent to phones.
- When someone asks the assistant a question, a text summary of that household's budget is sent to Claude so it can answer with real numbers. The app tells users this under the question box.
- The assistant gives general budgeting education, not investment, tax or legal advice. That rule is in its instructions in `app/api/ask/route.ts`.
- Each person gets `AI_MONTHLY_LIMIT` questions a month to keep API costs predictable.
- Before opening it to the public, add a short privacy policy and terms page, and connect a real email sender.

## Developing

```bash
cp .env.example .env.local   # fill in your keys
npm install
npm run dev                  # http://localhost:3000
npm test                     # budget math tests
npm run build
```

| Path | What's in it |
|---|---|
| `lib/budget.ts` | All budgeting math: pay periods, what's due, savings suggestion, avalanche simulation, AI context |
| `components/Planner.tsx` | The whole app UI: sign-in, onboarding, pay period, expenses, debt plan, assistant, setup |
| `app/api/ask/route.ts` | The AI assistant endpoint (checks sign-in and limits, builds the budget summary, calls Claude) |
| `supabase/schema.sql` | Tables, security policies and database functions; safe to re-run |

### Ideas for later
- Bank account linking (for example, Plaid) to pull real balances
- Push reminders before bills are due
- Monthly spending reports
- Charging a small subscription to cover AI costs (Stripe)
