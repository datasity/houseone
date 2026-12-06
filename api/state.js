import { guard, readToken, readTables, TABLES, send } from './_lib.js';
export default async function handler(req, res) {
  if (!guard(res)) return;
  const me = readToken(req); if (!me) return send(res, 401, { error: 'Please sign in again.' });
  try {
    const names = Object.keys(TABLES).filter(n => n !== 'Audit' || me.role === 'owner');
    const t = await readTables(names), out = {};
    for (const n of names) {
      let recs = t[n].map(x => x.rec).filter(r => !r.deleted);
      if (n === 'Users') recs = recs.map(({ pin_hash, ...u }) => u);
      if (n === 'Audit') recs = recs.slice(-500).reverse();
      out[n] = recs;
    }
    send(res, 200, { tables: out, me: { id: me.uid, name: me.name, role: me.role }, at: new Date().toISOString() });
  } catch (e) { send(res, 500, { error: e.message }); }
}
