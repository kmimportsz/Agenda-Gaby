begin;
set local lock_timeout='4s';
select pg_advisory_xact_lock(18420517);
do $guard$
begin
 if (select count(*) from agenda_gaby.rows)<58 or (select count(*) from agenda_gaby.history)<105 then raise exception 'Contagens inferiores ao ponto de recuperação';end if;
 if exists(select from pg_tables where schemaname='agenda_gaby' and tablename not in ('access_links','members','rules','history','requests','backups','rows','month_goals','appointment_finance','waitlist'))
 or exists(select from pg_proc where (pronamespace='agenda_gaby'::regnamespace and proname in ('allowed','busy','online_api','sync_online','expire_online','daily_backup_base','restore_online','submit_online')) or (pronamespace='public'::regnamespace and proname in ('gaby_submit','gaby_online')))
 or exists(select from pg_proc where pronamespace='agenda_gaby'::regnamespace and proname in ('gaby_write','gaby_availability') and prosrc like '%agenda_gaby.busy%')
 or exists(select from cron.job where jobname='agenda-gaby-expire')
 then raise exception 'Integração prévia ou parcial detectada. Pare para revisão.';end if;
end $guard$;
do $check$ declare j jsonb; a jsonb; t text; begin
 select extensions.pgp_sym_decrypt(payload,(select decrypted_secret from vault.decrypted_secrets where name='gaby_pre_online_01'))::jsonb into strict j from gaby_recovery.pre_online;
 if not exists(select from gaby_recovery.pre_online where extensions.digest(j::text,'sha256')=checksum) then raise exception 'checksum';end if;
 for t in select jsonb_object_keys(j) loop
 if left(t,1)='_' then continue; end if;
 execute format('select coalesce(jsonb_agg(to_jsonb(r)),''[]'') from agenda_gaby.%I r',t) into a;
 if (a @> (j->t)) is not true then raise exception 'check %',t;end if;
 end loop;
 end $check$;


-- One studio. Published configuration is replaced atomically, never piecemeal.
create table agenda_gaby.studio (
 singleton boolean primary key default true check(singleton),
 revision int not null default 1,
 settings jsonb not null
);
insert into agenda_gaby.studio(settings) values ('{
 "name":"Gaby","subtitle":"Lash & Brow Studio","color":"#ae4766","open":false,
 "intro":"Realce sua beleza natural com um olhar único.",
 "policy":"O horário depende da aprovação da Gaby.",
 "services":[],"gap":15,"legacy":90,"lead":60,"days":60,"ttl":120,"blocks":[],
 "hours":[null,["08:00","18:00"],["08:00","18:00"],["08:00","18:00"],["08:00","18:00"],["08:00","18:00"],["08:00","15:00"]]
}');
create table agenda_gaby.photos (
 id uuid primary key default gen_random_uuid(), original text not null, optimized text not null,
 created timestamptz default now()
);
create table agenda_gaby.online (
 id uuid primary key default gen_random_uuid(),
 secret bytea unique not null,
 customer text not null, phone text not null, beneficiary text,
 items jsonb not null, minutes int not null check(minutes between 1 and 720),
 amount numeric(10,2) not null check(amount between 0 and 10000),
 quote boolean not null, deposit numeric(10,2) not null check(deposit between 0 and amount), pix text,
 receipt text, verified numeric(10,2) not null default 0,
 starts timestamp not null, change_to timestamp, expires timestamptz not null,
 state text not null check(state in ('pending','confirmed','declined','expired','cancelled')),
 created timestamptz not null default clock_timestamp(),
 appointment uuid unique references agenda_gaby.rows(id)
);
create index online_live on agenda_gaby.online(expires) where state='pending' or change_to is not null;
create table agenda_gaby.alerts (
 id bigint generated always as identity primary key, message text not null,
 created timestamptz default now(), seen boolean default false, sent boolean default false
);
create table agenda_gaby.devices (endpoint text primary key, subscription jsonb not null, owner_id uuid references agenda_gaby.access_links(id));
create table agenda_gaby.attempts (source bytea, phone text, stamp timestamptz default now());
create table agenda_gaby.photo_archive (like agenda_gaby.photos including all);
create table agenda_gaby.online_archive (day date primary key, payload jsonb not null, checksum bytea not null);
do $rls$ declare tbl text;
begin
 foreach tbl in array array['online','alerts','devices','attempts','photos','studio','photo_archive','online_archive'] loop
  execute format('alter table agenda_gaby.%I enable row level security',tbl);
  execute format('revoke all on agenda_gaby.%I from public, anon, authenticated',tbl);
 end loop;
end $rls$;

-- All intervals are local wall time in São Paulo, half open. No customer fields leave this check.
create function agenda_gaby.busy(s timestamp, mins int, buffer int, fallback int, omit uuid default null)
returns boolean language sql stable set search_path='' as $$
 select exists(
  select from agenda_gaby.rows a left join agenda_gaby.online o on o.appointment=a.id
  where a.deleted_at is null and a.status<>'cancelled' and a.id is distinct from omit
   and a.day between s::date-1 and s::date+1
   and tsrange(s,s+make_interval(mins=>mins+buffer)) &&
    tsrange(a.day+a.time,a.day+a.time+make_interval(mins=>coalesce(o.minutes,fallback)+buffer))
 ) or exists(
  select from agenda_gaby.online o
  where o.id is distinct from omit and o.expires>clock_timestamp() and (o.state='pending' or o.change_to is not null)
   and tsrange(s,s+make_interval(mins=>mins+buffer)) &&
    tsrange(coalesce(o.change_to,o.starts),coalesce(o.change_to,o.starts)+make_interval(mins=>o.minutes+buffer))
 )
$$;
create function agenda_gaby.allowed(c jsonb,s timestamp,mins int,omit uuid default null, approving boolean default false)
returns boolean language plpgsql stable set search_path='' as $$
declare
 localnow timestamp:=timezone('America/Sao_Paulo',clock_timestamp());
 d date:=s::date; finish timestamp:=s+make_interval(mins=>mins);
 h jsonb:=c->'hours'->(extract(dow from s)::int);
begin
 if s is null or h->>0 is null or h->>1 is null or s<=localnow or
   (not approving and (s<localnow+make_interval(mins=>(c->>'lead')::int) or d>localnow::date+(c->>'days')::int))
   or s<d+(h->>0)::time or finish>d+(h->>1)::time
   or extract(second from s)<>0 or mod(extract(epoch from s-(d+(h->>0)::time))::int,900)<>0 then return false; end if;
 return not exists(select from agenda_gaby.rules r where d between r.first_day and r.last_day
    and (r.kind='closed' or (s<=d+r.end_time and finish>d+r.start_time)))
   and not exists(select from jsonb_array_elements(c->'blocks') b
    where d between (b->>'from')::date and (b->>'to')::date and
    s<d+(b->>'end')::time and finish>d+(b->>'start')::time)
   and not agenda_gaby.busy(s,mins,(c->>'gap')::int,(c->>'legacy')::int,omit);
end $$;

-- Keep legacy ids, audit, conflict resolution and offline synchronization. Only new/moved slots are checked.

create or replace function agenda_gaby.gaby_write(request_id uuid, entries jsonb, import_mode boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  entry jsonb; patch jsonb; base jsonb; saved jsonb; original jsonb;
  existing agenda_gaby.rows; result jsonb:='[]'; target_id uuid; target_day date;
  target_time time; target_name text; target_status text; target_deleted timestamptz;
  field text; err text;
begin
  perform agenda_gaby.require_member();
  perform pg_advisory_xact_lock(18420517);
  select r.result into saved from agenda_gaby.requests r where r.id=request_id and r.actor=agenda_gaby.actor_id();
  if found then return saved; end if;
  if jsonb_typeof(entries)<>'array' or jsonb_array_length(entries) not between 1 and 2000 then
    raise exception 'Quantidade de registros inválida.';
  end if;
  if not import_mode and jsonb_array_length(entries)<>1 then raise exception 'Edite um registro por vez.'; end if;
  for entry in select value from jsonb_array_elements(entries) loop
    target_id=(entry->>'id')::uuid;
    patch=entry->'patch';
    base=coalesce(entry->'base','{}');
    select * into existing from agenda_gaby.rows where id=target_id;
    if import_mode and existing.id is not null then
      result=result||jsonb_build_array(jsonb_build_object('id',target_id,'state','duplicate'));
      continue;
    end if;
    if existing.id is not null and base='{}'::jsonb then
      result=result||jsonb_build_array(jsonb_build_object('id',target_id,'state','conflict','message','Este registro já existe.'));
      continue;
    end if;
    if existing.id is null and base<>'{}'::jsonb then
      result=result||jsonb_build_array(jsonb_build_object('id',target_id,'state','conflict','message','O registro foi removido.'));
      continue;
    end if;
    original=to_jsonb(existing)||jsonb_build_object('time',to_char(existing.time,'HH24:MI'));
    err=null;
    if existing.id is not null then
      if original->'deleted_at' is distinct from base->'deleted_at'
        or (existing.deleted_at is not null and not patch ? 'deleted_at')
        or (patch ? 'deleted_at' and (base->>'version')::bigint is distinct from existing.version) then
        err='O registro foi alterado ou movido para a lixeira em outro dispositivo.';
      end if;
      for field in select jsonb_object_keys(patch) loop
        if field<>'deleted_at' and original->field is distinct from base->field and original->field is distinct from patch->field then
          err='O mesmo campo foi alterado em outro dispositivo.';
        end if;
      end loop;
    end if;
    target_day=coalesce((patch->>'day')::date,existing.day);
    target_time=coalesce((patch->>'time')::time,existing.time);
    target_name=coalesce(patch->>'name',existing.name,'');
    target_status=coalesce(patch->>'status',existing.status,'pending');
    target_deleted=existing.deleted_at;
    if patch ? 'deleted_at' then
      if patch->>'deleted_at' is not null then target_deleted=clock_timestamp();
      else target_deleted=null;
        if existing.deleted_at < now()-interval '30 days' then err='Prazo da lixeira encerrado.'; end if;
      end if;
    end if;
    if import_mode then
      target_status='pending';
      target_deleted=null;
      if btrim(target_name)='' then err='Nome ausente.'; end if;
      if exists(select 1 from agenda_gaby.rows r where r.deleted_at is null and r.day=target_day and r.time=target_time and
        lower(regexp_replace(btrim(r.name),'[[:space:]]+',' ','g'))=lower(regexp_replace(btrim(target_name),'[[:space:]]+',' ','g'))) then
        result=result||jsonb_build_array(jsonb_build_object('id',target_id,'state','duplicate'));
        continue;
      end if;
    end if;
    if target_deleted is null and (existing.id is null or existing.day<>target_day or existing.time<>target_time or
        existing.deleted_at is not null or (existing.status='cancelled' and target_status<>'cancelled'))
      and exists(select 1 from agenda_gaby.rules r where target_day between r.first_day and r.last_day
        and (r.kind='closed' or target_time between r.start_time and r.end_time)) then
      err='Este período está fechado ou bloqueado.';
    end if;
    if target_deleted is null and target_status<>'cancelled' and
       (existing.id is null or existing.day<>target_day or existing.time<>target_time or existing.deleted_at is not null or existing.status='cancelled')
       and exists(select from agenda_gaby.studio where agenda_gaby.busy(target_day+target_time,
         coalesce((select minutes from agenda_gaby.online where appointment=target_id),(settings->>'legacy')::int),
         (settings->>'gap')::int,(settings->>'legacy')::int,target_id))
       and coalesce(current_setting('agenda_gaby.override',true),'')<>target_id::text
    then err='Horário reservado. Escolha outro horário ou autorize um encaixe no painel.'; end if;
    if err is not null then
      result=result||jsonb_build_array(jsonb_build_object('id',target_id,'state','conflict','message',err));
      continue;
    end if;
    insert into agenda_gaby.rows as r(id,day,time,name,status,completed_at,deleted_at)
      values(target_id,target_day,target_time,target_name,target_status,
        case when target_status='done' then coalesce(existing.completed_at,clock_timestamp()) end,target_deleted)
      on conflict(id) do update set day=excluded.day,time=excluded.time,name=excluded.name,status=excluded.status,
        completed_at=excluded.completed_at,deleted_at=excluded.deleted_at,version=r.version+1;
    result=result||jsonb_build_array(jsonb_build_object('id',target_id,'state','saved'));
  end loop;
  insert into agenda_gaby.requests values(request_id,agenda_gaby.actor_id(),result);
  return result;
end $$;

create or replace function agenda_gaby.gaby_availability(slots jsonb, duration integer, gap integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare answer jsonb;
begin
  perform agenda_gaby.require_member();
  if duration not between 0 and 720 or gap not between 0 and 180 or jsonb_array_length(slots)>2000 then
    raise exception 'Intervalo inválido.';
  end if;
  perform pg_advisory_xact_lock(18420517);
  with requested as (
    select s.day,s.time,s.day+s.time as starts,
      s.day+s.time+make_interval(mins=>greatest(1,duration)+gap) as ends
    from jsonb_to_recordset(slots) s(day date,time time)
  )
  select coalesce(jsonb_agg(jsonb_build_object('day',s.day,'time',to_char(s.time,'HH24:MI'),'reason',
    case
      when s.starts <= timezone('America/Sao_Paulo',clock_timestamp()) then 'Horário passado'
      when exists(select 1 from agenda_gaby.rules r where r.kind='closed' and
        tsrange(s.starts,s.ends) && tsrange(r.first_day::timestamp,(r.last_day+1)::timestamp)) then 'Agenda fechada'
      when exists(select 1 from agenda_gaby.rules r where r.kind='blocked' and exists (
        select 1 from generate_series(greatest(s.day,r.first_day)::timestamp,least(s.ends::date,r.last_day)::timestamp,interval '1 day') b
        where tsrange(s.starts,s.ends) && tsrange(b::date+r.start_time,b::date+r.end_time+interval '1 minute'))) then 'Horário bloqueado'
      when exists(select 1 from agenda_gaby.rows a where a.day between s.day-1 and s.ends::date
        and a.deleted_at is null and a.status<>'cancelled'
        and tsrange(s.starts,s.ends) && tsrange(a.day+a.time,a.day+a.time+make_interval(mins=>greatest(1,duration)+gap))) then 'Horário ocupado'
      when exists(select from agenda_gaby.studio where agenda_gaby.busy(s.starts,greatest(1,duration),greatest(gap,(settings->>'gap')::int),(settings->>'legacy')::int)) then 'Horário reservado'
      else null end) order by s.day,s.time),'[]') into answer from requested s;
  return answer;
end $$;

create function agenda_gaby.sync_online() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status='cancelled' or new.deleted_at is not null then
  update agenda_gaby.online set state='cancelled',change_to=null where appointment=new.id and state='confirmed';
  if found then insert into agenda_gaby.alerts(message) values ('Atendimento online cancelado · '||new.name); end if;
 elsif old.status='cancelled' or old.deleted_at is not null or (old.day,old.time) is distinct from (new.day,new.time) then
  update agenda_gaby.online set state='confirmed',change_to=null,starts=new.day+new.time where appointment=new.id;
 end if;
 return new;
end $$;
create trigger sync_online after update on agenda_gaby.rows for each row execute function agenda_gaby.sync_online();

create function agenda_gaby.expire_online() returns void language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(18420517);
 update agenda_gaby.online set state=case when state='pending' then 'expired' else state end,change_to=null
 where expires<=clock_timestamp() and (state='pending' or change_to is not null);
 delete from agenda_gaby.attempts where stamp<now()-interval '1 hour';
end $$;

create function agenda_gaby.online_api(op text,p jsonb,token text) returns jsonb
language plpgsql security definer set search_path='' as $$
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
   into slots from generate_series(d+coalesce((c->'hours'->(extract(dow from d)::int)->>0)::time,'08:00'),d+time '23:59',interval '15 minutes') t
    where agenda_gaby.allowed(c,t,mins,v.appointment) and t is distinct from v.starts;
  return slots;
 end if;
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

create function public.gaby_online(op text,p jsonb default '{}',token text default null)
returns jsonb language sql set search_path='' as $$select agenda_gaby.online_api(op,p,token)$$;

alter function agenda_gaby.daily_backup() rename to daily_backup_base;
create function agenda_gaby.daily_backup() returns void language plpgsql set search_path='' as $$
declare j jsonb;
begin
 perform agenda_gaby.daily_backup_base();
 insert into agenda_gaby.photo_archive select * from agenda_gaby.photos on conflict do nothing;
 j:=jsonb_build_object(
 'studio',(select to_jsonb(t) from agenda_gaby.studio t),
 'online',coalesce((select jsonb_agg(t) from agenda_gaby.online t),'[]'),
 'photos',coalesce((select jsonb_agg(id) from agenda_gaby.photos),'[]'),
 'alerts',coalesce((select jsonb_agg(t) from agenda_gaby.alerts t),'[]'));
 insert into agenda_gaby.online_archive values((now() at time zone 'America/Sao_Paulo')::date,j,sha256(convert_to(j::text,'UTF8'))) on conflict do nothing;
end $$;
create function agenda_gaby.restore_online(d date, restore_settings boolean default false) returns void language plpgsql set search_path='' as $$
declare j jsonb;
begin
 perform pg_advisory_xact_lock(18420517);
 select payload into j from agenda_gaby.online_archive where day=d and checksum=sha256(convert_to(payload::text,'UTF8'));
 if j is null then raise exception 'Backup inválido ou ausente.';end if;
 insert into agenda_gaby.photos select * from agenda_gaby.photo_archive where j->'photos' ? id::text on conflict do nothing;
 insert into agenda_gaby.online select * from jsonb_populate_recordset(null::agenda_gaby.online,j->'online') on conflict do nothing;
 insert into agenda_gaby.alerts overriding system value select * from jsonb_populate_recordset(null::agenda_gaby.alerts,j->'alerts') on conflict do nothing;
 if restore_settings then update agenda_gaby.studio set revision=revision+1,settings=jsonb_set(j->'studio'->'settings','{open}','false');end if;
 perform agenda_gaby.expire_online();
end $$;
revoke all on function agenda_gaby.daily_backup(),agenda_gaby.restore_online(date,boolean),agenda_gaby.busy(timestamp,int,int,int,uuid),
 agenda_gaby.allowed(jsonb,timestamp,int,uuid,boolean),agenda_gaby.sync_online(),agenda_gaby.expire_online(),
 agenda_gaby.online_api(text,jsonb,text),public.gaby_online(text,jsonb,text) from public,anon,authenticated;
grant execute on function agenda_gaby.online_api(text,jsonb,text),public.gaby_online(text,jsonb,text) to anon,authenticated;
do $$begin
 if exists(select from pg_extension where extname='pg_cron') then
 perform cron.schedule('agenda-gaby-expire','* * * * *','select agenda_gaby.expire_online()');
 end if;
end $$;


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

update agenda_gaby.studio set settings=settings||'{"name":"Rainhas Glow Up","open":false}'::jsonb;
do $check$ declare j jsonb; a jsonb; t text; begin
 select extensions.pgp_sym_decrypt(payload,(select decrypted_secret from vault.decrypted_secrets where name='gaby_pre_online_01'))::jsonb into strict j from gaby_recovery.pre_online;
 if not exists(select from gaby_recovery.pre_online where extensions.digest(j::text,'sha256')=checksum) then raise exception 'checksum';end if;
 for t in select jsonb_object_keys(j) loop
 if left(t,1)='_' then continue; end if;
 execute format('select coalesce(jsonb_agg(to_jsonb(r)),''[]'') from agenda_gaby.%I r',t) into a;
 if (a @> (j->t)) is not true then raise exception 'check %',t;end if;
 end loop;
 end $check$;

notify pgrst,'reload schema';
-- Chave limitada à transação, sem tabela temporária.
do $test$
declare k text:=encode(extensions.gen_random_bytes(32),'hex'); c jsonb; d jsonb; a jsonb;
begin
 insert into agenda_gaby.access_links(token_hash,role,expires_at) values(sha256(decode(k,'hex')),'admin',null);
 c:=public.gaby_online('catalog','{}',null);
 d:=public.gaby_online('admin.desk','{}',k);
 a:=public.gaby_link(k,'snapshot','{}');
 if (c->>'name'='Rainhas Glow Up' and c->>'open'='false' and d->'settings'->>'name'=c->>'name' and d->'revision'=c->'revision' and a->>'role'='admin' and jsonb_array_length(a->'rows')=(select count(*) from agenda_gaby.rows where deleted_at is null or deleted_at>now()-interval '30 days')) is not true then raise exception 'Falha de integração'; end if;
 begin perform public.gaby_online('admin.desk','{}',null);raise exception 'Falha de proteção';exception when insufficient_privilege then null;end;
 perform set_config('gaby_release.access',k,true);
end $test$;
with mes as (select date_trunc('month',now() at time zone 'America/Sao_Paulo')::date m),
ativos as (select r.id,r.name,f.price,f.received,f.estimated,coalesce(g.ticket,160) ticket from mes join agenda_gaby.rows r on r.day>=m and r.day<m+interval '1 month' left join agenda_gaby.appointment_finance f on f.appointment_id=r.id left join agenda_gaby.month_goals g on g.month=m where r.deleted_at is null and r.status<>'cancelled' and trim(r.name)<>'')
select 'https://kmimportsz.github.io/Agenda-Gaby/painel/#acesso='||current_setting('gaby_release.access') as link_privado_nao_compartilhar,(select count(*) from agenda_gaby.rows) atendimentos,(select count(*) from agenda_gaby.history) historico,m mes,
coalesce(g.other_revenue,0)+coalesce((select sum(received) from ativos),0)+coalesce((select sum(signal_received) from agenda_gaby.waitlist where deleted_at is null and status not in ('withdrawn','confirmed') and preferred_day>=m and preferred_day<m+interval '1 month'),0) recebido,
coalesce(g.other_revenue,0)+coalesce((select sum(case when price is not null and not estimated then price else greatest(ticket,coalesce(received,0)) end) from ativos a where (price is not null or lower(trim(name)) not in ('minha unha','minhas unhas')) and not exists(select from agenda_gaby.waitlist w where w.appointment_id=a.id and (w.deleted_at is not null or w.status='withdrawn'))),0) previsto
from mes left join agenda_gaby.month_goals g on g.month=m;
commit;
