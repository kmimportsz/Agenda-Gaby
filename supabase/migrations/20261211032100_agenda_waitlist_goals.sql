begin;
create table if not exists agenda_gaby.waitlist (
 id uuid primary key, name text not null check(length(btrim(name)) between 1 and 200),
 service text not null check(service in ('extensao','manutencao','indefinido')),
 preferred_day date, preferred_time time, preference text not null default '' check(length(preference)<=500),
 price numeric(10,2) not null check(price>=0 and price<=10000),
 estimated boolean not null default true,
 status text not null default 'signal' check(status in ('signal','availability','confirmed','withdrawn')),
 appointment_id uuid unique references agenda_gaby.rows(id),
 created_at timestamptz not null default now(), version bigint not null default 1,
 check((status='confirmed')=(appointment_id is not null))
);
create table if not exists agenda_gaby.appointment_finance (
 appointment_id uuid primary key references agenda_gaby.rows(id),
 price numeric(10,2) not null check(price between 0 and 10000),
 received numeric(10,2) not null default 0 check(received>=0 and received<=price),
 version bigint not null default 1
);
create table if not exists agenda_gaby.month_goals (
 month date primary key check(extract(day from month)=1),
 target numeric(12,2) not null check(target>0 and target<=10000000),
 other_revenue numeric(12,2) not null default 0 check(other_revenue>=0 and other_revenue<=10000000),
 version bigint not null default 1
);
insert into agenda_gaby.month_goals(month,target) values('2026-12-01',15000) on conflict do nothing;
alter table agenda_gaby.waitlist enable row level security;
alter table agenda_gaby.appointment_finance enable row level security;
alter table agenda_gaby.month_goals enable row level security;
revoke all on agenda_gaby.waitlist,agenda_gaby.appointment_finance,agenda_gaby.month_goals from public,anon,authenticated;

create or replace function agenda_gaby.business_request(token text, operation text, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 link_id uuid; prior text:=current_setting('agenda_gaby.link_id',true);
 w agenda_gaby.waitlist; f agenda_gaby.appointment_finance; g agenda_gaby.month_goals;
 item uuid; v bigint; d date; t time; amount numeric; paid numeric; res jsonb;
 dur integer; st text;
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
   if found and w.status='confirmed' then raise exception 'Atendimento já confirmado.'; end if;
   if coalesce(w.version,0)<>v then raise exception 'Registro alterado em outro dispositivo. Atualize a lista.'; end if;
   st:=payload->>'status';
   if st not in ('signal','availability','withdrawn') or st is null then raise exception 'Situação inválida.'; end if;
   insert into agenda_gaby.waitlist as x(id,name,service,preferred_day,preferred_time,preference,price,estimated,status)
   values(item,btrim(payload->>'name'),payload->>'service',nullif(payload->>'preferred_day','')::date,nullif(payload->>'preferred_time','')::time,coalesce(payload->>'preference',''),(payload->>'price')::numeric,coalesce((payload->>'estimated')::boolean,true),st)
   on conflict(id) do update set name=excluded.name,service=excluded.service,preferred_day=excluded.preferred_day,preferred_time=excluded.preferred_time,preference=excluded.preference,price=excluded.price,estimated=excluded.estimated,status=excluded.status,version=x.version+1;
 when 'confirm' then
   item:=(payload->>'id')::uuid;
   select * into w from agenda_gaby.waitlist where id=item;
   if not found then raise exception 'Solicitação inexistente.'; end if;
   if w.status='confirmed' then
     perform set_config('agenda_gaby.link_id',coalesce(prior,''),true);
     return jsonb_build_object('appointment_id',w.appointment_id,'already_confirmed',true);
   end if;
   if w.version is distinct from (payload->>'version')::bigint or w.status='withdrawn' then raise exception 'Solicitação alterada ou encerrada. Atualize a lista.'; end if;
   d:=(payload->>'day')::date; t:=(payload->>'time')::time; dur:=(payload->>'duration')::integer;
   amount:=(payload->>'price')::numeric; paid:=(payload->>'received')::numeric;
   if d is null or t is null or dur is null or dur not between 1 and 720 or amount is null or amount<50 or amount>10000 or paid is null or paid<50 or paid>amount or payload->>'signal_confirmed' is distinct from 'true' then raise exception 'Confirme o sinal recebido, o valor e a duração.'; end if;
   res:=agenda_gaby.gaby_availability(jsonb_build_array(jsonb_build_object('day',d,'time',to_char(t,'HH24:MI'))),dur,0);
   if res->0->>'reason' is not null then raise exception '%',res->0->>'reason'; end if;
   if exists(select 1 from agenda_gaby.rows r where r.deleted_at is null and r.status<>'cancelled' and r.day=d and lower(btrim(r.name))=lower(btrim(w.name))) then raise exception 'Já existe atendimento com este nome nesta data. Confira a agenda.'; end if;
   res:=agenda_gaby.gaby_write(gen_random_uuid(),jsonb_build_array(jsonb_build_object('id',item,'base','{}'::jsonb,'patch',jsonb_build_object('day',d,'time',to_char(t,'HH24:MI'),'name',w.name))),false);
   if res->0->>'state' is distinct from 'saved' then raise exception 'Não foi possível confirmar. Confira a agenda.'; end if;
   insert into agenda_gaby.appointment_finance(appointment_id,price,received) values(item,amount,paid);
   update agenda_gaby.waitlist set status='confirmed',appointment_id=item,price=amount,estimated=false,version=version+1 where id=item;
 when 'finance' then
   item:=(payload->>'id')::uuid; v:=coalesce((payload->>'version')::bigint,0);
   if not exists(select 1 from agenda_gaby.rows where id=item and deleted_at is null and status<>'cancelled') then raise exception 'Atendimento indisponível.'; end if;
   select * into f from agenda_gaby.appointment_finance where appointment_id=item;
   if coalesce(f.version,0)<>v then raise exception 'Valor alterado em outro dispositivo. Atualize.'; end if;
   insert into agenda_gaby.appointment_finance as x(appointment_id,price,received) values(item,(payload->>'price')::numeric,(payload->>'received')::numeric)
   on conflict(appointment_id) do update set price=excluded.price,received=excluded.received,version=x.version+1;
 when 'goal' then
   d:=(payload->>'month')::date; v:=coalesce((payload->>'version')::bigint,0);
   select * into g from agenda_gaby.month_goals where month=d;
   if coalesce(g.version,0)<>v then raise exception 'Meta alterada em outro dispositivo. Atualize.'; end if;
   insert into agenda_gaby.month_goals as x(month,target,other_revenue) values(d,(payload->>'target')::numeric,(payload->>'other_revenue')::numeric)
   on conflict(month) do update set target=excluded.target,other_revenue=excluded.other_revenue,version=x.version+1;
 else raise exception 'Operação inválida.';
 end case;
 res:=jsonb_build_object(
  'waitlist',coalesce((select jsonb_agg(to_jsonb(wl) order by created_at desc,id) from agenda_gaby.waitlist wl),'[]'::jsonb),
  'finance',coalesce((select jsonb_agg(to_jsonb(af)) from agenda_gaby.appointment_finance af),'[]'::jsonb),
  'goals',coalesce((select jsonb_agg(to_jsonb(mg)) from agenda_gaby.month_goals mg),'[]'::jsonb));
 perform set_config('agenda_gaby.link_id',coalesce(prior,''),true);
 return res;
end $$;
revoke all on function agenda_gaby.business_request(text,text,jsonb) from public,anon,authenticated;
grant execute on function agenda_gaby.business_request(text,text,jsonb) to anon,authenticated;
create or replace function public.gaby_business(token text, operation text, payload jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $$select agenda_gaby.business_request(token,operation,payload)$$;
revoke all on function public.gaby_business(text,text,jsonb) from public;
grant execute on function public.gaby_business(text,text,jsonb) to anon,authenticated;
commit;