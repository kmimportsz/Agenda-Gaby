import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
const shell = readFileSync('dist/index.html','utf8').replace('<head>','<head><base href="../">');
for (const [path,title] of [['agendar','Rainhas Glow Up'],['painel','Painel Gaby'],['agenda','Agenda Gaby']]) {
  mkdirSync('dist/'+path,{recursive:true});
  let html = shell.replace('<title>Agenda Gaby', '<title>'+title);
  if(path==='agendar') html=html.replace(/<link rel="manifest"[^>]*>/,'').replace('Agenda privada de atendimentos da Gaby.','Escolha um procedimento, uma data e um horário.');
  writeFileSync('dist/'+path+'/index.html',html);
}
// Stale Pages HTML still points to these retired module URLs.
for (const hash of ['Drklr6rq','Bm_SW5TC','BqhwADRB']) {
  const path='assets/index-'+hash+'.js';
  if (!shell.includes(path)) writeFileSync('dist/'+path,`
const url=new URL(location.href);
if (!url.searchParams.has('recuperar')) {
  url.searchParams.set('recuperar',Date.now());
  location.replace(url.href);
} else {
  const button=document.createElement('button');
  button.textContent='Atualizar página';
  button.onclick=()=>{url.searchParams.set('recuperar',Date.now());location.replace(url.href)};
  document.body.append(button);
}`);
}
