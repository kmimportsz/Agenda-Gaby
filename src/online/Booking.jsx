import React, { useState as state, useEffect, useRef } from "react";
import {
  CalendarDays,
  Menu,
  ChevronLeft,
  ChevronRight,
  Search,
  Plus,
  Check,
  Copy,
  Heart,
  CalendarCheck,
  Clock3,
  X,
  Sparkles,
} from "lucide-react";
import {
  today,
  from,
  move,
  dayLabel,
  monthStart,
  monthMove,
  searchKey,
} from "../domain.js";
import {
  api,
  prove,
  randomKey,
  stage,
  label,
  when,
  Price,
  Length,
  Photo,
  money,
  Sheet,
  useTask,
  upload,
  link,
} from "./common.jsx";
const steps = ["Procedimento", "Data e hora", "Seus dados", "Revisão"];
const states = {
  pending: "Aguardando aprovação",
  confirmed: "Agendamento confirmado",
  declined: "Solicitação recusada",
  cancelled: "Cancelado",
  expired: "Reserva expirada",
};
const storage = stage ? "gaby.hml.orders" : "gaby.orders";
function saved() {
  try {
    const values = JSON.parse(localStorage.getItem(storage) || "[]");
    return Array.isArray(values) ? values.filter(v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v)).slice(0, 30) : [];
  } catch {
    return [];
  }
}
function remember(key) {
  // The server may already have accepted the request. Local storage failure
  // must never turn a successful booking into an apparent booking failure.
  try {
    localStorage.setItem(
      storage,
      JSON.stringify([key, ...saved().filter((v) => v !== key)].slice(0, 30)),
    );
  } catch {
    // The individual order link remains available on the status screen.
  }
}
function Times({ config, order, onNext, onWait }) {
  const start = today(),
    end = move(start, config.days);
  const [date, choose] = state(start),
    [month, setMonth] = state(monthStart(start)),
    [result, setResult] = state(null),
    [time, pick] = state(""),
    [err, error] = state(""),
    [reload, retry] = state(0);
  const query = JSON.stringify({ ...order, day: date });
  const slots = result?.query === query ? result.times : null;
  useEffect(() => {
    let live = true,
      sequence = 0;
    error("");
    setResult(null);
    pick("");
    async function refresh() {
      const current = ++sequence;
      try {
        const data = await api("slots", JSON.parse(query));
        if (!live || current !== sequence) return;
        const times = data.filter((t) => /^([01]\d|2[0-3]):00$/.test(t));
        setResult({ query, times });
        pick((previous) => (times.includes(previous) ? previous : ""));
        error("");
      } catch (e) {
        if (!live || current !== sequence) return;
        setResult(null);
        pick("");
        error(e.message);
      }
    }
    const tick = () => {
      if (!document.hidden) refresh();
    };
    refresh();
    const timer = setInterval(tick, 15000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [query, reload]);
  const first = from(month).getDay(),
    days = from(move(monthMove(month, 1), -1)).getDate();
  function shift(n) {
    let m = monthMove(month, n);
    setMonth(m);
    choose(m < start ? start : m);
  }
  return (
    <>
      <div className="timeGrid">
        <section>
          <div className="between">
            <button
              aria-label="Mês anterior"
              disabled={month <= monthStart(start)}
              className="round"
              onClick={() => shift(-1)}
            >
              <ChevronLeft />
            </button>
            <strong style={{ textTransform: "capitalize" }}>
              {dayLabel(month, { month: "long", year: "numeric" })}
            </strong>
            <button
              aria-label="Próximo mês"
              className="round"
              disabled={month >= monthStart(end)}
              onClick={() => shift(1)}
            >
              <ChevronRight />
            </button>
          </div>
          <div className="dates">
            {"DSTQQSS".split("").map((x, i) => (
              <small key={i}>{x}</small>
            ))}
            {Array.from({ length: days }, (_, i) => {
              let d = move(month, i);
              return (
                <button
                  key={d}
                  style={i ? {} : { gridColumn: first + 1 }}
                  disabled={d < start || d > end}
                  aria-label={dayLabel(d)}
                  aria-pressed={d === date}
                  onClick={() => choose(d)}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </section>
        <section>
          <strong>Horários de {dayLabel(date)}</strong>
          <p>Horário de Brasília</p>
          {err ? (
            <button onClick={() => retry(reload + 1)}>
              {err} Tentar de novo
            </button>
          ) : !slots ? (
            <p role="status">Buscando horários…</p>
          ) : slots.length ? (
            <div className="slots">
              {slots.map((x) => (
                <button
                  key={x}
                  aria-pressed={x === time}
                  onClick={() => pick(x)}
                >
                  {x}
                </button>
              ))}
            </div>
          ) : (
            <p>Sem horários livres para essa data.</p>
          )}
          {onWait && (
            <button className="textBtn" onClick={() => onWait(date)}>
              Entrar na lista de espera
            </button>
          )}
        </section>
      </div>
      <button
        className="solid"
        disabled={!time || !slots?.includes(time)}
        onClick={() => onNext(date, time)}
      >
        {order.key ? "Solicitar remarcação" : "Continuar"}
      </button>
    </>
  );
}
function Orders({ show }) {
  const [orders, set] = state(null),
    [input, type] = state("");
  useEffect(() => {
    Promise.all(
      saved().map(async (key) => {
        try {
          return { key, ...(await api("status", { key })) };
        } catch {
          return null;
        }
      }),
    ).then((x) => set(x.filter(Boolean)));
  }, []);
  return (
    <>
      <p>Solicitações salvas neste dispositivo</p>
      {orders === null ? (
        "Carregando…"
      ) : !orders.length ? (
        <p>Ainda não há agendamentos salvos.</p>
      ) : (
        orders.map((o) => (
          <button className="extra" key={o.key} onClick={() => show(o.key)}>
            <span>
              {label(o.items)}
              <small>
                {when(o.starts)} · {states[o.state]}
              </small>
            </span>
            <ChevronRight />
          </button>
        ))
      )}
      <label>
        Link individual
        <input
          type="text"
          value={input}
          onChange={(e) => type(e.target.value)}
          placeholder="Cole o link do seu pedido"
        />
      </label>
      <button
        className="solid"
        disabled={!/^[a-f0-9]{64}$/.test(input.split("pedido=").pop())}
        onClick={() => show(input.split("pedido=").pop())}
      >
        Consultar pedido
      </button>
    </>
  );
}
function Status({ secret, config, exit }) {
  const [o, set] = state(null),
    [changing, change] = state(false),
    { task, busy, feedback, say } = useTask();
  const load = async () => {
    const data = await api("status", { key: secret });
    set(data);
    remember(secret);
  };
  useEffect(() => {
    task(load);
    const timer = setInterval(() => load().catch(() => {}), 15000);
    return () => clearInterval(timer);
  }, [secret]);
  function action(op, p = {}) {
    task(async () => {
      await api(op, { ...p, key: secret });
      change(false);
      await load();
    });
  }
  function copy(text) {
    task(async () => {
      await navigator.clipboard.writeText(text);
      say("Copiado!");
    });
  }
  if (!o)
    return (
      <section className="box">
        {feedback || "Consultando…"}
        <button onClick={exit}>Voltar ao catálogo</button>
      </section>
    );
  const pending = o.state === "pending",
    active = pending || o.state === "confirmed";
  return (
    <section className="box">
      {changing ? (
        <>
          <button className="textBtn" onClick={() => change(false)}>
            ← Voltar
          </button>
          <h2>Escolha um novo horário</h2>
          <p>O horário atual fica reservado até a aprovação da mudança.</p>
          <Times
            config={config}
            order={{ key: secret }}
            onNext={(day, time) => action("change", { day, time })}
          />
        </>
      ) : (
        <>
          {pending ? (
            <Clock3 size={36} />
          ) : o.state === "confirmed" ? (
            <CalendarCheck size={36} />
          ) : null}
          <h2>{states[o.state]}</h2>
          <strong>{label(o.items)}</strong>
          <p>
            {when(o.starts)} · {o.quote ? "Sob consulta" : money(o.amount)}
          </p>
          {pending && (
            <p>
              Reserva válida até{" "}
              {new Date(o.expires).toLocaleString("pt-BR", {
                timeZone: "America/Sao_Paulo",
                dateStyle: "short",
                timeStyle: "short",
              })}{" "}
              (Brasília).
            </p>
          )}
          {o.change_to && (
            <p className="feedback">
              Remarcação para {when(o.change_to)} aguardando aprovação.
            </p>
          )}
          {pending && o.pix && (
            <div className="summary">
              <b>Sinal de {money(o.deposit)} pelo Pix</b>
              <p>{o.pix}</p>
              <button className="outline" onClick={() => copy(o.pix)}>
                Copiar chave Pix <Copy size={16} />
              </button>
              {o.hasReceipt ? (
                <p>Comprovante enviado para conferência.</p>
              ) : (
                <label>
                  Enviar foto do comprovante
                  <input
                    type="file"
                    accept="image/*"
                    disabled={busy}
                    onChange={(e) => {
                      const file = e.target.files[0];
                      if (file)
                        task(async () => {
                          const data = await upload(file);
                          await api("receipt", {
                            key: secret,
                            image: data.optimized,
                          });
                          await load();
                        });
                    }}
                  />
                </label>
              )}
            </div>
          )}
          {o.verified > 0 && <p>Sinal conferido · {money(o.verified)}</p>}
          {o.state === "confirmed" && (
            <p>
              {config.address} {config.care}
            </p>
          )}
          {active && (
            <>
              <p>
                Guarde seu link privado para acompanhar ou cancelar o pedido.
              </p>
              <button className="solid" onClick={() => copy(link(secret))}>
                <Copy size={17} />
                Copiar link individual
              </button>
              {o.state === "confirmed" && !o.change_to && config.open && (
                <button className="outline" onClick={() => change(true)}>
                  Solicitar remarcação
                </button>
              )}
              <button
                className="textBtn"
                disabled={busy}
                onClick={() =>
                  confirm("Cancelar o pedido e liberar o horário?") &&
                  action("cancel")
                }
              >
                Cancelar pedido
              </button>
            </>
          )}
          <button className="outline" onClick={exit}>
            Voltar ao catálogo
          </button>
        </>
      )}
      {feedback}
    </section>
  );
}
function Mark() {
  return (
    <svg
      width="34"
      height="34"
      viewBox="0 0 36 36"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M15 3Q16 17 26 18Q16 19 15 33Q14 19 4 18Q14 17 15 3M27 0Q27 7 33 8Q27 9 27 16Q26 9 21 8Q26 7 27 0" />
    </svg>
  );
}
export default function Booking({ preview, close }) {
  const [c, set] = state(preview),
    [step, go] = state(0),
    [category, filter] = state("Todos"),
    [search, find] = state(""),
    [modal, open] = state(""),
    [items, select] = state([]),
    [info, edit] = state({ name: "", phone: "", who: "", website: "" }),
    [other, toggle] = state(false),
    [day, date] = state(""),
    [time, hour] = state(""),
    [success, finish] = state(false);
  const [secret, setSecret] = state(() =>
      preview
        ? ""
        : new URLSearchParams(location.hash.slice(1)).get("pedido") || "",
    ),
    key = useRef(randomKey());
  const { task, busy, feedback, say } = useTask();
  useEffect(() => {
    if (preview) return;
    document.title = "Agendamento";
    const refresh = () =>
      api("catalog").then((data) => {
        document.title = "Agendamento · " + data.name;
        set(data);
        filter((active) =>
          data.services.some((i) => i.category === active) ? active : "Todos",
        );
      });
    if (!c) task(refresh);
    else if (!step && !modal && !secret) refresh().catch(() => {});
    const timer = setInterval(() => {
      if (!step && !modal && !secret) refresh().catch(() => {});
    }, 20000);
    return () => clearInterval(timer);
  }, [!!preview, !!step, modal, secret]);
  function next(n) {
    go(n);
    open("");
    say("");
    window.scrollTo(0, 0);
  }
  function show(k) {
    history.replaceState(
      null,
      "",
      (stage ? location.pathname : new URL("./agendar/",document.baseURI).pathname) + (k ? "#pedido=" + k : ""),
    );
    setSecret(k);
    key.current = randomKey();
    next(0);
    select([]);
    edit({ name: "", phone: "", who: "", website: "" });
    toggle(false);
  }
  if (!c)
    return (
      <main className="studio">
        <section className="box">
          {feedback || "Abrindo o estúdio…"}
          <button className="outline" onClick={() => location.reload()}>
            Recarregar
          </button>
        </section>
      </main>
    );
  const all = c.services.filter((i) => i.active),
    services = all.filter((i) => !i.extra),
    matches = services.filter(
      (i) =>
        (category === "Todos" || category === i.category) &&
        searchKey(i.name + " " + i.category).includes(searchKey(search)),
    );
  const primary = items[0],
    extras = all.filter(
      (i) => primary?.extras?.includes(i.id) && i !== primary,
    ),
    ids = items.map((i) => i.id);
  const total = items.reduce(
      (n, i) => n + (i.quote ? 0 : i.promo || i.price),
      0,
    ),
    deposit = items.reduce((n, i) => n + i.deposit, 0),
    mins = items.reduce((n, i) => n + i.minutes, 0);
  const cost = items.some((i) => i.quote)
    ? total
      ? money(total) + " + sob consulta"
      : "Sob consulta"
    : money(total);
  const summary = (
    <div className="summary">
      {items.map((i) => (
        <div className="between" key={i.id}>
          <span>{i.name}</span>
          <Price item={i} />
        </div>
      ))}
      <div className="between">
        <Length minutes={mins} />
        <b>{cost}</b>
      </div>
      {deposit > 0 && (
        <small>Sinal via Pix de {money(deposit)} incluído no valor.</small>
      )}
    </div>
  );
  function submit() {
    task(async () => {
      if (!c.open || preview) return;
      const p = {
        ...info,
        who: other ? info.who : "",
        phone: info.phone.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, ""),
        revision: c.revision,
        ids,
        day,
        time: time || null,
        key: key.current,
      };
      p.nonce = await prove(p);
      await api(time ? "book" : "wait", p);
      if (!time) {
        show("");
        finish(true);
      } else {
        remember(key.current);
        show(key.current);
      }
    });
  }
  const home = !step && !secret && !success;
  return (
    <div className="studio" style={{ "--accent": c.color }}>
      {preview && (
        <button className="previewBar" onClick={close}>
          ← Voltar ao painel · Prévia sem envio
        </button>
      )}
      <nav>
        <div className="frame between">
          <button
            className={c.name.length > 10 ? "wordmark long-name" : "wordmark"}
            onClick={() => (preview ? next(0) : show("") || finish(false))}
          >
            {c.profile && <Photo id={c.profile} />}
            <span>
              {c.name}
              <Mark />
            </span>
            <small>{c.subtitle}</small>
          </button>
          <div className="tools">
            <button className="outline" onClick={() => open("orders")}>
              <CalendarDays size={18} />
              Meus agendamentos
            </button>
            <button
              className="round"
              aria-label="Menu"
              onClick={() => open("menu")}
            >
              <Menu size={22} />
            </button>
          </div>
        </div>
      </nav>
      {home && (
        <div className="hero">
          <Photo hero id={c.cover} />
          <div className="frame">
            <div className="eyebrow">
              <span /> AGENDAMENTO ONLINE
            </div>
            <h1>
              Agende seu <em>horário</em>
            </h1>
            <p>{c.intro}</p>
          </div>
        </div>
      )}
      <main className="frame">
        {secret ? (
          <Status secret={secret} config={c} exit={() => show("")} />
        ) : success ? (
          <section className="box">
            <Heart />
            <h2>Você entrou na lista de espera</h2>
            <p>Se surgir uma vaga, entraremos em contato pelo WhatsApp.</p>
            <button className="solid" onClick={() => finish(false)}>
              Voltar ao catálogo
            </button>
          </section>
        ) : (
          <>
            <div className="steps">
              {steps.map((s, i) => (
                <React.Fragment key={s}>
                  {i > 0 && <i />}
                  <button
                    aria-current={step === i ? "step" : undefined}
                    disabled={i >= step}
                    onClick={() => next(i)}
                  >
                    <span>{i < step ? <Check size={17} /> : i + 1}</span>
                    {s}
                  </button>
                </React.Fragment>
              ))}
            </div>
            {home ? (
              <section className="catalog">
                <div className="between heading">
                  <h2>Escolha o procedimento</h2>
                  <label className="finder">
                    <Search size={18} />
                    <input
                      aria-label="Buscar procedimento"
                      placeholder="Buscar procedimento"
                      value={search}
                      onChange={(e) => find(e.target.value)}
                    />
                    {search && (
                      <button onClick={() => find("")} aria-label="Limpar">
                        <X size={16} />
                      </button>
                    )}
                  </label>
                </div>
                <div className="pills">
                  {["Todos", ...new Set(services.map((i) => i.category))].map(
                    (x) => (
                      <button
                        key={x}
                        aria-pressed={category === x}
                        onClick={() => filter(x)}
                      >
                        {x}
                      </button>
                    ),
                  )}
                </div>
                <div className="cards">
                  {matches.map((i) => (
                    <button
                      className="procedure"
                      key={i.id}
                      onClick={() => {
                        select([i]);
                        open("extras");
                      }}
                    >
                      <div className="art">
                        <Photo id={i.photo} index={i.illustration} />
                        {!!i.promo && (
                          <span className="ribbon">
                            <Sparkles size={13} />
                            Promoção
                          </span>
                        )}
                      </div>
                      <div className="cardInfo">
                        <h3>{i.name}</h3>
                        <Length minutes={i.minutes} />
                        <div className="between">
                          <Price item={i} />
                          <span className="pick">
                            <Plus size={20} />
                          </span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
                {!matches.length && (
                  <p>
                    {services.length
                      ? "Nenhum procedimento encontrado."
                      : "Estamos preparando nosso catálogo."}
                  </p>
                )}
                {!c.open && (
                  <p className="pause">
                    Pedidos online pausados.{" "}
                    {stage ? "Homologação com dados ilustrativos." : ""}
                  </p>
                )}
              </section>
            ) : (
              <section className="box" key={step}>
                <button
                  className="textBtn"
                  onClick={() => {
                    if (step === 1) {
                      next(0);
                      open("extras");
                    } else next(step - 1);
                  }}
                >
                  {" "}
                  Voltar
                </button>
                {step === 1 ? (
                  <>
                    <h2>Escolha a data e o horário</h2>
                    <p>
                      {label(items)} · <Length minutes={mins} />
                    </p>
                    <Times
                      config={c}
                      order={{ ids }}
                      onNext={(d, t) => {
                        date(d);
                        hour(t);
                        next(2);
                      }}
                      onWait={(d) => {
                        date(d);
                        hour("");
                        next(2);
                      }}
                    />
                  </>
                ) : step === 2 ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (
                        !/^[1-9][0-9]{9,10}$/.test(
                          info.phone
                            .replace(/\D/g, "")
                            .replace(/^55(?=\d{10,11}$)/, ""),
                        )
                      )
                        return say("Informe o WhatsApp com DDD.");
                      next(3);
                    }}
                  >
                    <h2>Seus dados</h2>
                    <p>
                      {time ? "Atendimento" : "Lista de espera"} ·{" "}
                      {dayLabel(day)} {time && "às " + time}
                    </p>
                    <label>
                      Nome
                      <input
                        required
                        minLength="2"
                        maxLength="90"
                        autoComplete="name"
                        value={info.name}
                        onChange={(e) =>
                          edit({ ...info, name: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      WhatsApp com DDD
                      <input
                        type="tel"
                        required
                        autoComplete="tel-national"
                        maxLength="18"
                        minLength="10"
                        placeholder="(11) 99999-9999"
                        value={info.phone}
                        onChange={(e) =>
                          edit({ ...info, phone: e.target.value })
                        }
                      />
                    </label>
                    <input
                      hidden
                      tabIndex="-1"
                      autoComplete="off"
                      name="website"
                      value={info.website}
                      onChange={(e) =>
                        edit({ ...info, website: e.target.value })
                      }
                    />
                    <label className="tick">
                      <input
                        type="checkbox"
                        checked={other}
                        onChange={() => toggle(!other)}
                      />
                      Estou agendando para outra pessoa
                    </label>
                    {other && (
                      <label>
                        Nome de quem será atendido
                        <input
                          required
                          minLength="2"
                          maxLength="90"
                          value={info.who}
                          onChange={(e) =>
                            edit({ ...info, who: e.target.value })
                          }
                        />
                      </label>
                    )}
                    <button className="solid">Revisar pedido </button>
                  </form>
                ) : (
                  <>
                    <h2>{time ? "Revise seu pedido" : "Lista de espera"}</h2>
                    <p>
                      {dayLabel(day, { dateStyle: "full" })}{" "}
                      {time && " às " + time}
                    </p>
                    <p>
                      {info.name} · {info.phone}{" "}
                      {other && " · Para " + info.who}
                    </p>
                    {summary}
                    <p>{c.policy}</p>
                    {!time && <p>A lista de espera não reserva um horário.</p>}
                    {(!c.open || preview) && (
                      <p className="feedback">
                        Envio desativado.{" "}
                        {stage
                          ? "Use apenas dados fictícios na homologação."
                          : ""}
                      </p>
                    )}
                    <button
                      disabled={busy || !c.open || !!preview}
                      className="solid"
                      onClick={submit}
                    >
                      {time
                        ? "Enviar solicitação"
                        : "Entrar na lista de espera"}
                    </button>
                  </>
                )}
              </section>
            )}
          </>
        )}
        {feedback}
      </main>
      {modal && (
        <Sheet
          title={
            modal === "extras"
              ? primary.name
              : modal === "orders"
                ? "Meus agendamentos"
                : c.name
          }
          close={() => open("")}
        >
          {modal === "extras" ? (
            <>
              <p>{primary.description}</p>
              {extras.length > 0 && (
                <>
                  <h3>Adicione ao seu atendimento</h3>
                  {extras.map((i) => {
                    let selected = ids.includes(i.id);
                    return (
                      <button
                        key={i.id}
                        className="extra"
                        aria-pressed={selected}
                        onClick={() =>
                          select(
                            selected
                              ? items.filter((v) => v.id !== i.id)
                              : [...items, i],
                          )
                        }
                      >
                        <Photo id={i.photo} index={i.illustration} />
                        <span>
                          {i.name}
                          <small>
                            <Length minutes={i.minutes} /> · <Price item={i} />
                          </small>
                        </span>
                        {selected ? <Check /> : <Plus />}
                      </button>
                    );
                  })}
                </>
              )}
              {summary}
              <button className="solid" onClick={() => next(1)}>
                Escolher data e hora{" "}
              </button>
            </>
          ) : modal === "orders" ? (
            <Orders show={show} />
          ) : (
            <>
              <p>{c.intro}</p>
              <h3>Política de agendamento</h3>
              <p>{c.policy}</p>
              {c.address && (
                <>
                  <h3>Endereço</h3>
                  <p>{c.address}</p>
                </>
              )}
              {c.care && (
                <>
                  <h3>Orientações</h3>
                  <p>{c.care}</p>
                </>
              )}
            </>
          )}
        </Sheet>
      )}
    </div>
  );
}
