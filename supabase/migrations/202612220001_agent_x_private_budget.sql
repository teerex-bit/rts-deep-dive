-- Private pilot candidate only. Never apply to a shared/production database.
-- No default policy, rates, funding, or enabled row. A separate reviewed
-- private database must be explicitly provisioned with upper-bound costs.
create table rts_agent_x.pilot_budget (
  budget_key text primary key check (budget_key='private-pilot'),
  enabled boolean not null default false,
  expires_at timestamptz not null,
  cap_microusd bigint not null check (cap_microusd > 0),
  reserved_microusd bigint not null default 0 check (reserved_microusd >= 0 and reserved_microusd <= cap_microusd),
  guide_model text not null check (length(guide_model) between 1 and 128),
  guide_max_input_bytes integer not null check (guide_max_input_bytes > 0),
  guide_max_output_tokens integer not null check (guide_max_output_tokens between 1 and 16384),
  guide_call_microusd bigint not null check (guide_call_microusd > 0),
  voice_profile text not null check (length(voice_profile) between 1 and 128),
  voice_max_characters integer not null check (voice_max_characters > 0),
  voice_call_microusd bigint not null check (voice_call_microusd > 0)
);
create table rts_agent_x.pilot_budget_reservations (
  id uuid primary key,
  budget_key text not null references rts_agent_x.pilot_budget(budget_key),
  lane text not null check (lane in ('guide','voice')),
  reserved_microusd bigint not null check (reserved_microusd > 0),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  outcome text check (outcome in ('success','unknown','not_dispatched')),
  check ((settled_at is null) = (outcome is null))
);
alter table rts_agent_x.pilot_budget enable row level security;
alter table rts_agent_x.pilot_budget_reservations enable row level security;
revoke all on rts_agent_x.pilot_budget, rts_agent_x.pilot_budget_reservations from public, anon, authenticated;
-- No participant identifiers, dialogue, or curriculum stored here.
-- No automatic refunds or expiry of reservations, including ambiguous charges.
