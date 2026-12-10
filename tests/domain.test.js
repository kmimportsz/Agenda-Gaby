import test from 'node:test';
import assert from 'node:assert/strict';
import {dateRange,importWarnings,parseAgenda,publicMessage,summarize} from '../src/domain.js';

const context='2026-12-01';
export const mixed=`10/12 14:30 Cliente A
09/12 08:00 Cliente B
12/12 Cliente C 23:30
Dia 14/12 às 16h Cliente D
13/12 02:30 Cliente E
11/12 19h15 Cliente F
10/12 09h Cliente G
09/12 18:45 Cliente H
14/12 00:30 Cliente I
12/12 12h Cliente J
11/12 06:15 Cliente K
13/12 21:00 Cliente L`;
const expected=[
  ['09','08:00','B'],['09','18:45','H'],['10','09:00','G'],['10','14:30','A'],
  ['11','06:15','K'],['11','19:15','F'],['12','12:00','J'],['12','23:30','C'],
  ['13','02:30','E'],['13','21:00','L'],['14','00:30','I'],['14','16:00','D']
];

test('texto desorganizado traz os 12 registros, seis dias, nomes e horários corretos',()=>{
  const result=parseAgenda(mixed,context);
  assert.deepEqual(result.issues,[]);
  assert.deepEqual(result.records.map(r=>[r.day.slice(-2),r.time,r.name.replace('Cliente ','')]),expected);
  const entries=result.records.map(r=>({...r,status:'pending'}));
  for(let i=0;i<3;i++) assert.equal(importWarnings(parseAgenda(mixed,context).records,entries).filter(item=>item.duplicate).length,12);
  assert.equal(entries.filter(r=>r.day==='2026-12-13').length,2);
});

test('cabeçalhos parciais e datas completas, nomes compostos, acentos e WhatsApp',()=>{
  const {records,issues}=parseAgenda('📅 *Dia 10/12*\n9 Álvia da Rocha\n• 23h50 Minha amiga e duas netas\nDia 11\nFamília de Lúcia 2h30\nDia 1/1/2027\n10:00 Mãe\n2027-02-01 03:05 Júlia',context);
  assert.deepEqual(issues,[]);
  assert.deepEqual(records.map(({day,time,name})=>[day,time,name]),[
    ['2026-12-10','09:00','Álvia da Rocha'],['2026-12-10','23:50','Minha amiga e duas netas'],
    ['2026-12-11','02:30','Família de Lúcia'],['2027-01-01','10:00','Mãe'],['2027-02-01','03:05','Júlia'],
  ]);
  assert.equal(parseAgenda('Dia 29/02/2027\n09:00 Pessoa\nDia 08/03\ntexto sem horário\n09:00\n10h Duas 20h',context).issues.length,5);
});

test('prévia identifica duplicidade, coincidência e proximidade',()=>{
  const {records}=parseAgenda('10:00 Pessoa A\n10h Pessoa A\nPessoa B 10h\nPessoa C 10h30',context);
  const flags=importWarnings(records,[]);
  assert.equal(flags.filter(r=>r.duplicate).length,1);
  assert.equal(flags.filter(r=>r.same).length,3);
  assert.equal(flags.filter(r=>r.near).length,4);
});

test('mil agendamentos preservados e distribuídos por datas',()=>{
  const input=Array.from({length:1000},(_,i)=>'2027-12-'+String(1+(i%25)).padStart(2,'0')+' 02:30 Pessoa teste '+i).join('\n');
  const {records,issues}=parseAgenda(input,context);
  assert.equal(issues.length,0);
  assert.equal(records.length,1000);
  assert.equal(new Set(records.map(r=>r.day)).size,25);
  assert.equal(importWarnings(records,[]).filter(w=>w.valid&&!w.duplicate).length,1000);
});

test('fechamentos e divulgação natalina',()=>{
  assert.deepEqual(dateRange('week','2026-12-01'),['2026-11-30','2026-12-06']);
  assert.deepEqual(dateRange('month','2028-02-18'),['2028-02-01','2028-02-29']);
  const rows=[{name:'Pessoa A',status:'pending'},{name:'Pessoa B',status:'done'},{name:'Pessoa C',status:'cancelled'}];
  assert.deepEqual(summarize(rows),{total:3,pending:1,done:1,cancelled:1,percent:50});
  const text=publicMessage([{day:'2026-12-11',time:'14:30',name:'segredo'},{day:'2026-12-10',time:'02:30'}],'christmas','Confira','Boas festas!');
  assert.match(text,/🎄 AGENDA DE DEZEMBRO/);
  assert.match(text,/10\/12\n• 2h30[\s\S]+11\/12\n• 14h30/);
  assert.doesNotMatch(text,/segredo/);
});
