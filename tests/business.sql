begin;
do $$
declare token text:=repeat('a',64); item uuid:=gen_random_uuid(); ans jsonb; refused boolean:=false; converted uuid; 
begin
 insert into agenda_gaby.access_links(token_hash,role) values(sha256(decode(token,'hex')),'admin');
 begin perform public.gaby_business(repeat('b',64),'snapshot','{}'); exception when insufficient_privilege then refused:=true; end;
 if not refused then raise exception 'Invalid token accepted'; end if;
 ans:=public.gaby_business(token,'save_wait',jsonb_build_object('id',item,'version',0,'name','Cliente fictícia de teste','service','extensao','preferred_day','2099-12-15','preferred_time','14:00','price',160,'status','signal'));
 if not exists(select 1 from agenda_gaby.waitlist where id=item and status='signal' and price=160) then raise exception 'Waitlist save failed'; end if;
 refused:=false;
 begin perform public.gaby_business(token,'save_wait',jsonb_build_object('id',gen_random_uuid(),'version',0,'name','Cliente fictícia de teste','service','extensao','preferred_day','2099-12-15','price',160,'status','signal')); exception when others then refused:=true; end;
 if not refused then raise exception 'Duplicate waitlist accepted'; end if;
 ans:=public.gaby_business(token,'goal',jsonb_build_object('month','2099-12-01','version',0,'target',15000,'ticket',180,'other_revenue',0));
 if not exists(select 1 from agenda_gaby.month_goals where month='2099-12-01' and ticket=180) then raise exception 'Ticket save failed'; end if;
 refused:=false;
 begin perform public.gaby_business(token,'confirm',jsonb_build_object('id',item,'version',1,'day','2099-12-15','time','14:00','duration',60,'price',200,'received',50,'signal_confirmed',false)); exception when others then refused:=true; end;
 if not refused then raise exception 'Unconfirmed signal accepted'; end if;
 ans:=public.gaby_business(token,'confirm',jsonb_build_object('id',item,'version',1,'day','2099-12-15','time','14:00','duration',60,'price',200,'received',50,'signal_confirmed',true));
 if not exists(select 1 from agenda_gaby.waitlist where id=item and status='confirmed' and appointment_id=item) then raise exception 'Conversion failed'; end if;
 if not exists(select 1 from agenda_gaby.appointment_finance where appointment_id=item and price=200 and received=50) then raise exception 'Finance failed'; end if;
 ans:=public.gaby_business(token,'confirm',jsonb_build_object('id',item,'version',1));
 if ans->>'already_confirmed' is distinct from 'true' then raise exception 'Retry not idempotent'; end if;
 if (select count(*) from agenda_gaby.rows where id=item)<>1 then raise exception 'Duplicate appointment'; end if;
end $$;
rollback;