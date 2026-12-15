import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {basename,extname,resolve,sep} from 'node:path';

const dbs=new Map();
const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.png':'image/png','.webmanifest':'application/manifest+json','.woff2':'font/woff2','.woff':'font/woff'};
const dist=resolve('dist');
const getDB=id=>{
  if(!dbs.has(id))dbs.set(id,{rows:new Map(),rules:new Map(),waitlist:new Map(),finance:new Map(),goals:new Map(),fail:false});
  return dbs.get(id);
};

createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  const reply=(value,status=200)=>{
    res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(status===204?'':JSON.stringify(value));
  };
  try {
    if(req.method==='POST'||path.startsWith('/__test/')) {
      const chunks=[];
      for await(const chunk of req)chunks.push(chunk);
      const body=chunks.length?JSON.parse(Buffer.concat(chunks)):{};
      if(path.startsWith('/__test/')) {
        const db=getDB(basename(path));
        if(req.method==='POST'&&'fail' in body)db.fail=!!body.fail;
        if(req.method==='POST'&&'revoked' in body)db.revoked=!!body.revoked;
        return reply([...db.rows.values()]);
      }
      const business=path.endsWith('/gaby_business');
      const db=path.endsWith('/gaby_link')||business?dbs.get(body.token):null;
      if(!db||db.revoked)return reply({code:'42501',message:'Acesso negado'},401);
      const operation=body.operation;
      Object.assign(body,body.payload);
      if(db.fail)return reply({message:'Banco indisponível'},503);
      if(business){
        if(operation==='save_wait'){const old=db.waitlist.get(body.id);db.waitlist.set(body.id,{...old,...body,created_at:old?.created_at||new Date().toISOString(),version:(old?.version||0)+1});}
        if(operation==='delete_wait'){const w=db.waitlist.get(body.id);if(w?.appointment_id){const row=db.rows.get(w.appointment_id);db.rows.set(row.id,{...row,deleted_at:new Date().toISOString()});}db.waitlist.delete(body.id);}
        if(operation==='confirm'){const w=db.waitlist.get(body.id);if(!w||!body.signal_confirmed)return reply({message:'Sinal não confirmado'},400);if(!body.time){db.waitlist.set(w.id,{...w,status:'availability',preferred_day:body.day,preferred_time:null,signal_received:body.received,version:w.version+1});return reply({awaiting_time:true});}db.rows.set(w.id,{id:w.id,name:w.name,day:body.day,time:body.time,status:'pending',deleted_at:null,version:1});db.waitlist.set(w.id,{...w,status:'confirmed',appointment_id:w.id,signal_received:0,price:body.price,estimated:!!body.estimated,version:w.version+1});db.finance.set(w.id,{appointment_id:w.id,price:body.price,received:body.received,estimated:!!body.estimated,version:1});return reply({appointment_id:w.id});}
        if(operation==='finance')db.finance.set(body.id,{appointment_id:body.id,price:body.price,received:body.received,version:(body.version||0)+1});
        if(operation==='goal')db.goals.set(body.month,{month:body.month,target:body.target,other_revenue:body.other_revenue,ticket:body.ticket||160,version:(body.version||0)+1});
        return reply({waitlist:[...db.waitlist.values()],finance:[...db.finance.values()],goals:[...db.goals.values()]});
      }
      if(operation==='snapshot')return reply({rows:[...db.rows.values()],rules:[...db.rules.values()],role:'admin'});
      if(operation==='rule') {
        if(body.remove)db.rules.delete(body.rule.id);else db.rules.set(body.rule.id,body.rule);
        return reply(null);
      }
      if(operation==='write')return reply(body.entries.map(({id,patch})=>{
        if(body.import_mode&&[...db.rows.values()].some(row=>row.day===patch.day&&row.time===patch.time&&row.name===patch.name))return {id,state:'duplicate'};
        const previous=db.rows.get(id);
        const row={id,status:'pending',deleted_at:null,completed_at:null,...previous,...patch,version:(previous?.version||0)+1};
        row.completed_at=row.status==='done'?row.completed_at||new Date().toISOString():null;
        db.rows.set(id,row);
        return {id,state:'saved'};
      }));
      if(operation==='availability')return reply(body.slots.map(slot=>({...slot,
        reason:[...db.rows.values()].some(r=>r.day===slot.day&&r.time===slot.time&&r.status!=='cancelled'&&!r.deleted_at)?'Horário ocupado':null})));
      return reply([]);
    }
    const file=resolve(dist,'.'+(path.endsWith('/')?path+'index.html':path));
    if(!file.startsWith(dist+sep))return reply(null,404);
    const bytes=await readFile(file);
    res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'});
    res.end(bytes);
  }catch{
    reply(null,404);
  }
}).listen(4178,'localhost');
