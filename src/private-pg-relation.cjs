'use strict';
// PostgREST installations can grant default table access to browser roles. Publish
// new control-plane relations and snapshots with server-only privileges atomically.
async function privateRelation(db,name,ddl){
  if(!/^[a-z_]+$/.test(name))throw Error('Invalid relation name');
  await db.query('BEGIN');
  try {
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['asman:ddl:'+name]);
    const result=await db.query(ddl);
    const {rows}=await db.query("SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated')");
    const roles=['PUBLIC',...rows.map(r=>r.rolname)];
    await db.query('REVOKE ALL ON TABLE '+name+' FROM '+roles.join(','));
    await db.query('COMMIT');
    return result;
  }catch(err){await db.query('ROLLBACK');throw err}
}
module.exports={privateRelation};
