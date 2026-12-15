begin;
-- A private delivery key and a short-lived, random authorization per new alert.
create table agenda_gaby.push_keys (
 singleton boolean primary key default true check(singleton),
 public_key text not null, private_key text not null
);
alter table agenda_gaby.push_keys enable row level security;
revoke all on agenda_gaby.push_keys from public,anon,authenticated;
alter table agenda_gaby.alerts add column delivery uuid unique;
create function agenda_gaby.submit_online(op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; ticket uuid;
begin
 if op is null or op not in ('book','wait','cancel','change','receipt') then raise exception 'Operação inválida.';end if;
 result:=agenda_gaby.online_api(op,p,null);
 -- Idempotent retries have no new alert and cannot trigger another push.
 update agenda_gaby.alerts set delivery=gen_random_uuid()
 where id=(select max(a.id) from agenda_gaby.alerts a where a.xmin=pg_current_xact_id()::xid and a.delivery is null)
 returning delivery into ticket;
 return jsonb_build_object('result',result,'ticket',ticket);
end $$;
create function public.gaby_submit(op text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$select agenda_gaby.submit_online(op,p)$$;
revoke all on function agenda_gaby.submit_online(text,jsonb),public.gaby_submit(text,jsonb) from public,anon,authenticated;
grant execute on function agenda_gaby.submit_online(text,jsonb),public.gaby_submit(text,jsonb) to anon,authenticated;
commit;
