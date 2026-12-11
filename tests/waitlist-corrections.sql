begin;
do $$
declare token text:=repeat('c',64); item uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); ans jsonb;
begin
 insert into agenda_gaby.access_links(token_hash,role) values(sha256(decode(token,'hex')),'admin');
 ans:=public.gaby_business(token,'save_wait',jsonb_build_object('id',item,'version',0,'name','Teste isolado de correção','preferred_day','2099-12-16','status','signal'));
 if not exists(select 1 from agenda_gaby.waitlist where id=item and service='indefinido' and price=160) then raise exception 'Cadastro mínimo falhou'; end if;
 ans:=public.gaby_business(token,'confirm',jsonb_build_object('id',item,'version',1,'day','2099-12-16','signal_confirmed',true));
 if ans->>'awaiting_time' is distinct from 'true' or exists(select 1 from agenda_gaby.rows where id=item) then raise exception 'Confirmação sem horário incorreta'; end if;
 if not exists(select 1 from agenda_gaby.waitlist where id=item and status='availability' and signal_received=50) then raise exception 'Sinal não registrado'; end if;
 ans:=public.gaby_business(token,'confirm',jsonb_build_object('id',item,'version',2,'day','2099-12-16','time','14:00','signal_confirmed',true));
 if not exists(select 1 from agenda_gaby.rows where id=item and deleted_at is null) then raise exception 'Confirmação sem duração falhou'; end if;
 if not exists(select 1 from agenda_gaby.appointment_finance where appointment_id=item and received=50) then raise exception 'Financeiro incorreto'; end if;
 ans:=public.gaby_business(token,'delete_wait',jsonb_build_object('id',item,'version',3));
 if not exists(select 1 from agenda_gaby.rows where id=item and deleted_at is not null) or exists(select 1 from jsonb_array_elements(ans->'waitlist') x where x->>'id'=item::text) then raise exception 'Exclusão vinculada falhou'; end if;
 ans:=public.gaby_business(token,'save_wait',jsonb_build_object('id',other,'version',0,'name','Teste desistência isolado','preferred_day','2099-12-16','status','signal'));
 ans:=public.gaby_business(token,'save_wait',jsonb_build_object('id',other,'version',1,'name','Teste desistência isolado','preferred_day','2099-12-16','status','withdrawn'));
 if not exists(select 1 from agenda_gaby.waitlist where id=other and status='withdrawn') then raise exception 'Desistência falhou'; end if;
 ans:=public.gaby_business(token,'delete_wait',jsonb_build_object('id',other,'version',2));
 if exists(select 1 from jsonb_array_elements(ans->'waitlist') x where x->>'id'=other::text) then raise exception 'Exclusão da desistência falhou'; end if;
end $$;
rollback;