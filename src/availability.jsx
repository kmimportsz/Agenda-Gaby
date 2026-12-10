import React,{useEffect,useRef,useState} from 'react';
import {activeRows,clock,dayLabel,from,isDate,isTime,move,publicMessage,times} from './domain.js';
import {Icon} from './components.jsx';
import {copy,story,whatsapp} from './export.js';

const slotKey=slot=>slot.day+' '+slot.time;
export default function Availability({day,rows,rules,store,pending}) {
  const [days,setDays]=useState([day]);
  const [active,setActive]=useState(day);
  const [date,setDate]=useState(day);
  const [end,setEnd]=useState(day);
  const [mode,setMode]=useState('single');
  const [length,setLength]=useState('');
  const [gap,setGap]=useState('');
  const [time,setTime]=useState('09:00');
  const [selected,setSelected]=useState([]);
  const [busy,setBusy]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const [message,setMessage]=useState('');
  const [theme,setTheme]=useState(day.slice(5,7)==='12'?'christmas':'standard');
  const [intro,setIntro]=useState('Confira os horários disponíveis para atendimento:');
  const [ending,setEnding]=useState('');
  const inFlight=useRef(false);
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const duration=Number(length), interval=Number(gap);
  const settingsValid=Number.isInteger(duration)&&duration>=0&&duration<=720&&Number.isInteger(interval)&&interval>=0&&interval<=180;
  const renderMessage=(slots)=>publicMessage(slots,theme,intro.trim(),ending.trim()||(theme==='christmas'?'Garanta seu horário antes das festas de fim de ano!':''));
  const text=selected.length?renderMessage(selected):'';
  const safePhrases=!/\d|https?:\/\/|@/.test(intro+ending);
  function dates(event) {
    event.preventDefault();
    if(!isDate(date)||(mode==='range'&&(!isDate(end)||end<date))) return;
    const start=mode==='week'?move(date,-((from(date).getDay()+6)%7)):date;
    const last=mode==='week'?move(start,6):mode==='range'?end:date;
    const values=[];
    for(let d=start;d<=last&&values.length<=90;d=move(d,1)) values.push(d);
    if(values.length>90){setMessage('Escolha um intervalo de até 90 dias.');return;}
    const next=mode==='multi'?[...new Set([...days,date])].sort():values;
    setDays(next);setActive(next.includes(date)?date:next[0]);setSelected(selected.filter(slot=>next.includes(slot.day)));setConfirmed(false);
  }
  function status(t) {
    if (selected.some(s=>s.day===active&&s.time===t)) return 'chosen';
    if (rules.some(r=>active>=r.first_day&&active<=r.last_day&&(r.kind==='closed'||t>=r.start_time?.slice(0,5)&&t<=r.end_time?.slice(0,5)))) return 'blocked';
    if (activeRows(rows).some(r=>r.day===active&&r.time===t)) return 'taken';
    return 'free';
  }
  async function withCheck(action) {
    if(inFlight.current) return;
    if (!settingsValid) {setMessage('Revise a duração e o intervalo.');return;}
    inFlight.current=true;setBusy(true);setMessage('');
    try {await action();}
    catch(error) {if(alive.current)setMessage(error.message||'Não foi possível consultar o banco.');}
    finally {inFlight.current=false;if(alive.current)setBusy(false);}
  }
  function choose(t) {
    const slot={day:active,time:t};
    if(!isTime(t)) return;
    if(selected.some(s=>slotKey(s)===slotKey(slot))) {
      setSelected(selected.filter(s=>slotKey(s)!==slotKey(slot)));setConfirmed(false);return;
    }
    void withCheck(async()=>{
      const [answer]=await store.check([slot],duration,interval);
      if (!alive.current) return;
      if(answer.reason){setMessage(answer.reason+'.');return;}
      setSelected(previous=>[...previous,slot]);setConfirmed(false);
    });
  }
  function publish(action) {
    if (!selected.length||!confirmed||!safePhrases) return;
    void withCheck(async()=>{
      let validationError;
      const validation=store.check(selected,duration,interval).then(result=>{
        if (!alive.current) return null;
        const invalid=result.filter(s=>s.reason);
        if (!invalid.length) return renderMessage(result);
        const reasons=invalid.map(s=>dayLabel(s.day)+' às '+clock(s.time)+' · '+s.reason);
        const rejected=new Set(invalid.map(slotKey));
        setSelected(previous=>previous.filter(s=>!rejected.has(slotKey(s))));
        setConfirmed(false);
        setMessage((invalid.some(s=>s.reason==='Horário ocupado')?'Este horário acabou de ser ocupado. Atualizamos sua disponibilidade automaticamente. ':'Disponibilidade atualizada. ')+reasons.join('; '));
        return null;
      }).catch(error=>{validationError=error;return null;});
      if (action===copy && window.ClipboardItem && navigator.clipboard?.write) {
        // Safari requires starting the clipboard write inside the click. The data is
        // resolved only if the fresh database check accepts every selected slot.
        const content=validation.then(result=>{
          if (result===null) throw new Error('Disponibilidade não confirmada.');
          return new Blob([result],{type:'text/plain'});
        });
        try {await navigator.clipboard.write([new ClipboardItem({'text/plain':content})]);}
        catch(error) {if (await validation!==null) throw error;}
      } else {
        const result=await validation;
        if (result!==null) await action(result);
      }
      if (validationError) throw validationError;
      if (alive.current&&await validation!==null) setMessage('Mensagem validada no banco.');
    });
  }
  return <>
    <form className="form-grid" onSubmit={dates}>
      <label>Período<select value={mode} disabled={busy} onChange={e=>setMode(e.target.value)}><option value="single">Um dia</option><option value="multi">Vários dias</option><option value="week">Uma semana</option><option value="range">Personalizado</option></select></label>
      <label>Data<input type="date" required value={date} disabled={busy} onChange={e=>setDate(e.target.value)}/></label>
      {mode==='range'&&<label>Até<input type="date" required min={date} value={end} disabled={busy} onChange={e=>setEnd(e.target.value)}/></label>}
      <button className="button secondary" disabled={busy}>{mode==='multi'?'Incluir dia':'Aplicar período'}</button>
    </form>
    <div className="form-grid spaced">
      <label>Dia para selecionar<select value={active} disabled={busy} onChange={e=>setActive(e.target.value)}>{days.map(d=><option key={d} value={d}>{dayLabel(d)}</option>)}</select></label>
      <label>Duração estimada (min)<input type="number" min="0" max="720" placeholder="Opcional" value={length} disabled={busy} onChange={e=>{setLength(e.target.value);setConfirmed(false);}}/></label>
      <label>Intervalo (min)<input type="number" min="0" max="180" placeholder="Opcional" value={gap} disabled={busy} onChange={e=>{setGap(e.target.value);setConfirmed(false);}}/></label>
    </div>
    <div className="share-slots">{times.map(t=><button key={t} className={status(t)} disabled={busy||pending} aria-pressed={status(t)==='chosen'} onClick={()=>choose(t)}>{t}</button>)}</div>
    <div className="legend"><span><i className="green-dot"/> Selecionado</span><span><i className="pink-dot"/> Agendado</span><span><i className="gray-dot"/> Bloqueado</span><span>Branco · Sem registro</span></div>
    <form className="form-grid spaced compact" onSubmit={e=>{e.preventDefault();choose(time);}}>
      <label>Horário personalizado<input type="time" value={time} required disabled={busy} onChange={e=>setTime(e.target.value)}/></label>
      <button className="button secondary" disabled={busy||pending}><Icon name="plus"/> Selecionar horário</button>
    </form>
    <div className="form-grid spaced">
      <label>Tema<select value={theme} disabled={busy} onChange={e=>setTheme(e.target.value)}><option value="standard">Padrão</option><option value="christmas">Natal</option><option value="newyear">Ano Novo</option></select></label>
      <label>Abertura<input value={intro} maxLength={180} disabled={busy} onChange={e=>setIntro(e.target.value)}/></label>
      <label>Encerramento<input value={ending} maxLength={180} disabled={busy} onChange={e=>setEnding(e.target.value)}/></label>
    </div>
    {text&&<pre className="message-preview">{text}</pre>}
    {selected.length>0&&<label className="checkbox"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> Confirmei os intervalos livres e os horários que quero divulgar.</label>}
    {!safePhrases&&<p className="warning">Mantenha datas, horários e contatos fora do texto editável. A lista de horários é gerada pela agenda.</p>}
    {(message||busy||pending)&&<p className="warning" role="status">{busy?'Consultando o banco…':pending?'Aguarde a sincronização para divulgar.':message}</p>}
    <div className="dialog-actions">
      <button className="button secondary" disabled={!confirmed||!selected.length||pending||busy||!safePhrases} onClick={()=>publish(copy)}>Copiar mensagem</button>
      <button className="button secondary" disabled={!confirmed||!selected.length||pending||busy||!safePhrases} onClick={()=>publish(message=>story(message,theme))}>Salvar como imagem para Stories</button>
      <button className="button primary" disabled={!confirmed||!selected.length||pending||busy||!safePhrases} onClick={()=>publish(whatsapp)}>Compartilhar pelo WhatsApp</button>
    </div>
  </>;
}
