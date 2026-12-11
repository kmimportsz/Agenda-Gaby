import React,{useEffect,useRef,useState} from 'react';
import {groupBy,activeRows,dayLabel,from,iso,minutes,monthStart,move,sortRows,statuses,summarize,times,today} from './domain.js';

const paths={
  calendar:'M4 6h16v15H4z M4 10h16 M8 3v6 M16 3v6',clock:'M12 7v5l3 2 M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z',
  paste:'M9 5H5v16h14V5h-4 M9 3h6v4H9z M8 12h8 M8 16h8',
  search:'m21 21-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  check:'m5 12 4 4L19 6',left:'m15 5-7 7 7 7',right:'m9 5 7 7-7 7',
  plus:'M12 5v14 M5 12h14',lock:'M6 11h12v10H6z M8 11V7a4 4 0 0 1 8 0v4',
  more:'M5 12h.01 M12 12h.01 M19 12h.01',close:'m6 6 12 12 M18 6 6 18',
  report:'M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h4', undo:'M9 5 4 10l5 5 M4 10h11a5 5 0 0 1 0 10',
  sun:'M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2 M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z',
};
export function Icon({name,size=18}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={name==='more'?3:1.7} strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}
export function Header() {
  return <header className="brand">
    {[0,1].map(side=><svg className={'silk silk-'+side} key={side} viewBox="0 0 440 170" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={'silk-main-'+side} x1="0" y1="0" x2=".8" y2="1" gradientUnits="objectBoundingBox">
          <stop offset="0" stopColor="#f8e2eb"/><stop offset=".25" stopColor="#e8a0bc"/><stop offset=".43" stopColor="#fff0f6"/><stop offset=".62" stopColor="#d77da3"/><stop offset=".85" stopColor="#f8d4e4"/><stop offset="1" stopColor="#f5b9d1"/>
        </linearGradient>
        <linearGradient id={'silk-light-'+side} x1="0" y1="0" x2="1" y2=".6"><stop stopColor="#fff" stopOpacity=".1"/><stop offset=".45" stopColor="#fff" stopOpacity=".95"/><stop offset="1" stopColor="#fff" stopOpacity="0"/></linearGradient>
      </defs>
      <g className="silk-back">
        <path fill={'url(#silk-main-'+side+')'} d="M-30 9C75 30 95 128 197 101S295 35 465 99L465 147C316 87 289 162 196 144S68 43-30 63Z"/>
        <path fill={'url(#silk-light-'+side+')'} d="M-30 17C72 33 95 121 197 107S295 45 465 105L465 112C301 52 292 135 196 116S67 41-30 26Z"/>
      </g>
      <g className="silk-front">
        <path fill={'url(#silk-main-'+side+')'} d="M-30 85C66 155 132 34 237 77S355 147 465 50L465 83C342 184 298 117 235 104S79 187-30 116Z"/>
        <path fill={'url(#silk-light-'+side+')'} d="M-30 94C67 164 133 42 237 85S355 156 465 58L465 65C356 164 300 118 236 94S77 172-30 101Z"/>
      </g>
    </svg>)}
    <div className="brand-title"><span className="brand-star" aria-hidden="true">✧</span><h1>Agenda Gaby</h1><span className="brand-star" aria-hidden="true">✧</span></div>
  </header>;
}

export function Modal({title,close,children,wide=false}) {
  const ref=useRef(null);
  useEffect(()=>{const dialog=ref.current;dialog.showModal();return()=>dialog.close();},[]);
  return <dialog ref={ref} className={wide?'wide':''} aria-label={title} onCancel={event=>{event.preventDefault();close();}}>
    <div className="dialog-head"><h2>{title}</h2><button className="icon subtle" aria-label="Fechar" onClick={close}><Icon name="close"/></button></div>
    {children}
  </dialog>;
}

export function Calendar({day,month,setMonth,select,rows,rules}) {
  const first=monthStart(month);
  const start=move(first,-firstWeekday(first));
  const next=from(first);next.setMonth(next.getMonth()+1);const monthDays=from(move(iso(next),-1)).getDate();
  const days=Array.from({length:Math.ceil((firstWeekday(first)+monthDays)/7)*7},(_,i)=>move(start,i));
  const map=groupBy(rows,row=>row.day);
  const label=dayLabel(first,{month:'long',year:'numeric'});
  const shift=offset=>{const date=from(first);date.setMonth(date.getMonth()+offset);setMonth(iso(date));};
  return <section className="panel calendar" aria-label="Calendário mensal">
    <div className="panel-title"><div><span className="overline">Calendário</span><h2>{label}</h2></div>
      <div className="button-group"><button className="icon subtle" aria-label="Mês anterior" onClick={()=>shift(-1)}><Icon name="left"/></button><button className="icon subtle" aria-label="Próximo mês" onClick={()=>shift(1)}><Icon name="right"/></button></div></div>
    <div className="calendar-grid">
      {['DOM','SEG','TER','QUA','QUI','SEX','SÁB'].map(label=><span className="weekday" key={label}>{label}</span>)}
      {days.map(value=>{
        const summary=summarize(map.get(value)||[]);
        const closed=rules.some(rule=>rule.kind==='closed'&&value>=rule.first_day&&value<=rule.last_day);
        const selected=value===day;
        const current=value===today();
        return <button key={value} onClick={()=>select(value)} aria-pressed={selected}
          aria-label={dayLabel(value,{day:'numeric',month:'long',year:'numeric'})+', '+summary.total+' agendamentos, '+summary.done+' concluídos, '+summary.pending+' pendentes'+(closed?', fechada':'')}
          className={['date-cell',value.slice(0,7)!==first.slice(0,7)?'outside':'',selected?'selected':'',current?'current':'',summary.total?'has-rows':''].join(' ')}
          style={{'--volume':Math.min(0.29,0.08+summary.total*.026)}}>
          <span className="number">{Number(value.slice(-2))}{closed&&<Icon name="lock" size={10}/>}</span>
          {summary.total>0&&<><strong className="count">{summary.total}</strong><span className="mini-count"><i>{summary.done}</i><b>{summary.pending}</b></span><span className="progress"><i style={{width:summary.percent+'%'}}/></span></>}
        </button>;
      })}
    </div>
    <div className="legend"><span><i className="pink-dot"/> Agendamentos</span><span><i className="green-dot"/> Concluídos</span><span><i className="amber-dot"/> Pendentes</span></div>
  </section>;
}
function firstWeekday(day){return from(day).getDay();}

export function StatStrip({rows}) {
  const {total,pending,done,cancelled,percent}=summarize(rows);
  return <div className="stat-strip">
    <div><strong>{total}</strong><span>Agendamentos</span></div>
    <div><strong>{pending}</strong><span>Pendentes</span></div>
    <div className="done-stat"><strong>{done}</strong><span>Concluídos</span></div>
    {cancelled>0&&<div><strong>{cancelled}</strong><span>Cancelados</span></div>}
    <div><strong>{percent}%</strong><span>Conclusão</span></div>
  </div>;
}

function Appointment({row,near,next,edit,details}) {
  const [time,setTime]=useState(row.time);
  useEffect(()=>setTime(row.time),[row.time]);
  return <div className={'appointment '+row.status}>
    <div className="appointment-main">
      <input type="time" aria-label="Horário do atendimento" value={time} onChange={e=>{setTime(e.target.value);if(e.target.value)edit(row.id,{time:e.target.value});}} onBlur={()=>setTime(row.time)}/>
      <div className="name-field"><input autoFocus={!row.name} aria-label="Nome do atendimento" placeholder="Nome do atendimento" maxLength={500} value={row.name} onChange={e=>edit(row.id,{name:e.target.value})}/>
        {(next||near||row.status!=='pending')&&<span className="row-note">{[next?'Próximo atendimento':'',near,row.status!=='pending'?statuses[row.status]:''].filter(Boolean).join(' · ')}</span>}
      </div>
      <button className="icon tick" aria-label={row.status==='done'?'Desfazer conclusão':'Concluir atendimento'} title={row.status==='done'?'Desfazer conclusão':'Concluir atendimento'} disabled={row.status==='cancelled'||!row.name.trim()} onClick={()=>edit(row.id,{status:row.status==='done'?'pending':'done'})}><Icon name="check" size={16}/></button>
      <button className="icon subtle" aria-label="Opções do atendimento" onClick={()=>details(row.id)}><Icon name="more"/></button>
    </div>
  </div>;
}

export function Daily({day,rows,rules,edit,details,add,now}) {
  const [open,setOpen]=useState(false);
  const entries=sortRows(rows);
  const active=activeRows(entries);
  const hour=day===today()?now.slice(0,2):null;
  const next=hour!==null?active.find(row=>row.status==='pending'&&row.time>=now):null;
  const occupied=new Set(entries.map(row=>row.time.slice(0,2)));
  const closed=rules.some(rule=>rule.kind==='closed'&&day>=rule.first_day&&day<=rule.last_day);
  return <>
    {closed&&<p className="closed-banner"><Icon name="lock"/> Agenda fechada para novos atendimentos</p>}
    {entries.length===0&&<div className="empty"><span className="empty-icon"><Icon name="clock" size={27}/></span><h3>Um dia em branco</h3><p>Escolha um horário para começar sua agenda.</p></div>}
    <div className="slots">
      {times.filter(time=>open||occupied.has(time.slice(0,2))).map(time=>{
        const group=entries.filter(row=>row.time.slice(0,2)===time.slice(0,2));
        const blocked=rules.some(rule=>rule.kind==='blocked'&&day>=rule.first_day&&day<=rule.last_day&&time>=rule.start_time.slice(0,5)&&time<=rule.end_time.slice(0,5));
        return <section className={'slot '+(hour===time.slice(0,2)?'now':'')} key={time}>
          <div className="slot-label">{time}{hour===time.slice(0,2)&&<small>Agora</small>}</div>
          <div className="slot-content">
            {group.map(row=>{
              const distances=active.filter(other=>other.id!==row.id).map(other=>Math.abs(minutes(row.time)-minutes(other.time)));
              const near=row.status!=='cancelled'&&(distances.includes(0)?'Horário coincidente':distances.some(x=>x<=30)?'Horário próximo':'');
              return <Appointment key={row.id} row={row} near={near} next={next?.id===row.id} edit={edit} details={details}/>;
            })}
            {!closed&&!blocked&&<button className={'slot-add '+(group.length?'after':'')} onClick={()=>add(time)}><Icon name="plus" size={15}/> {group.length?'Adicionar neste horário':'Adicionar atendimento'}</button>}
            {blocked&&<small>Horário bloqueado</small>}
          </div>
        </section>;
      })}
    </div>
    <button className="subtle button expand" onClick={()=>setOpen(!open)} aria-expanded={open}><Icon name="clock" size={16}/> {open?'Recolher horários vazios':'Mostrar todos os horários'}</button>
  </>;
}
