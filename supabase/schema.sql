create table if not exists public.agenda_snapshots (
  user_id uuid primary key references auth.users (id) on delete cascade,
  payload jsonb not null default '{"appointments":[],"people":[]}'::jsonb,
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  constraint agenda_snapshots_payload_is_object check (jsonb_typeof(payload) = 'object')
);

alter table public.agenda_snapshots enable row level security;

revoke all on table public.agenda_snapshots from anon;
grant select, insert, update on table public.agenda_snapshots to authenticated;

drop policy if exists "Users can read their own agenda" on public.agenda_snapshots;
create policy "Users can read their own agenda"
  on public.agenda_snapshots for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own agenda" on public.agenda_snapshots;
create policy "Users can create their own agenda"
  on public.agenda_snapshots for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own agenda" on public.agenda_snapshots;
create policy "Users can update their own agenda"
  on public.agenda_snapshots for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
