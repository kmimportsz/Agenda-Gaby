begin;
create or replace function agenda_gaby.daily_backup()
returns void language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(18420517);
  insert into agenda_gaby.backups values ((clock_timestamp() at time zone 'America/Sao_Paulo')::date,
    jsonb_build_object(
      'rows',coalesce((select jsonb_agg(to_jsonb(r)) from agenda_gaby.rows r),'[]'),
      'rules',coalesce((select jsonb_agg(to_jsonb(r)) from agenda_gaby.rules r),'[]'),
      'history',coalesce((select jsonb_agg(to_jsonb(h)) from agenda_gaby.history h),'[]'),
      'members',coalesce((select jsonb_agg(to_jsonb(m)) from agenda_gaby.members m),'[]')))
  on conflict (day) do nothing;
end $$;
create extension if not exists pg_cron;
select agenda_gaby.daily_backup();
select cron.schedule('agenda-gaby-daily-backup', '15 6 * * *', 'select agenda_gaby.daily_backup()');
commit;
