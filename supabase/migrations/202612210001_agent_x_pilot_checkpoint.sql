-- Isolated pilot; replaces the unapplied paragraph cursor candidate.
-- Separate unexposed schema because the certified rts_private schema's owner
-- does not permit the migration role to create objects. Do not broaden its grants.
create schema rts_agent_x;
revoke all on schema rts_agent_x from public, anon, authenticated;
grant usage on schema rts_agent_x to authenticated;
create table rts_agent_x.session_checkpoints (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_key text not null check (session_key ~ '^[a-z0-9][a-z0-9._-]{0,127}$'),
  script_version text not null check (script_version ~ '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$'),
  state text not null default 'active' check (state in ('active','paused','completed')),
  revision integer not null default 1 check (revision > 0),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id,session_key,script_version),
  check ((state='completed') = (completed_at is not null))
);
alter table rts_agent_x.session_checkpoints enable row level security;
alter table rts_agent_x.session_checkpoints force row level security;
create policy session_select on rts_agent_x.session_checkpoints for select to authenticated using ((select auth.uid())=user_id);
create policy session_insert on rts_agent_x.session_checkpoints for insert to authenticated with check ((select auth.uid())=user_id and state='active' and revision=1);
create policy session_update on rts_agent_x.session_checkpoints for update to authenticated using ((select auth.uid())=user_id and state<>'completed') with check ((select auth.uid())=user_id);
revoke all on rts_agent_x.session_checkpoints from public, anon, authenticated;
grant select on rts_agent_x.session_checkpoints to authenticated;
grant insert (user_id,session_key,script_version) on rts_agent_x.session_checkpoints to authenticated;
grant update (state,revision,completed_at,updated_at) on rts_agent_x.session_checkpoints to authenticated;
