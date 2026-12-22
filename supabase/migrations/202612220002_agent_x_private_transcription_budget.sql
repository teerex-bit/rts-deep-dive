-- Private pilot only. Do not apply to the shared/live database.
-- Existing policies remain disabled for transcription until all three
-- speech-specific upper bounds are explicitly reviewed and provisioned.
alter table rts_agent_x.pilot_budget
  add column transcription_model text check (length(transcription_model) between 1 and 128),
  add column transcription_max_bytes integer check (transcription_max_bytes between 1 and 524288),
  add column transcription_max_duration_ms integer check (transcription_max_duration_ms between 1 and 20000),
  add column transcription_call_microusd bigint check (transcription_call_microusd > 0),
  add constraint pilot_transcription_policy_complete check (
    num_nonnulls(transcription_model, transcription_max_bytes, transcription_max_duration_ms, transcription_call_microusd) in (0,4)
  );
alter table rts_agent_x.pilot_budget_reservations
  drop constraint pilot_budget_reservations_lane_check,
  add constraint pilot_budget_reservations_lane_check check (lane in ('guide','voice','transcription'));
-- No row, funding, provider selection, access grant, or policy activation.
