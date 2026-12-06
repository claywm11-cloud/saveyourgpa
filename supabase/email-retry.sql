-- SaveYourGPA: make sure every student who asks for an email gets one.
-- Run once in Supabase > SQL Editor.

-- Requests whose email couldn't be sent, plus unconfirmed students to retry.
create table if not exists public.email_queue (
  email text primary key,
  kind text not null default 'signup' check (kind in ('signup', 'recovery')),
  name text,
  tries int not null default 0,
  last_try timestamptz,
  done boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.email_queue enable row level security;
-- No policies: only the server reads or writes it.

-- A secret only the database and the server know, so no one else can trigger the job.
create table if not exists public.app_settings (
  key text primary key,
  value text not null
);
alter table public.app_settings enable row level security;
insert into public.app_settings (key, value)
values ('retry_key', encode(extensions.gen_random_bytes(24), 'hex'))
on conflict (key) do nothing;

-- Every hour, call the site's retry job.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('retry-emails') where exists (select 1 from cron.job where jobname = 'retry-emails');
select cron.schedule(
  'retry-emails',
  '7 * * * *',
  $$
  select net.http_post(
    url := 'https://www.saveyourgpa.ca/api/retry-emails',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-retry-key', (select value from public.app_settings where key = 'retry_key')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
