do $check$ declare j jsonb; a jsonb; t text; begin
 select extensions.pgp_sym_decrypt(payload,(select decrypted_secret from vault.decrypted_secrets where name='gaby_pre_online_01'))::jsonb into strict j from gaby_recovery.pre_online;
 if not exists(select from gaby_recovery.pre_online where extensions.digest(j::text,'sha256')=checksum) then raise exception 'checksum';end if;
 for t in select jsonb_object_keys(j) loop
 if left(t,1)='_' then continue; end if;
 execute format('select coalesce(jsonb_agg(to_jsonb(r)),''[]'') from agenda_gaby.%I r',t) into a;
 if (a @> (j->t)) is not true then raise exception 'check %',t;end if;
 end loop;
 end $check$;
