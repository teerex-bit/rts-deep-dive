import test from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import pg from 'pg';
import { privatePilotPoolOptions } from '../../server/data/private-pilot-tls.ts';

const db = 'postgresql://rts_agent_x_pilot.lceftebcoodtjvswxmfs:fixture@aws-0-ca-central-1.pooler.supabase.com:5432/postgres';

test('pg retains the pinned Supabase root and hostname verification, not the URL SSL override', () => {
  const options = privatePilotPoolOptions(db+'?sslmode=verify-full');
  const client = new pg.Client(options);
  const ssl = client.connectionParameters.ssl;
  assert.equal(ssl.rejectUnauthorized, true);
  assert.equal(ssl.servername, 'aws-0-ca-central-1.pooler.supabase.com');
  assert.equal(new X509Certificate(ssl.ca).fingerprint256,
    '80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA');
  assert.equal(new URL(options.connectionString).search, '');
});

test('private pool rejects other projects, TLS downgrades, and connection overrides', () => {
  for (const url of [
    db.replace('lceftebcoodtjvswxmfs','zxikzybpodxecgpkncix'),
    db.replace('aws-0-ca-central-1.pooler.supabase.com','wrong.example'),
    db+'?sslmode=disable',
    db+'?sslmode=verify-full&ssl=no-verify',
    db+'?host=wrong.example',
  ]) assert.throws(() => privatePilotPoolOptions(url));
});
