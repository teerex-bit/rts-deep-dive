# SAI multilingual preparation pilot (isolated, not deployed)

Keep the working English formation path untouched. The new module is not imported by the live guide. It uses the existing Google Cloud Translation Basic REST API; it does not implement a new translation model or send private participant conversation to Google. The only translator inputs are authorized static curriculum and welcome segment texts.

## Smallest route to a verified language pilot

1. Let the participant explicitly select a language (native-script labels, online text control; a spoken request can propose a choice, but must be confirmed). Persist the chosen language against the authenticated participant ID, not a browser/IP/country guess. English remains the default until selection; never change mid-session based on speech detection.
2. Use the existing server-side `resolveApprovedAgentXSession` output after its English session boundaries are resolved. Treat `scriptVersion` and `sessionKey` as the original formation checkpoint identity regardless of language. Build stable segment IDs from paragraph indexes and classify spoken passages, guide-only notes and structural markers using the existing authored structure before translation. Include the fixed welcome and theological response in a separately versioned source bundle. Structural markers stay unchanged, so translated titles never accidentally break session slicing. Do not expose source documents to the browser or commit their texts/translations to the public repository.
3. Pre-translate only the requested language and version in an authorized server-side job, using Google Cloud Translation Basic v2. The adapter sends plain text in documented batches of at most 128 strings and 5,000 code points. It reuses stored variants and serializes concurrent preparation by the cache key. No participant request directly invokes a translation job. Google's monthly standard free allowance and unit pricing apply; failed multi-batch runs can incur partial charges, so verify quota and use a bounded, operator-driven job before paid calls.
4. Assess the generated translation for preserved theological meaning, session gates, script structure, names and the fixed answer; mark the verified variant approved through a separate authorized operator action. Keep translated content stable for reuse. The runtime lookup does not translate, claim approval, or silently substitute English if the requested version is not available. Variants are keyed by original source version, exact segment digest and language; source changes never reuse stale variants.
5. Wire the authorized language variant into both native-live start and prefill calls (current implementation prepares English payload on both), verified server actor and recording-guard bindings. Preserve the source version/checkpoint identity while binding each attempt to a translation digest and confirmed locale. Adapt live transcript closing and resume-anchor matching to the localized text while storing the same original paragraph index. Confirm no previously completed session becomes active again. The localized welcome/fixed answer must keep the same mandatory semantics, and participant prompts/labels and conversation must use the confirmed language. Actual voice recognition, pronunciation, delivery, interruption, pause, resume, closing checks, recordings and practice transitions must be tested in that language. No language support is claimed until a live end-to-end trial succeeds.

## Persistence design draft (not applied)

Create a server-only translation cache in the isolated pilot database, no access for `anon` or normal participants; grants to a dedicated server job/read-only role can be provisioned only after reviewing existing database permissions. The prototype adapter expects the following schema. Do not paste its DDL into the live database during the English walkthrough.

```sql
create table rts_agent_x.localized_sources (
 source_id text not null,
 source_version text not null,
 source_content_hash text not null,
 locale text not null,
 variant jsonb not null,
 created_at timestamptz not null default now(),
 primary key (source_id, source_version, source_content_hash, locale)
);
alter table rts_agent_x.localized_sources enable row level security;
revoke all on rts_agent_x.localized_sources from public, anon, authenticated;
```

Keep participant preferences in their existing authenticated profile if there is an existing suitable profile field; otherwise add a small actor-scoped locale table with RLS and server-authorized update. Do not write locale into the curriculum progress record or change the progress schema. Review database policy and migration in a separate private test before application. No storage or authentication changes have been applied by this prototype.

## Local verification

`node --test server/ai/agent-x-localization.test.mjs` uses synthetic text, a mock fetch and mocked cache transactions only. It tests explicit confirmation, English bypass, cache versioning, no repeat translation, concurrency, preserving segment identity/roles, failure, batching, and the documented Google REST contract. No external calls, credentials, source text, or participant records are included.

Official references: https://docs.cloud.google.com/translate/docs/reference/rest/v2/translate ; https://docs.cloud.google.com/translate/quotas ; https://docs.cloud.google.com/translate/docs/authentication .
