// Records live in Postgres when DATABASE_URL is set, else in data/db.json (local use only).
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

export async function createStore() {
  const url = process.env.DATABASE_URL;
  if (url) {
    const local = /@(localhost|127\.0\.0\.1)|\.internal|@dpg-[^./]+[:/]/.test(url);
    const pool = new pg.Pool({ connectionString: url, ssl: local || url.includes('sslmode=') ? undefined : { rejectUnauthorized: true } });
    await pool.query(`CREATE TABLE IF NOT EXISTS records(
      collection text, id text, data jsonb NOT NULL, created timestamptz DEFAULT now(),
      PRIMARY KEY(collection,id))`);
    return {
      durable: true,
      async insert(c, id, data) {
        const r = await pool.query('INSERT INTO records(collection,id,data) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [c, id, data]);
        return r.rowCount === 1;
      },
      async put(c, id, data) {
        await pool.query('INSERT INTO records(collection,id,data) VALUES($1,$2,$3) ON CONFLICT (collection,id) DO UPDATE SET data=$3', [c, id, data]);
      },
      async get(c, id) { return (await pool.query('SELECT data FROM records WHERE collection=$1 AND id=$2', [c, id])).rows[0]?.data; },
      async list(c) { return (await pool.query('SELECT data FROM records WHERE collection=$1 ORDER BY created DESC', [c])).rows.map(r => r.data); },
      async remove(c, id) { await pool.query('DELETE FROM records WHERE collection=$1 AND id=$2', [c, id]); }
    };
  }
  const file = process.env.DATA_FILE || path.resolve('data/db.json');
  let db = {};
  try { db = JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  let queue = Promise.resolve();
  const save = () => (queue = queue.then(() => fs.writeFile(file, JSON.stringify(db))));
  const col = c => (db[c] ||= {});
  return {
    durable: Boolean(process.env.DATA_FILE), // an explicit path means a persistent disk
    async insert(c, id, data) { if (col(c)[id]) return false; col(c)[id] = data; await save(); return true; },
    async put(c, id, data) { col(c)[id] = data; await save(); },
    async get(c, id) { return Object.hasOwn(col(c), id) ? col(c)[id] : undefined; },
    async list(c) { return Object.values(col(c)).reverse(); },
    async remove(c, id) { delete col(c)[id]; await save(); }
  };
}
