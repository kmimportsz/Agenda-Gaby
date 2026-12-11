begin;
alter table agenda_gaby.waitlist add column if not exists deleted_at timestamptz;
alter table agenda_gaby.waitlist add column if not exists signal_received numeric(10,2) not null default 0 check(signal_received>=0);
create or replace function agenda_gaby.business_request(token text, operation text, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 link_id uuid; prior text:=current_setting('agenda_gaby.link_id',true);
 w agenda_gaby.waitlist; f agenda_gaby.appointment_finance; g agenda_gaby.month_goals;
 item uuid; v bigint; d date; t time; amount numeric; paid numeric; res jsonb;
 dur integer; st text; linked agenda_gaby.rows;
begin
 if token is not null and token ~ '^[0-9a-f]{64}$' then
   select id into link_id from agenda_gaby.access_links where token_hash=sha256(decode(token,'hex')) and revoked_at is null and (expires_at is null or expires_at>clock_timestamp());
 end if;
 if link_id is null then raise exception 'Link inválido ou revogado.' using errcode='42501'; end if;
 perform set_config('agenda_gaby.link_id',link_id::text,true);
 perform agenda_gaby.require_member();
 perform pg_advisory_xact_lock(18420517);
 case operation
 when 'snapshot' then null;
 when 'save_wait' then
   item:=(payload->>'id')::uuid; v:=coalesce((payload->>'version')::bigint,0);
   select * into w from agenda_gaby.waitlist where id=item;
   if found and (w.status='confirmed' or w.deleted_at is not null) then raise exception 'Atendimento já confirmado.'; end if;
   if coalesce(w.version,0)<>v then raise exception 'Registro alterado em outro dispositivo. Atualize a lista.'; end if;
   st:=payload->>'status';
   if st in ('signal','availability') and exists(select 1 from agenda_gaby.waitlist a where a.id<>item and a.deleted_at is null and a.status in ('signal','availability') and lower(regexp_replace(btrim(a.name),'[[:space:]]+',' ','g'))=lower(regexp_replace(btrim(payload->>'name'),'[[:space:]]+',' ','g')) and a.service=payload->>'service' and a.preferred_day is not distinct from nullif(payload->>'preferred_day','')::date) then raise exception 'Já existe uma solicitação ativa para esta cliente, procedimento e data. Edite o registro existente.'; end if;
   if st not in ('signal','availability','withdrawn') or st is null then raise exception 'Situação inválida.'; end if;
   if nullif(payload->>'preferred_day','') is null then raise exception 'Informe a data preferida.'; end if;
   insert into agenda_gaby.waitlist as x(id,name,service,preferred_day,preferred_time,preference,price,estimated,status)
   values(item,btrim(payload->>'name'),coalesce(nullif(payload->>'service',''),'indefinido'),nullif(payload->>'preferred_day','')::date,nullif(payload->>'preferred_time','')::time,coalesce(payload->>'preference',''),coalesce(nullif(payload->>'price','')::numeric,160),coalesce((payload->>'estimated')::boolean,true),st)
   on conflict(id) do update set name=excluded.name,service=excluded.service,preferred_day=excluded.preferred_day,preferred_time=excluded.preferred_time,preference=excluded.preference,price=excluded.price,estimated=excluded.estimated,status=excluded.status,version=x.version+1;
 when 'delete_wait' then
   item:=(payload->>'id')::uuid;
   select * into w from agenda_gaby.waitlist where id=item;
   if not found then raise exception 'Solicitação inexistente.'; end if;
   if w.deleted_at is null then
     if w.version is distinct from (payload->>'version')::bigint then raise exception 'Registro alterado em outro dispositivo. Atualize.'; end if;
     if w.appointment_id is not null then
       select * into linked from agenda_gaby.rows where id=w.appointment_id;
       if linked.id is not null and linked.deleted_at is null then
         res:=agenda_gaby.gaby_write(gen_random_uuid(),jsonb_build_array(jsonb_build_object('id',linked.id,'base',to_jsonb(linked)||jsonb_build_object('time',to_char(linked.time,'HH24:MI')),'patch',jsonb_build_object('deleted_at',clock_timestamp()))),false);
         if res->0->>'state' is distinct from 'saved' then raise exception 'O atendimento mudou. Atualize antes de excluir.'; end if;
       end if;
     end if;
     update agenda_gaby.waitlist set deleted_at=clock_timestamp(),version=version+1 where id=item;
   end if;
 when 'confirm' then
   item:=(payload->>'id')::uuid;
   select * into w from agenda_gaby.waitlist where id=item;
   if not found or w.deleted_at is not null then raise exception 'Solicitação inexistente ou excluída.'; end if;
   if w.status='confirmed' then
     perform set_config('agenda_gaby.link_id',coalesce(prior,''),true);
     return jsonb_build_object('appointment_id',w.appointment_id,'already_confirmed',true);
   end if;
   if w.version is distinct from (payload->>'version')::bigint or w.status='withdrawn' then raise exception 'Solicitação alterada ou encerrada. Atualize a lista.'; end if;
   d:=nullif(payload->>'day','')::date; t:=nullif(payload->>'time','')::time; dur:=coalesce(nullif(payload->>'duration','')::integer,0);
   amount:=coalesce(nullif(payload->>'price','')::numeric,w.price); paid:=coalesce(nullif(payload->>'received','')::numeric,nullif(w.signal_received,0),50);
   if d is null or dur not between 0 and 720 or amount is null or amount<50 or amount>10000 or paid<50 or paid>amount or payload->>'signal_confirmed' is distinct from 'true' then raise exception 'Confira a data e confirme o recebimento do sinal.'; end if;
   if t is null then
     update agenda_gaby.waitlist set preferred_day=d,preferred_time=null,status='availability',price=amount,estimated=coalesce((payload->>'estimated')::boolean,w.estimated),signal_received=paid,version=version+1 where id=item;
     perform set_config('agenda_gaby.link_id',coalesce(prior,''),true);
     return jsonb_build_object('awaiting_time',true);
   end if;
   res:=agenda_gaby.gaby_availability(jsonb_build_array(jsonb_build_object('day',d,'time',to_char(t,'HH24:MI'))),dur,0);
   if res->0->>'reason' is not null then raise exception '%',res->0->>'reason'; end if;
   if exists(select 1 from agenda_gaby.rows r where r.deleted_at is null and r.status<>'cancelled' and r.day=d and lower(btrim(r.name))=lower(btrim(w.name))) then raise exception 'Já existe atendimento com este nome nesta data. Confira a agenda.'; end if;
   res:=agenda_gaby.gaby_write(gen_random_uuid(),jsonb_build_array(jsonb_build_object('id',item,'base','{}'::jsonb,'patch',jsonb_build_object('day',d,'time',to_char(t,'HH24:MI'),'name',w.name))),false);
   if res->0->>'state' is distinct from 'saved' then raise exception 'Não foi possível confirmar. Confira a agenda.'; end if;
   insert into agenda_gaby.appointment_finance(appointment_id,price,received,estimated) values(item,amount,paid,coalesce((payload->>'estimated')::boolean,false));
   update agenda_gaby.waitlist set status='confirmed',appointment_id=item,signal_received=0,preferred_day=d,preferred_time=t,price=amount,estimated=coalesce((payload->>'estimated')::boolean,false),version=version+1 where id=item;
 when 'finance' then
   item:=(payload->>'id')::uuid; v:=coalesce((payload->>'version')::bigint,0);
   if not exists(select 1 from agenda_gaby.rows where id=item and deleted_at is null and status<>'cancelled') then raise exception 'Atendimento indisponível.'; end if;
   select * into f from agenda_gaby.appointment_finance where appointment_id=item;
   if coalesce(f.version,0)<>v then raise exception 'Valor alterado em outro dispositivo. Atualize.'; end if;
   insert into agenda_gaby.appointment_finance as x(appointment_id,price,received,estimated) values(item,(payload->>'price')::numeric,(payload->>'received')::numeric,false)
   on conflict(appointment_id) do update set price=excluded.price,received=excluded.received,estimated=false,version=x.version+1;
 when 'goal' then
   d:=(payload->>'month')::date; v:=coalesce((payload->>'version')::bigint,0);
   select * into g from agenda_gaby.month_goals where month=d;
   if coalesce(g.version,0)<>v then raise exception 'Meta alterada em outro dispositivo. Atualize.'; end if;
   insert into agenda_gaby.month_goals as x(month,target,other_revenue,ticket) values(d,(payload->>'target')::numeric,(payload->>'other_revenue')::numeric,coalesce((payload->>'ticket')::numeric,160))
   on conflict(month) do update set target=excluded.target,other_revenue=excluded.other_revenue,ticket=excluded.ticket,version=x.version+1;
 else raise exception 'Operação inválida.';
 end case;
 res:=jsonb_build_object(
  'waitlist',coalesce((select jsonb_agg(to_jsonb(wl) order by created_at desc,id) from agenda_gaby.waitlist wl where deleted_at is null),'[]'::jsonb),
  'finance',coalesce((select jsonb_agg(to_jsonb(af)) from agenda_gaby.appointment_finance af),'[]'::jsonb),
  'goals',coalesce((select jsonb_agg(to_jsonb(mg)) from agenda_gaby.month_goals mg),'[]'::jsonb));
 perform set_config('agenda_gaby.link_id',coalesce(prior,''),true);
 return res;
end $$;


commit;