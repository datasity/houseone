import { configured, setupKeyOk, ensureTabs, readTables, writeRecords, appendAudit, hashPin, TABLES, body, send } from './_lib.js';
// One-off: creates the tabs and loads the starting data. Needs the SETUP_KEY you set in Vercel.
export default async function handler(req, res) {
  if (!configured()) return send(res, 503, { error: 'Add the environment variables in Vercel first.' });
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  try {
    const { setupKey, tables = {}, force } = await body(req);
    if (!setupKeyOk(setupKey)) return send(res, 403, { error: 'Setup key is wrong.' });
    await ensureTabs();
    const have = await readTables(['Users']);
    if (have.Users.some(x => !x.rec.deleted) && !force) return send(res, 409, { error: 'The database already has data. Nothing was changed.' });
    const changes = [];
    for (const [t, recs] of Object.entries(tables)) {
      if (!TABLES[t] || t === 'Audit') continue;
      for (const r0 of recs) {
        const r = { ...r0 };
        if (t === 'Users') { if (!r.pin) continue; r.pin_hash = hashPin(r.pin); delete r.pin; }
        changes.push({ table: t, id: r.id, rec: r });
      }
    }
    if (!changes.some(c => c.table === 'Users' && c.rec.role === 'owner')) return send(res, 400, { error: 'An owner with a PIN is needed.' });
    await writeRecords(changes, 'setup');
    await appendAudit([{ id: 'A' + Date.now().toString(36), ts: new Date().toISOString(), user: 'setup', role: 'owner', action: 'Database set up', ref: changes.length + ' rows', before: '' }]);
    send(res, 200, { ok: true, rows: changes.length });
  } catch (e) { send(res, 500, { error: e.message }); }
}
