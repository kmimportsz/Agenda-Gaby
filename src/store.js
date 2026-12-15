import {deviceStorage,deadline} from './compat.js';
import {useEffect,useState} from 'react';
import {createClient} from '@supabase/supabase-js';

import {publicBackend} from './backend-config.js';

const url = import.meta.env.VITE_STAGE==='true'?location.origin:import.meta.env.VITE_SUPABASE_URL || publicBackend.url;
const key = import.meta.env.VITE_STAGE==='true'?'isolated':import.meta.env.VITE_SUPABASE_KEY || publicBackend.key;
const db = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const hml = import.meta.env.VITE_STAGE==='supabase';
const accessKey = hml?'agenda-gaby-hml-link':'agenda-gaby-private-link';

// A messaging app can strip URL fragments. Accept the same private credential manually.
export function parseAccess(value) {
  const text=String(value||'').trim();
  if (/^[0-9a-f]{64}$/i.test(text)) return text.toLowerCase();
  const match=text.match(/#(?:[^#]*&)?acesso=([0-9a-f]{64})(?=$|[&?])/i);
  return match?match[1].toLowerCase():null;
}
export async function loadAccess(manual) {
  const fragment=new URLSearchParams(location.hash.slice(1));
  let stored=null;
  if(manual===undefined&&!fragment.has('acesso')) {
    try {stored=deviceStorage()?.getItem(accessKey);} catch {}
  }
  const token=manual!==undefined?parseAccess(manual):fragment.has('acesso')?parseAccess(location.hash):parseAccess(stored);
  if(!token) return null;
  const bytes=Uint8Array.from(token.match(/../g),byte=>parseInt(byte,16));
  let digest;
  try {digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));}
  catch {const {sha256}=await import('@noble/hashes/sha2.js');digest=sha256(bytes);}
  const id=Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('');
  return {token,id};
}

export function useAgenda(access) {
  const [store] = useState(()=>createAgenda(access));
  const [state,setState] = useState(store.state);
  useEffect(()=>store.start(setState),[store]);
  return [state,store];
}

function createAgenda({token,id}) {
  const storage=deviceStorage();
  let damaged=false, readBlocked=!storage, writeBlocked=false, lastQueue=[];
  function readOp(key) {
    // A storage failure is not the same as an invalid JSON record.
    const raw=storage?.getItem(key);
    if (raw===null || raw===undefined) return null;
    try {
      const op=JSON.parse(raw);
      if (typeof op.id==='string' && key===queuePrefix+op.id && Array.isArray(op.entries) &&
          op.entries.length && op.entries.every(e=>typeof e?.id==='string' && e.patch && typeof e.patch==='object' && e.base && typeof e.base==='object')) return op;
    } catch {}
    damaged=true;
    return null;
  }
  async function rpc(operation,payload={}) {
    const {data,error}=await db.rpc(hml?'gaby_hml_link':'gaby_link',{token,operation,payload}).abortSignal(deadline(12000));
    if (error) throw error;
    return data;
  }
  async function business(operation,payload={}) {
    if(denied||!navigator.onLine) throw new Error('Conecte-se para acessar a lista de espera e metas.');
    if(operation!=='snapshot'&&pending()) throw new Error('Aguarde a sincronização da agenda.');
    const {data,error}=await db.rpc(hml?'gaby_hml_business':'gaby_business',{token,operation,payload}).abortSignal(deadline(12000));
    if(error) throw new Error(error.message||'Falha na operação.');
    return data;
  }
  const prefix = 'agenda-gaby:link:'+id+':';
  const cacheKey = prefix+'cache';
  const queuePrefix = prefix+'op:';
  const validRow = r => typeof r?.id==='string' && typeof r.day==='string' && typeof r.name==='string' && typeof r.time==='string';
  const validSnapshot = value => Array.isArray(value?.rows)&&value.rows.every(validRow)&&Array.isArray(value.rules)&&value.rules.every(Boolean);
  function readSnapshot(raw) {
    try {
      const value=JSON.parse(raw);
      return validSnapshot(value)?value:null;
    } catch {return null;}
  }
  let snapshot=null;
  try {snapshot=readSnapshot(storage?.getItem(cacheKey));} catch {readBlocked=true;}
  let listener = ()=>{};
  let status = 'Sincronização pendente';
  let ready = false;
  let denied = false;
  let busy = false;
  let running = false;
  let timer;
  let interval;
  let draft;
  let undo;
  let notice = '';
  let lastRefresh = 0;

  function queue() {
    if(!storage) {readBlocked=true;return lastQueue;}
    try {
      damaged=false;
      const next=Object.keys(storage).filter(key=>key.startsWith(queuePrefix)).map(readOp)
        .filter(Boolean).sort((a,b)=>a.created-b.created||a.id.localeCompare(b.id));
      readBlocked=false;
      lastQueue=next;
      return next;
    } catch {
      readBlocked=true;
      return lastQueue;
    }
  }
  function write(op) {
    try {
      const key=queuePrefix+op.id, value=JSON.stringify(op);
      storage.setItem(key,value);
      if(storage.getItem(key)!==value) throw Error('Gravação local não confirmada.');
      writeBlocked=false;
    } catch(error) {writeBlocked=true;throw error;}
  }
  function remove(op) {
    try {
      const key=queuePrefix+op.id;
      storage.removeItem(key);
      if(storage.getItem(key)!==null) throw Error('Remoção local não confirmada.');
    } catch(error) {writeBlocked=true;throw error;}
  }
  const pending = () => {const ops=queue();return ops.length>0||damaged||readBlocked;};
  function state() {
    const operations = queue();
    const rows = new Map((snapshot?.rows||[]).map(row=>[row.id,row]));
    for (const op of operations.filter(op=>!op.conflict)) {
      for (const entry of op.entries) {
        // A partial pending edit can outlive its server row or cached snapshot.
        // Use the saved base to reconstruct it, and never render an incomplete row.
        const row={status:'pending',completed_at:null,deleted_at:null,...(rows.get(entry.id)||entry.base),...entry.patch,id:entry.id};
        if(validRow(row)) rows.set(entry.id,row);
        else damaged=true;
      }
    }
    const blocked=readBlocked||writeBlocked;
    return {rows:[...rows.values()],rules:snapshot?.rules||[],role:snapshot?.role,hasCache:!!snapshot,status:blocked?'Armazenamento indisponível':damaged?'Há alterações locais para revisar':status,ready,denied,
      pending:operations.length>0||damaged||blocked,conflicts:operations.filter(op=>op.conflict),undo:!!undo,notice:blocked?'Armazenamento indisponível. A agenda continua aberta; confira a sincronização antes de sair.':damaged?'Há uma alteração local ilegível. Ela foi preservada neste dispositivo.':notice};
  }
  const emit = () => listener(state());
  function schedule(ms=430) {
    clearTimeout(timer);
    if (running) timer=setTimeout(()=>void sync(),ms);
  }
  function enqueue(entries,import_mode=false) {
    if(denied||!storage) return false;
    queue();
    if(readBlocked) {emit();return false;}
    try {
      const previous = draft && readOp(queuePrefix+draft);
      const first = entries[0];
      if (!import_mode && previous && !previous.sent && !previous.conflict && previous.entries[0].id===first.id) {
        previous.entries[0].patch={...previous.entries[0].patch,...first.patch};
        write(previous);
      } else {
        const op={id:crypto.randomUUID(),entries,import_mode,created:Math.max(Date.now(),(queue().at(-1)?.created||0)+1)};
        write(op);
        draft=import_mode?null:op.id;
      }
      status=navigator.onLine?'Sincronização pendente':'Sem conexão';
      emit();
      schedule();
      return true;
    } catch {
      status='Falha ao salvar no dispositivo';
      emit();
      return false;
    }
  }
  function update(id,patch,baseOverride,recordUndo=true) {
    const current=state().rows.find(row=>row.id===id);
    const base=baseOverride||current||{};
    if (enqueue([{id,patch,base}])) {
      const before=current?Object.fromEntries(Object.keys(patch).map(k=>[k,current[k]])):{deleted_at:new Date().toISOString()};
      if (recordUndo) undo={id,patch:before};
      emit();
      return true;
    }
    return false;
  }
  function forgetUndo() { if (undo) { const action=undo;undo=null;update(action.id,action.patch,undefined,false); } }
  async function refresh() {
    const request=++lastRefresh;
    const result=await rpc('snapshot');
    if (request!==lastRefresh) return;
    if (!validSnapshot(result)) throw new Error('Resposta inválida da agenda. A última versão local foi preservada.');
    if (!running) return;
    try {
      if(storage) {
        storage.setItem(accessKey,token);
        if(storage.getItem(accessKey)!==token) throw Error('Acesso local não confirmado.');
        const fragment=new URLSearchParams(location.hash.slice(1));
        if(fragment.get('acesso')?.startsWith(token)){
          fragment.delete('acesso');
          history.replaceState(history.state,'',location.pathname+location.search+(fragment.toString()?'#'+fragment:''));
        }
      }
    } catch {writeBlocked=true;}
    snapshot=result;
    ready=true;
    try {
      if(storage) {
        const raw=JSON.stringify(result);
        storage.setItem(cacheKey,raw);
        if(storage.getItem(cacheKey)!==raw) throw Error('Cache local não confirmado.');
        writeBlocked=false;
      }
    } catch {writeBlocked=true;}
  }
  function fail(error) {
    if (error?.code==='42501') {
      snapshot=null;denied=true;
      try {
        storage?.removeItem(cacheKey);
        if(storage?.getItem(accessKey)===token) storage.removeItem(accessKey);
      } catch {writeBlocked=true;}
    }
    status=navigator.onLine?'Falha ao salvar ou sincronizar':'Sem conexão';
  }
  async function sync() {
    if (busy||!running||denied) return;
    if (!navigator.onLine) {status='Sem conexão';emit();return;}
    busy=true;
    try {
      if (pending()) {status='Salvando…';emit();}
      if (!ready) await refresh();
      const operations=queue();
      if(readBlocked) {await refresh();return;}
      for (const op of operations) {
        if (op.conflict) continue;
        const fresh=readOp(queuePrefix+op.id);
        if (!fresh||fresh.conflict) continue;
        if (draft===op.id) draft=null;
        fresh.sent=true;
        write(fresh);
        const result=await rpc('write',{request_id:fresh.id,entries:fresh.entries,import_mode:fresh.import_mode});
        // Only discard a local operation after an explicit, complete acknowledgement.
        if(!Array.isArray(result)||result.length!==fresh.entries.length||
          result.some(item=>!item||typeof item.id!=='string'||!['saved','conflict',...(fresh.import_mode?['duplicate']:[])].includes(item.state)))
          throw Error('Confirmação incompleta do banco. Alteração preservada.');
        const byId=new Map(result.map(item=>[item.id,item]));
        if(byId.size!==fresh.entries.length||fresh.entries.some(entry=>!byId.has(entry.id)))
          throw Error('Confirmação incompleta do banco. Alteração preservada.');
        const conflicts=fresh.entries.filter(entry=>byId.get(entry.id)?.state==='conflict');
        await refresh();
        if (conflicts.length) {
          fresh.entries=conflicts;
          fresh.conflict=Object.fromEntries(conflicts.map(entry=>[entry.id,byId.get(entry.id).message]));
          write(fresh);
        } else remove(fresh);
        if (fresh.import_mode && !conflicts.length) {
          const saved=result.filter(item=>item.state==='saved').length;
          notice=saved+' importado(s) · '+(result.length-saved)+' duplicado(s) ignorado(s)';
        }
      }
      await refresh();
      status=pending()?'Sincronização pendente':'Tudo salvo ✓';
    } catch(error) {fail(error);}
    finally {busy=false;emit();}
  }
  function onStorage(event) {
    if (event.key===accessKey&&event.oldValue===token&&!event.newValue) {
      running=false;denied=true;snapshot=null;emit();return;
    }
    if (event.key===cacheKey) {
      const next=readSnapshot(event.newValue);
      if(next) {snapshot=next;emit();}
    }
    if (event.key?.startsWith(queuePrefix)) {emit();schedule(800);}
  }
  function start(render) {
    listener=render;
    running=true;
    emit();
    void sync();
    interval=setInterval(()=>void sync(),4000);
    window.addEventListener('online',sync);
    window.addEventListener('offline',sync);
    window.addEventListener('storage',onStorage);
    window.addEventListener('focus',sync);
    return ()=>{running=false;clearTimeout(timer);clearInterval(interval);window.removeEventListener('online',sync);window.removeEventListener('offline',sync);window.removeEventListener('storage',onStorage);window.removeEventListener('focus',sync);listener=()=>{};};
  }
  function resolve(op,id,keep) {
    const entry=op.entries.find(entry=>entry.id===id);
    const saved=snapshot?.rows.find(row=>row.id===id);
    if (keep && !update(id,entry.patch,saved||{})) return;
    const remaining=op.entries.filter(item=>item.id!==id);
    try {
      if (remaining.length) write({...op,entries:remaining});
      else remove(op);
    } catch {status='Falha ao salvar no dispositivo';emit();return;}
    emit();
    schedule();
  }
  async function check(slots,duration,gap) {
    if (!navigator.onLine||pending()||busy&&!ready) throw new Error('Aguarde a conexão e a sincronização para consultar o banco.');
    const result=await rpc('availability',{slots,duration,gap});
    if (!navigator.onLine||pending()) throw new Error('Há alterações pendentes. Aguarde a sincronização.');
    return result;
  }
  async function rule(rule,remove=false) {
    if (pending()||!navigator.onLine) throw new Error('Aguarde a sincronização para alterar os bloqueios.');
    await rpc('rule',{rule,remove});
    await refresh();
    emit();
  }
  async function logout() {
    if (!denied&&pending()) throw new Error('Aguarde a sincronização ou resolva as alterações pendentes antes de sair.');
    running=false;
    if(new URLSearchParams(location.hash.slice(1)).has('acesso')) history.replaceState(history.state,'',location.pathname+location.search);
    storage?.removeItem(cacheKey);
    if(storage?.getItem(accessKey)===token) storage.removeItem(accessKey);
  }
  return {state,start,update,sync,resolve,rule,check,logout,business,history:appointment_id=>rpc('history',{appointment_id}),undo:forgetUndo,
    importRows:rows=>enqueue(rows.map(({id,day,time,name})=>({id,base:{},patch:{day,time,name}})),true)};
}
