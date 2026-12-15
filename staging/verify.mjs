import fs from "node:fs";
import { pool, setup, rpc } from "./base.mjs";
import { examples } from "./seed.mjs";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { today, move, from } from "../src/domain.js";
assert.match(process.env.GABY_DATABASE || "", /^trial[0-9]+$/);
const token = await setup();
for (const suite of ["private-link", "business", "waitlist-corrections"]) {
  await pool.query(fs.readFileSync("tests/" + suite + ".sql", "utf8"));
  console.log("OK", suite);
}
function prove(p) {
  if (!p.key) return p;
  for (let nonce = 0; ; nonce++)
    if (
      createHash("sha256")
        .update(p.key + p.phone + p.day + nonce)
        .digest("hex")
        .startsWith("000")
    )
      return { ...p, nonce };
}
const run = (op, p = {}, auth = null) =>
  rpc("gaby_online", {
    op,
    p: ["wait", "book"].includes(op) ? prove(p) : p,
    token: auth,
  });
const admin = (op, p) => run("admin." + op, p, token);
const key = () => randomBytes(32).toString("hex");
const raw = async (sql, args) => (await pool.query(sql, args)).rows;
const desk = await admin("desk");
assert.equal(desk.settings.open, false);
await assert.rejects(run("admin.desk", {}, key()), /restrito/);
await assert.rejects(run("book", { key: key() }), /pausados/);
const c = {
  ...desk.settings,
  open: true,
  pix: "pix-teste",
  services: structuredClone(examples),
};
const publish = async () =>
  admin("publish", {
    settings: c,
    approve: true,
    revision: (await admin("desk")).revision,
  });
await publish();
assert.equal((await run("catalog")).pix, undefined);
let day = move(today(), 3);
if (from(day).getDay() === 0) day = move(day, 1);
const data = {
  name: "Teste",
  phone: "11999991111",
  day,
  ids: ["s0", "s2"],
  time: "08:00",
  revision: 2,
};
const a = { ...data, key: key() },
  b = { ...data, key: key() };
assert((await run("slots", data)).includes("08:00"));
await assert.rejects(run("book", { ...a, ids: ["s0", "s1"] }), /Revise/);
assert.deepEqual(
  desk.settings.hours,
  Array.from({ length: 7 }, () => ["08:00", "22:00"]),
);
for (let n = 0; n < 7; n++) {
  const daily = await run("slots", { ids: ["s0"], day: move(day, n) });
  assert.deepEqual(
    daily,
    Array.from(
      { length: 13 },
      (_, i) => String(i + 8).padStart(2, "0") + ":00",
    ),
  );
}
for (const time of ["08:15", "08:30", "08:45", "24:00"]) {
  await assert.rejects(run("book", { ...a, time }), /inteiro/);
}
let race = await Promise.allSettled([run("book", a), run("book", b)]);
assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
const first = race[0].status === "fulfilled" ? a : b;
const id = await run("book", first);
const deliveryRetry = await raw(
  "select public.gaby_submit('book',$1) as response",
  [prove(first)],
);
assert.equal(deliveryRetry[0].response.ticket, null);
assert.equal((await admin("desk")).orders.length, 1);
let slots = await run("slots", data);
assert.equal(slots[0], "11:00");
const pending = await run("status", first);
assert.equal(pending.state, "pending");
assert.equal(pending.minutes, 160);
assert.equal(pending.amount, 220);
assert.equal(pending.phone, undefined);
const write = async (time) =>
  rpc("gaby_link", {
    token,
    operation: "write",
    payload: {
      request_id: crypto.randomUUID(),
      entries: [
        {
          id: crypto.randomUUID(),
          base: {},
          patch: { day, time, name: "Manual" },
        },
      ],
    },
  });
assert.equal((await write("10:45"))[0].state, "conflict");
assert.equal((await raw("select * from agenda_gaby.rows")).length, 0);
await admin("accept", { id, starts: pending.starts });
assert.equal(
  (await raw("select price from agenda_gaby.appointment_finance"))[0].price,
  "220.00",
);
assert.equal((await run("status", first)).state, "confirmed");
await run("change", { ...first, time: "11:00" });
let change = await run("status", first);
assert.equal(change.starts, pending.starts);
await admin("reject", { id, starts: change.change_to });
assert.equal((await run("status", first)).starts, pending.starts);
assert.equal((await run("slots", data))[0], "11:00");
await run("change", { ...first, time: "11:00" });
await admin("accept", { id, starts: change.change_to });
assert.equal((await run("status", first)).starts, change.change_to);
assert.equal(
  (await raw("select time from agenda_gaby.rows"))[0].time,
  "11:00:00",
);
const posted = await raw("select public.gaby_submit('wait',$1) as response", [
  prove(a),
]);
assert.match(posted[0].response.ticket, /^[a-f0-9-]{36}$/);
assert.equal((await raw("select * from agenda_gaby.waitlist")).length, 1);
c.services[0].price = 190;
c.services[0].deposit = 50;
c.services[0].minutes = 90;
await publish();
assert.equal((await run("status", first)).amount, 220);
assert.equal((await run("status", first)).minutes, 160);
const next = { ...data, revision: 3, key: key(), who: "Terceira" };
let other = await run("book", next);
let starts = (await run("status", next)).starts;
await assert.rejects(admin("accept", { id: other, starts }), /sinal/);
const image = "data:image/jpeg;base64," + "A".repeat(100);
await run("receipt", { ...next, image });
assert.equal((await run("status", next)).receipt, undefined);
await assert.rejects(run("admin.receipt", { id: other }), /restrito/);
assert.equal(await admin("receipt", { id: other }), image);
await admin("verify", { id: other, verified: true });
await admin("accept", { id: other, starts });
assert.equal(
  (
    await raw(
      "select received from agenda_gaby.appointment_finance where appointment_id=$1",
      [other],
    )
  )[0].received,
  "50.00",
);
await run("cancel", next);
await run("cancel", first);
assert.equal((await run("slots", data))[0], "08:00");
next.key = key();
other = await run("book", next);
await admin("reject", { id: other, starts });
assert.equal((await run("status", next)).state, "declined");
next.key = key();
await run("book", next);
await raw(
  "update agenda_gaby.online set expires=now()-interval '1 second' where state='pending'",
);
assert.equal((await run("slots", data))[0], "08:00");
assert.equal((await run("status", next)).state, "expired");
assert.equal((await write("08:00"))[0].state, "saved");
assert.equal((await run("slots", data))[0], "10:00");
c.blocks = [{ from: day, to: day, start: "10:00", end: "11:30" }];
c.profile = await admin("upload", { original: image, optimized: image });
await publish();
assert.equal((await run("slots", data))[0], "12:00");
assert.equal(await run("photo", { id: c.profile }), image);
await raw("select agenda_gaby.daily_backup()");
await raw(
  "delete from agenda_gaby.photos;delete from agenda_gaby.online where state='expired'; update agenda_gaby.studio set settings='{}'",
);
await raw(
  "select agenda_gaby.restore_online(day,true) from agenda_gaby.online_archive",
);
assert.equal(await admin("photo", { id: c.profile, original: true }), image);
assert.equal((await run("status", next)).state, "expired");
assert.equal((await run("catalog")).open, false);
assert.equal(
  (
    await raw(
      "select count(*) n from pg_class where relnamespace='agenda_gaby'::regnamespace and relkind='r' and (not relrowsecurity or has_table_privilege('anon',oid,'SELECT'))",
    )
  )[0].n,
  "0",
);
console.log(
  "OK: concurrent writes, approvals, original + change, expiry, conflicts, privacy, Pix, waitlist, photos and recovery",
);
const manualDay = move(day, 7);
const trial = {
  ...data,
  day: manualDay,
  ids: ["s1"],
  phone: "11998887777",
  key: key(),
};
c.open = true;
c.optimize = true;
c.gap = 0;
trial.revision = await publish();
await assert.rejects(
  run("slots", { ...data, day: move(today(), -1) }),
  /período/,
);
await assert.rejects(
  run("slots", { ...data, day: move(today(), 366) }),
  /período/,
);
await assert.rejects(
  rpc("gaby_online", { op: "book", p: { ...trial, nonce: "bad" } }),
  /validar/,
);
const editor = key();
await raw(
  "insert into agenda_gaby.access_links(token_hash,role) values(sha256(decode($1,'hex')),'editor')",
  [editor],
);
await assert.rejects(run("admin.desk", {}, editor), /restrito/);
await assert.rejects(run("status", { key: key() }), /inválido/);
const rule = {
  id: crypto.randomUUID(),
  first_day: manualDay,
  last_day: manualDay,
  kind: "blocked",
  start_time: "10:00",
  end_time: "11:00",
};
const changeRule = (remove = false) =>
  rpc("gaby_link", { token, operation: "rule", payload: { rule, remove } });
await changeRule();
assert.equal((await run("slots", trial))[0], "12:00");
await changeRule(true);
const promoID = await run("book", trial);
const promo = await run("status", trial);
assert.equal(promo.amount, 170);
await changeRule();
await assert.rejects(
  admin("accept", { id: promoID, starts: promo.starts }),
  /indisponível/,
);
await changeRule(true);
await admin("accept", { id: promoID, starts: promo.starts });
assert.equal((await run("slots", { ...trial, key: undefined }))[0], "11:00");
const agenda = await rpc("gaby_link", { token, operation: "snapshot" });
const row = agenda.rows.find((r) => r.id === promoID);
async function edit(base, patch) {
  const response = await rpc("gaby_link", {
    token,
    operation: "write",
    payload: {
      request_id: crypto.randomUUID(),
      entries: [{ id: base.id, base, patch }],
    },
  });
  assert.equal(response[0].state, "saved");
}
await edit(row, { time: "09:00" });
assert.equal((await run("status", trial)).starts.slice(11, 16), "09:00");
await edit({ ...row, time: "09:00" }, { status: "cancelled" });
assert.equal((await run("status", trial)).state, "cancelled");
await assert.rejects(
  admin("override", { day: manualDay, time: "08:00", name: "Teste" }),
  /Autorize/,
);
await admin("override", {
  day: manualDay,
  time: "08:00",
  name: "Exceção",
  authorize: true,
});
await assert.rejects(
  admin("publish", { revision: 1, settings: c, approve: true }),
  /outro dispositivo/,
);
await raw(
  "insert into agenda_gaby.attempts(source,phone) select sha256('a'::bytea),$1 from generate_series(1,6)",
  [trial.phone],
);
await assert.rejects(run("wait", { ...trial, key: key() }), /Muitas/);
console.log(
  "OK: lead limits, proof of work, editor and anonymous denial, promotion, no gap, rule revalidation, admin reschedule + cancel, override, concurrency and throttling",
);

const fractionalDay = move(day, 14);
await admin("override", {
  day: fractionalDay,
  time: "09:35",
  name: "Fracionado",
  authorize: true,
});
const h = await run("slots", { day: fractionalDay, ids: ["s0"] });
assert(!h.includes("10:00") && !h.includes("11:00") && h.includes("12:00"));
const freshDay = move(fractionalDay, 1);
c.hours[from(freshDay).getDay()] = ["08:35", "15:30"];
c.optimize = false;
await publish();
assert.deepEqual(await run("slots", { day: freshDay, ids: ["s0"] }), [
  "09:00",
  "10:00",
  "11:00",
  "12:00",
  "13:00",
  "14:00",
]);
c.hours[from(freshDay).getDay()] = null;
await publish();
assert.deepEqual(await run("slots", { day: freshDay, ids: ["s0"] }), []);
console.log(
  "OK: seven days 08-22, whole hours, fractional opening, administrative minutes and days off",
);
await pool.end();
