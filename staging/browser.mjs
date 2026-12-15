import { chromium, webkit } from "playwright";
import { readFileSync } from "node:fs";
import { today, move, from, dayLabel } from "../src/domain.js";
import assert from "node:assert/strict";
const url = "http://localhost:" + (process.env.PORT || 3100) + "/";
const token = readFileSync(
  "../" + (process.env.GABY_DATABASE || "postgres") + ".key",
  "utf8",
).trim();
const browser = process.env.WEBKIT
  ? await webkit.launch()
  : await chromium.launch({ executablePath: "/usr/bin/chromium" });
let day = move(today(), 3);
if (from(day).getDay() === 0) day = move(day, 1);
const errors = [];
async function page(width) {
  const p = await browser.newPage({
    viewport: { width, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  p.setDefaultTimeout(4000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.accept());
  return p;
}
const a = await page(390),
  b = await page(390);
const snap = async (p, name) => {
  await p.waitForTimeout(400);
  await p.screenshot({ path: "../" + name + ".png", fullPage: true });
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
};
const button = (p, name) => p.getByRole("button", { name, exact: true });
try {
  await a.goto(url + "?painel#acesso=" + token);
  await a.getByText("Extensão Fio a Fio").first().waitFor();
  await snap(a, "admin");
  await button(a, "Meu estúdio").click();
  await a
    .locator('input[type="file"]')
    .nth(1)
    .setInputFiles("public/icon-192.png");
  await a.getByText("Original", { exact: true }).first().waitFor();
  const original = await a.evaluate(async () => {
    const id = await fetch("/rest/v1/rpc/gaby_online", {
      method: "POST",
      body: JSON.stringify({
        op: "admin.desk",
        token: localStorage.getItem("agenda-gaby-private-link"),
      }),
    }).then((r) => r.json());
    return id.settings.profile;
  });
  assert(!original);
  await a.getByLabel("Apresentação").fill("Texto de homologação");
  await button(a, "Prévia").click();
  await a.getByText("Texto de homologação").waitFor();
  await a.locator(".previewBar").click();
  await button(a, "Horários").click();
  await snap(a, "hours");
  if (await a.getByLabel("Agendamento online").isChecked())
    await a.getByLabel("Agendamento online").uncheck();
  await a.getByLabel("Agendamento online").check();
  await button(a, "Publicar").click();
  await a.getByText(/Alterações publicadas/).waitFor();
  const originalURL = await a.evaluate(async () => {
    const admin = async (op) =>
      fetch("/rest/v1/rpc/gaby_online", {
        method: "POST",
        body: JSON.stringify({
          ...op,
          token: localStorage.getItem("agenda-gaby-private-link"),
        }),
      }).then((r) => r.json());
    const desk = await admin({ op: "admin.desk" });
    return admin({
      op: "admin.photo",
      p: { id: desk.settings.profile, original: true },
    });
  });
  assert.equal(
    originalURL,
    "data:image/png;base64," +
      readFileSync("public/icon-192.png").toString("base64"),
  );
  await a.getByText("Agenda", { exact: true }).first().click();
  await b.goto(url);
  await b.getByText("Texto de homologação").waitFor();
  await b.locator(".wordmark .photo img").waitFor();
  await button(b, "Sobrancelhas").click();
  assert.equal(await b.locator(".procedure").count(), 2);
  await button(b, "Todos").click();
  await b.locator(".procedure").first().click();
  await b.locator(".extra").click();
  await snap(b, "extras");
  await button(b, "Escolher data e hora").click();
  if (today().slice(0, 7) !== day.slice(0, 7))
    await button(b, "Próximo mês").click();
  await button(b, dayLabel(day)).click();
  await button(b, "08:00").click();
  await snap(b, "times");
  await button(b, "Continuar").click();
  await b.getByLabel("Nome", { exact: true }).fill("Teste Navegador");
  await b.getByLabel("WhatsApp com DDD").fill("11999999999");
  await b.getByLabel("Estou agendando").check();
  await b.getByLabel("Nome de quem").fill("Nome Fictício");
  await button(b, "Revisar pedido").click();
  await snap(b, "review");
  await button(b, "Enviar solicitação").click();
  await b.getByText("Aguardando aprovação").waitFor();
  await a.reload();
  await a.getByRole("button", { name: /Solicitações/ }).click();
  await a
    .getByText(/Nome Fictício/)
    .first()
    .waitFor();
  await snap(a, "central");
  await a
    .getByRole("button", { name: /Aprovar agendamento/ })
    .first()
    .click();
  await a.getByText("Atendimento confirmado na agenda.").waitFor();
  await a.locator('dialog .round[aria-label="Fechar"]').click();
  await button(a, "Agenda").click();
  await a.locator('input[aria-label="Ir para data"]').fill(day);
  await button(a, "Opções do atendimento").first().click();
  const message = new URL(
    await a
      .getByRole("link", { name: "Confirmar presença pelo WhatsApp" })
      .getAttribute("href"),
  );
  assert.equal(message.hostname, "wa.me");
  assert.equal(message.pathname, "/5511999999999");
  for (const expected of [
    "Nome Fictício",
    "Extensão Fio a Fio",
    "Design de Sobrancelhas",
    "08:00",
    day.split("-").reverse().join("/"),
  ]) {
    assert(message.searchParams.get("text").includes(expected));
  }
  console.log(
    "WhatsApp: nome, número, serviços, data e horário conferidos sem envio.",
  );
  await b.reload();
  await b.getByText("Agendamento confirmado").waitFor();
  await button(b, "Cancelar pedido").click();
  await b.getByText("Cancelado", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "OK: panel preview and publication, two mobile contexts, booking + extra + beneficiary, approval, cancellation",
  );
} catch (e) {
  console.error(e, errors);
  for (const p of [a, b])
    console.error((await p.locator("body").innerText()).slice(0, 900));
  process.exitCode = 1;
} finally {
  await browser.close();
}
