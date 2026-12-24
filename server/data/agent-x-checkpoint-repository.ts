import type pg from 'pg';

type State = 'active' | 'paused' | 'completed';
type Key = Readonly<{ sessionKey: string; scriptVersion: string }>;
type Save = Key & Readonly<{ expectedRevision: number; state: State }>;
type Checkpoint = Readonly<{ state: State; revision: number; completedAt: Date | null }>;

const columns = 'state, revision, completed_at as "completedAt"';
const table = 'rts_agent_x.session_checkpoints';

function validate(key: Key) {
  if (!/^[a-z0-9][a-z0-9._-]{0,127}$/.test(key.sessionKey)
      || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(key.scriptVersion)) {
    throw new Error('Invalid session identity.');
  }
}

async function authenticated<T>(pool:pg.Pool, actorId: string, run: (client: pg.PoolClient) => Promise<T>) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(actorId)) {
    throw new Error('Authenticated actor required.');
  }
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('set local role authenticated');
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: actorId })]);
    await client.query("select set_config('request.jwt.claim.sub', $1, true)", [actorId]);
    const result = await run(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

// Authenticated read-only hint for the private entry screen. Return status
// is not a completion, a new checkpoint, or permission to bypass consent.
export async function hasAgentXPriorCheckpoint(pool:pg.Pool, actorId:string):Promise<boolean>{
  return authenticated(pool,actorId,async client=>{
    const result=await client.query<{present:boolean}>(
      `select exists(select 1 from ${table} where user_id=$1) as present`,[actorId]);
    if(typeof result.rows[0]?.present!=='boolean')throw new Error('Checkpoint lookup unavailable.');
    return result.rows[0].present;
  });
}

// Internal only: caller resolves verified actor and approved session/version.
// Session start is the only resume point. The runtime must enforce the authored
// practice periods and participant intent before completing or advancing a session.
export function agentXCheckpointRepository(pool: pg.Pool) {
  return {
    async get(actorId: string, key: Key): Promise<Checkpoint | null> {
      validate(key);
      return authenticated(pool,actorId, async client => {
        const result = await client.query<Checkpoint>(
          `select ${columns} from ${table} where user_id=$1 and session_key=$2 and script_version=$3`,
          [actorId, key.sessionKey, key.scriptVersion],
        );
        return result.rows[0] ?? null;
      });
    },
    async save(actorId: string, input: Save): Promise<Checkpoint | null> {
      validate(input);
      if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision >= 2147483647
          || !['active','paused','completed'].includes(input.state)) throw new Error('Invalid checkpoint.');
      if (input.expectedRevision === 0 && input.state !== 'active') return null;
      return authenticated(pool,actorId, async client => {
        const keys = [actorId, input.sessionKey, input.scriptVersion];
        const result = input.expectedRevision === 0
          ? await client.query<Checkpoint>(
            `insert into ${table}(user_id,session_key,script_version)
             values($1,$2,$3) on conflict do nothing returning ${columns}`, keys)
          : await client.query<Checkpoint>(
            `update ${table} set state=$4,revision=revision+1,updated_at=now(),
             completed_at=case when $4='completed' then now() else null end
             where user_id=$1 and session_key=$2 and script_version=$3 and revision=$5
               and state <> 'completed' and (state='active' or $4='active')
             returning ${columns}`, [...keys,input.state,input.expectedRevision]);
        return result.rows[0] ?? null;
      });
    },
  };
}

