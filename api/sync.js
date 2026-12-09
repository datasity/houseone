import { guard, readToken, readTables, writeRecords, appendAudit, canWrite, dateOk, hashPin, TABLES, body, send } from './_lib.js';
// Receives the changes a device made. Checks each one against the signed-in person's role.
export default async function handler(req, res) {
  if (!guard(res)) return;
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  const me = readToken(req); if (!me) return send(res, 401, { error: 'Please sign in again.' });
  try {
    const { changes = [], audit = [] } = await body(req);
    const tabs = [...new Set(changes.map(c => c.table))].filter(t => TABLES[t] && t !== 'Audit');
    const cur = tabs.length ? await readTables(tabs) : {};
    const ok = [], refused = [], conflicts = [];
    for (const c of changes) {
      if (!TABLES[c.table] || c.table === 'Audit' || c.id == null) { refused.push({ ...c, why: 'unknown' }); continue; }
      const ex = (cur[c.table] || []).find(x => x.rec.id === String(c.id) && !x.rec.deleted);
      if (c.isNew && ex) { conflicts.push({ table: c.table, id: c.id }); continue; }
      if ((ex && !canWrite(me.role, c.table, ex.rec)) || (!c.del && !canWrite(me.role, c.table, c.rec))) { refused.push({ table: c.table, id: c.id, why: 'role' }); continue; }
      if ((ex && !dateOk(me.role, c.table, ex.rec)) || (!c.del && !dateOk(me.role, c.table, c.rec))) { refused.push({ table: c.table, id: c.id, why: 'Staff can only change today\'s records.' }); continue; }
      if (me.role !== 'owner' && c.table === 'Expenses' && ((ex && ex.rec.by !== me.uid) || (!c.del && c.rec.by !== me.uid))) { refused.push({ table: c.table, id: c.id, why: 'Staff can only change expenses they entered.' }); continue; }
      c.ex = ex ? ex.rec : null;
      if (c.table === 'Users' && !c.del) {
        const r = { ...c.rec }; if (r.pin) { r.pin_hash = hashPin(r.pin); } else if (ex) r.pin_hash = ex.rec.pin_hash; delete r.pin;
        if (!r.pin_hash) { refused.push({ table: c.table, id: c.id, why: 'A new person needs a PIN.' }); continue; }
        ok.push({ ...c, rec: r }); continue;
      }
      ok.push(c);
    }
    if (ok.length) await writeRecords(ok.map(({ ex, ...c }) => c), me.name);
    const stamp = new Date().toISOString();
    // the server's own record of every change: who, what, before and after. Cannot be skipped by a phone.
    const strip = o => { if (!o) return ''; const { pin, pin_hash, ...r } = o; return JSON.stringify(r).slice(0, 4000); };
    const NAMES = { Walkins: 'walk-in', ShortRests: 'short rest', Payments: 'payment', Debts: 'debt line', Expenses: 'expense', BarDays: 'bar money', BarLines: 'bar stock line', MeatDays: 'meat day', DayClose: 'close of day', KitchenCapital: 'kitchen capital', Loans: 'loan', LoanPayments: 'loan repayment', Receipts: 'receipt', Bookings: 'booking', Blocks: 'out-of-order', Rooms: 'room', Products: 'product', Users: 'person', Meta: 'setting' };
    const serverAudit = ok.map((c, i) => ({
      id: 'S' + Date.now().toString(36) + i + Math.random().toString(36).slice(2, 5), ts: stamp, user: me.name, role: me.role,
      action: (c.del ? 'Deleted ' : c.ex ? 'Changed ' : 'Added ') + (NAMES[c.table] || c.table),
      ref: c.table + ' ' + c.id, before: strip(c.ex), after: c.del ? '' : strip(c.rec), rdate: (c.rec && c.rec.date) || (c.ex && c.ex.date) || ''
    }));
    if (serverAudit.length) await appendAudit(serverAudit);
    await appendAudit(audit.slice(0, 500).map((a, i) => ({ id: 'A' + Date.now().toString(36) + i + Math.random().toString(36).slice(2, 5), ts: a.ts || stamp, user: me.name, role: me.role, action: String(a.action || '').slice(0, 300), ref: String(a.ref || '').slice(0, 300), before: String(a.before || '').slice(0, 1000) })));
    send(res, 200, { saved: ok.length, refused, conflicts });
  } catch (e) { send(res, 500, { error: e.message }); }
}
