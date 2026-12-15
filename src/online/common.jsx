import {deadline} from '../compat.js';
import React, { useState, useEffect, useRef } from "react";
import { X, Clock3 } from "lucide-react";
import { publicBackend } from "../backend-config.js";
import "./studio.css";
const local = import.meta.env.VITE_STAGE === "true";
export const stage = local || import.meta.env.VITE_STAGE === "supabase";
export const endpoint = local
  ? location.origin
  : import.meta.env.VITE_SUPABASE_URL || publicBackend.url;
export const money = (x) =>
  Number(x).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const duration = (m) =>
  [m >= 60 && Math.floor(m / 60) + "h", m % 60 > 0 && (m % 60) + "min"]
    .filter(Boolean)
    .join(" ");
export const label = (items) => items.map((i) => i.name).join(" + ");
export const when = (s) =>
  s.slice(0, 10).split("-").reverse().join("/") + " às " + s.slice(11, 16);
export const randomKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
const prefix =
  import.meta.env.VITE_STAGE === "supabase" ? "gaby_hml_" : "gaby_";
export const deliveryUrl =
  endpoint + "/functions/v1/" + (stage ? "gaby-push-hml" : "gaby-push");
async function dispatch(ticket) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(deliveryUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({ ticket }),
        keepalive: true,
        signal: deadline(10000),
      });
      if (res.status < 500) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
}
export async function api(op, p = {}, token) {
  const submit =
    !local && ["book", "wait", "change", "receipt", "cancel"].includes(op);
  const response = await fetch(
    endpoint + "/rest/v1/rpc/" + prefix + (submit ? "submit" : "online"),
    {
      method: "POST",
      headers: {
        apikey: local
          ? "isolated"
          : import.meta.env.VITE_SUPABASE_KEY || publicBackend.key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ op, p, token }),
      signal: deadline(30000),
    },
  );
  const result = await response.json();
  if (!stage && response.status === 404 && result.code === "PGRST202") {
    if (op === "catalog") return {
      name: "Rainhas Glow Up", subtitle: "Lash & Brow Studio",
      intro: "Realce sua beleza natural com um olhar único.",
      color: "#ae4766", open: false, services: [], days: 60,
      policy: "Pedidos online temporariamente indisponíveis.",
    };
    throw Error("Conexão com o agendamento indisponível. Tente novamente em instantes.");
  }
  if (!response.ok)
    throw Error(
      ["P0001", "42501"].includes(result.code)
        ? result.message
        : "Não foi possível concluir. Confira os dados e tente novamente.",
    );
  if (submit) {
    if (result.ticket) void dispatch(result.ticket);
    return result.result;
  }
  return result;
}
const photos = new Map();
export function Photo({ id, index, hero = false }) {
  const [img, set] = useState(photos.get(id));
  useEffect(() => {
    let live = true;
    set(photos.get(id));
    if (id && !photos.has(id))
      api("photo", { id })
        .then((data) => {
          if (data) {
            photos.set(id, data);
            if (live) set(data);
          }
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [id]);
  return (
    <span aria-hidden="true" className={"photo " + (hero ? "cover" : "")}>
      {img || hero ? (
        <img src={img || "./capa.webp"} alt="" loading={hero ? "eager" : "lazy"} decoding="async" fetchPriority={hero ? "high" : "auto"} />
      ) : (
        <span
          style={{
            backgroundPosition:
              ((index || 0) % 3) * 50 + "% " + (index >= 3 ? 100 : 0) + "%",
          }}
        />
      )}
    </span>
  );
}
export function Price({ item }) {
  return (
    <b className="cost">
      {item.quote ? (
        "Sob consulta"
      ) : (
        <>
          {item.promo > 0 && <del>{money(item.price)}</del>}
          {money(item.promo || item.price)}
        </>
      )}
    </b>
  );
}
export function Length({ minutes }) {
  return (
    <span className="duration">
      <Clock3 size={15} />
      {duration(minutes)}
    </span>
  );
}
export function Sheet({ children, title, close }) {
  const ref = useRef(null);
  useEffect(() => {
    let el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="sheet"
      ref={ref}
      onCancel={close}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <div className="between">
          <h2>{title}</h2>
          <button className="round" onClick={close} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
export function useTask() {
  const [busy, setBusy] = useState(false),
    [notice, say] = useState(""),
    lock = useRef(false);
  async function task(fn) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    say("");
    try {
      await fn();
    } catch (e) {
      say(e.message || "Falha de conexão. Tente novamente.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return {
    task,
    busy,
    say,
    notice,
    feedback: notice ? (
      <p role="alert" className="feedback">
        {notice}
      </p>
    ) : busy ? (
      <p role="status" className="feedback">
        Aguarde…
      </p>
    ) : null,
  };
}
export async function upload(file, original = false) {
  if (!file || file.size > 12000000)
    throw Error("Escolha uma foto de até 12 MB.");
  const data = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
  const img = new Image();
  img.src = data;
  await img.decode();
  const canvas = document.createElement("canvas"),
    factor = Math.min(1, 1920 / Math.max(img.width, img.height));
  canvas.width = img.width * factor;
  canvas.height = img.height * factor;
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return {
    original: original ? data : undefined,
    optimized: canvas.toDataURL("image/webp", 0.94),
  };
}
export function cachePhoto(id, image) {
  photos.set(id, image);
}
export const link = (k) =>
  new URL(stage ? "./" : "./agendar/",document.baseURI).href +
  "#pedido=" +
  k;
export function wa(phone, text) {
  return (
    "https://wa.me/" +
    (phone ? "55" + phone : "") +
    "?text=" +
    encodeURIComponent(text)
  );
}

// Small proof of work tied to this form, checked again by the database.
export async function prove({ key, day, phone }) {
  const { sha256 } = await import("@noble/hashes/sha2.js");
  const encoder = new TextEncoder();
  for (let i = 0; i < 1000000; i++) {
    const hash = sha256(encoder.encode(key + phone + day + i));
    if (hash[0] === 0 && hash[1] < 16) return String(i);
    if (i % 2000 === 1999) await new Promise((done) => setTimeout(done, 0));
  }
  throw Error("Não foi possível validar. Tente novamente.");
}
