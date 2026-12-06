import { guard, readTables, checkPin, makeToken, appendAudit, body, send } from './_lib.js';
const tries = new Map(); // simple slow-down for wrong PINs (per server instance)
export default async function handler(req, res) {
  if (!guard(res)) return;
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  try {
    const { id, pin } = await body(req);
    const k = String(id), t = tries.get(k) || { n: 0, at: 0 };
    if (t.n >= 5 && Date.now() - t.at < 5 * 60000) return send(res, 429, { error: 'Too many wrong PINs. Wait 5 minutes.' });
    const u = (await readTables(['Users'])).Users.map(x => x.rec).find(x => x.id === k && !x.deleted && x.active !== false);
    if (!u || !checkPin(pin, u.pin_hash)) { tries.set(k, { n: t.n + 1, at: Date.now() }); return send(res, 401, { error: 'Wrong PIN for that person.' }); }
    tries.delete(k);
    await appendAudit([{ id: 'A' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ts: new Date().toISOString(), user: u.name, role: u.role, action: 'Signed in', ref: '', before: '' }]);
    send(res, 200, { token: makeToken(u), user: { id: u.id, name: u.name, role: u.role } });
  } catch (e) { send(res, 500, { error: e.message }); }
}
