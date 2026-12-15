import {readFileSync} from 'node:fs';
const sql = path=>readFileSync(new URL(path,import.meta.url),'utf8');
const validate=sql('validate.sql');
const changes=['20261214200319_online_agenda','20261215013101_horarios_inteiros','20261215013418_push_queue']
  .map(name=>sql('../../supabase/migrations/'+name+'.sql').trim().replace(/^begin;/,'').replace(/commit;$/,'')).join('\n');
console.log(`begin;
set local lock_timeout='4s';
select pg_advisory_xact_lock(18420517);
${validate}
${changes}
update agenda_gaby.studio set settings=settings||'{"name":"Rainhas Glow Up","open":false}'::jsonb;
${validate}
notify pgrst,'reload schema';
commit;`);
