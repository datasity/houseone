import { guard, readTables, send } from './_lib.js';
// names and roles only, for the sign-in list. Never PINs.
export default async function handler(req, res) {
  if (!guard(res)) return;
  try { const t = await readTables(['Users']); send(res, 200, { users: t.Users.map(x => x.rec).filter(u => !u.deleted && u.active !== false).map(u => ({ id: u.id, name: u.name, role: u.role })) }); }
  catch (e) { send(res, 500, { error: e.message }); }
}
