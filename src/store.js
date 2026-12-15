import {deviceStorage,deadline} from './compat.js';
import {useEffect,useState} from 'react';
import {createClient} from '@supabase/supabase-js';

import {publicBackend} from './backend-config.js';

const url = import.meta.env.VITE_STAGE==='true'?location.origin:import.meta.env.VITE_SUPABASE_URL || publicBackend.url;
const key = import.meta.env.VITE_STAGE==='true'?'isolated':import.meta.env.VITE_SUPABASE_KEY || publicBackend.key;
const db = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const hml = import.meta.env.VITE_STAGE==='supabase';
const accessKey = hml?'agenda-gaby-hml-link':'agenda-gaby-private-link';

export async function loadAccess() {
  const fragment=new URLSearchParams(location.hash.slice(1));
  const incoming=fragment.get('acesso')?.trim().replace(/\?utm_source=chatgpt\.com$/i,'');
  const storage=deviceStorage();

  const token=incoming??storage?.getItem(accessKey);
  if (!token||!/^[0-9a-f]{64}$/.test(token)) return null;
  const bytes=Uint8Array.from(token.match(/../g),byte=>parseInt(byte,16));
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  const id=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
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
  let damaged=false;
  function readOp(key) {
    try {
      const raw=storage?.getItem(key);
      if (raw===null || raw===undefined) return null;
      const op=JSON.parse(raw);
      if (typeof op.id==='string' && key===queuePrefix+op.id && Array.isArray(op.entries) &&
          op.entries.length && op.entries.every(e=>typeof e?.id==='string' && e.patch && e.base)) return op;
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
  let snapshot = readSnapshot(storage?.getItem(cacheKey));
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
    return Object.keys(storage||{}).filter(key=>key.startsWith(queuePrefix)).map(readOp)
      .filter(Boolean).sort((a,b)=>a.created-b.created||a.id.localeCompare(b.id));
  }
  const write = op => storage.setItem(queuePrefix+op.id,JSON.stringify(op));
  const remove = op => storage.removeItem(queuePrefix+op.id);
  const pending = () => queue().length>0;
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
    return {rows:[...rows.values()],rules:snapshot?.rules||[],role:snapshot?.role,hasCache:!!snapshot,status,ready,denied,
      pending:operations.length>0,conflicts:operations.filter(op=>op.conflict),undo:!!undo,notice:notice||(damaged?'Há uma alteração local ilegível. Ela foi preservada neste dispositivo.':!storage?'Armazenamento bloqueado. Abra o link privado no Safari para editar.':'')};
  }
  const emit = () => listener(state());
  function schedule(ms=430) {
    clearTimeout(timer);
    if (running) timer=setTimeout(()=>void sync(),ms);
  }
  function enqueue(entries,import_mode=false) {
    if(denied||!storage) return false;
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
        const fragment=new URLSearchParams(location.hash.slice(1));
        if(fragment.get('acesso')?.startsWith(token)){
          fragment.delete('acesso');
          history.replaceState(history.state,'',location.pathname+location.search+(fragment.toString()?'#'+fragment:''));
        }
      }
    } catch {}
    snapshot=result;
    ready=true;
    try {storage?.setItem(cacheKey,JSON.stringify(result));} catch {}
  }
  function fail(error) {
    if (error?.code==='42501') { snapshot=null;denied=true;storage?.removeItem(cacheKey);
      if(storage?.getItem(accessKey)===token) storage.removeItem(accessKey); }
    status=navigator.onLine?'Falha ao salvar ou sincronizar':'Sem conexão';
  }
  async function sync() {
    if (busy||!running||denied) return;
    if (!navigator.onLine) {status='Sem conexão';emit();return;}
    busy=true;
    if (pending()) {status='Salvando…';emit();}
    try {
      if (!ready) await refresh();
      for (const op of queue()) {
        if (op.conflict) continue;
        const fresh=readOp(queuePrefix+op.id);
        if (!fresh||fresh.conflict) continue;
        if (draft===op.id) draft=null;
        fresh.sent=true;
        write(fresh);
        const result=await rpc('write',{request_id:fresh.id,entries:fresh.entries,import_mode:fresh.import_mode});
        const byId=new Map(result.map(item=>[item.id,item]));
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
    if (remaining.length) write({...op,entries:remaining});
    else remove(op);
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
