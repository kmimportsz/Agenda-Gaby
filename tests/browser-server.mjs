import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {basename,extname,resolve,sep} from 'node:path';

const dbs=new Map();
const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.png':'image/png','.webmanifest':'application/manifest+json','.woff2':'font/woff2','.woff':'font/woff'};
const dist=resolve('dist');
const getDB=id=>{
  if(!dbs.has(id))dbs.set(id,{rows:new Map(),rules:new Map(),fail:false});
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
        if(req.method==='POST')db.fail=!!body.fail;
        return reply([...db.rows.values()]);
      }
      if(path==='/auth/v1/token') {
        const id=body.email.slice(0,body.email.indexOf('@'));
        getDB(id);
        return reply({access_token:'fake-'+id,token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,
          refresh_token:'test',user:{id:'00000000-0000-4000-8000-000000000001',email:body.email,aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}}});
      }
      if(path==='/auth/v1/logout')return reply(null,204);
      const db=dbs.get(req.headers.authorization?.slice('Bearer fake-'.length));
      if(!db)return reply({message:'Acesso negado'},401);
      if(db.fail)return reply({message:'Banco indisponível'},503);
      if(path.endsWith('/gaby_snapshot'))return reply({rows:[...db.rows.values()],rules:[...db.rules.values()],role:'admin'});
      if(path.endsWith('/gaby_rule')) {
        if(body.remove)db.rules.delete(body.rule.id);else db.rules.set(body.rule.id,body.rule);
        return reply(null);
      }
      if(path.endsWith('/gaby_write'))return reply(body.entries.map(({id,patch})=>{
        if(body.import_mode&&[...db.rows.values()].some(row=>row.day===patch.day&&row.time===patch.time&&row.name===patch.name))return {id,state:'duplicate'};
        const previous=db.rows.get(id);
        const row={id,status:'pending',deleted_at:null,completed_at:null,...previous,...patch,version:(previous?.version||0)+1};
        row.completed_at=row.status==='done'?row.completed_at||new Date().toISOString():null;
        db.rows.set(id,row);
        return {id,state:'saved'};
      }));
      if(path.endsWith('/gaby_availability'))return reply(body.slots.map(slot=>({...slot,
        reason:[...db.rows.values()].some(r=>r.day===slot.day&&r.time===slot.time&&r.status!=='cancelled'&&!r.deleted_at)?'Horário ocupado':null})));
      return reply([]);
    }
    const file=resolve(dist,'.'+(path==='/'?'/index.html':path));
    if(!file.startsWith(dist+sep))return reply(null,404);
    const bytes=await readFile(file);
    res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'});
    res.end(bytes);
  }catch{
    reply(null,404);
  }
}).listen(4178,'localhost');
