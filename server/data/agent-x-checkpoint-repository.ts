import type pg from 'pg';

type State = 'active' | 'paused' | 'waiting_for_practice';
type Key = Readonly<{ scriptKey: string; scriptVersion: string }>;
type Save = Key & Readonly<{ expectedRevision: number; nextParagraph: number; state: State }>;
type Checkpoint = Readonly<{ nextParagraph: number; state: State; revision: number }>;

const columns = 'next_paragraph as "nextParagraph", state, revision';
const table = 'rts_private.agent_x_checkpoints';

function validate(key: Key) {
  if (!/^[a-z0-9][a-z0-9._-]{0,127}$/.test(key.scriptKey)
      || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(key.scriptVersion)) {
    throw new Error('Invalid script identity.');
  }
}

// Internal only. The future server handler must obtain actorId from verified
// authentication, resolve an approved immutable script version and validate
// actual paragraph delivery/participant intent. No model or browser writes.
export function agentXCheckpointRepository(pool: pg.Pool) {
  async function authenticated<T>(actorId: string, run: (client: pg.PoolClient) => Promise<T>) {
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

  return {
    async get(actorId: string, key: Key): Promise<Checkpoint | null> {
      validate(key);
      return authenticated(actorId, async client => {
        const result = await client.query<Checkpoint>(
          `select ${columns} from ${table}
           where user_id=$1 and script_key=$2 and script_version=$3`,
          [actorId, key.scriptKey, key.scriptVersion],
        );
        return result.rows[0] ?? null;
      });
    },

    // Revision zero means the caller has not observed an existing checkpoint.
    // A null result is a conflict or invalid transition; reload before retry.
    async save(actorId: string, input: Save): Promise<Checkpoint | null> {
      validate(input);
      if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision >= 2147483647
          || !Number.isInteger(input.nextParagraph) || input.nextParagraph < 0 || input.nextParagraph >= 2147483647
          || !['active', 'paused', 'waiting_for_practice'].includes(input.state)) {
        throw new Error('Invalid checkpoint.');
      }
      if (input.expectedRevision === 0 && input.nextParagraph !== 0) return null;
      return authenticated(actorId, async client => {
        const keys = [actorId, input.scriptKey, input.scriptVersion];
        const result = input.expectedRevision === 0
          ? await client.query<Checkpoint>(
            `insert into ${table}(user_id,script_key,script_version,next_paragraph,state)
             values($1,$2,$3,$4,$5) on conflict do nothing returning ${columns}`,
            [...keys, input.nextParagraph, input.state],
          )
          : await client.query<Checkpoint>(
            `update ${table} set next_paragraph=$4,state=$5,revision=revision+1,updated_at=now()
             where user_id=$1 and script_key=$2 and script_version=$3 and revision=$6
               and $4 between next_paragraph and next_paragraph+1
               and ($4=next_paragraph or (state='active' and $5='active'))
             returning ${columns}`,
            [...keys, input.nextParagraph, input.state, input.expectedRevision],
          );
        return result.rows[0] ?? null;
      });
    },
  };
}
