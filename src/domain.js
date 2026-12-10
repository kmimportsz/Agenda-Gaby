export const times = Array.from({length:24}, (_, hour) => String(hour).padStart(2,'0') + ':00');
export const iso = date => [date.getFullYear(), date.getMonth()+1, date.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
export const from = value => new Date(value + 'T12:00:00');
export const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function groupBy(values,key) {
  const groups=new Map();
  for (const value of values) {
    const id=key(value);
    if (!groups.has(id)) groups.set(id,[]);
    groups.get(id).push(value);
  }
  return groups;
}
export const move = (value, days) => { const d = from(value); d.setDate(d.getDate()+days); return iso(d); };
export const monthStart = value => value.slice(0,7) + '-01';
export const monthMove = (value, step) => { const d = from(monthStart(value)); d.setMonth(d.getMonth()+step); return iso(d); };
export const dayLabel = (value, options = {day:'2-digit',month:'long'}) => from(value).toLocaleDateString('pt-BR', options);
export const minutes = value => Number(value.slice(0,2))*60 + Number(value.slice(3,5));
export const clock = value => value.endsWith(':00') ? Number(value.slice(0,2))+'h' : Number(value.slice(0,2))+'h'+value.slice(3,5);
export const sortRows = rows => [...rows].sort((a,b)=>a.day.localeCompare(b.day)||a.time.localeCompare(b.time)||a.name.localeCompare(b.name,'pt-BR'));
export const searchKey = value => value.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR').trim();
export const duplicateKey = row => [row.day,row.time, row.name.toLowerCase().normalize('NFC').trim().replace(/\s+/g,' ')].join('|');
export const statuses = {pending:'Pendente',done:'Concluído',cancelled:'Cancelado'};
export const visibleRows = rows => rows.filter(row=>!row.deleted_at);
export const activeRows = rows => visibleRows(rows).filter(row=>row.status!=='cancelled' && row.name.trim());
export const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && iso(from(value))===value;
export const isTime = value => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

export function summarize(rows) {
  const counts = {total:0, done:0, pending:0, cancelled:0};
  for (const row of visibleRows(rows)) {
    if (!row.name.trim()) continue;
    counts.total++;
    counts[row.status]++;
  }
  const valid = counts.total - counts.cancelled;
  return {...counts, percent:valid ? Math.round(100*counts.done/valid) : 0};
}

export function dateRange(mode, day) {
  switch(mode) {
    case 'week': { const first = move(day,-((from(day).getDay()+6)%7)); return [first,move(first,6)]; }
    case 'month': return [monthStart(day),move(monthMove(day,1),-1)];
    case 'year': return [day.slice(0,4)+'-01-01', day.slice(0,4)+'-12-31'];
    case 'all': return ['', ''];
    default: return [day,day];
  }
}

export function parseAgenda(input, context) {
  const records = [];
  const issues = [];
  let current = context;
  let reference = context;
  input.split(/\r?\n/).forEach((raw,index)=>{
    let line = raw.replace(/[\u200b-\u200f\ufeff]/g,'').replace(/[*_~`]/g,'').trim()
      .replace(/^[\s\p{So}\p{Sk}•–—\-\ufe0f\u20e3]+/u,'').trim();
    if (!line) return;
    const date = line.match(/^(?:dia\s+)?(\d{1,2})[/.\-](\d{1,2})(?:[/.\-](\d{4}|\d{2}))?(?=\s|$|[,;:])/i)
      || line.match(/^dia\s+(\d{1,2})(?=\s|$|[,;:])/i);
    const isoDate = line.match(/^(?:dia\s+)?(\d{4}-\d{2}-\d{2})(?=\s|$|[,;:])/i);
    let note = current===context ? 'Data do contexto' : 'Data do cabeçalho';
    if (isoDate || date) {
      const year = date?.[3]?.length===2 ? '20'+date[3] : date?.[3];
      const value = isoDate?.[1] || [year||reference.slice(0,4), (date[2]||reference.slice(5,7)).padStart(2,'0'), date[1].padStart(2,'0')].join('-');
      if (!isDate(value)) {
        issues.push({line:index+1, raw, reason:'Data inválida'});
        current = '';
        return;
      }
      reference = value;
      note = isoDate || year ? 'Data explícita' : date[2] ? 'Ano pelo contexto' : 'Mês e ano pelo contexto';
      line = line.slice((isoDate||date)[0].length).replace(/^[\s,;:–—-]+/,'');
      if (!line) { current = value; return; }
      current = value;
    }
    const cleaned = line.replace(/^às\s+/i,'');
    const tokens = [...cleaned.matchAll(/(?:^|\s)(\d{1,2})(?::(\d{2})|h(\d{2})?)(?=\s|$|[,;–—-])/gi)];
    const bare = [...cleaned.matchAll(/(?:^|\s)(\d{1,2})(?=\s|$)/g)].filter(t=>!t.index || t.index+t[0].length===cleaned.length);
    const candidates = tokens.length ? tokens : bare;
    if (!current || candidates.length!==1) {
      issues.push({line:index+1,raw,reason:!current?'Data não identificada':candidates.length?'Mais de um horário possível':'Horário não identificado'});
      return;
    }
    const tok = candidates[0];
    const time = tok[1].padStart(2,'0')+':'+(tok[2]||tok[3]||'00');
    const name = (cleaned.slice(0,tok.index).replace(/\s+às\s*$/i,'')+' '+cleaned.slice(tok.index+tok[0].length)).trim().replace(/^[\s,;–—-]+|[\s,;–—-]+$/g,'').replace(/\s+/g,' ');
    if (!isTime(time)||!name) { issues.push({line:index+1,raw,reason:!name?'Nome ausente':'Horário inválido'}); return; }
    records.push({id:crypto.randomUUID(), day:current,time,name,note,line:index+1});
  });
  return {records:sortRows(records),issues};
}

export function importWarnings(records, existing) {
  const keys = new Set(visibleRows(existing).filter(r=>r.name.trim()).map(duplicateKey));
  const byDay = new Map();
  for (const row of [...activeRows(existing), ...records.filter(r=>isTime(r.time)&&r.name.trim())]) {
    const group = byDay.get(row.day)||[];
    group.push(row);
    byDay.set(row.day,group);
  }
  return records.map(row=>{
    const valid = isDate(row.day)&&isTime(row.time)&&row.name.trim();
    const key = duplicateKey(row);
    const duplicate = valid && keys.has(key);
    if (valid) keys.add(key);
    const distances = (byDay.get(row.day)||[]).filter(other=>other.id!==row.id).map(other=>Math.abs(minutes(row.time)-minutes(other.time)));
    return {row, valid, duplicate, same:distances.includes(0), near:distances.some(distance=>distance>0&&distance<=30)};
  });
}

export function publicMessage(slots, theme, intro, ending) {
  const heading = {christmas:'🎄 AGENDA DE DEZEMBRO', newyear:'✨ HORÁRIOS DE ANO NOVO', standard:'HORÁRIOS DISPONÍVEIS'}[theme];
  const days = groupBy([...slots].sort((a,b)=>a.day.localeCompare(b.day)||a.time.localeCompare(b.time)),slot=>slot.day);
  return [heading,intro,...[...days].map(([day, entries])=>'📅 '+dayLabel(day,{day:'2-digit',month:'2-digit'})+'\n'+entries.map(slot=>'• '+clock(slot.time)).join('\n')),ending,'Horários sujeitos à disponibilidade no momento da confirmação.'].filter(Boolean).join('\n\n');
}
