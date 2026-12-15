import React, { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Trash2,
  Plus,
  Eye,
  CalendarDays,
  Settings2,
  Pencil,
  ImagePlus,
  ChevronRight,
  Clock3,
  Store,
  Lock,
} from "lucide-react";
import Booking from "./Booking.jsx";
import { today } from "../domain.js";
import {
  api,
  Photo,
  Length,
  Price,
  cachePhoto,
  upload,
  useTask,
  stage,
  Sheet,
} from "./common.jsx";
const weekdays = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
];
function Fields({ data, set, list }) {
  return list.map(([k, title, type = "text", min, max]) => {
    const props = {
      value: data[k] ?? "",
      onChange: (e) =>
        set(
          k,
          type === "number"
            ? e.target.value === ""
              ? ""
              : Number(e.target.value)
            : e.target.value,
        ),
    };
    return (
      <label key={k} className={type === "checkbox" ? "tick" : ""}>
        {type === "checkbox" ? (
          <>
            <input
              type="checkbox"
              checked={!!data[k]}
              onChange={(e) => set(k, e.target.checked)}
            />
            {title}
          </>
        ) : (
          <>
            {title}
            {type === "area" ? (
              <textarea rows={3} {...props} />
            ) : (
              <input
                type={type}
                min={min}
                max={max}
                step={type === "number" ? "any" : undefined}
                {...props}
              />
            )}
          </>
        )}
      </label>
    );
  });
}
function Upload({ id, title, set, admin, index }) {
  const { task, feedback, busy } = useTask();
  return (
    <div className="uploader">
      <div className="thumb">
        <Photo id={id} index={index} hero={title === "Capa"} />
      </div>
      <label className="outline">
        <ImagePlus size={18} />
        {title}
        <input
          type="file"
          disabled={busy}
          accept="image/*"
          onChange={(e) => {
            let file = e.target.files[0];
            if (file)
              task(async () => {
                const p = await upload(file, true);
                const uuid = await admin("upload", p);
                cachePhoto(uuid, p.optimized);
                set(uuid);
              });
          }}
        />
      </label>
      {id && (
        <>
          <button
            className="textBtn"
            onClick={() =>
              task(async () => {
                let a = document.createElement("a");
                a.href = await admin("photo", { id, original: true });
                a.download = "original." + a.href.split(";")[0].split("/")[1];
                a.click();
              })
            }
          >
            Original
          </button>
          <button
            className="round"
            aria-label="Remover foto"
            onClick={() => set("")}
          >
            <Trash2 size={16} />
          </button>
        </>
      )}
      {feedback}
    </div>
  );
}
function Catalog({ c, set, admin }) {
  const [index, edit] = useState(null),
    [item, draft] = useState(null);
  const list = c.services;
  function modify(k, v) {
    draft({ ...item, [k]: v });
  }
  function change(i, delta) {
    const a = list.slice();
    a.splice(i + delta, 0, ...a.splice(i, 1));
    set("services", a);
  }
  return (
    <>
      <div className="between">
        <h3>Procedimentos</h3>
        <button
          className="outline"
          onClick={() => {
            edit(list.length);
            draft({
              name: "",
              category: "",
              price: 0,
              minutes: 60,
              promo: 0,
              quote: false,
              deposit: 0,
              active: true,
              extra: false,
              extras: [],
              id: crypto.randomUUID(),
            });
          }}
        >
          <Plus size={17} />
          Novo
        </button>
      </div>
      {list.map((s, i) => (
        <div key={s.id} className="serviceEdit">
          <button
            onClick={() => {
              edit(i);
              draft(s);
            }}
          >
            <div className="thumb">
              <Photo id={s.photo} index={s.illustration} />
            </div>
            <span>
              {s.name}
              {!s.active && " · Inativo"}
              <small>
                {s.extra ? "Adicional · " : ""}
                {s.category} · <Length minutes={s.minutes} />
              </small>
              <Price item={s} />
            </span>
            <Pencil size={15} />
          </button>
          <button
            className="round"
            disabled={!i}
            aria-label="Mover acima"
            onClick={() => change(i, -1)}
          >
            <ArrowUp size={17} />
          </button>
          <button
            className="round"
            disabled={i === list.length - 1}
            aria-label="Mover abaixo"
            onClick={() => change(i, 1)}
          >
            <ArrowDown size={17} />
          </button>
        </div>
      ))}
      {item && (
        <Sheet title="Editar procedimento" close={() => draft(null)}>
          <Upload
            title="Fotografia"
            index={item.illustration}
            id={item.photo}
            admin={admin}
            set={(v) => modify("photo", v)}
          />
          <Fields
            data={item}
            set={modify}
            list={[
              ["name", "Nome"],
              ["category", "Categoria"],
              ["description", "Descrição", "area"],
              ["minutes", "Duração em minutos", "number", 1, 720],
              ["quote", "Preço sob consulta", "checkbox"],
              ...(item.quote
                ? []
                : [
                    ["price", "Preço (R$)", "number", 0, 10000],
                    [
                      "promo",
                      "Preço promocional (0 desativa)",
                      "number",
                      0,
                      10000,
                    ],
                    [
                      "deposit",
                      "Sinal Pix em reais (0 desativa)",
                      "number",
                      0,
                      10000,
                    ],
                  ]),
              ["active", "Ativo", "checkbox"],
              ["extra", "Apenas como adicional", "checkbox"],
            ]}
          />
          {!item.extra && (
            <>
              <h3>Adicionais compatíveis</h3>
              {list
                .filter((x) => x.id !== item.id)
                .map((x) => (
                  <label className="tick" key={x.id}>
                    <input
                      type="checkbox"
                      checked={item.extras.includes(x.id)}
                      onChange={(e) =>
                        modify(
                          "extras",
                          e.target.checked
                            ? [...item.extras, x.id]
                            : item.extras.filter((id) => id !== x.id),
                        )
                      }
                    />
                    {x.name}
                  </label>
                ))}
            </>
          )}
          <button
            className="solid"
            disabled={
              !item.name.trim() || !item.category.trim() || !item.minutes
            }
            onClick={() => {
              let a = list.slice();
              a[index] = {
                ...item,
                price: item.price || 0,
                promo: item.quote ? 0 : item.promo || 0,
                deposit: item.quote ? 0 : item.deposit || 0,
              };
              set("services", a);
              draft(null);
            }}
          >
            Salvar no rascunho
          </button>
          {index < list.length && (
            <button
              className="textBtn"
              onClick={() => {
                if (
                  confirm(
                    "Remover do catálogo sem alterar atendimentos já agendados?",
                  )
                ) {
                  set(
                    "services",
                    list
                      .filter((s) => s.id !== item.id)
                      .map((s) => ({
                        ...s,
                        extras: s.extras.filter((id) => id !== item.id),
                      })),
                  );
                  draft(null);
                }
              }}
            >
              <Trash2 size={17} />
              Excluir procedimento
            </button>
          )}
        </Sheet>
      )}
    </>
  );
}
function Schedule({ c, set }) {
  function adjust(k, i, v) {
    let a = c[k].slice();
    a[i] = v;
    set(k, a);
  }
  return (
    <>
      <h3>Expediente · Brasília</h3>
      {c.hours.map((h, i) => (
        <div key={i} className="hours">
          <label className="tick">
            <input
              type="checkbox"
              checked={!!h}
              onChange={() => adjust("hours", i, h ? null : ["08:00", "22:00"])}
            />
            {weekdays[i]}
          </label>
          {h ? (
            <>
              {h.map((v, k) => (
                <input
                  key={k}
                  aria-label={(k ? "Fechamento " : "Abertura ") + weekdays[i]}
                  type="time"
                  value={v}
                  onChange={(e) => {
                    let times = h.slice();
                    times[k] = e.target.value;
                    adjust("hours", i, times);
                  }}
                />
              ))}
            </>
          ) : (
            <small>Folga</small>
          )}
        </div>
      ))}
      <Fields
        data={c}
        set={set}
        list={[
          ["gap", "Intervalo entre clientes (min)", "number", 0, 180],
          [
            "legacy",
            "Duração de atendimentos sem procedimento (min)",
            "number",
            1,
            720,
          ],
          ["lead", "Antecedência mínima (min)", "number", 0, 525600],
          ["days", "Antecedência máxima (dias)", "number", 1, 365],
          ["ttl", "Prazo de aprovação (min)", "number", 1, 10080],
          [
            "optimize",
            "Priorizar horários próximos de outros atendimentos",
            "checkbox",
          ],
        ]}
      />
      <h3>Intervalos, férias e bloqueios</h3>
      <p>
        O intervalo se repete diariamente entre as datas. Para uma folga
        completa, mantenha 00:00 e 23:59.
      </p>
      {c.blocks.map((b, i) => (
        <div className="summary" key={i}>
          <div className="editGrid">
            <Fields
              data={b}
              set={(k, v) => adjust("blocks", i, { ...b, [k]: v })}
              list={[
                ["from", "De", "date"],
                ["to", "Até", "date"],
                ["start", "Início", "time"],
                ["end", "Fim", "time"],
              ]}
            />
          </div>
          <button
            className="textBtn"
            onClick={() =>
              set(
                "blocks",
                c.blocks.filter((_, j) => j !== i),
              )
            }
          >
            Excluir bloqueio
          </button>
        </div>
      ))}
      <button
        className="outline"
        onClick={() =>
          set("blocks", [
            ...c.blocks,
            { from: today(), to: today(), start: "00:00", end: "23:59" },
          ])
        }
      >
        Adicionar bloqueio
      </button>
    </>
  );
}
function Override({ admin }) {
  const [entry, set] = useState({
      day: today(),
      time: "08:00",
      name: "",
      authorize: false,
    }),
    { feedback, busy, task, say } = useTask();
  return (
    <>
      <h3>Encaixe excepcional</h3>
      <p>
        Este registro entra diretamente na Agenda e pode coincidir com outro
        atendimento. Períodos fechados continuam protegidos.
      </p>
      <Fields
        data={entry}
        set={(k, v) => set({ ...entry, [k]: v })}
        list={[
          ["name", "Nome"],
          ["day", "Data", "date"],
          ["time", "Horário", "time"],
          ["authorize", "Autorizo o encaixe neste horário", "checkbox"],
        ]}
      />
      <button
        className="outline"
        disabled={busy || !entry.authorize || !entry.name.trim()}
        onClick={() =>
          task(async () => {
            await admin("override", entry);
            set({ ...entry, name: "", authorize: false });
            say("Encaixe registrado na Agenda.");
          })
        }
      >
        Confirmar encaixe
      </button>
      {feedback}
    </>
  );
}
export default function Panel({ token }) {
  const [c, update] = useState(null),
    [rev, version] = useState(0),
    [preview, view] = useState(false),
    [section, choose] = useState(0),
    [dirty, mark] = useState(false);
  const { task, feedback, busy, say } = useTask();
  const admin = (op, p) => api("admin." + op, p, token);
  useEffect(() => {
    document.title = "Painel Gaby";
    task(async () => {
      const d = await admin("desk");
      update(d.settings);
      version(d.revision);
    });
  }, []);
  useEffect(() => {
    if (!dirty) return;
    function warn(e) {
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function set(k, v) {
    mark(true);
    say("");
    update({ ...c, [k]: v });
  }
  function publish() {
    if (
      !confirm(
        c.open
          ? "Aprovo as configurações, os serviços e os preços. Ativar os pedidos online neste ambiente?"
          : "Publicar as alterações com pedidos online desativados?",
      )
    )
      return;
    task(async () => {
      const n = await admin("publish", {
        revision: rev,
        settings: c,
        approve: true,
      });
      version(n);
      mark(false);
      say(
        "Alterações publicadas. " +
          (c.open ? "Agenda aberta." : "Agendamento pausado."),
      );
    });
  }
  if (preview) return <Booking preview={c} close={() => view(false)} />;
  return (
    <main
      className="studio control"
      style={{ "--accent": c?.color || "#ae4766" }}
    >
      <nav>
        <div className="frame between">
          <h2>Painel Gaby</h2>
          <a
            className="outline"
            href={
              import.meta.env.VITE_STAGE === "supabase"
                ? "./agenda/"
                : "?agenda"
            }
          >
            <CalendarDays size={17} />
            Agenda
          </a>
        </div>
      </nav>
      {!c ? (
        <div className="box">{feedback}</div>
      ) : (
        <div className="workspace">
          <aside>
            <div className="statusCard">
              <strong>{c.name}</strong>
              <small>
                {dirty ? "Rascunho · " : ""}
                {c.open ? "Agenda aberta" : "Agendamento pausado"}
              </small>
            </div>
            {[
              "Procedimentos",
              "Meu estúdio",
              "Horários",
              "Políticas e Pix",
              "Encaixe",
            ].map((x, i) => {
              let Icon = [Settings2, Store, Clock3, Lock, Plus][i];
              return (
                <button
                  key={i}
                  aria-pressed={section === i}
                  onClick={() => choose(i)}
                >
                  <Icon size={18} />
                  {x}
                  <ChevronRight size={16} />
                </button>
              );
            })}
          </aside>
          <div className="box">
            {stage && (
              <small>Homologação privada · Use apenas dados de teste.</small>
            )}
            {section === 0 ? (
              <Catalog {...{ c, set, admin }} />
            ) : section === 1 ? (
              <>
                <h3>Identidade visual</h3>
                <Upload
                  id={c.cover}
                  title="Capa"
                  set={(v) => set("cover", v)}
                  admin={admin}
                />
                <Upload
                  id={c.profile}
                  title="Perfil"
                  set={(v) => set("profile", v)}
                  admin={admin}
                />
                <Fields
                  data={c}
                  set={set}
                  list={[
                    ["name", "Nome do estabelecimento"],
                    ["subtitle", "Especialidade"],
                    ["intro", "Apresentação", "area"],
                    ["color", "Cor principal", "color"],
                    ["address", "Endereço", "area"],
                  ]}
                />
              </>
            ) : section === 2 ? (
              <Schedule {...{ c, set }} />
            ) : section === 3 ? (
              <>
                <h3>Atendimento</h3>
                <Fields
                  data={c}
                  set={set}
                  list={[
                    ["policy", "Política de agendamento", "area"],
                    ["care", "Orientações e cuidados", "area"],
                    ["pix", "Chave Pix"],
                    ["template", "Mensagem opcional de confirmação", "area"],
                  ]}
                />
                <p>
                  A mensagem será acrescentada à confirmação pelo WhatsApp,
                  junto com endereço e orientações. O valor do sinal fica em
                  cada procedimento.
                </p>
              </>
            ) : (
              <Override admin={admin} />
            )}
          </div>
        </div>
      )}
      {c && (
        <div className="savebar">
          {feedback}
          <div className="between">
            <label className="tick">
              <input
                type="checkbox"
                checked={c.open}
                onChange={() => set("open", !c.open)}
              />
              Agendamento online
            </label>
            <div className="tools">
              <button
                className="outline"
                onClick={() => {
                  view(true);
                  window.scrollTo(0, 0);
                }}
              >
                <Eye size={18} />
                Prévia
              </button>
              <button
                className="solid"
                disabled={busy || !dirty}
                onClick={publish}
              >
                Publicar
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
