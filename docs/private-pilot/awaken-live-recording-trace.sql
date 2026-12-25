-- Additive, private-pilot only. Existing diagnostic rows remain unchanged (NULL).
alter table rts_agent_x.awaken_recordings add column live_trace jsonb;
alter table rts_agent_x.awaken_recordings add constraint awaken_recordings_live_trace_check check (live_trace is null or (jsonb_typeof(live_trace)='array' and octet_length(live_trace::text)<=1000000));
