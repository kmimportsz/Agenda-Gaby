import Panel from './online/Panel.jsx';
import {Contact,Desk,useDesk} from './online/Desk.jsx';
import Booking from "./online/Booking.jsx";import {stage} from "./online/common.jsx";
import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/great-vibes/latin-400.css';
import './style.css';
import {Calendar,Daily,Header,Icon,Modal,StatStrip} from './components.jsx';
import {Details,ImportAgenda,Reports,Rules} from './dialogs.jsx';
import Availability from './availability.jsx';
import Business from './business.jsx';
import './business.css';
import {dayLabel,isDate,move,searchKey,sortRows,today,visibleRows} from './domain.js';
import {loadAccess,useAgenda} from './store.js';

const route = new URLSearchParams(location.search);
if (route.getAll('utm_source').includes('chatgpt.com')) {
  route.delete('utm_source','chatgpt.com');
  try {history.replaceState(history.state,'',location.pathname+(route.toString()?'?'+route:'')+location.hash);} catch {}
}
const panelRoute = route.has('painel') || /\/painel\/(index.html)?$/.test(location.pathname);
const adminRoute = panelRoute || route.has('agenda') || /\/agenda\/(index.html)?$/.test(location.pathname);
const publicRoute = !adminRoute && (route.has('agendar') || /\/agendar\/(index\.html)?$/.test(location.pathname) || stage);
const nowTime=()=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
function PrivateLink({onAccess}) {
  const [value,setValue]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function submit(event) {
    event.preventDefault();
    setError('');setBusy(true);
    try {
      const access=await loadAccess(value);
      if(!access) {setError('Cole o link privado completo ou a chave de 64 caracteres.');return;}
      setValue('');onAccess(access);
    } catch {setError('Não foi possível preparar o acesso. Tente novamente.');}
    finally {setBusy(false);}
  }
  return <main className="login"><section className="panel login-panel">
    <div className="lock-mark"><Icon name="lock" size={24}/></div>
    <h2>Link exclusivo</h2>
    <p>{onAccess?'Cole seu link privado ou a chave de acesso. Você só precisa autorizar este navegador uma vez.':'Este painel exige acesso de administrador.'}</p>
    {onAccess&&<form onSubmit={submit} className="business-form">
      <label>Link privado ou chave de acesso<input type="password" value={value} onChange={e=>setValue(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} required placeholder="Cole seu acesso aqui"/></label>
      {error&&<p role="alert" className="warning">{error}</p>}
      <button type="submit" className="button primary" disabled={busy||!value.trim()}>{busy?'Verificando…':'Entrar na agenda'}</button>
    </form>}
  </section></main>;
}

function Agenda({access,closeAccess}) {
  const [state,store]=useAgenda(access);
  const [desk,load]=useDesk(!panelRoute&&state.ready&&!state.denied&&state.role==='admin',access.token);
  const [day,setDay]=useState(today);
  const [month,setMonth]=useState(today);
  const [now,setNow]=useState(nowTime);
  const [query,setQuery]=useState('');
  const [modal,setModal]=useState(null);
  const [focused,setFocused]=useState(null);
  const [notice,setNotice]=useState('');
  const [menu,setMenu]=useState(false);
  const [mobileTab,setMobileTab]=useState('agenda');
  useEffect(()=>{const id=setInterval(()=>setNow(nowTime()),15000);return()=>clearInterval(id);},[]);
  const rows=visibleRows(state.rows);
  const daily=rows.filter(row=>row.day===day);
  const results=query.trim()?sortRows(rows.filter(row=>searchKey(row.name).includes(searchKey(query)))):[];
  const selected=state.rows.find(row=>row.id===focused);
  const clear=()=>setModal(null);
  function select(next) {
    if (!isDate(next)) return;
    setDay(next);setMonth(next);setMobileTab('agenda');
  }
  function show(which){setMenu(false);setModal(which);}
  function add(time) {
    const closed=state.rules.some(rule=>rule.kind==='closed'&&day>=rule.first_day&&day<=rule.last_day);
    if(closed) {setNotice('A agenda está fechada nesta data.');return;}
    const start=time||(!daily.length?'09:00':daily.at(-1).time);
    if(store.update(crypto.randomUUID(),{day,time:start,name:''})) setNotice('');
  }
  function detail(id){setFocused(id);show('details');}
  async function logout() {
    try {await store.logout();closeAccess();}
    catch(error){setNotice(error.message);}
  }

  if(state.denied||!state.ready&&!state.hasCache) return <main className="login"><section className="panel login-panel">
    <div className="lock-mark"><Icon name="lock"/></div><h2>{state.denied?'Acesso restrito':'Abrindo sua agenda'}</h2>
    <p role="status">{state.denied?'Este link é inválido, expirou ou foi revogado.':state.status}</p>
    {!state.denied&&<button className="button secondary" onClick={()=>void store.sync()}>Tentar novamente</button>}
    <button className="button subtle" onClick={()=>void logout()}>Sair</button>
  </section></main>;

  if(panelRoute) return state.ready&&state.role==='admin'?<Panel token={access.token}/>:<PrivateLink/>;
  return <main className="layout">
    {state.role==='admin'&&<Desk {...{desk,load,token:access.token,sync:store.sync,pending:state.pending}}/>}
    <Business orders={desk?.orders||[]} store={store} rows={rows} pending={state.pending}>
    <div className="toolbar">
      <div className="top-actions">
        <button className="button primary" onClick={()=>show('import')}><Icon name="paste"/> Colar agenda</button>
        <button className="button secondary" onClick={()=>show('availability')}><Icon name="sun"/> Horários disponíveis</button>
      </div>
      <div className="utility">
        <label className="search"><Icon name="search" size={17}/><input aria-label="Pesquisar por nome" value={query} placeholder="Pesquisar por nome" onChange={e=>setQuery(e.target.value)}/>{query&&<button className="icon subtle" aria-label="Limpar pesquisa" onClick={()=>setQuery('')}><Icon name="close" size={14}/></button>}</label>
        <div className="menu-wrap">
          <button className="icon secondary" aria-expanded={menu} aria-label="Mais ações" onClick={()=>setMenu(!menu)}><Icon name="more"/></button>
          {menu&&<div className="menu">
            <button onClick={()=>show('reports')}>Fechamentos e exportações</button>
            {state.role==='admin'&&<button onClick={()=>show('rules')}>Fechar agenda</button>}
            <button onClick={()=>show('trash')}>Lixeira</button>
            <button disabled={!state.undo} onClick={()=>{store.undo();setMenu(false);}}>Desfazer última edição</button>
            <button onClick={()=>{setMenu(false);void logout();}}>Sair</button>
          </div>}
        </div>
      </div>
    </div>
    {query.trim()&&<section className="panel search-results" aria-label="Resultados da pesquisa"><h2>Resultados</h2>
      {results.length?results.map(row=><button className="search-result" key={row.id} onClick={()=>{select(row.day);setQuery('');detail(row.id);}}><strong>{row.name}</strong><span>{dayLabel(row.day,{dateStyle:'short'})} às {row.time}</span></button>):<p className="muted">Nenhum atendimento encontrado.</p>}
    </section>}
    {state.conflicts.length>0&&<div className="warning conflicts"><span>Há edições para revisar antes de sincronizar.</span><button className="button secondary" onClick={()=>show('conflicts')}>Revisar alterações</button></div>}
    {(notice||state.notice)&&<p className="inline-notice" role="status">{notice||state.notice}{notice&&<button className="icon subtle" aria-label="Dispensar aviso" onClick={()=>setNotice('')}><Icon name="close" size={15}/></button>}</p>}
    <div className="mobile-tabs"><button aria-pressed={mobileTab==='agenda'} onClick={()=>setMobileTab('agenda')}><Icon name="clock"/> Agenda diária</button><button aria-pressed={mobileTab==='calendar'} onClick={()=>setMobileTab('calendar')}><Icon name="calendar"/> Calendário</button></div>
    <div className={'columns mobile-'+mobileTab}>
      <div className="day-column">
        <section className="panel daily">
          <div className="panel-title day-heading"><div><span className="overline">Agenda diária</span><h2>{dayLabel(day)}</h2><p className="weekday-name">{dayLabel(day,{weekday:'long'})}</p></div>
            <div className="day-nav">
              <button className="button subtle today" onClick={()=>select(today())}>Hoje</button>
              <div className="button-group"><button className="icon subtle" aria-label="Dia anterior" onClick={()=>select(move(day,-1))}><Icon name="left"/></button>
              <label className="icon subtle date-picker" aria-label="Ir para data"><Icon name="calendar"/><input type="date" aria-label="Ir para data" value={day} onChange={e=>select(e.target.value)}/></label>
              <button className="icon subtle" aria-label="Próximo dia" onClick={()=>select(move(day,1))}><Icon name="right"/></button></div>
            </div>
          </div>
          <StatStrip rows={daily}/>
          <div className="section-title"><h3>Atendimentos</h3><button className="button secondary" onClick={()=>add()}><Icon name="plus" size={16}/> Novo horário</button></div>
          <Daily key={day} day={day} rows={daily} rules={state.rules} edit={store.update} details={detail} add={add} now={now}/>
        </section>
      </div>
      <aside className="aside">
        <Calendar day={day} rows={rows} rules={state.rules} month={month} setMonth={setMonth} select={select}/>
        <button className="panel report-link" onClick={()=>show('reports')}><span className="report-icon"><Icon name="report"/></span><span><strong>Fechamentos</strong><small>Consulte, compartilhe ou exporte sua agenda</small></span><Icon name="right"/></button>
      </aside>
    </div>
    </Business>
    <footer><span role="status" className={'sync '+(state.status.startsWith('Tudo')?'synced':'')}>{state.status}</span>
      {!state.status.startsWith('Tudo')&&<button className="button subtle" onClick={()=>void store.sync()}>Sincronizar</button>}
      <button className="button subtle" onClick={()=>show('install')}>Instalar no iPhone</button>
    </footer>
    {modal==='import'&&<Modal title="Colar agenda" close={clear} wide><ImportAgenda day={day} rows={rows} store={store} close={clear}/></Modal>}
    {modal==='availability'&&<Modal title="Horários disponíveis" close={clear} wide><Availability day={day} rows={rows} rules={state.rules} store={store} pending={state.pending}/></Modal>}
    {modal==='reports'&&<Modal title="Fechamentos e exportações" close={clear} wide><Reports rows={rows} day={day}/></Modal>}
    {modal==='rules'&&<Modal title="Fechar agenda" close={clear}><Rules day={day} rules={state.rules} store={store}/></Modal>}
    {modal==='details'&&<Modal title="Editar atendimento" close={clear}> {selected&&selected.status!=='cancelled'&&<Contact settings={desk?.settings} row={selected} order={desk?.orders.find(o=>o.appointment===selected.id)}/>}<Details row={selected} store={store} close={clear} select={select}/></Modal>}
    {modal==='trash'&&<Modal title="Lixeira" close={clear}><p className="muted">Os registros podem ser recuperados por até 30 dias.</p>
      {state.rows.filter(row=>row.deleted_at).length===0&&<p>Nenhum atendimento na lixeira.</p>}
      {state.rows.filter(row=>row.deleted_at).map(row=><div className="review-issue" key={row.id}><span>{row.name||'(sem nome)'}<br/>{dayLabel(row.day)} · {row.time}</span><button className="button secondary" onClick={()=>store.update(row.id,{deleted_at:null})}>Recuperar</button></div>)}
    </Modal>}
    {modal==='conflicts'&&<Modal title="Revisar alterações" close={clear} wide>
      {!state.conflicts.length&&<p>Nenhuma alteração pendente de revisão.</p>}
      {state.conflicts.flatMap(op=>op.entries.map(entry=><div className="review-issue conflict" key={op.id+entry.id}>
        <div><strong>{entry.patch.name||entry.base.name||'Atendimento'}</strong><p>{op.conflict[entry.id]}</p>
        <small>{Object.entries(entry.patch).map(([key,value])=>({name:'Nome',day:'Data',time:'Horário',status:'Situação',deleted_at:'Lixeira'}[key]||key)+' · '+(value??'Recuperar')).join(' / ')}</small></div>
        <button className="button secondary" onClick={()=>store.resolve(op,entry.id,false)}>Manter versão do banco</button>
        <button className="button primary" onClick={()=>store.resolve(op,entry.id,true)}>Tentar minha alteração</button>
      </div>))}
    </Modal>}
    {modal==='install'&&<Modal title="Instalar no iPhone" close={clear}>
      <ol className="install-list"><li>Abra a Agenda Gaby no Safari.</li><li>Toque em Compartilhar.</li><li>Escolha Adicionar à Tela de Início e toque em Adicionar.</li></ol>
    </Modal>}
  </main>;
}
function App() {
  const [access,setAccess]=useState(undefined);
  useEffect(()=>{
    let active=true;
    const load=()=>void loadAccess().then(value=>{if(active)setAccess(value);},()=>{if(active)setAccess(null);});
    load();
    const hashChange=()=>{if(new URLSearchParams(location.hash.slice(1)).has('acesso'))load();};
    window.addEventListener('hashchange',hashChange);
    return()=>{active=false;window.removeEventListener('hashchange',hashChange);};
  },[]);
  return <>{!panelRoute&&<Header/>}{access===undefined?<main className="login"><p role="status">Carregando…</p></main>:access?<Agenda key={access.id} access={access} closeAccess={()=>setAccess(null)}/>:<PrivateLink onAccess={setAccess}/>}</>;
}
class Recovery extends React.Component {
  state={failed:false,code:'GABY-UI'};
  static getDerivedStateFromError(error){
    const name=['TypeError','RangeError','ReferenceError','SecurityError','QuotaExceededError','InvalidStateError'].includes(error?.name)?error.name:'Error';
    return {failed:true,code:'GABY-UI-'+name};
  }
  componentDidCatch(error,info){
    // Diagnostic only on this device; never send appointment data or private links.
    const component=info?.componentStack?.match(/\bat\s+([A-Za-z_$][\w$]*)/)?.[1]||'Agenda';
    this.setState({code:this.state.code+'-'+component});
  }
  render(){return this.state.failed?<main className="login"><section className="panel login-panel"><p>Não foi possível abrir esta página.</p><small role="status">Código: {this.state.code}</small><button className="button primary" onClick={()=>window.recoverGaby()}>Recarregar</button></section></main>:this.props.children;}
}
createRoot(document.getElementById('root')).render(<Recovery>{publicRoute?<Booking/>:<App/>}</Recovery>);
if(!publicRoute&&import.meta.env.VITE_STAGE!=='true'&&import.meta.env.PROD&&'serviceWorker' in navigator) navigator.serviceWorker.register(new URL('./sw.js',document.baseURI)).catch(()=>{});
