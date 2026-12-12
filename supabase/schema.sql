-- Paycheck Planner database schema for Supabase (Postgres).
-- Run this whole file once in Supabase: SQL Editor > New query > paste > Run.
-- Every table is locked with row level security: people only see households they belong to.

create extension if not exists pgcrypto;

-- Households: one shared budget. Settings hold paychecks, pay schedule and savings options.
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Our budget',
  settings jsonb not null default '{"earners":[{"n":"Paycheck 1","a":0}],"payday":null,"freq":14,"savings":0,"pct":10}'::jsonb,
  invite_code text unique not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,8)),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null default '',
  role text not null default 'member' check (role in ('owner','member')),
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

-- Expenses: bills, debts (with balance + APR), every-paycheck, weekly and one-time items.
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  amount numeric(12,2) not null default 0 check (amount >= 0),
  cat text not null default 'Other',
  freq text not null default 'monthly' check (freq in ('monthly','paycheck','weekly','once')),
  day int check (day between 1 and 31),
  due_date date,
  bal numeric(12,2),
  apr numeric(6,2),
  bal_at date,
  updated_at timestamptz not null default now()
);
create index if not exists expenses_household on public.expenses(household_id);

-- One row per pay period: what was marked paid (key -> user id), one-off amounts, money moved to savings.
create table if not exists public.periods (
  household_id uuid not null references public.households(id) on delete cascade,
  start date not null,
  paid jsonb not null default '{}'::jsonb,
  amt jsonb not null default '{}'::jsonb,
  saved numeric(12,2),
  updated_at timestamptz not null default now(),
  primary key (household_id, start)
);

-- AI question counter for the monthly limit.
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  month text not null,
  count int not null default 0,
  primary key (user_id, month)
);

-- Signed-in users need table access; row level security below still limits them to their own households.
-- (Newer Supabase projects no longer grant this automatically.)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.households, public.household_members, public.expenses, public.periods to authenticated;
grant select on public.ai_usage to authenticated;
revoke all on public.households, public.household_members, public.expenses, public.periods, public.ai_usage from anon;

-- Membership check used by every policy. security definer avoids recursive policy checks.
create or replace function public.is_member(hid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from household_members where household_id = hid and user_id = auth.uid());
$$;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.expenses enable row level security;
alter table public.periods enable row level security;
alter table public.ai_usage enable row level security;

drop policy if exists hh_select on public.households;
create policy hh_select on public.households for select using (public.is_member(id));
drop policy if exists hh_update on public.households;
create policy hh_update on public.households for update using (public.is_member(id)) with check (public.is_member(id));

drop policy if exists hm_select on public.household_members;
create policy hm_select on public.household_members for select using (public.is_member(household_id));
drop policy if exists hm_update_self on public.household_members;
create policy hm_update_self on public.household_members for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists hm_delete_self on public.household_members;
create policy hm_delete_self on public.household_members for delete using (user_id = auth.uid());

drop policy if exists ex_all on public.expenses;
create policy ex_all on public.expenses for all using (public.is_member(household_id)) with check (public.is_member(household_id));

drop policy if exists pe_all on public.periods;
create policy pe_all on public.periods for all using (public.is_member(household_id)) with check (public.is_member(household_id));

drop policy if exists ai_select on public.ai_usage;
create policy ai_select on public.ai_usage for select using (user_id = auth.uid());

-- Create a household and make the caller its owner.
create or replace function public.create_household(p_name text, p_display_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into households(name, created_by) values (coalesce(nullif(trim(p_name),''),'Our budget'), auth.uid()) returning id into hid;
  insert into household_members(household_id, user_id, display_name, role) values (hid, auth.uid(), coalesce(p_display_name,''), 'owner');
  return hid;
end $$;

-- Join with an invite code from a partner.
create or replace function public.join_household(p_code text, p_display_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select id into hid from households where invite_code = upper(trim(p_code));
  if hid is null then raise exception 'That invite code was not found'; end if;
  insert into household_members(household_id, user_id, display_name) values (hid, auth.uid(), coalesce(p_display_name,''))
    on conflict (household_id, user_id) do nothing;
  return hid;
end $$;

-- Make a fresh invite code (old one stops working).
create or replace function public.new_invite_code(hid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not public.is_member(hid) then raise exception 'Not a member'; end if;
  c := upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  update households set invite_code = c where id = hid;
  return c;
end $$;

-- Count one AI question; returns false once the monthly limit is reached.
create or replace function public.use_ai(p_limit int) returns boolean
language plpgsql security definer set search_path = public as $$
declare m text := to_char(now(),'YYYY-MM'); n int;
begin
  if auth.uid() is null then return false; end if;
  insert into ai_usage(user_id, month, count) values (auth.uid(), m, 1)
    on conflict (user_id, month) do update set count = ai_usage.count + 1
    returning count into n;
  return n <= p_limit;
end $$;

revoke all on function public.create_household(text,text) from public, anon;
revoke all on function public.join_household(text,text) from public, anon;
revoke all on function public.new_invite_code(uuid) from public, anon;
revoke all on function public.use_ai(int) from public, anon;
grant execute on function public.create_household(text,text) to authenticated;
grant execute on function public.join_household(text,text) to authenticated;
grant execute on function public.new_invite_code(uuid) to authenticated;
grant execute on function public.use_ai(int) to authenticated;

-- Live updates between partners' phones.
do $$ begin
  begin alter publication supabase_realtime add table public.expenses; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.periods; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.households; exception when duplicate_object then null; end;
end $$;

-- Atomic pay-period edits, so two phones marking bills at once never overwrite each other.
create or replace function public.set_paid(hid uuid, p_start date, p_key text, p_paid boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(hid) then raise exception 'Not a member'; end if;
  insert into periods(household_id, start) values (hid, p_start) on conflict do nothing;
  if p_paid then
    update periods set paid = paid || jsonb_build_object(p_key, auth.uid()::text), updated_at = now() where household_id = hid and start = p_start;
  else
    update periods set paid = paid - p_key, updated_at = now() where household_id = hid and start = p_start;
  end if;
end $$;

create or replace function public.set_amt(hid uuid, p_start date, p_key text, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(hid) then raise exception 'Not a member'; end if;
  insert into periods(household_id, start) values (hid, p_start) on conflict do nothing;
  if p_amount is null then
    update periods set amt = amt - p_key, updated_at = now() where household_id = hid and start = p_start;
  else
    update periods set amt = amt || jsonb_build_object(p_key, p_amount), updated_at = now() where household_id = hid and start = p_start;
  end if;
end $$;

create or replace function public.set_saved(hid uuid, p_start date, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(hid) then raise exception 'Not a member'; end if;
  insert into periods(household_id, start, saved) values (hid, p_start, p_amount)
    on conflict (household_id, start) do update set saved = p_amount, updated_at = now();
end $$;

revoke all on function public.set_paid(uuid,date,text,boolean) from public, anon;
revoke all on function public.set_amt(uuid,date,text,numeric) from public, anon;
revoke all on function public.set_saved(uuid,date,numeric) from public, anon;
grant execute on function public.set_paid(uuid,date,text,boolean) to authenticated;
grant execute on function public.set_amt(uuid,date,text,numeric) to authenticated;
grant execute on function public.set_saved(uuid,date,numeric) to authenticated;
