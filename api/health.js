import { configured, readTables, send } from './_lib.js';
export default async function handler(req, res) {
  if (!configured()) return send(res, 200, { ok: true, configured: false, ready: false });
  try { const t = await readTables(['Users']); send(res, 200, { ok: true, configured: true, ready: t.Users.filter(x => !x.rec.deleted).length > 0 }); }
  catch (e) { send(res, 200, { ok: true, configured: true, ready: false, error: e.message }); }
}
