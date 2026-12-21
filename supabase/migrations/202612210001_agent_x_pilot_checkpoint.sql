-- Isolated Agent X pilot only. No existing progress or curriculum contract changes.
-- Keep this cursor outside PostgREST's exposed schemas.
create table rts_private.agent_x_checkpoints (
  user_id uuid not null references auth.users(id) on delete cascade,
  script_key text not null check (script_key ~ '^[a-z0-9][a-z0-9._-]{0,127}$'),
  script_version text not null check (script_version ~ '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$'),
  next_paragraph integer not null default 0 check (next_paragraph >= 0),
  state text not null default 'active' check (state in ('active', 'paused', 'waiting_for_practice')),
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, script_key, script_version)
);

alter table rts_private.agent_x_checkpoints enable row level security;
alter table rts_private.agent_x_checkpoints force row level security;

create policy agent_x_checkpoint_select on rts_private.agent_x_checkpoints
  for select to authenticated using ((select auth.uid()) = user_id);
create policy agent_x_checkpoint_insert on rts_private.agent_x_checkpoints
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy agent_x_checkpoint_update on rts_private.agent_x_checkpoints
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on rts_private.agent_x_checkpoints from public, anon, authenticated;
grant select, insert on rts_private.agent_x_checkpoints to authenticated;
grant update (next_paragraph, state, revision, updated_at)
  on rts_private.agent_x_checkpoints to authenticated;
