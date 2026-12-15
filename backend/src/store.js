// Data access layer. One small interface, two backends:
//   - Supabase (Postgres) when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set
//   - a local JSON file (data/local-db.json) otherwise, for working on one computer.
//
// Nothing is ever deleted. "Removing" a row stamps deleted_at + archive_id on it;
// normal reads skip those rows and restoreArchive() brings them back.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

export const TABLES = [
  'users', 'stores', 'suppliers', 'products', 'supplier_prices', 'batches', 'sales',
  'customers', 'orders', 'reminders', 'transactions', 'import_history', 'shop_requests', 'archives'
];

// select(table, match, { gte: { column: value }, archived: true to include archived rows })
const passesRange = (row, gte = {}) => Object.entries(gte).every(([k, v]) => row[k] != null && String(row[k]) >= String(v));

const here = path.dirname(fileURLToPath(import.meta.url));
const wait = ms => new Promise(r => setTimeout(r, ms));
const httpError = (status, message, extra) => Object.assign(new Error(message), { status, extra });
const matches = (row, match) => Object.entries(match).every(([k, v]) => row[k] === v);

async function jsonStore() {
  const dir = process.env.LOCAL_DATA_DIR || path.join(here, '..', 'data');
  const file = path.join(dir, 'local-db.json');
  let db = {};
  let text = null;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e; // unreadable is not the same as missing: never start empty over real data
  }
  if (text !== null) {
    try {
      db = JSON.parse(text);
    } catch {
      throw new Error(`The data file ${file} is damaged. Nothing was changed. Restore a copy from ${path.join(dir, 'backups')} and start again.`);
    }
    // One backup per day, taken before anything is written. Backups are never removed.
    const backup = path.join(dir, 'backups', `local-db-${new Date().toISOString().slice(0, 10)}.json`);
    await fs.mkdir(path.dirname(backup), { recursive: true });
    await fs.writeFile(backup, text, { flag: 'wx' }).catch(e => { if (e.code !== 'EEXIST') throw e; });
  }
  for (const t of TABLES) db[t] ||= [];

  const write = async snapshot => {
    await fs.mkdir(dir, { recursive: true });
    const tmp = file + '.tmp';
    const handle = await fs.open(tmp, 'w');
    try { await handle.writeFile(snapshot, 'utf8'); await handle.sync(); } finally { await handle.close(); }
    // Windows can briefly lock a file (antivirus, sync tools): retry before giving up.
    for (let i = 0; ; i++) {
      try { return await fs.rename(tmp, file); }
      catch (e) { if (i >= 5) throw e; await wait(50 * (i + 1)); }
    }
  };
  let queue = Promise.resolve();
  const persist = () => {
    const snapshot = JSON.stringify(db);
    // A failed save must not stop the saves after it.
    queue = queue.catch(() => {}).then(() => write(snapshot));
    return queue;
  };
  const clone = v => structuredClone(v);

  return {
    kind: 'local',
    async verify() {},
    async select(table, match = {}, opts = {}) {
      return clone(db[table].filter(r => (opts.archived || !r.deleted_at) && matches(r, match) && passesRange(r, opts.gte)));
    },
    async insert(table, rows) {
      const list = Array.isArray(rows) ? rows : [rows];
      if (table === 'users' && list.some(n => db.users.some(u => (n.email && u.email === n.email) || (n.phone && u.phone === n.phone)))) throw httpError(409, 'That record already exists.');
      db[table].push(...clone(list));
      await persist();
      return clone(list);
    },
    async update(table, id, patch) {
      const row = db[table].find(r => r.id === id);
      if (!row) throw httpError(404, 'That record was not found.');
      Object.assign(row, clone(patch));
      await persist();
      return clone(row);
    },
    async archiveWhere(table, match, archiveId) {
      const at = new Date().toISOString();
      for (const r of db[table]) if (!r.deleted_at && matches(r, match)) Object.assign(r, { deleted_at: at, archive_id: archiveId });
      await persist();
    },
    async restoreArchive(table, archiveId) {
      for (const r of db[table]) if (r.archive_id === archiveId) Object.assign(r, { deleted_at: null, archive_id: null });
      await persist();
    }
  };
}

function supabaseStore(url, key) {
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const check = ({ data, error }, what) => {
    if (error) {
      console.error(`[supabase] ${what}:`, error.message);
      if (error.code === '23505') throw httpError(409, 'That record already exists.');
      throw httpError(502, 'The database request failed. Check the server logs.');
    }
    return data;
  };
  const applyMatch = (q, match) => {
    for (const [k, v] of Object.entries(match)) q = v === null ? q.is(k, null) : q.eq(k, v);
    return q;
  };

  return {
    kind: 'supabase',
    // Confirms the database is reachable and has the current schema.
    async verify() {
      for (const [table, columns] of [['users', 'id,phone,password_hash,token_version,use_demo,deleted_at'], ['stores', 'id,is_trial,deleted_at'], ['archives', 'id']]) {
        const { error } = await sb.from(table).select(columns).limit(1);
        if (!error) continue;
        console.error('[supabase] check failed:', error.message);
        const outdated = ['42703', '42P01', 'PGRST204', 'PGRST205'].includes(error.code);
        throw httpError(503, outdated
          ? 'The database needs an update. Run backend/supabase/schema.sql in the Supabase SQL Editor, then reload.'
          : 'The database cannot be reached. Check the Supabase URL and key, and that the project is not paused.', { code: 'DATABASE' });
      }
    },
    async select(table, match = {}, opts = {}) {
      // PostgREST returns at most 1000 rows per request, so page through larger results.
      const rows = [];
      for (let from = 0; ; from += 1000) {
        let q = applyMatch(sb.from(table).select('*'), match);
        if (!opts.archived) q = q.is('deleted_at', null);
        for (const [k, v] of Object.entries(opts.gte || {})) q = q.gte(k, v);
        const page = check(await q.order('id').range(from, from + 999), `select ${table}`) || [];
        rows.push(...page);
        if (page.length < 1000) return rows;
      }
    },
    async insert(table, rows) {
      const list = Array.isArray(rows) ? rows : [rows];
      if (!list.length) return [];
      return check(await sb.from(table).insert(list).select('*'), `insert ${table}`);
    },
    async update(table, id, patch) {
      const data = check(await sb.from(table).update(patch).eq('id', id).select('*'), `update ${table}`);
      if (!data?.length) throw httpError(404, 'That record was not found.');
      return data[0];
    },
    async archiveWhere(table, match, archiveId) {
      if (!Object.keys(match).length) throw new Error('archiveWhere needs a filter.');
      check(await applyMatch(sb.from(table).update({ deleted_at: new Date().toISOString(), archive_id: archiveId }), match).is('deleted_at', null), `archive ${table}`);
    },
    async restoreArchive(table, archiveId) {
      check(await sb.from(table).update({ deleted_at: null, archive_id: null }).eq('archive_id', archiveId), `restore ${table}`);
    }
  };
}

// Accepts the project URL as people really paste it: without https://, with quotes, spaces or a
// path at the end, or just the project ID. Returns null for anything else.
export function projectUrl(value) {
  const raw = String(value || '').trim().replace(/^["']+|["']+$/g, '').trim();
  if (/^[a-z0-9]{20}$/.test(raw)) return `https://${raw}.supabase.co`;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (/[@\s]/.test(raw) || !/^https?:$/.test(url.protocol) || !(url.hostname.includes('.') || url.hostname === 'localhost')) return null;
    if (/(^|\.)supabase\.com$/.test(url.hostname)) {
      const id = /\/project\/([a-z0-9]{20})/.exec(url.pathname)?.[1]; // a dashboard link
      return id ? `https://${id}.supabase.co` : null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

// A wrong setting stops the app from taking data, with a message that says what to fix.
const misconfigured = message => ({ kind: 'supabase', async verify() { throw httpError(503, message, { code: 'DATABASE' }); } });

export async function createStore() {
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim().replace(/^["']+|["']+$/g, '');
  if (!process.env.SUPABASE_URL?.trim() || !key) return jsonStore();
  const url = projectUrl(process.env.SUPABASE_URL);
  if (!url) return misconfigured('SUPABASE_URL is not a project URL. It should look like https://abcdefgh.supabase.co. Copy it from the Connect button in Supabase.');
  if (key.startsWith('sb_publishable_')) return misconfigured('SUPABASE_SERVICE_ROLE_KEY holds the publishable key. Use the secret key, which starts with sb_secret_.');
  return supabaseStore(url, key);
}
