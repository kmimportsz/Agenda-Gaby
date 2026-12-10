import React,{useState} from 'react';
import {Icon,StatStrip} from './components.jsx';
import {groupBy,dateRange,dayLabel,importWarnings,isDate,isTime,parseAgenda,sortRows,statuses,visibleRows} from './domain.js';
import {copy,excel,pdf,whatsapp} from './export.js';
import {rpc} from './store.js';

export function ImportAgenda({day,rows,store,close}) {
  const [text,setText]=useState('');
  const [context,setContext]=useState(day);
  const [preview,setPreview]=useState(null);
  const [error,setError]=useState('');
  const warnings=importWarnings(preview?.records||[],rows);
  const eligible=warnings.filter(item=>item.valid&&!item.duplicate);
  const edit=(id,patch)=>setPreview({...preview,records:preview.records.map(r=>r.id===id?{...r,...patch}:r)});
  function convert(issue) {
    setPreview({...preview,issues:preview.issues.filter(i=>i.line!==issue.line),
      records:[...preview.records,{id:crypto.randomUUID(),day:context,time:'',name:issue.raw.trim(),line:issue.line,note:'Correção manual'}]});
  }
  return <>
    <label>Data de referência<input type="date" required value={context} onChange={e=>setContext(e.target.value)}/></label>
    <label className="spaced">Texto da agenda<textarea rows={7} placeholder={'Dia 10/12\n10:00 Cliente A\n14h30 Cliente B'} value={text} onChange={e=>{setText(e.target.value);setPreview(null);}}/></label>
    <div className="dialog-actions"><button className="button secondary" disabled={!text.trim()||!isDate(context)} onClick={()=>{setError('');setPreview(parseAgenda(text,context));}}>Conferir importação</button></div>
    {preview&&<>
      <p className="warning" role="status">{preview.records.length} registros em {new Set(preview.records.filter(r=>isDate(r.day)).map(r=>r.day)).size} dias · {warnings.filter(w=>w.duplicate).length} duplicados · {preview.issues.length} linhas para revisar</p>
      {preview.issues.map(issue=><div key={issue.line} className="review-issue"><span>Linha {issue.line} · {issue.reason}<br/>{issue.raw}</span><button className="button secondary" onClick={()=>convert(issue)}>Corrigir</button><button className="button subtle" onClick={()=>setPreview({...preview,issues:preview.issues.filter(i=>i.line!==issue.line)})}>Ignorar</button></div>)}
      <div className="review-list">
        {[...groupBy(warnings,w=>w.row.day)].sort(([a],[b])=>a.localeCompare(b)).map(([date,group])=><section key={date}><h3>{isDate(date)?dayLabel(date,{day:'2-digit',month:'long',year:'numeric'}):'Data a preencher'}</h3>
          {group.map(({row,valid,duplicate,same,near})=><div key={row.id} className="review-row">
            <div className="form-grid"><label>Data<input type="date" value={row.day} onChange={e=>edit(row.id,{day:e.target.value})}/></label>
            <label>Horário<input type="time" value={row.time} onChange={e=>edit(row.id,{time:e.target.value})}/></label>
            <label>Nome<input value={row.name} maxLength={500} onChange={e=>edit(row.id,{name:e.target.value})}/></label></div>
            <div className="inline"><small>{[row.note,!valid?'Preencha data, horário e nome':'',duplicate?'Já registrado':same?'Horário coincidente':near?'Horário próximo':''].filter(Boolean).join(' · ')}</small>
            <button className="icon subtle" aria-label="Retirar registro da importação" onClick={()=>setPreview({...preview,records:preview.records.filter(r=>r.id!==row.id)})}><Icon name="close" size={14}/></button></div>
          </div>)}
        </section>)}
      </div>
      <div className="dialog-actions"><button className="button primary" disabled={!eligible.length||preview.issues.length>0||warnings.some(w=>!w.valid)||eligible.length>2000}
        onClick={()=>store.importRows(eligible.map(item=>item.row))?close():setError('Falha ao guardar a importação neste dispositivo.')}>Importar {eligible.length} agendamentos</button></div>
      {eligible.length>2000&&<p className="warning">Divida a importação em lotes de até 2.000 registros.</p>}
    </>}
    {error&&<p className="warning" role="alert">{error}</p>}
  </>;
}

const modes={day:'Diário',week:'Semanal',month:'Mensal',year:'Anual',custom:'Personalizado',all:'Agenda completa'};
export function Reports({rows,day,mode:initialMode='day'}) {
  const [mode,setMode]=useState(initialMode);
  const [anchor,setAnchor]=useState(day);
  const [range,setRange]=useState([day,day]);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [first,last]=mode==='custom'?range:isDate(anchor)?dateRange(mode,anchor):['',''];
  const valid=mode==='all'||(isDate(first)&&isDate(last)&&first<=last);
  const entries=sortRows(visibleRows(rows).filter(r=>mode==='all'||(r.day>=first&&r.day<=last)));
  const period=mode==='all'?'Agenda completa':valid?first===last?dayLabel(first,{dateStyle:'long'}):dayLabel(first,{dateStyle:'short'})+' a '+dayLabel(last,{dateStyle:'short'}):'';
  const text=['Agenda Gaby',period,...[...groupBy(entries,row=>row.day)].map(([date,list])=>dayLabel(date,{dateStyle:'long'})+'\n'+list.map(r=>r.time+' '+(r.name||'(sem nome)')+' · '+statuses[r.status]).join('\n'))].join('\n\n');
  async function act(fn) {
    setBusy(true);setMessage('');
    try{await fn();setMessage('Pronto.');}catch(error){setMessage(error.message||'Não foi possível exportar.');}
    finally{setBusy(false);}
  }
  return <>
    <div className="form-grid"><label>Período<select value={mode} onChange={e=>setMode(e.target.value)}>{Object.entries(modes).map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label>
    {mode==='custom'?<><label>De<input type="date" value={range[0]} onChange={e=>setRange([e.target.value,range[1]])}/></label><label>Até<input type="date" min={range[0]} value={range[1]} onChange={e=>setRange([range[0],e.target.value])}/></label></>:mode!=='all'&&<label>Data de referência<input type="date" value={anchor} onChange={e=>setAnchor(e.target.value)}/></label>}</div>
    {valid&&<><p className="period">{period}</p><StatStrip rows={entries}/><p className="muted">{entries.filter(row=>row.status==='cancelled').length} cancelado(s)</p></>}
    <div className="dialog-actions">
      <button className="button secondary" disabled={!valid||busy} onClick={()=>act(()=>pdf(entries,period))}>Salvar em PDF</button>
      <button className="button secondary" disabled={!valid||busy} onClick={()=>act(()=>excel(entries,period))}>Exportar Excel</button>
      <button className="button secondary" disabled={!valid||busy} onClick={()=>act(()=>copy(text))}>Copiar agenda</button>
      <button className="button primary" disabled={!valid||busy} onClick={()=>act(()=>whatsapp(text))}>Enviar ao WhatsApp</button>
    </div>
    <p className="muted">A agenda contém nomes. Compartilhe somente com pessoas autorizadas.</p>
    {message&&<p className="warning" role="status">{message}</p>}
  </>;
}

export function Rules({day,rules,store}) {
  const [first,setFirst]=useState(day);
  const [last,setLast]=useState(day);
  const [kind,setKind]=useState('closed');
  const [start,setStart]=useState('09:00');
  const [end,setEnd]=useState('10:00');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function save(rule,remove=false) {
    setBusy(true);setError('');
    try{await store.rule(rule,remove);}catch(error){setError(error.message);}finally{setBusy(false);}
  }
  return <>
    <form onSubmit={e=>{e.preventDefault();void save({id:crypto.randomUUID(),kind,first_day:first,last_day:last,start_time:kind==='blocked'?start:null,end_time:kind==='blocked'?end:null});}}>
      <div className="form-grid"><label>Ação<select value={kind} onChange={e=>setKind(e.target.value)}><option value="closed">Fechar agenda</option><option value="blocked">Bloquear horários</option></select></label>
      <label>De<input required type="date" value={first} onChange={e=>{setFirst(e.target.value);if(e.target.value>last)setLast(e.target.value);}}/></label>
      <label>Até<input required type="date" min={first} value={last} onChange={e=>setLast(e.target.value)}/></label></div>
      {kind==='blocked'&&<div className="form-grid spaced"><label>Das<input required type="time" value={start} onChange={e=>setStart(e.target.value)}/></label><label>Até<input required type="time" min={start} value={end} onChange={e=>setEnd(e.target.value)}/></label></div>}
      <div className="dialog-actions"><button className="button primary" disabled={busy}>{kind==='blocked'?'Bloquear':'Fechar período'}</button></div>
    </form>
    <p className="muted">Os atendimentos que já estão na agenda continuam disponíveis para consulta e conclusão.</p>
    {rules.map(rule=><div className="review-issue" key={rule.id}><span>{dayLabel(rule.first_day)} a {dayLabel(rule.last_day)}<br/>{rule.kind==='closed'?'Agenda fechada':rule.start_time.slice(0,5)+' a '+rule.end_time.slice(0,5)}</span>
      <button className="button secondary" disabled={busy} onClick={()=>void save(rule,true)}>{rule.kind==='closed'?'Reabrir':'Desbloquear'}</button></div>)}
    {error&&<p role="alert" className="warning">{error}</p>}
  </>;
}

export function Details({row,store,close,select}) {
  const [history,setHistory]=useState(null);
  const [error,setError]=useState('');
  if (!row) return null;
  async function load() {
    try{setHistory(await rpc('history',{appointment_id:row.id}));}catch(error){setError(error.message);}
  }
  function change(patch) {
    if(store.update(row.id,patch)) close();
  }
  return <>
    <p className="period">{row.name||'(sem nome)'}</p>
    <div className="form-grid"><label>Remarcar para<input type="date" value={row.day} onChange={e=>{if(isDate(e.target.value)&&store.update(row.id,{day:e.target.value}))select(e.target.value);}}/></label>
    <label>Horário<input type="time" value={row.time} onChange={e=>{if(isTime(e.target.value))store.update(row.id,{time:e.target.value});}}/></label></div>
    <p className="muted">{statuses[row.status]}{row.completed_at?' · '+new Date(row.completed_at).toLocaleString('pt-BR'):''}</p>
    <div className="dialog-actions">
      <button className="button secondary" onClick={()=>{if(store.update(crypto.randomUUID(),{day:row.day,time:row.time,name:row.name}))close();}}>Duplicar</button>
      <button className="button secondary" onClick={()=>change({status:row.status==='cancelled'?'pending':'cancelled'})}>{row.status==='cancelled'?'Reativar':'Cancelar atendimento'}</button>
      <button className="button secondary" onClick={()=>void load()}>Ver histórico</button>
      <button className="button danger" onClick={()=>{if(confirm('Mover este atendimento para a lixeira?'))change({deleted_at:new Date().toISOString()});}}>Mover para lixeira</button>
    </div>
    {error&&<p className="warning" role="alert">{error}</p>}
    {history&&<div className="review-list">{history.length===0?<p className="muted">Nenhuma alteração registrada.</p>:history.map(item=><div className="review-issue" key={item.id}>
      <span>{new Date(item.changed_at).toLocaleString('pt-BR')}<br/>{item.previous?item.previous.name+' · '+item.previous.day+' '+item.previous.time.slice(0,5)+' · '+statuses[item.previous.status]:'Criação do atendimento'}</span>
      {item.previous&&<button className="button secondary" onClick={()=>change({day:item.previous.day,time:item.previous.time.slice(0,5),name:item.previous.name,status:item.previous.status})}>Restaurar versão anterior</button>}
    </div>)}</div>}
  </>;
}
