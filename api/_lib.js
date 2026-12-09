// HotelOps server library: Google Sheets store, auth, roles.
// Secrets come only from Vercel environment variables. Nothing secret is sent to the browser.
import crypto from 'node:crypto';

const ENV = () => ({
  email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '',
  key: (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
  sheet: process.env.SHEET_ID || '',
  secret: process.env.SESSION_SECRET || '',
  setupKey: process.env.SETUP_KEY || '',
  api: process.env.SHEETS_API_BASE || 'https://sheets.googleapis.com/v4/spreadsheets', // overridable for tests
  tokenUrl: process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token',
});
export const configured = () => { const e = ENV(); return !!(e.email && e.key && e.sheet && e.secret); };

/* ---------- tables: one tab each; fixed columns, anything else goes in "extra" ---------- */
const SYS = ['extra', 'updated_at', 'updated_by', 'deleted'];
export const TABLES = {
  Meta: ['id', 'value'],
  Users: ['id', 'name', 'role', 'active', 'pin_hash'],
  Rooms: ['id', 'name', 'active', 'hist'],
  Products: ['id', 'name', 'section', 'units', 'open', 'avg', 'sd', 'active', 'hist'],
  Bookings: ['id', 'guest', 'phone', 'room', 'in', 'out', 'rate', 'status', 'booked', 'cancelDate', 'fee', 'note', 'src'],
  Blocks: ['id', 'room', 'from', 'to', 'reason'],
  Walkins: ['id', 'date', 'room', 'guest', 'rate', 'cash', 'transfer', 'src'],
  ShortRests: ['id', 'date', 'room', 'guest', 'tin', 'tout', 'amount', 'cash', 'transfer', 'src'],
  Payments: ['id', 'date', 'booking', 'method', 'amount', 'note', 'src'],
  Debts: ['id', 'date', 'side', 'name', 'type', 'amount', 'method', 'src'],
  Expenses: ['id', 'date', 'account', 'category', 'details', 'paid', 'amount', 'src'],
  BarDays: ['id', 'date', 'cash', 'bought', 'src'],
  BarLines: ['id', 'date', 'product', 'ctn', 'sold', 'dmg', 'adj', 'count'],
  MeatDays: ['id', 'date', 'sales', 'cash', 'inQty', 'soldQty', 'spoilt', 'spendBank', 'spendCash', 'src'],
  DayClose: ['id', 'account', 'date', 'bankActual', 'override', 'banked', 'cashCount', 'otherCash', 'otherTransfer', 'src'],
  Receipts: ['id', 'no', 'date', 'kind', 'ref', 'guest', 'amount', 'by', 'src'],
  KitchenCapital: ['id', 'date', 'amount', 'paid', 'note', 'by', 'src'],
  Loans: ['id', 'date', 'lender', 'amount', 'repay', 'area', 'into', 'due', 'note', 'by'],
  LoanPayments: ['id', 'date', 'loan', 'amount', 'from', 'note', 'by'],
  Audit: ['id', 'ts', 'user', 'role', 'action', 'ref', 'before'],
};
const cols = t => [...TABLES[t], ...SYS];
const JSONCOLS = new Set(['hist', 'value', 'extra']);
const NUMCOLS = new Set(['repay', 'units', 'open', 'avg', 'sd', 'rate', 'fee', 'cash', 'transfer', 'amount', 'bought', 'ctn', 'sold', 'dmg', 'adj', 'count', 'sales', 'inQty', 'soldQty', 'spoilt', 'spendBank', 'spendCash', 'bankActual', 'override', 'banked', 'cashCount', 'otherCash', 'otherTransfer']);

function toRow(t, rec, user) {
  const c = cols(t), extra = {};
  Object.keys(rec).forEach(k => { if (!c.includes(k)) extra[k] = rec[k]; });
  return c.map(k => {
    if (k === 'extra') return Object.keys(extra).length ? JSON.stringify(extra) : '';
    if (k === 'updated_at') return new Date().toISOString();
    if (k === 'updated_by') return user || '';
    if (k === 'deleted') return rec.deleted || '';
    const v = rec[k];
    if (v == null) return '';
    if (JSONCOLS.has(k)) return JSON.stringify(v);
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    return v;
  });
}
function fromRow(t, row) {
  const c = cols(t), o = {};
  c.forEach((k, i) => {
    let v = row[i]; if (v === undefined || v === '') { if (k === 'deleted') o.deleted = ''; return; }
    if (k === 'updated_at' || k === 'updated_by') return;
    if (JSONCOLS.has(k)) { try { v = JSON.parse(v); } catch { } }
    else if (v === 'TRUE' || v === 'FALSE') v = v === 'TRUE';
    else if (NUMCOLS.has(k) && v !== '' && !isNaN(Number(v))) v = Number(v);
    if (k === 'extra' && v && typeof v === 'object') Object.assign(o, v); else o[k] = v;
  });
  if (o.id != null) o.id = String(o.id);
  return o;
}

/* ---------- Google auth (service account JWT, no external packages) ---------- */
let TOKEN = { v: '', exp: 0 };
const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
async function gtoken() {
  const e = ENV(); if (TOKEN.v && Date.now() < TOKEN.exp - 60000) return TOKEN.v;
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ iss: e.email, scope: 'https://www.googleapis.com/auth/spreadsheets', aud: e.tokenUrl, iat: now, exp: now + 3600 }));
  const sig = crypto.createSign('RSA-SHA256').update(head + '.' + body).sign(e.key);
  const r = await fetch(e.tokenUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + body + '.' + b64u(sig) }) });
  const j = await r.json(); if (!r.ok) throw new Error('Google sign-in failed: ' + (j.error_description || j.error || r.status));
  TOKEN = { v: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }; return TOKEN.v;
}
async function g(path, opt = {}) {
  const e = ENV(), t = await gtoken();
  const r = await fetch(e.api + '/' + e.sheet + path, { ...opt, headers: { authorization: 'Bearer ' + t, 'content-type': 'application/json', ...(opt.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Google Sheets error ' + r.status + ': ' + (j.error && j.error.message || ''));
  return j;
}
const q = s => encodeURIComponent(s);

/* ---------- store ---------- */
export async function ensureTabs() {
  const meta = await g('?fields=sheets.properties.title');
  const have = new Set((meta.sheets || []).map(s => s.properties.title));
  const missing = Object.keys(TABLES).filter(t => !have.has(t));
  if (missing.length) await g(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: missing.map(title => ({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } })) }) });
  // headers (always rewrite row 1 so new columns appear)
  await g('/values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data: Object.keys(TABLES).map(t => ({ range: t + '!A1', values: [cols(t)] })) }) });
  return missing;
}
export async function readTables(names = Object.keys(TABLES)) {
  let j;
  try { j = await readRaw(names); }
  catch (e) { if (!/parse range/i.test(e.message)) throw e; await ensureTabs(); TABS_OK = true; j = await readRaw(names); } // a newer tab not yet in the sheet
  const out = {};
  names.forEach((n, i) => { const rows = (j.valueRanges && j.valueRanges[i] && j.valueRanges[i].values) || []; out[n] = rows.map((r, k) => ({ rec: fromRow(n, r), row: k + 2 })).filter(x => x.rec.id); });
  return out;
}
async function readRaw(names) {
  return g('/values:batchGet?' + names.map(n => 'ranges=' + q(n + '!A2:ZZ')).join('&') + '&valueRenderOption=UNFORMATTED_VALUE');
}
// write many records: upsert by id; deletes are soft (row kept, "deleted" stamped)
let TABS_OK = false;
export async function writeRecords(changes, user) {
  const tabs = [...new Set(changes.map(c => c.table))];
  if (!TABS_OK) { await ensureTabs(); TABS_OK = true; } // adds any new tab (e.g. Receipts) to older sheets
  const cur = await readTables(tabs);
  const data = [], appends = {};
  for (const c of changes) {
    const existing = cur[c.table].find(x => x.rec.id === String(c.id));
    if (c.del) {
      if (!existing) continue;
      data.push({ range: c.table + '!A' + existing.row, values: [toRow(c.table, { ...existing.rec, deleted: new Date().toISOString() + ' by ' + user }, user)] });
      continue;
    }
    const row = toRow(c.table, { ...c.rec, id: String(c.id) }, user);
    if (existing) data.push({ range: c.table + '!A' + existing.row, values: [row] });
    else (appends[c.table] = appends[c.table] || []).push(row);
  }
  if (data.length) await g('/values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data }) });
  for (const t of Object.keys(appends)) await g('/values/' + q(t + '!A1') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', { method: 'POST', body: JSON.stringify({ values: appends[t] }) });
}
export async function appendAudit(rows) {
  if (!rows.length) return;
  await g('/values/' + q('Audit!A1') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', { method: 'POST', body: JSON.stringify({ values: rows.map(r => toRow('Audit', r, r.user)) }) });
}

/* ---------- PINs and sessions ---------- */
export function hashPin(pin) { const salt = crypto.randomBytes(16).toString('hex'); return salt + ':' + crypto.scryptSync(String(pin), salt, 32).toString('hex'); }
export function checkPin(pin, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, h] = stored.split(':'); const a = crypto.scryptSync(String(pin), salt, 32), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
export function makeToken(u) {
  const body = b64u(JSON.stringify({ uid: u.id, name: u.name, role: u.role, exp: Date.now() + 14 * 3600 * 1000 }));
  return body + '.' + b64u(crypto.createHmac('sha256', ENV().secret).update(body).digest());
}
export function readToken(req) {
  const h = req.headers.authorization || ''; const t = h.startsWith('Bearer ') ? h.slice(7) : '';
  const [body, sig] = t.split('.'); if (!body || !sig) return null;
  const good = b64u(crypto.createHmac('sha256', ENV().secret).update(body).digest());
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try { const p = JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
}
export const setupKeyOk = k => { const s = ENV().setupKey; return !!s && typeof k === 'string' && k.length === s.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(s)); };

/* ---------- who may write what (checked on the server, whatever the browser says) ---------- */
const ROOM_TABS = new Set(['Bookings', 'Blocks', 'Walkins', 'ShortRests', 'Payments', 'Receipts']);
const BAR_TABS = new Set(['BarDays', 'BarLines', 'MeatDays', 'KitchenCapital']);
export function canWrite(role, table, rec) {
  if (role === 'owner') return true;
  if (!rec) return false;
  if (rec.paid === 'loan') return false; // only the owner spends loan money
  const area = role === 'desk' ? 'ROOMS' : role === 'bar' ? 'BAR' : '';
  if (!area) return false;
  if (role === 'desk' && ROOM_TABS.has(table)) return true;
  if (role === 'bar' && BAR_TABS.has(table)) return true;
  if (table === 'Debts') return area === 'ROOMS' ? rec.side === 'ROOMS' : (rec.side === 'BAR' || rec.side === 'MEAT');
  if (table === 'Expenses') return rec.account === area;
  return false; // DayClose, Meta, Users, Rooms, Products: owner only
}
// The hotel's own calendar day. Staff may only write records dated today.
export const lagosToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const DATED_TABLES = new Set(['Loans', 'LoanPayments', 'KitchenCapital', 'Receipts', 'Walkins', 'ShortRests', 'Payments', 'Debts', 'Expenses', 'BarDays', 'BarLines', 'MeatDays', 'DayClose']);
export function dateOk(role, table, rec) {
  if (role === 'owner' || !DATED_TABLES.has(table) || !rec) return true;
  return String(rec.date || '') === lagosToday();
}

/* ---------- http helpers ---------- */
export async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = []; for await (const c of req) chunks.push(c); const t = Buffer.concat(chunks).toString(); return t ? JSON.parse(t) : {};
}
export function send(res, code, obj) { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(obj)); }
export function guard(res) { if (!configured()) { send(res, 503, { error: 'The server is not set up yet. Add the environment variables in Vercel.' }); return false; } return true; }
