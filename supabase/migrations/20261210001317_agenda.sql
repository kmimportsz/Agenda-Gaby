begin;
create schema if not exists agenda_gaby;
revoke all on schema agenda_gaby from public, anon, authenticated;

create table agenda_gaby.members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('editor','admin'))
);
create table agenda_gaby.rows (
  id uuid primary key,
  day date not null,
  time time(0) not null check (time < time '24:00' and extract(second from time)=0),
  name text not null check (length(name)<=500),
  status text not null default 'pending' check (status in ('pending','done','cancelled')),
  completed_at timestamptz,
  deleted_at timestamptz,
  version bigint not null default 1
);
create index on agenda_gaby.rows(day,time) where deleted_at is null;
create index on agenda_gaby.rows(day,time,lower(regexp_replace(btrim(name),'[[:space:]]+',' ','g'))) where deleted_at is null;
create table agenda_gaby.rules (
  id uuid primary key,
  kind text not null check (kind in ('closed','blocked')),
  first_day date not null,
  last_day date not null,
  start_time time(0),
  end_time time(0),
  check (first_day<=last_day),
  check ((kind='closed' and start_time is null and end_time is null) or
         (kind='blocked' and start_time is not null and end_time is not null and start_time<=end_time))
);
create table agenda_gaby.history (
  id bigint generated always as identity primary key,
  row_id uuid not null,
  changed_at timestamptz not null default clock_timestamp(),
  actor uuid,
  previous jsonb,
  current jsonb
);
create index on agenda_gaby.history(row_id,id desc);
create table agenda_gaby.requests (
  id uuid primary key,
  actor uuid not null,
  result jsonb not null
);
create table agenda_gaby.backups (
  day date primary key,
  payload jsonb not null
);
alter table agenda_gaby.members enable row level security;
alter table agenda_gaby.rows enable row level security;
alter table agenda_gaby.rules enable row level security;
alter table agenda_gaby.history enable row level security;
alter table agenda_gaby.requests enable row level security;
alter table agenda_gaby.backups enable row level security;
revoke all on all tables in schema agenda_gaby from public, anon, authenticated;

create function agenda_gaby.require_member(admin_only boolean default false)
returns void language plpgsql set search_path='' as $$
begin
  if not exists(select 1 from agenda_gaby.members where user_id=auth.uid() and (not admin_only or role='admin')) then
    raise exception 'Acesso à Agenda Gaby não autorizado.' using errcode='42501';
  end if;
end $$;

create function agenda_gaby.audit_row()
returns trigger language plpgsql set search_path='' as $$
begin
  insert into agenda_gaby.history(row_id,actor,previous,current)
  values (coalesce(new.id,old.id),auth.uid(),to_jsonb(old),to_jsonb(new));
  return null;
end $$;
create trigger audit_row after insert or update or delete on agenda_gaby.rows for each row execute function agenda_gaby.audit_row();

create function agenda_gaby.gaby_snapshot()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform agenda_gaby.require_member();
  return jsonb_build_object(
    'rows',coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('time',to_char(r.time,'HH24:MI')) order by day,time,id)
      from agenda_gaby.rows r where deleted_at is null or deleted_at > now()-interval '30 days'),'[]'),
    'rules',coalesce((select jsonb_agg(to_jsonb(r) order by first_day,id) from agenda_gaby.rules r),'[]'),
    'role',(select role from agenda_gaby.members where user_id=auth.uid()));
end $$;

create function agenda_gaby.gaby_write(request_id uuid, entries jsonb, import_mode boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  entry jsonb; patch jsonb; base jsonb; saved jsonb; original jsonb;
  existing agenda_gaby.rows; result jsonb:='[]'; target_id uuid; target_day date;
  target_time time; target_name text; target_status text; target_deleted timestamptz;
  field text; err text;
begin
  perform agenda_gaby.require_member();
  perform pg_advisory_xact_lock(18420517);
  select r.result into saved from agenda_gaby.requests r where r.id=request_id and r.actor=auth.uid();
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
  insert into agenda_gaby.requests values(request_id,auth.uid(),result);
  return result;
end $$;

create function agenda_gaby.gaby_rule(rule jsonb, remove boolean default false)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform agenda_gaby.require_member(true);
  perform pg_advisory_xact_lock(18420517);
  if remove then delete from agenda_gaby.rules where id=(rule->>'id')::uuid;
  else
    insert into agenda_gaby.rules select * from jsonb_populate_record(null::agenda_gaby.rules,rule)
    on conflict(id) do nothing;
  end if;
end $$;

create function agenda_gaby.gaby_history(appointment_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform agenda_gaby.require_member();
  return coalesce((select jsonb_agg(to_jsonb(h) order by id desc) from
    (select id,changed_at,previous,current from agenda_gaby.history where row_id=appointment_id order by id desc limit 100) h),'[]');
end $$;

create function agenda_gaby.gaby_availability(slots jsonb, duration integer, gap integer)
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
      else null end) order by s.day,s.time),'[]') into answer from requested s;
  return answer;
end $$;

create function agenda_gaby.daily_backup()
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
  delete from agenda_gaby.backups where day < current_date-30;
  delete from agenda_gaby.rows where deleted_at < now()-interval '30 days';
end $$;

create function agenda_gaby.restore_missing(backup_day date)
returns bigint language plpgsql set search_path='' as $$
declare saved jsonb; restored bigint;
begin
  perform pg_advisory_xact_lock(18420517);
  select payload into strict saved from agenda_gaby.backups where day=backup_day;
  insert into agenda_gaby.rows select * from jsonb_populate_recordset(null::agenda_gaby.rows,saved->'rows')
    where deleted_at is null on conflict(id) do nothing;
  get diagnostics restored = row_count;
  return restored;
end $$;

revoke all on all functions in schema agenda_gaby from public, anon, authenticated;
grant usage on schema agenda_gaby to authenticated;
grant execute on function agenda_gaby.gaby_snapshot(), agenda_gaby.gaby_write(uuid,jsonb,boolean),
  agenda_gaby.gaby_rule(jsonb,boolean), agenda_gaby.gaby_history(uuid), agenda_gaby.gaby_availability(jsonb,integer,integer)
  to authenticated;

create function public.gaby_snapshot() returns jsonb language sql set search_path=''
as $$ select agenda_gaby.gaby_snapshot() $$;
create function public.gaby_write(request_id uuid, entries jsonb, import_mode boolean default false)
returns jsonb language sql set search_path='' as $$ select agenda_gaby.gaby_write(request_id, entries, import_mode) $$;
create function public.gaby_rule(rule jsonb, remove boolean default false)
returns void language sql set search_path='' as $$ select agenda_gaby.gaby_rule(rule, remove) $$;
create function public.gaby_history(appointment_id uuid)
returns jsonb language sql set search_path='' as $$ select agenda_gaby.gaby_history(appointment_id) $$;
create function public.gaby_availability(slots jsonb, duration integer, gap integer)
returns jsonb language sql set search_path='' as $$ select agenda_gaby.gaby_availability(slots, duration, gap) $$;

revoke all on function public.gaby_snapshot(), public.gaby_write(uuid,jsonb,boolean), public.gaby_rule(jsonb,boolean),
  public.gaby_history(uuid), public.gaby_availability(jsonb,integer,integer) from public, anon, authenticated;
grant execute on function public.gaby_snapshot(), public.gaby_write(uuid,jsonb,boolean), public.gaby_rule(jsonb,boolean),
  public.gaby_history(uuid), public.gaby_availability(jsonb,integer,integer) to authenticated;
commit;
