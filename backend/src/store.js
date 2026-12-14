// Data access layer. One small interface, two backends:
//   - Supabase (Postgres) when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set
//   - a local JSON file (data/local-db.json) otherwise, so the app runs with zero setup.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

export const TABLES = [
  'users', 'stores', 'suppliers', 'products', 'supplier_prices', 'batches', 'sales',
  'customers', 'orders', 'reminders', 'transactions', 'import_history', 'shop_requests'
];

// select(table, match, { gte: { column: value } })
const passesRange = (row, gte = {}) => Object.entries(gte).every(([k, v]) => row[k] != null && String(row[k]) >= String(v));

const here = path.dirname(fileURLToPath(import.meta.url));

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function matches(row, match) {
  return Object.entries(match).every(([k, v]) => row[k] === v);
}

async function jsonStore() {
  const file = path.join(here, '..', 'data', 'local-db.json');
  let db;
  try {
    db = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    db = {};
  }
  for (const t of TABLES) db[t] ||= [];
  let queue = Promise.resolve();
  const persist = () => {
    const snapshot = JSON.stringify(db);
    queue = queue.then(async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      await fs.writeFile(tmp, snapshot, 'utf8');
      await fs.rename(tmp, file);
    });
    return queue;
  };
  const clone = v => structuredClone(v);

  return {
    kind: 'local',
    async select(table, match = {}, opts = {}) {
      return clone(db[table].filter(r => matches(r, match) && passesRange(r, opts.gte)));
    },
    async insert(table, rows) {
      const list = Array.isArray(rows) ? rows : [rows];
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
    async remove(table, id) {
      db[table] = db[table].filter(r => r.id !== id);
      await persist();
    },
    async removeWhere(table, match) {
      db[table] = db[table].filter(r => !matches(r, match));
      await persist();
    }
  };
}

function supabaseStore(url, key) {
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const check = ({ data, error }, what) => {
    if (error) {
      console.error(`[supabase] ${what}:`, error.message);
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
    async select(table, match = {}, opts = {}) {
      // PostgREST returns at most 1000 rows per request, so page through larger results.
      const rows = [];
      for (let from = 0; ; from += 1000) {
        let q = applyMatch(sb.from(table).select('*'), match);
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
    async remove(table, id) {
      check(await sb.from(table).delete().eq('id', id), `delete ${table}`);
    },
    async removeWhere(table, match) {
      if (!Object.keys(match).length) throw new Error('removeWhere needs a filter.');
      check(await applyMatch(sb.from(table).delete(), match), `delete ${table}`);
    }
  };
}

export async function createStore() {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY) return supabaseStore(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  return jsonStore();
}
