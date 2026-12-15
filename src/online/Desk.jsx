import React, { useEffect, useState } from "react";
import { Bell, Settings2, MessageCircle, Check } from "lucide-react";
import {
  api,
  deliveryUrl,
  Sheet,
  when,
  label,
  money,
  Length,
  useTask,
  wa,
} from "./common.jsx";
const deadline = (x) =>
  new Date(x).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  });
export function Contact({ order, row, settings }) {
  const who = order?.beneficiary || row.name || "tudo bem";
  const service = order ? label(order.items) : "atendimento";
  const date = when(row.day + "T" + row.time);
  const text =
    "Olá, " +
    who +
    "! Você confirma sua presença para " +
    service +
    " em " +
    date +
    "?";
  const confirmation = [
    "Olá, " +
      who +
      "! Seu horário para " +
      service +
      " em " +
      date +
      " está confirmado.",
    settings?.template,
    settings?.address,
    settings?.care,
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <div className="contactGaby">
      {order && (
        <p>
          {service} · {order.minutes} min ·{" "}
          {order.quote ? "Sob consulta" : money(order.amount)}
          <br />
          {order.customer} · {order.phone}
        </p>
      )}
      <a
        className="button secondary"
        href={wa(order?.phone, text)}
        target="_blank"
        rel="noreferrer"
      >
        <MessageCircle size={17} />
        Confirmar presença pelo WhatsApp
      </a>
      {order && (
        <a
          className="button subtle"
          href={wa(order.phone, confirmation)}
          target="_blank"
          rel="noreferrer"
        >
          Enviar confirmação e cuidados
        </a>
      )}
    </div>
  );
}
async function subscribe(admin) {
  if (
    !("PushManager" in window) ||
    !navigator.serviceWorker ||
    !("Notification" in window)
  )
    throw Error(
      "No iPhone, adicione a Agenda à Tela de Início e abra pelo ícone.",
    );
  if ((await Notification.requestPermission()) !== "granted")
    throw Error("Permita as notificações nos ajustes.");
  const key =
    import.meta.env.VITE_VAPID_PUBLIC_KEY ||
    (await (await fetch(deliveryUrl)).json()).publicKey;
  if (!key) throw Error("Não foi possível obter a chave de notificações.");
  const ready = await navigator.serviceWorker.getRegistration(document.baseURI);
  if (!ready?.active || ready.scope !== new URL("./", document.baseURI).href)
    throw Error("Abra a Agenda pelo ícone e tente novamente.");

  const sub =
    (await ready.pushManager.getSubscription()) ||
    (await ready.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    }));
  await admin("device", sub.toJSON());
}
export function useDesk(enabled, token) {
  const [desk, set] = useState(null);
  async function load() {
    if (enabled) set(await api("admin.desk", {}, token));
  }
  useEffect(() => {
    if (!enabled) {
      set(null);
      return;
    }
    const refresh = () => load().catch(() => set(null));
    refresh();
    const t = setInterval(refresh, 12000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", refresh);
    };
  }, [enabled, token]);
  return [desk, load];
}
export function Desk({ desk, load, token, sync, pending }) {
  const [open, show] = useState(false),
    [proof, view] = useState(null);
  const { busy, task, say, feedback } = useTask();
  const admin = (op, p) => api("admin." + op, p, token);
  const requests =
    desk?.orders.filter((o) => o.state === "pending" || o.change_to) || [];
  const missed = desk?.alerts.filter((x) => !x.seen).length || 0;
  function act(op, o) {
    task(async () => {
      if (op === "receipt") {
        view({ id: o.id, image: await admin(op, { id: o.id }) });
        return;
      }
      if (pending) throw Error("Aguarde a sincronização da Agenda.");
      if (
        op === "verify" &&
        !confirm(
          "Você conferiu o crédito de " + money(o.deposit) + " no banco?",
        )
      )
        return;
      if (
        op === "reject" &&
        !confirm("Recusar a solicitação e liberar o horário?")
      )
        return;
      await admin(op, {
        id: o.id,
        starts: o.change_to || o.starts,
        verified: op === "verify",
      });
      view(null);
      await load();
      await sync();
      say(
        {
          accept: "Atendimento confirmado na agenda.",
          reject: "Solicitação recusada.",
          verify: "Sinal registrado. Aprove o pedido para confirmar o horário.",
        }[op],
      );
    });
  }
  return (
    <div className="studio central">
      <button
        className="outline"
        onClick={() => {
          show(true);
          load().catch(() => say("Central indisponível. Verifique a conexão."));
        }}
      >
        <Bell size={17} />
        Solicitações {requests.length > 0 && <b>{requests.length}</b>}
        {!!missed && <i aria-label="Notificações novas" />}
      </button>
      <a
        className="outline"
        href={
          import.meta.env.VITE_STAGE === "supabase" ? "./painel/" : "?painel"
        }
      >
        <Settings2 size={17} />
        Painel Gaby
      </a>
      {open && (
        <Sheet
          title="Solicitações"
          close={() => {
            show(false);
            view(null);
            say("");
          }}
        >
          {feedback}
          {!desk ? (
            <p>Buscando solicitações…</p>
          ) : (
            <>
              {!requests.length && <p>Nenhuma solicitação pendente.</p>}
              {requests.map((o) => (
                <div className="summary" key={o.id}>
                  <strong>
                    {o.customer} {o.beneficiary && "para " + o.beneficiary}
                  </strong>
                  <p>
                    {o.change_to
                      ? "Remarcar de " + when(o.starts) + " para "
                      : ""}
                    {when(o.change_to || o.starts)}
                  </p>
                  <b>{label(o.items)}</b>
                  <p>
                    <Length minutes={o.minutes} /> · {money(o.amount)}{" "}
                    {o.quote && "+ sob consulta"} · {o.phone}
                  </p>
                  <small>Expira em {deadline(o.expires)}</small>
                  {!!o.deposit && (
                    <p>
                      Sinal · {money(o.deposit)}{" "}
                      {o.verified
                        ? "conferido"
                        : o.hasReceipt
                          ? "a conferir"
                          : "aguardando Pix"}
                    </p>
                  )}
                  {o.hasReceipt && (
                    <button
                      className="textBtn"
                      onClick={() => act("receipt", o)}
                    >
                      Ver comprovante
                    </button>
                  )}
                  {proof?.id === o.id && (
                    <img
                      style={{ width: "100%" }}
                      alt="Comprovante privado"
                      src={proof.image}
                    />
                  )}
                  {o.deposit > o.verified && (
                    <button
                      className="outline"
                      onClick={() => act("verify", o)}
                      disabled={busy}
                    >
                      Conferi o Pix no banco
                    </button>
                  )}
                  <button
                    disabled={busy || o.deposit > o.verified}
                    className="solid"
                    onClick={() => act("accept", o)}
                  >
                    Aprovar {o.change_to ? "remarcação" : "agendamento"}
                  </button>
                  <div className="between">
                    <button
                      className="textBtn"
                      disabled={busy}
                      onClick={() => act("reject", o)}
                    >
                      Recusar
                    </button>
                    <a
                      href={wa(
                        o.phone,
                        "Olá, " +
                          o.customer +
                          "! Sobre seu pedido de " +
                          label(o.items) +
                          "…",
                      )}
                      target="_blank"
                      rel="noreferrer"
                    >
                      WhatsApp
                    </a>
                  </div>
                </div>
              ))}
              {desk.orders.some(
                (o) => o.receipt || o.hasReceipt || o.verified > 0,
              ) && (
                <details>
                  <summary>Sinais e comprovantes</summary>
                  {desk.orders
                    .filter((o) => o.verified || o.hasReceipt)
                    .map((o) => (
                      <div key={o.id}>
                        <p>
                          {o.customer} · {when(o.starts)} · {money(o.verified)}{" "}
                          conferidos{" "}
                          {["expired", "declined", "cancelled"].includes(
                            o.state,
                          ) && " · Encerrado, revisar devolução"}
                        </p>
                        {o.hasReceipt && (
                          <button
                            className="textBtn"
                            onClick={() => act("receipt", o)}
                          >
                            Comprovante
                          </button>
                        )}
                        {proof?.id === o.id && (
                          <img
                            style={{ width: "100%" }}
                            alt="Comprovante"
                            src={proof.image}
                          />
                        )}
                      </div>
                    ))}
                </details>
              )}
              <h3>Notificações</h3>
              {!!missed && (
                <button
                  className="textBtn"
                  onClick={() =>
                    task(async () => {
                      await admin("seen", { id: desk.alerts[0].id });
                      await load();
                    })
                  }
                >
                  <Check size={15} />
                  Marcar como lidas
                </button>
              )}
              {desk.alerts.map((a) => (
                <p className={a.seen ? "" : "feedback"} key={a.id}>
                  {a.message}
                  <br />
                  <small>{deadline(a.created)}</small>
                </p>
              ))}
              <button
                className="outline"
                onClick={() =>
                  task(async () => {
                    await subscribe(admin);
                    say("Dispositivo cadastrado para notificações.");
                  })
                }
              >
                Ativar notificações neste dispositivo
              </button>
            </>
          )}
        </Sheet>
      )}
    </div>
  );
}
