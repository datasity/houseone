import { configured, readTables, send } from './_lib.js';
export default async function handler(req, res) {
  const env = process.env.VERCEL_ENV || '';
  if (!configured()) return send(res, 200, { ok: true, env, configured: false, ready: false });
  try { const t = await readTables(['Users']); send(res, 200, { ok: true, env, configured: true, ready: t.Users.filter(x => !x.rec.deleted).length > 0 }); }
  catch (e) { send(res, 200, { ok: true, env, configured: true, ready: false, error: e.message }); }
}
