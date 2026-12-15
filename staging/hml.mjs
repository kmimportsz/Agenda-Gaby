import { readFileSync, readdirSync } from "node:fs";
import { examples } from "./seed.mjs";
const hash = process.env.HML_TOKEN_HASH;
if (!/^[a-f0-9]{64}$/.test(hash))
  throw Error("Informe somente o hash SHA-256 do link da homologação.");
const folder = "supabase/migrations/";
const scripts = readdirSync(folder)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) =>
    readFileSync(folder + f, "utf8")
      .replace(/^begin;\s*/, "")
      .replace(/commit;\s*$/, "")
      .replace(/create extension if not exists pg_cron;[\s\S]*/, "")
      .replaceAll("agenda_gaby", "agenda_gaby_hml")
      .replaceAll("public.gaby_", "public.gaby_hml_")
      .replaceAll("18420517", "18420919")
      .replaceAll("agenda-gaby-expire", "agenda-gaby-hml-expire")
      .replaceAll(
        "create or replace function public.",
        "create function public.",
      ),
  );
const ddl = scripts.join("\n");
if (/agenda_gaby(?!_hml)|public\.gaby_(?!hml_)/.test(ddl))
  throw Error("Referência fora do isolamento");
console.log(`do $$begin
 if to_regnamespace('agenda_gaby_hml') is not null or exists(select from pg_proc where pronamespace='public'::regnamespace and proname like 'gaby_hml_%') then
 raise exception 'Já existe ambiente de homologação.';end if;
end $$;
${ddl}
insert into agenda_gaby_hml.access_links(token_hash,role,expires_at) values(decode('${hash}','hex'),'admin',now()+interval '30 days');
update agenda_gaby_hml.studio set settings=jsonb_set(settings,'{services}','${JSON.stringify(examples).replaceAll("'", "''")}'::jsonb);
select agenda_gaby_hml.daily_backup();
do $$begin
 if exists(select from pg_extension where extname='pg_cron') then
 perform cron.schedule('agenda-gaby-hml-daily','35 6 * * *','select agenda_gaby_hml.daily_backup()');
 end if;
end $$;
notify pgrst,'reload schema';`);
