// Isolated, server-only localization preparation prototype. Not called by the live guide.
import { createHash } from 'node:crypto';

// Language selection is explicit; there is no locale, IP or voice inference.
export const pilotLanguages = Object.freeze({ en: 'English', bn: 'বাংলা (Bengali)', es: 'Español' });
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sourceId = /^[a-z][a-z0-9-]{0,79}$/;
const pin = /^[a-f0-9]{64}$/;
const endpoint = 'https://translation.googleapis.com/language/translate/v2';
const maxBatch = 5000;
const maxItems = 128;
export function confirmedLanguage(choice, confirmed) {
  if (confirmed !== true || typeof choice !== 'string' || !Object.hasOwn(pilotLanguages, choice)) throw Error('Explicit supported language selection required');
  return choice;
}

// Each segment retains a stable id and role supplied by the approved-source adapter.
// Do not infer whether a heading or a guide note is spoken from translated text.
function validate(source) {
  if (!source || !sourceId.test(source.id) || !pin.test(source.scriptVersion) || !Array.isArray(source.segments) || !source.segments.length) throw Error('Pinned approved source required');
  const seen = new Set();
  for (const segment of source.segments) {
    if (!segment || typeof segment.id !== 'string' || !segment.id || seen.has(segment.id) || !['spoken','guide','structural'].includes(segment.role) || typeof segment.text !== 'string') throw Error('Invalid approved segment');
    seen.add(segment.id);
  }
}
function identity(source, language) {
  return { sourceId: source.id, sourceVersion: source.scriptVersion, sourceContentHash: hash(source.segments), language };
}
function validateVariant(variant, source, locale) {
  const key = identity(source, locale);
  if (!variant || typeof variant !== 'object' || Object.keys(key).some(k => variant[k] !== key[k]) || !['generated','approved'].includes(variant.state) || !Array.isArray(variant.segments) || variant.segments.length !== source.segments.length) throw Error('Invalid stored translation');
  for (let i = 0; i < source.segments.length; i++) {
    const original = source.segments[i], translated = variant.segments[i];
    if (!translated || translated.id !== original.id || translated.role !== original.role || typeof translated.text !== 'string' || (original.text.trim() && !translated.text.trim()) || (original.role === 'structural' && translated.text !== original.text)) throw Error('Invalid translated segment');
  }
  if (variant.variantHash !== hash(variant.segments)) throw Error('Translation integrity mismatch');
  return variant;
}
export function translationKey(source, locale) {
  validate(source);
  if (typeof locale !== 'string' || !Object.hasOwn(pilotLanguages, locale)) throw Error('Unsupported pilot language');
  return identity(source, locale);
}
export function googleTranslationClient({ apiKey, fetchImpl = fetch } = {}) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw Error('Google Translation API credential unavailable');
  return async (texts, language) => {
    if (!Array.isArray(texts) || !texts.length || texts.length > maxItems || !Object.hasOwn(pilotLanguages, language) || language === 'en' || texts.some(t => typeof t !== 'string' || !t.trim()) || texts.reduce((n,t)=>n+[...t].length,0)>maxBatch) throw Error('Translation request rejected');
    const response = await fetchImpl(endpoint, { method:'POST', headers:{'Content-Type':'application/json','x-goog-api-key':apiKey}, body:JSON.stringify({ q:texts, source:'en', target:language, format:'text', model:'nmt' }), signal:AbortSignal.timeout(20000) });
    // Do not log request, raw response, or credentials.
    if (!response.ok) throw Error('Google translation failed');
    const body = await response.json();
    const result = body?.data?.translations?.map(item=>item?.translatedText);
    if (!Array.isArray(result) || result.length !== texts.length || result.some(t=>typeof t !== 'string' || !t.trim())) throw Error('Invalid Google translation result');
    return result;
  };
}
function batch(jobs) {
  const batches=[]; let current=[]; let chars=0;
  for (const job of jobs) {
    const n=[...job.text].length;
    // Reject oversized content without splitting or changing the approved segment.
    if (n > maxBatch) throw Error('Approved segment requires smaller translation preparation segments');
    if (current.length === maxItems || chars+n > maxBatch) { batches.push(current); current=[]; chars=0; }
    current.push(job); chars+=n;
  }
  if (current.length) batches.push(current);
  return batches;
}
// This function belongs in an authorized administrative preparation job, not in a
// participant request. Cache.withLock must enforce a cross-process lock per key.
// No live calls occur until the caller explicitly invokes this function with the
// real provider. Generated variants are not silently promoted to approved.
export async function prepareTranslation({source, language, confirmed, cache, translate}) {
  validate(source);
  const locale=confirmedLanguage(language,confirmed);
  const key=translationKey(source,locale);
  if (locale==='en') return {...key,state:'approved',segments:source.segments.map(s=>({...s})),variantHash:hash(source.segments)};
  if (!cache || typeof cache.withLock !== 'function' || typeof cache.get !== 'function' || typeof cache.put !== 'function' || typeof translate !== 'function') throw Error('Translation preparation dependencies unavailable');
  return cache.withLock(key, async(scoped)=>{
    const locked=scoped??cache;
    const stored=await locked.get(key);
    if (stored) return validateVariant(stored,source,locale);
    const segments=source.segments.map(s=>({...s}));
    const jobs=segments.map((s,i)=>({...s,i})).filter(s=>s.role!=='structural' && s.text.trim());
    for (const group of batch(jobs)) {
      const result=await translate(group.map(s=>s.text),locale);
      if (!Array.isArray(result) || result.length!==group.length || result.some(t=>typeof t !== 'string' || !t.trim())) throw Error('Invalid translation response');
      for (let i=0;i<group.length;i++) segments[group[i].i].text=result[i];
    }
    const variant={...key,state:'generated',segments,variantHash:hash(segments)};
    validateVariant(variant,source,locale);
    await locked.put(key,variant);
    return variant;
  });
}
// Runtime-facing lookup never invokes Google. It never falls back silently.
export async function loadApprovedTranslation({source, language, confirmed, cache}) {
  validate(source);
  const locale=confirmedLanguage(language,confirmed);
  if(locale==='en') return {...translationKey(source,locale),state:'approved',segments:source.segments.map(s=>({...s})),variantHash:hash(source.segments)};
  const variant=await cache.get(translationKey(source,locale));
  if (!variant || variant.state!=='approved') return null;
  return validateVariant(variant,source,locale);
}

// Adapter for an authorized, separate administrative connection. The accompanying
// SQL is a draft only: no runtime or participant process has been wired to it.
export function postgresLocalizationCache(pool) {
  const parts=k=>[k.sourceId,k.sourceVersion,k.sourceContentHash,k.language];
  const adapter=client=>({
    async get(k) {
      const r=await client.query('select variant from rts_agent_x.localized_sources where source_id=$1 and source_version=$2 and source_content_hash=$3 and locale=$4',parts(k));
      return r.rows[0]?.variant??null;
    },
    async put(k,v) {
      // Generated variants are inserted once; this path cannot overwrite or
      // approve a version. Promotion is a separate authorized action.
      if(v.state!=='generated')throw Error('Generated translation required');
      const r=await client.query('insert into rts_agent_x.localized_sources(source_id,source_version,source_content_hash,locale,variant) values($1,$2,$3,$4,$5::jsonb) on conflict do nothing returning source_id',[...parts(k),JSON.stringify(v)]);
      if(r.rowCount!==1)throw Error('Translation cache write conflict');
    }
  });
  return {...adapter(pool),async withLock(k,run){
    const client=await pool.connect();
    try {
      await client.query('begin');
      await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(parts(k))]);
      const result=await run(adapter(client));
      await client.query('commit');return result;
    }catch(error){await client.query('rollback').catch(()=>{});throw error;}finally{client.release();}
  }};
}
