// Trusted server process only. No DB or signing credentials are built into the app.
import pg from "pg";
import {
  sendNotification,
  generateRequestDetails,
  generateVAPIDKeys,
} from "web-push";
import { randomBytes, createECDH } from "node:crypto";
const env = process.env;
const schema = env.GABY_HML === "1" ? "agenda_gaby_hml" : "agenda_gaby";
if (process.argv.includes("--self-test")) {
  const keys = generateVAPIDKeys();
  const client = createECDH("prime256v1");
  const p256dh = client.generateKeys().toString("base64url");
  const req = generateRequestDetails(
    {
      endpoint: "https://web.push.apple.com/test",
      keys: { p256dh, auth: randomBytes(16).toString("base64url") },
    },
    "agenda",
    { vapidDetails: { ...keys, subject: "mailto:ops@example.org" } },
  );
  if (!req.body.length || !req.headers.Authorization)
    throw Error("Assinatura ausente");
  console.log("Assinatura e criptografia Web Push verificadas, sem envio.");
  process.exit(0);
}
const vapidDetails = {
  subject: env.VAPID_SUBJECT,
  publicKey: env.VITE_VAPID_PUBLIC_KEY,
  privateKey: env.VAPID_PRIVATE_KEY,
};
if (!env.AGENDA_DB_URL || Object.values(vapidDetails).some((v) => !v))
  throw Error("Configure a conexão PostgreSQL e as chaves VAPID no servidor.");
const db = new pg.Pool({ connectionString: env.AGENDA_DB_URL, max: 1 });
async function deliver() {
  const client = await db.connect();
  try {
    await client.query("begin");
    await client.query("set local search_path=" + schema + ",pg_catalog");
    const last = (
      await client.query(
        "select id from alerts where not sent and created>now()-interval '1 day' order by id desc limit 1 for update skip locked",
      )
    ).rows[0];
    if (last) {
      const devices = await client.query(
        "select d.subscription from devices d join access_links l on l.id=d.owner_id where l.revoked_at is null and l.role='admin' and (l.expires_at is null or l.expires_at>now())",
      );
      for (const { subscription: sub } of devices.rows) {
        try {
          await sendNotification(sub, "agenda", {
            vapidDetails,
            TTL: 600,
            timeout: 8000,
          });
        } catch (e) {
          if ([404, 410].includes(e.statusCode))
            await client.query("delete from devices where endpoint=$1", [
              sub.endpoint,
            ]);
          else throw e;
        }
      }
      await client.query("update alerts set sent=true where id<=$1", [last.id]);
    }
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    console.error("Falha de push", e.statusCode || e.code || "conexão");
  } finally {
    client.release();
  }
}
do {
  await deliver();
  if (process.argv.includes("--once")) break;
  await new Promise((done) => setTimeout(done, 30000));
} while (true);
await db.end();
