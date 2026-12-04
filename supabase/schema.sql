-- Daily console: one table, one row per saved page, private to each signed-in user.
create table if not exists public.entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  doc_id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, doc_id)
);

alter table public.entries enable row level security;

create policy "read own entries" on public.entries
  for select to authenticated using (auth.uid() = user_id);
create policy "add own entries" on public.entries
  for insert to authenticated with check (auth.uid() = user_id);
create policy "change own entries" on public.entries
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant select, insert, update on public.entries to authenticated;
