create table rts_agent_x.prepared_introduction_audio (
  script_version text not null check (script_version ~ '^[a-f0-9]{64}$'),
  model text not null check (model = 'gpt-live-1.1'),
  voice text not null check (voice = 'vesper'),
  text_hash text not null check (text_hash ~ '^[a-f0-9]{64}$'),
  audio_hash text not null check (audio_hash ~ '^[a-f0-9]{64}$'),
  verified boolean not null check (verified),
  audio bytea not null check (octet_length(audio) between 46 and 1700044),
  created_at timestamptz not null default clock_timestamp(),
  primary key(script_version,model,voice,text_hash)
);
alter table rts_agent_x.prepared_introduction_audio enable row level security;
revoke all on rts_agent_x.prepared_introduction_audio from public, anon, authenticated, service_role, rts_agent_x_pilot;
grant select, insert on rts_agent_x.prepared_introduction_audio to rts_agent_x_pilot;
create policy prepared_intro_read on rts_agent_x.prepared_introduction_audio for select to rts_agent_x_pilot using (true);
create policy prepared_intro_insert on rts_agent_x.prepared_introduction_audio for insert to rts_agent_x_pilot with check (verified and model = 'gpt-live-1.1' and voice = 'vesper');