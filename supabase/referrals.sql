-- SaveYourGPA referrals: +30 minutes of Pro for each friend who signs up with your link.
-- Run once in Supabase > SQL Editor.

alter table public.profiles add column if not exists ref_code text unique;
update public.profiles set ref_code = substr(replace(id::text, '-', ''), 1, 8) where ref_code is null;

-- New sign-ups get a referral code automatically.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, ref_code)
  values (new.id, lower(new.email), coalesce(new.raw_user_meta_data->>'name', ''), substr(replace(new.id::text, '-', ''), 1, 8))
  on conflict (id) do nothing;
  return new;
end $$;

-- One row per referred friend. A friend can only ever be counted once.
create table if not exists public.referrals (
  referee uuid primary key references auth.users(id) on delete cascade,
  referrer uuid not null references auth.users(id) on delete cascade,
  minutes int not null default 30,
  created_at timestamptz not null default now()
);
alter table public.referrals enable row level security;
-- No policies: only the server reads or writes referrals.

-- Checks the code, records the referral and adds the Pro time, all in one step.
create or replace function public.claim_referral(p_referee uuid, p_code text, p_minutes int)
returns text language plpgsql security definer set search_path = public as $$
declare r uuid; joined timestamptz;
begin
  select id into r from public.profiles where ref_code = lower(p_code);
  if r is null then return 'bad_code'; end if;
  if r = p_referee then return 'self'; end if;
  select created_at into joined from public.profiles where id = p_referee;
  if joined is null or joined < now() - interval '2 days' then return 'not_new'; end if;
  insert into public.referrals (referee, referrer, minutes) values (p_referee, r, p_minutes)
  on conflict (referee) do nothing;
  if not found then return 'already'; end if;
  update public.profiles
     set premium_until = greatest(coalesce(premium_until, now()), now()) + make_interval(mins => p_minutes),
         plan_src = case when renew then plan_src else 'Referral reward' end
   where id = r;
  return 'ok';
end $$;
revoke execute on function public.claim_referral(uuid, text, int) from public, anon, authenticated;
