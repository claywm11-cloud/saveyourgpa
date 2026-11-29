-- SaveYourGPA database setup.
-- Paste this whole file into Supabase > SQL Editor > New query, then click Run.

-- 1. One row per student. Premium status lives here and only the server can change it.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text,
  premium_until timestamptz,
  plan_src text,
  renew boolean not null default false,
  trial_used boolean not null default false,
  card_trial_used boolean not null default false,
  stripe_customer_id text unique,
  stripe_subscription_id text,
  created_at timestamptz not null default now()
);

-- 2. Each student's progress (courses picked, answers, streak, exam dates).
create table if not exists public.user_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 3. Professor Penguin usage per day, so free limits can't be faked.
create table if not exists public.ai_usage (
  user_id uuid references auth.users(id) on delete cascade,
  day date not null,
  kind text not null,
  n int not null default 0,
  primary key (user_id, day, kind)
);

-- Lock everything down, then open only what each student needs.
alter table public.profiles   enable row level security;
alter table public.user_state enable row level security;
alter table public.ai_usage   enable row level security;

drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "read own state" on public.user_state;
create policy "read own state" on public.user_state
  for select using (auth.uid() = user_id);
drop policy if exists "insert own state" on public.user_state;
create policy "insert own state" on public.user_state
  for insert with check (auth.uid() = user_id);
drop policy if exists "update own state" on public.user_state;
create policy "update own state" on public.user_state
  for update using (auth.uid() = user_id);
-- ai_usage has no policies: only the server (service role) touches it.

-- Only @mylaurier.ca emails can sign up.
create or replace function public.check_laurier_email()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is null or lower(new.email) not like '%@mylaurier.ca' then
    raise exception 'Use your Laurier email, ending in @mylaurier.ca';
  end if;
  return new;
end $$;

drop trigger if exists laurier_only on auth.users;
create trigger laurier_only before insert on auth.users
  for each row execute function public.check_laurier_email();

-- Make a profile automatically when someone signs up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name)
  values (new.id, lower(new.email), coalesce(new.raw_user_meta_data->>'name', ''))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Adds one to today's count and returns the new total, in one step.
create or replace function public.bump_ai_usage(p_user uuid, p_kind text, p_day date)
returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into public.ai_usage (user_id, day, kind, n) values (p_user, p_day, p_kind, 1)
  on conflict (user_id, day, kind) do update set n = public.ai_usage.n + 1
  returning n into v;
  return v;
end $$;
revoke execute on function public.bump_ai_usage(uuid, text, date) from public, anon, authenticated;
