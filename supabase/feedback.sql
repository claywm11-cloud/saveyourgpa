-- SaveYourGPA: help and feedback messages from students. Run once in Supabase > SQL Editor.
create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  email text not null,
  name text,
  kind text not null default 'feedback',
  course text,
  page text,
  message text not null
);
create index if not exists feedback_email_time on public.feedback (email, created_at desc);
alter table public.feedback enable row level security;
-- No policies: only the server reads or writes it.
