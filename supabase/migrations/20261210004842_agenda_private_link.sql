begin;

create table agenda_gaby.access_links (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea unique not null check (octet_length(token_hash)=32),
  role text not null check (role in ('editor','admin')),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz
);
alter table agenda_gaby.access_links enable row level security;
revoke all on agenda_gaby.access_links from public, anon, authenticated;

create function agenda_gaby.actor_id() returns uuid language sql stable set search_path=''
as $$
  select coalesce(nullif(current_setting('agenda_gaby.link_id',true),'')::uuid,auth.uid());
$$;

create function agenda_gaby.actor_role() returns text language sql stable set search_path=''
as $$
  select case when nullif(current_setting('agenda_gaby.link_id',true),'') is not null
    then (select role from agenda_gaby.access_links where id=agenda_gaby.actor_id())
    else (select role from agenda_gaby.members where user_id=auth.uid()) end;
$$;

create or replace function agenda_gaby.require_member(admin_only boolean default false)
returns void language plpgsql set search_path='' as $$
declare role text := agenda_gaby.actor_role();
begin
  if role is null or (admin_only and role<>'admin') then
    raise exception 'Acesso à Agenda Gaby não autorizado.' using errcode='42501';
  end if;
end $$;

create or replace function agenda_gaby.audit_row()
returns trigger language plpgsql set search_path='' as $$
begin
  insert into agenda_gaby.history(row_id,actor,previous,current)
  values (coalesce(new.id,old.id),agenda_gaby.actor_id(),to_jsonb(old),to_jsonb(new));
  return null;
end $$;

create or replace function agenda_gaby.gaby_snapshot()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform agenda_gaby.require_member();
  return jsonb_build_object(
    'rows',coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('time',to_char(r.time,'HH24:MI')) order by day,time,id)
      from agenda_gaby.rows r where deleted_at is null or deleted_at > now()-interval '30 days'),'[]'),
    'rules',coalesce((select jsonb_agg(to_jsonb(r) order by first_day,id) from agenda_gaby.rules r),'[]'),
    'role',agenda_gaby.actor_role());
end $$;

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

-- Static dispatch keeps the validated link scoped to the current transaction.
create function agenda_gaby.link_request(token text, operation text, payload jsonb)
returns jsonb language plpgsql security definer
set search_path='' as $$
declare
  link_id uuid;
  previous_link text := current_setting('agenda_gaby.link_id',true);
  result jsonb;
begin
  if token is not null and length(token)=64 and token ~ '^[0-9a-f]{64}$' then
    select id into link_id from agenda_gaby.access_links
      where token_hash=sha256(decode(token,'hex')) and revoked_at is null
        and (expires_at is null or expires_at>clock_timestamp());
  end if;
  if link_id is null then
    raise exception 'Link da agenda inválido ou revogado.' using errcode='42501';
  end if;
  perform set_config('agenda_gaby.link_id',link_id::text,true);
  case operation
    when 'snapshot' then result:=agenda_gaby.gaby_snapshot();
    when 'write' then result:=agenda_gaby.gaby_write((payload->>'request_id')::uuid,payload->'entries',coalesce((payload->>'import_mode')::boolean,false));
    when 'history' then result:=agenda_gaby.gaby_history((payload->>'appointment_id')::uuid);
    when 'availability' then result:=agenda_gaby.gaby_availability(payload->'slots',(payload->>'duration')::integer,(payload->>'gap')::integer);
    when 'rule' then
      perform agenda_gaby.gaby_rule(payload->'rule',coalesce((payload->>'remove')::boolean,false));
      result:=null;
    else raise exception 'Operação inválida.' using errcode='22023';
  end case;
  perform set_config('agenda_gaby.link_id',coalesce(previous_link,''),true);
  return result;
end $$;

create function public.gaby_link(token text, operation text, payload jsonb default '{}'::jsonb)
returns jsonb language sql set search_path=''
as $$ select agenda_gaby.link_request(token,operation,payload) $$;

revoke all on function agenda_gaby.actor_id(), agenda_gaby.actor_role(),
  agenda_gaby.link_request(text,text,jsonb), public.gaby_link(text,text,jsonb) from public, anon, authenticated;
grant usage on schema agenda_gaby to anon;
grant execute on function agenda_gaby.link_request(text,text,jsonb), public.gaby_link(text,text,jsonb) to anon, authenticated;
commit;
