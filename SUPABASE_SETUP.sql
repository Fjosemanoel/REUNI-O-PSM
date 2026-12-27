-- Execute este arquivo uma única vez no SQL Editor do Supabase.
-- A política abaixo permite leitura e gravação pública somente no workspace
-- "psm-analytics-main". Não armazene senhas ou dados sigilosos neste payload.

create table if not exists public.psm_shared_state (
  workspace_id text primary key,
  payload jsonb not null default '{}'::jsonb,
  revision bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text,
  client_id text
);

create or replace function public.psm_set_shared_state_metadata()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  if tg_op = 'UPDATE' then
    new.revision = old.revision + 1;
  else
    new.revision = 1;
  end if;
  return new;
end;
$$;

drop trigger if exists psm_shared_state_metadata on public.psm_shared_state;
create trigger psm_shared_state_metadata
before insert or update on public.psm_shared_state
for each row execute function public.psm_set_shared_state_metadata();

alter table public.psm_shared_state enable row level security;

revoke all on table public.psm_shared_state from anon, authenticated;
grant select, insert, update on table public.psm_shared_state to anon, authenticated;

drop policy if exists "psm_read_main_workspace" on public.psm_shared_state;
create policy "psm_read_main_workspace"
on public.psm_shared_state
for select
to anon, authenticated
using (workspace_id = 'psm-analytics-main');

drop policy if exists "psm_insert_main_workspace" on public.psm_shared_state;
create policy "psm_insert_main_workspace"
on public.psm_shared_state
for insert
to anon, authenticated
with check (workspace_id = 'psm-analytics-main');

drop policy if exists "psm_update_main_workspace" on public.psm_shared_state;
create policy "psm_update_main_workspace"
on public.psm_shared_state
for update
to anon, authenticated
using (workspace_id = 'psm-analytics-main')
with check (workspace_id = 'psm-analytics-main');

comment on table public.psm_shared_state is
  'Snapshot compartilhado do PSM Analytics Pro. O frontend avisa os demais clientes via Supabase Realtime Broadcast.';
