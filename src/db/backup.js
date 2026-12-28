/** @file Private PostgreSQL logical backups and guarded recovery into a separate empty database. */
require('dotenv').config();
const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');const {spawnSync}=require('node:child_process');const {Client}=require('pg');
const folder=path.resolve(__dirname,'../../backups');
/** Convert a PostgreSQL URL into environment variables without exposing passwords in process arguments. */
function connection(url){
  if(!url)throw Error('Configure the database connection URL.');const u=new URL(url);if(!['postgres:','postgresql:'].includes(u.protocol)||u.pathname.length<2)throw Error('Invalid database URL.');
  const env={...process.env,PGHOST:u.hostname,PGPORT:u.port||'5432',PGDATABASE:decodeURIComponent(u.pathname.slice(1)),PGUSER:decodeURIComponent(u.username),PGPASSWORD:decodeURIComponent(u.password),PGCONNECT_TIMEOUT:process.env.PGCONNECT_TIMEOUT||'10'};
  delete env.PGSSLROOTCERT; if(u.searchParams.has('sslmode'))env.PGSSLMODE=u.searchParams.get('sslmode');return {env,identity:[u.hostname.toLowerCase(),u.port||'5432',decodeURIComponent(u.pathname.slice(1))].join(':')};
}
/** Run an installed PostgreSQL CLI directly, never via a shell. Report sanitized diagnostics without printing connection details. */
function run(name,args,env){
  const executable=process.env.POSTGRES_BIN_DIR?path.join(process.env.POSTGRES_BIN_DIR,name+(process.platform==='win32'?'.exe':'')):name;
  const r=spawnSync(executable,args,{env,stdio:['ignore','ignore','pipe']});
  if(r.error)throw Error(name+' is unavailable or could not start. Check POSTGRES_BIN_DIR and the installed PostgreSQL tools.');
  if(r.status!==0){
    const diagnostic=String(r.stderr||'');
    const reason=/server version mismatch|server version:.*pg_dump version:/is.test(diagnostic)?'PostgreSQL server version is newer than pg_dump. Use matching or newer tools.'
      :/password authentication failed|no password supplied|authentication failed/i.test(diagnostic)?'Database authentication failed. Check DATABASE_URL privately.'
      :/connection refused|timeout expired|timed out|could not connect|connection .* failed|network is unreachable/i.test(diagnostic)?'Cannot connect to PostgreSQL. Check that the database is running and reachable.'
      :/permission denied/i.test(diagnostic)?'Permission denied. Check the database role and backup folder permissions.'
      :'Verify database connectivity, tool version and backup folder permissions.';
    throw Error(name+' failed (exit '+r.status+'). '+reason);
  }
}
/** Calculate the integrity hash without loading the whole dump into memory. */
async function checksum(file){const digest=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))digest.update(chunk);return digest.digest('hex');}
/** Create a private custom-format dump, validate its archive list, then publish the timestamped file and checksum. */
async function backup(){const {env}=connection(process.env.DATABASE_URL);fs.mkdirSync(folder,{recursive:true,mode:0o700});const name='carwash-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomBytes(4).toString('hex')+'.dump';const file=path.join(folder,name),partial=file+'.partial';try{run('pg_dump',['--format=custom','--no-owner','--no-privileges','--file',partial],env);run('pg_restore',['--list',partial],env);const sha=await checksum(partial);fs.renameSync(partial,file);fs.writeFileSync(file+'.sha256',sha+'\n',{flag:'wx',mode:0o600});console.log('Verified archive written to backups/'+name);console.log('Store a protected off-device copy with its .sha256 file.');}finally{if(fs.existsSync(partial))fs.unlinkSync(partial);}}
/** Restore only to a different empty database, after checksum and explicit confirmation; no destructive --clean. */
async function restore(name,confirmation){
  if(confirmation!=='--confirm-empty-target'||!/^carwash-[a-zA-Z0-9-]+\.dump$/.test(name||''))throw Error('Usage: npm run restore:db -- <backup-filename.dump> --confirm-empty-target');
  const src=connection(process.env.DATABASE_URL),target=connection(process.env.RESTORE_DATABASE_URL);
  if(src.identity===target.identity || src.env.PGDATABASE===target.env.PGDATABASE)throw Error('Recovery must use a separately named empty database, not the active database.');
  const file=path.join(folder,name);if(!fs.existsSync(file)||!fs.existsSync(file+'.sha256')||await checksum(file)!==fs.readFileSync(file+'.sha256','utf8').trim())throw Error('Missing archive/checksum or integrity check failed.');
  run('pg_restore',['--list',file],target.env);
  const client=new Client({connectionString:process.env.RESTORE_DATABASE_URL,connectionTimeoutMillis:5000});await client.connect();try{const r=await client.query(`SELECT count(*) AS count FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_%' AND c.relkind IN ('r','p','v','m','S','f')`);if(Number(r.rows[0].count)!==0)throw Error('Recovery target is not empty. Create a new database.');run('pg_restore',['--dbname',target.env.PGDATABASE,'--single-transaction','--exit-on-error','--no-owner','--no-privileges',file],target.env);await client.query('DELETE FROM staff_sessions');console.log('Restored into the separate recovery database; old staff sessions revoked. Verify data before switching DATABASE_URL.');}finally{await client.end();}
}
if(require.main===module){const [action,name,confirmation]=process.argv.slice(2);(action==='backup'?backup():action==='restore'?restore(name,confirmation):Promise.reject(Error('Use backup:db or restore:db.'))).catch(e=>{console.error(e.message);process.exitCode=1;});}
module.exports={connection,checksum};
