begin;
insert into agenda_gaby.access_links(token_hash,role,expires_at,revoked_at) values
  (sha256(decode(repeat('a',64),'hex')),'admin',null,null),
  (sha256(decode(repeat('b',64),'hex')),'editor',null,null),
  (sha256(decode(repeat('c',64),'hex')),'admin',now()-interval '1 minute',null),
  (sha256(decode(repeat('d',64),'hex')),'admin',null,now());
set local role anon;
do $$
declare invalid text; result jsonb; target uuid:=gen_random_uuid(); request uuid:=gen_random_uuid(); rule_id uuid:=gen_random_uuid();
begin
  foreach invalid in array array[null,'',repeat('c',64),repeat('d',64),repeat('e',64)] loop
    begin
      perform public.gaby_link(invalid,'snapshot');
      raise exception 'invalid token accepted';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.gaby_link(invalid,'write',jsonb_build_object('request_id',request));
      raise exception 'invalid write accepted';
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    perform * from agenda_gaby.rows;
    raise exception 'direct table access allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from agenda_gaby.access_links;
    raise exception 'direct credential access allowed';
  exception when insufficient_privilege then null;
  end;
  if public.gaby_link(repeat('a',64),'snapshot')->>'role' is distinct from 'admin' then raise exception 'wrong administrator role'; end if;
  if public.gaby_link(repeat('b',64),'snapshot')->>'role' is distinct from 'editor' then raise exception 'wrong editor role'; end if;
  begin
    perform public.gaby_link(repeat('b',64),'rule',jsonb_build_object('rule',jsonb_build_object('id',rule_id)));
    raise exception 'editor can change admin rules';
  exception when insufficient_privilege then null;
  end;
  result:=public.gaby_link(repeat('a',64),'write',jsonb_build_object('request_id',request,'entries',jsonb_build_array(
    jsonb_build_object('id',target,'patch','{"day":"2097-12-12","time":"09:00","name":"Dados fictícios"}'::jsonb))));
  if result->0->>'state' is distinct from 'saved' then raise exception 'write failed'; end if;
  if not (public.gaby_link(repeat('b',64),'snapshot')->'rows') @> jsonb_build_array(jsonb_build_object('id',target)) then
    raise exception 'second link cannot read record';
  end if;
  if jsonb_array_length(public.gaby_link(repeat('a',64),'history',jsonb_build_object('appointment_id',target)))<>1 then
    raise exception 'audit history missing';
  end if;
  if public.gaby_link(repeat('b',64),'availability','{"slots":[{"day":"2097-12-12","time":"09:00"}],"duration":0,"gap":0}')
    ->0->>'reason' is distinct from 'Horário ocupado' then raise exception 'availability failed'; end if;
  perform public.gaby_link(repeat('a',64),'rule',jsonb_build_object('rule',
    jsonb_build_object('id',rule_id,'kind','closed','first_day','2097-12-12','last_day','2097-12-12')));
  if not (public.gaby_link(repeat('b',64),'snapshot')->'rules') @> jsonb_build_array(jsonb_build_object('id',rule_id)) then
    raise exception 'rule not synchronized';
  end if;
  if nullif(current_setting('agenda_gaby.link_id',true),'') is not null then
    raise exception 'link identity escaped the RPC';
  end if;
end $$;
rollback;
