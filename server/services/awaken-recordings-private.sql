-- Apply only to the isolated private pilot database, never production.
create table rts_agent_x.awaken_recordings (
  id uuid primary key,
  actor_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  saved_at timestamptz not null default clock_timestamp(),
  kind text not null check(kind in ('test','awaken')),
  state text not null default 'recording' check(state in ('recording','partial','complete')),
  mime text not null check(mime in ('audio/webm','audio/webm;codecs=opus')),
  next_seq integer not null default 0 check(next_seq between 0 and 2000),
  total_bytes integer not null default 0 check(total_bytes between 0 and 31457280)
);
create index awaken_recordings_actor_idx on rts_agent_x.awaken_recordings(actor_id,created_at desc);
create table rts_agent_x.awaken_recording_chunks (
  recording_id uuid not null references rts_agent_x.awaken_recordings(id),
  seq integer not null check(seq between 0 and 1999),
  audio bytea not null check(octet_length(audio) between 1 and 2097152),
  primary key(recording_id,seq)
);
alter table rts_agent_x.awaken_recordings enable row level security;
alter table rts_agent_x.awaken_recording_chunks enable row level security;
revoke all on rts_agent_x.awaken_recordings,rts_agent_x.awaken_recording_chunks from public,anon,authenticated,service_role;
grant select,insert,update on rts_agent_x.awaken_recordings to rts_agent_x_pilot;
grant select,insert on rts_agent_x.awaken_recording_chunks to rts_agent_x_pilot;
create policy awaken_recordings_owner on rts_agent_x.awaken_recordings to rts_agent_x_pilot
 using (actor_id::text = current_setting('rts.recording_actor',true))
 with check (actor_id::text = current_setting('rts.recording_actor',true));
create policy awaken_chunks_owner on rts_agent_x.awaken_recording_chunks to rts_agent_x_pilot
 using (exists(select 1 from rts_agent_x.awaken_recordings r where r.id=recording_id))
 with check (exists(select 1 from rts_agent_x.awaken_recordings r where r.id=recording_id));
