// @vitest-environment node
import { describe,expect,it,vi } from 'vitest';
import type pg from 'pg';
import { hasAgentXPriorCheckpoint } from '../../server/data/agent-x-checkpoint-repository';
const actor='00000000-0000-4000-8000-000000000001';
const other='00000000-0000-4000-8000-000000000002';
function fixture(){
 let claimed:string|undefined;
 const query=vi.fn(async(sql:string,params?:string[])=>{
  if(sql.startsWith("select set_config('request.jwt.claim.sub'"))claimed=params?.[0];
  if(sql.includes('select exists(')){
   if(!sql.includes('where user_id=$1')||claimed!==params?.[0])throw Error('Cross-actor query');
   return {rows:[{present:params?.[0]===actor}]};
  }
  return {rows:[]};
 });
 const release=vi.fn();
 const connect=vi.fn(async()=>({query,release}));
 return {pool:{connect} as unknown as pg.Pool,query,release,connect};
}
describe('returning participant entry hint',()=>{
 it('reports only the authenticated actor’s prior checkpoint, using a read-only owner-scoped query',async()=>{
  const f=fixture();
  expect(await hasAgentXPriorCheckpoint(f.pool,actor)).toBe(true);
  expect(await hasAgentXPriorCheckpoint(f.pool,other)).toBe(false);
  expect(f.query.mock.calls.filter(x=>x[0].includes('select exists(')).map(x=>x[1])).toEqual([[actor],[other]]);
  expect(f.query.mock.calls.some(x=>/\b(?:insert|update|delete)\b/i.test(x[0]))).toBe(false);
  expect(f.release).toHaveBeenCalledTimes(2);
 });
 it('rejects a non-UUID before opening a database connection',async()=>{
  const f=fixture();await expect(hasAgentXPriorCheckpoint(f.pool,'invalid')).rejects.toThrow('Authenticated actor required');
  expect(f.connect).not.toHaveBeenCalled();
 });
});
