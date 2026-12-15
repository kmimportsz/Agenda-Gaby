import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
const shell = readFileSync('dist/index.html','utf8').replace('<head>','<head><base href="../">');
for (const [path,title] of [['agendar','Rainhas Glow Up'],['painel','Painel Gaby'],['agenda','Agenda Gaby']]) {
  mkdirSync('dist/'+path,{recursive:true});
  let html = shell.replace('<title>Agenda Gaby', '<title>'+title);
  if(path==='agendar') html=html.replace(/<link rel="manifest"[^>]*>/,'').replace('Agenda privada de atendimentos da Gaby.','Escolha um procedimento, uma data e um horário.');
  writeFileSync('dist/'+path+'/index.html',html);
}
