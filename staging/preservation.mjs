// Exercise the migration boundary on a dedicated disposable cluster. Never connect to a remote URL.
import assert from "node:assert/strict";
import fs from "node:fs";
import pg from "pg";
const host = process.env.GABY_SOCKET;
assert(host?.startsWith("/"), "Indique um socket Unix de teste.");
const dbname = "trial" + Date.now();
const cfg = { host, user: "postgres", port: 55432, database: "postgres" };
const master = new pg.Client(cfg);
await master.connect();
await master.query("create database " + dbname);
await master.end();
const db = new pg.Client({ ...cfg, database: dbname });
await db.connect();
try {
  await db.query(
    "create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select null::uuid$$",
  );
  const migrations = fs
    .readdirSync("supabase/migrations")
    .filter((n) => n.endsWith(".sql"))
    .sort();
  async function apply(file) {
    await db.query(
      fs
        .readFileSync("supabase/migrations/" + file, "utf8")
        .replace(/create extension if not exists pg_cron;[\s\S]*/, "commit;"),
    );
  }
  for (const f of migrations.slice(0, 6)) await apply(f);
  await db.query(`
 insert into agenda_gaby.rows(id,day,time,name) values(gen_random_uuid(),current_date+7,'11:45','Anterior ao backup');
 insert into agenda_gaby.appointment_finance(appointment_id,price,received) select id,123,45 from agenda_gaby.rows;
 insert into agenda_gaby.waitlist(id,name,service,price) values(gen_random_uuid(),'Espera','indefinido',165);
 insert into agenda_gaby.access_links(token_hash,role) values(sha256(uuid_send(gen_random_uuid())),'admin');
 select agenda_gaby.daily_backup();
 insert into agenda_gaby.rows(id,day,time,name) values(gen_random_uuid(),current_date+12,'10:10','Posterior ao backup');
 `);
  const tables = (
    await db.query(
      "select tablename from pg_tables where schemaname='agenda_gaby' order by 1",
    )
  ).rows;
  assert.equal(tables.length, 10);
  async function snapshot() {
    const entries = [];
    for (const { tablename } of tables) {
      assert(/^[a-z_]+$/.test(tablename));
      entries.push(
        (
          await db.query(
            "select to_jsonb(t) as data from agenda_gaby." +
              tablename +
              " t order by 1",
          )
        ).rows,
      );
    }
    return entries;
  }
  const before = await snapshot();
  for (const f of migrations.slice(6)) await apply(f);
  assert.deepEqual(await snapshot(), before);
  assert.equal(
    (await db.query("select count(*) from agenda_gaby.rows")).rows[0].count,
    "2",
  );
  assert.equal(
    (
      await db.query(
        "select settings->'open' as active from agenda_gaby.studio",
      )
    ).rows[0].active,
    false,
  );
  console.log(
    "OK: ten original tables identical, including appointments both before and after backup.",
  );
} finally {
  await db.end();
}
