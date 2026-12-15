begin;
create schema gaby_recovery;
revoke all on schema gaby_recovery from public,anon,authenticated,service_role;
create table gaby_recovery.pre_online (created_at timestamptz default now(), payload bytea not null, checksum bytea not null);
alter table gaby_recovery.pre_online enable row level security;
revoke all on gaby_recovery.pre_online from public,anon,authenticated,service_role;
do $b$ declare k text:=encode(extensions.gen_random_bytes(32),'hex'); j jsonb:='{}'; a jsonb; t text;
begin
perform pg_advisory_xact_lock(18420517);
lock table agenda_gaby.rows,agenda_gaby.history,agenda_gaby.appointment_finance,agenda_gaby.requests,agenda_gaby.rules,agenda_gaby.waitlist,agenda_gaby.month_goals,agenda_gaby.members,agenda_gaby.access_links,agenda_gaby.backups in share mode;
perform vault.create_secret(k,'gaby_pre_online_01');
for t in select tablename from pg_tables where schemaname='agenda_gaby' loop
execute format('select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),''[]'') from agenda_gaby.%I r',t) into a;
j:=j||jsonb_build_object(t,a);
end loop;
j:=j||jsonb_build_object('_functions',(select jsonb_agg(pg_get_functiondef(oid)) from pg_proc where pronamespace='agenda_gaby'::regnamespace or (pronamespace='public'::regnamespace and proname like 'gaby%')),'_seq',(select jsonb_agg(to_jsonb(s)) from pg_sequences s where schemaname='agenda_gaby'),'_cron',(select jsonb_agg(to_jsonb(c)) from cron.job c where jobname like 'agenda-gaby%'));
insert into gaby_recovery.pre_online(payload,checksum) values(extensions.pgp_sym_encrypt(j::text,k,'cipher-algo=aes256,compress-algo=1'),extensions.digest(j::text,'sha256'));
if (select extensions.pgp_sym_decrypt(payload,k)::jsonb=j from gaby_recovery.pre_online) is not true then raise exception 'backup';end if;
end $b$;
commit;
