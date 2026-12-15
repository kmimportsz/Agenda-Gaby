begin;
-- Change only untouched initial hours. Published custom schedules remain intact.
update agenda_gaby.studio
 set settings=jsonb_set(settings,'{hours}',(select jsonb_agg(jsonb_build_array('08:00','22:00')) from generate_series(0,6)))
 where revision=1 and settings->'hours'='[null,["08:00","18:00"],["08:00","18:00"],["08:00","18:00"],["08:00","18:00"],["08:00","18:00"],["08:00","15:00"]]'::jsonb;

-- Approval can honor previous pending reservations. Admin writes still accept any minute.
create or replace function agenda_gaby.allowed(c jsonb,s timestamp,mins int,omit uuid default null, approving boolean default false)
returns boolean language plpgsql stable set search_path='' as $$
declare
 localnow timestamp:=timezone('America/Sao_Paulo',clock_timestamp());
 d date:=s::date; finish timestamp:=s+make_interval(mins=>mins);
 h jsonb:=c->'hours'->(extract(dow from s)::int);
begin
 if s is null or h->>0 is null or h->>1 is null or s<=localnow or
   (not approving and (s<localnow+make_interval(mins=>(c->>'lead')::int) or d>localnow::date+(c->>'days')::int))
   or s<d+(h->>0)::time or finish>d+(h->>1)::time
   or (not approving and s<>date_trunc('hour',s)) then return false; end if;
 return not exists(select from agenda_gaby.rules r where d between r.first_day and r.last_day
    and (r.kind='closed' or (s<=d+r.end_time and finish>d+r.start_time)))
   and not exists(select from jsonb_array_elements(c->'blocks') b
    where d between (b->>'from')::date and (b->>'to')::date and
    s<d+(b->>'end')::time and finish>d+(b->>'start')::time)
   and not agenda_gaby.busy(s,mins,(c->>'gap')::int,(c->>'legacy')::int,omit);
end $$;

create or replace function agenda_gaby.online_api(op text,p jsonb,token text) returns jsonb
language plpgsql security definer set search_path='' set datestyle='ISO, YMD' as $$
declare
 c jsonb; rev int; admin_id uuid; k bytea; v agenda_gaby.online; x jsonb; main jsonb; items jsonb;
 price numeric; signal numeric; mins int; quote boolean; d date; s timestamp; slot timestamp; slots jsonb;
 customer text; tel text; who text; src bytea; aid uuid; res jsonb; msg text;
 localnow timestamp:=timezone('America/Sao_Paulo',clock_timestamp());
begin
 if op is null or p is null or jsonb_typeof(p)<>'object' then raise exception 'Dados inválidos.'; end if;
 if op like 'admin.%' then
  if token ~ '^[a-f0-9]{64}$' then
   select id into admin_id from agenda_gaby.access_links where token_hash=sha256(decode(token,'hex'))
   and role='admin' and revoked_at is null and (expires_at is null or expires_at>clock_timestamp());
  end if;
  if admin_id is null then raise exception 'Acesso restrito.' using errcode='42501'; end if;
  perform set_config('agenda_gaby.link_id',admin_id::text,true);
 end if;
 if op not in ('catalog','slots','photo','admin.photo','admin.receipt','status') or (op='status' and exists(select from agenda_gaby.online where (state='pending' or change_to is not null) and expires<=clock_timestamp())) then perform agenda_gaby.expire_online(); end if;
 select settings,revision into c,rev from agenda_gaby.studio;
 if op='catalog' then
  return (c-array['pix','hours','blocks','legacy','template','lead','ttl','optimize'])||jsonb_build_object('revision',rev,'services',
    coalesce((select jsonb_agg(z) from jsonb_array_elements(c->'services') z where z->>'active'='true'),'[]'::jsonb));
 elsif op='photo' then
  if c->>'cover'=p->>'id' or c->>'profile'=p->>'id' or exists(select from jsonb_array_elements(c->'services') z where z->>'active'='true' and z->>'photo'=p->>'id') then
   return (select to_jsonb(optimized) from agenda_gaby.photos where id=(p->>'id')::uuid);
  end if;
  return null;
 elsif op='admin.photo' then
  return (select to_jsonb(case when p->>'original'='true' then original else optimized end) from agenda_gaby.photos where id=(p->>'id')::uuid);
 elsif op='admin.upload' then
  if length(p->>'original')>16500000 or length(p->>'optimized')>3000000
    or p->>'original' !~ '^data:image/(jpeg|jpg|png|webp|heic|heif);base64,' or p->>'optimized' !~ '^data:image/(webp|jpeg|png);base64,' then raise exception 'Foto inválida ou muito grande.'; end if;
  insert into agenda_gaby.photos(original,optimized) values(p->>'original',p->>'optimized') returning id into aid;
  return to_jsonb(aid);
 elsif op='admin.publish' then
  if (p->>'revision')::int is distinct from rev then raise exception 'O painel foi atualizado em outro dispositivo. Reabra antes de editar.'; end if;
  c:=p->'settings';
  if (length(trim(c->>'name')) between 1 and 55 and (c->>'color')~'^#[0-9a-fA-F]{6}$' and
      (c->>'gap')::int between 0 and 180 and (c->>'legacy')::int between 1 and 720 and
      (c->>'lead')::int between 0 and 525600 and (c->>'days')::int between 1 and 365 and
      (c->>'ttl')::int between 1 and 10080 and jsonb_array_length(c->'hours')=7 and
      jsonb_array_length(c->'services')<=100 and jsonb_array_length(c->'blocks')<=365) is not true then
   raise exception 'Confira os dados e limites do expediente.'; end if;
  for x in select value from jsonb_array_elements(c->'hours') loop
   if x<>'null' and ((x->>0)::time<(x->>1)::time) is not true then raise exception 'Confira os horários de abertura e fechamento.';end if;
  end loop;
  for x in select value from jsonb_array_elements(c->'blocks') loop
   if ((x->>'from')::date<=(x->>'to')::date and (x->>'start')::time<(x->>'end')::time) is not true then raise exception 'Confira as datas e os intervalos bloqueados.';end if;
  end loop;
  if (select count(distinct z->>'id') from jsonb_array_elements(c->'services') z)<>jsonb_array_length(c->'services') then raise exception 'Serviços repetidos.';end if;
  for x in select value from jsonb_array_elements(c->'services') loop
   if (length(trim(x->>'name')) between 1 and 80 and length(trim(x->>'category'))>0 and (x->>'minutes')::int between 1 and 720
    and (x->>'price')::numeric between 0 and 10000 and coalesce((x->>'promo')::numeric,0) between 0 and (x->>'price')::numeric
    and (x->>'deposit')::numeric between 0 and case when x->>'quote'='true' then 0 else coalesce(nullif((x->>'promo')::numeric,0),(x->>'price')::numeric) end
    and ((x->>'deposit')::numeric=0 or length(trim(c->>'pix'))>0)) is not true then
     raise exception 'Confira nome, categoria, preço, promoção, duração e sinal de cada serviço e a chave Pix.';end if;
  end loop;
  if c->>'open'='true' and (p->>'approve' is distinct from 'true' or not exists(select from jsonb_array_elements(c->'services') z where z->>'active'='true' and z->>'extra'<>'true')) then raise exception 'Cadastre e aprove os procedimentos e preços.';end if;
  update agenda_gaby.studio set settings=c,revision=revision+1;
  return to_jsonb(rev+1);
 elsif op='admin.desk' then
  return jsonb_build_object('settings',c,'revision',rev,
   'orders',coalesce((select jsonb_agg(t order by t.created desc) from (select o.id,o.customer,o.phone,o.beneficiary,o.items,o.minutes,o.amount,o.quote,o.deposit,o.verified,o.starts,o.change_to,o.expires,o.state,o.created,o.appointment,o.receipt is not null as "hasReceipt" from agenda_gaby.online o where state in ('pending','confirmed') or verified>0 or receipt is not null)t),'[]'),
   'alerts',coalesce((select jsonb_agg(t) from (select id,message,created,seen from agenda_gaby.alerts order by id desc limit 50)t),'[]'));
 elsif op='admin.seen' then
  update agenda_gaby.alerts set seen=true where id<=(p->>'id')::bigint;
  return 'true';
 elsif op='admin.device' then
  if (p->>'endpoint' ~ '^https://(web.push.apple.com|fcm.googleapis.com|updates.push.services.mozilla.com)/') is not true then raise exception 'Serviço de notificações não compatível.';end if;
  insert into agenda_gaby.devices values(p->>'endpoint',p,admin_id) on conflict(endpoint) do update set subscription=p,owner_id=admin_id;
  return 'true';
 elsif op='admin.override' then
  if p->>'authorize' is distinct from 'true' or length(trim(p->>'name'))=0 then raise exception 'Autorize o encaixe.';end if;
  aid:=gen_random_uuid();
  perform set_config('agenda_gaby.override',aid::text,true);
  res:=agenda_gaby.gaby_write(gen_random_uuid(),jsonb_build_array(jsonb_build_object('id',aid,'base','{}'::jsonb,'patch',p-array['authorize'])),false);
  if res->0->>'state'<>'saved' then raise exception '%',res->0->>'message';end if;
  return to_jsonb(aid);
 elsif op in ('admin.receipt','admin.accept','admin.reject','admin.verify') then
  select * into v from agenda_gaby.online where id=(p->>'id')::uuid;
  if not found then raise exception 'Pedido inexistente.';end if;
  if op='admin.receipt' then return to_jsonb(v.receipt); end if;
  if op='admin.verify' then
   if v.deposit<=0 or p->>'verified' is distinct from 'true' or v.state<>'pending' then raise exception 'Sinal indisponível.'; end if;
   update agenda_gaby.online set verified=deposit where id=v.id;
   return 'true';
  end if;
  if (v.state<>'pending' and v.change_to is null) or v.expires<=clock_timestamp() or
    (p->>'starts')::timestamp is distinct from coalesce(v.change_to,v.starts) then raise exception 'Solicitação encerrada ou alterada.';end if;
  if op='admin.reject' then
   update agenda_gaby.online set state=case when appointment is null then 'declined' else state end,change_to=null where id=v.id;
   return 'true';
  end if;
  s:=coalesce(v.change_to,v.starts);
  if v.verified<>v.deposit then raise exception 'Confira o sinal no banco antes de aprovar.'; end if;
  if not agenda_gaby.allowed(c,s,v.minutes,v.id,true) then raise exception 'Horário indisponível. Confira os bloqueios.'; end if;
  if v.appointment is null then
   update agenda_gaby.online set state='confirmed' where id=v.id;
   insert into agenda_gaby.rows(id,day,time,name) values(v.id,s::date,s::time,coalesce(v.beneficiary,v.customer));
   insert into agenda_gaby.appointment_finance(appointment_id,price,received,estimated) values(v.id,v.amount,v.verified,v.quote);
   update agenda_gaby.online set appointment=id where id=v.id;
  else
   update agenda_gaby.rows set day=s::date,time=s::time,version=version+1 where id=v.id and status='pending' and deleted_at is null;
   if not found then raise exception 'Atendimento encerrado.';end if;
  end if;
  return 'true';
 end if;
 if p->>'key' ~ '^[0-9a-f]{64}$' then
  k:=sha256(decode(p->>'key','hex'));
  select * into v from agenda_gaby.online where secret=k;
 end if;
 if op in ('status','cancel','change','receipt') and v.id is null then raise exception 'Link inválido.';end if;
 if op='status' then
  return jsonb_build_object('id',v.id,'state',v.state,'items',v.items,'minutes',v.minutes,'quote',v.quote,'amount',v.amount,
    'deposit',v.deposit,'verified',v.verified,'starts',v.starts,'change_to',v.change_to,'expires',v.expires)||
    jsonb_build_object('hasReceipt',v.receipt is not null,'pix',case when v.state='pending' and v.deposit>v.verified then v.pix end);
 elsif op='cancel' then
  if v.state not in ('pending','confirmed') or v.starts<=localnow then raise exception 'Cancelamento indisponível.';end if;
  if v.appointment is not null then
   update agenda_gaby.rows set status='cancelled',version=version+1 where id=v.id and status='pending' and deleted_at is null;
   if not found then raise exception 'Atendimento encerrado.';end if;
  else
   update agenda_gaby.online set state='cancelled' where id=v.id;
   insert into agenda_gaby.alerts(message) values('Solicitação cancelada · '||v.customer);
  end if;
  return 'true';
 elsif op='receipt' then
  if v.state<>'pending' or v.verified>0 or v.deposit<=0 or v.receipt is not null or
   (length(p->>'image') between 40 and 4000000 and p->>'image' ~ '^data:image/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$') is not true then raise exception 'Envie uma foto válida enquanto o pedido estiver pendente.';end if;
  update agenda_gaby.online set receipt=p->>'image' where id=v.id;
  insert into agenda_gaby.alerts(message) values('Comprovante recebido · '||v.customer);
  return 'true';
 end if;
 if op not in ('change','book','wait','slots') then raise exception 'Operação inválida.'; end if;
 if op='book' and k is null then raise exception 'Identificador inválido.';end if;
 if op='book' and v.id is not null then return to_jsonb(v.id);end if;
 if op<>'slots' and c->>'open' is distinct from 'true' then raise exception 'Agendamentos pausados.';end if;
 d:=(p->>'day')::date;
 if d is null or d not between localnow::date and localnow::date+(c->>'days')::int then raise exception 'Escolha uma data dentro do período disponível.';end if;
 if op='change' or (op='slots' and v.id is not null) then
  if v.state<>'confirmed' or v.change_to is not null or v.starts<=localnow then raise exception 'Remarcação indisponível.'; end if;
  mins:=v.minutes;
 else
  if jsonb_array_length(p->'ids') not between 1 and 15 then raise exception 'Seleção inválida.';end if;
  select value into main from jsonb_array_elements(c->'services') where value->>'id'=p->'ids'->>0 and value->>'active'='true' and value->>'extra'<>'true';
  select jsonb_agg(z order by n),sum((z->>'minutes')::int),
    sum(case when z->>'quote'='true' then 0 else coalesce(nullif((z->>'promo')::numeric,0),(z->>'price')::numeric) end),
    sum((z->>'deposit')::numeric),bool_or(z->>'quote'='true')
  into items,mins,price,signal,quote from jsonb_array_elements_text(p->'ids') with ordinality a(code,n)
   join jsonb_array_elements(c->'services') z on z->>'id'=code
   where z->>'active'='true' and (n=1 or main->'extras' ? code);
  if main is null or jsonb_array_length(items) is distinct from jsonb_array_length(p->'ids') or
    jsonb_array_length(items)<>(select count(distinct value) from jsonb_array_elements_text(p->'ids')) or mins>720 or price>10000 then raise exception 'Revise os procedimentos selecionados.';end if;
 end if;
 if op='slots' then
  select coalesce(jsonb_agg(to_char(t,'HH24:MI') order by case when c->>'optimize'='true' then
    (select min(least(abs(extract(epoch from t-(a.day+a.time+make_interval(mins=>coalesce(o.minutes,(c->>'legacy')::int))))),abs(extract(epoch from (t+make_interval(mins=>mins))-(a.day+a.time))))) from agenda_gaby.rows a left join agenda_gaby.online o on a.id=o.appointment where a.day=d and a.status<>'cancelled' and a.deleted_at is null) end,t),'[]')
   into slots from generate_series(d::timestamp,d+time '23:00',interval '1 hour') t
    where agenda_gaby.allowed(c,t,mins,v.appointment) and t is distinct from v.starts;
  return slots;
 end if;
 if op<>'wait' and (p->>'time' ~ '^([01][0-9]|2[0-3]):00$') is not true then
  raise exception 'Escolha um horário inteiro disponível.';end if;
 s:=d+(p->>'time')::time;
 if op<>'wait' and (not agenda_gaby.allowed(c,s,mins,v.appointment) or s=v.starts) then raise exception 'Horário indisponível. Escolha outro horário.';end if;
 if op='change' then
  if not exists(select from agenda_gaby.rows where id=v.id and status='pending' and deleted_at is null) then raise exception 'Atendimento encerrado.';end if;
  update agenda_gaby.online set change_to=s,expires=least(clock_timestamp()+make_interval(mins=>(c->>'ttl')::int),least(s,v.starts) at time zone 'America/Sao_Paulo') where id=v.id;
  insert into agenda_gaby.alerts(message) values('Remarcação solicitada · '||v.customer);
  return 'true';
 end if;
 if (p->>'revision')::int is distinct from rev then raise exception 'O catálogo mudou. Recarregue para revisar os valores.';end if;
 customer:=btrim(p->>'name');tel:=p->>'phone';who:=nullif(btrim(p->>'who'),'');
 if (length(customer) between 2 and 90 and tel~'^[1-9][0-9]{9,10}$' and coalesce(length(who),2) between 2 and 90 and coalesce(p->>'website','')='') is not true then raise exception 'Confira o nome e o WhatsApp com DDD.';end if;
 if k is null or (p->>'nonce' ~ '^[0-9]{1,10}$' and substr(encode(sha256(convert_to((p->>'key')||tel||d::text||(p->>'nonce'),'UTF8')),'hex'),1,3)='000') is not true then
  raise exception 'Recarregue para validar o envio.';end if;
 src:=sha256(convert_to(coalesce(nullif(current_setting('request.headers',true),'')::jsonb->>'x-real-ip','local'),'UTF8'));
 if (select count(*) from agenda_gaby.attempts a where a.stamp>now()-interval '5 minutes' and a.source=src)>=20 or
   (select count(*) from agenda_gaby.attempts a where a.stamp>now()-interval '5 minutes' and a.phone=tel)>=6 then raise exception 'Muitas solicitações. Aguarde cinco minutos.';end if;
 insert into agenda_gaby.attempts(source,phone) values(src,tel);
 msg:=left((select string_agg(j->>'name',' + ') from jsonb_array_elements(items) j),225);
 if op='wait' then
  if exists(select from agenda_gaby.waitlist where preferred_day=d and name=coalesce(who,customer) and preference like '%'||tel||'%' and status='availability' and deleted_at is null and preference like '%'||msg||'%') then raise exception 'Você já está na lista para esse dia.';end if;
  insert into agenda_gaby.waitlist(id,name,service,preferred_day,preference,price,estimated,status)
  values(gen_random_uuid(),coalesce(who,customer),'indefinido',d,msg||' · '||customer||' · WhatsApp '||tel,price,quote,'availability');
  insert into agenda_gaby.alerts(message) values('Lista de espera · '||customer);
  return 'true';
 end if;
 insert into agenda_gaby.online(secret,customer,phone,beneficiary,items,minutes,amount,quote,deposit,pix,starts,expires,state)
 values(k,customer,tel,who,items,mins,price,quote,signal,case when signal>0 then c->>'pix' end,s,
  least(clock_timestamp()+make_interval(mins=>(c->>'ttl')::int),s at time zone 'America/Sao_Paulo'),'pending') returning id into aid;
 insert into agenda_gaby.alerts(message) values('Nova solicitação · '||customer);
 return to_jsonb(aid);
end $$;

commit;
