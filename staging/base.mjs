import pg from "pg";
import fs from "node:fs";
import crypto from "node:crypto";
export const pool = new pg.Pool({
  host: process.env.GABY_SOCKET || "/workspace/work",
  user: "postgres",
  database: process.env.GABY_DATABASE || "postgres",
  port: 55432,
});
export async function setup() {
  const client = await pool.connect();
  try {
    if (
      !(await client.query("select 1 from pg_roles where rolname='anon'"))
        .rowCount
    )
      await client.query("create role anon;create role authenticated;");
    await client.query(`create schema auth;create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;`);
    for (const file of fs
      .readdirSync("supabase/migrations")
      .filter((f) => f.endsWith(".sql"))
      .sort()) {
      const sql = fs
        .readFileSync("supabase/migrations/" + file, "utf8")
        .replace(/create extension if not exists pg_cron;[\s\S]*/, "commit;");
      try {
        await client.query(sql);
      } catch (e) {
        console.error(file, sql.slice(e.position - 100, +e.position + 120));
        throw e;
      }
    }
    const token = crypto.randomBytes(32).toString("hex");
    await client.query(
      "insert into agenda_gaby.access_links(token_hash,role) values(sha256(decode($1,'hex')),'admin')",
      [token],
    );
    return token;
  } finally {
    client.release();
  }
}
export async function rpc(fn, body) {
  if (!["gaby_online", "gaby_link", "gaby_business"].includes(fn))
    throw Error("Rota inválida");
  const client = await pool.connect();
  try {
    await client.query("begin; set local role anon");
    const result =
      fn === "gaby_online"
        ? await client.query("select public.gaby_online($1,$2,$3) as data", [
            body.op,
            body.p || {},
            body.token,
          ])
        : await client.query("select public." + fn + "($1,$2,$3) as data", [
            body.token,
            body.operation,
            body.payload || {},
          ]);
    await client.query("commit");
    return result.rows[0].data;
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}
