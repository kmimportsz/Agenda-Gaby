import test from 'node:test';
import assert from 'node:assert/strict';
import { draftVault } from '../src/online/drafts.js';
const storage = () => { const map = new Map(); return { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k), map }; };
const value = { revision: 2, settings: {services: [], pix: 'privado'}, dirty: true, editor: {index:0,item:{name:'Cílios'}} };
test('persiste, criptografa e recupera rascunho sem publicar', async () => { const s=storage(), a=await draftVault('a','hml',s); assert.equal(await a.load(),null); await a.save(value); assert.ok(![...s.map.values()][0].includes('privado')); const b=await draftVault('a','hml',s); assert.deepEqual(await b.load(), {...value,version:1}); b.clear(); assert.equal(await b.load(),null); });
test('isola links e ambientes', async () => {const s=storage(), a=await draftVault('a','hml',s); await a.save(value); assert.equal(await (await draftVault('b','hml',s)).load(),null); assert.equal(await (await draftVault('a','prod',s)).load(),null);});
test('não sobrescreve rascunho de outra aba', async () => { const s=storage(), a=await draftVault('a','hml',s), b=await draftVault('a','hml',s); await a.save(value); await assert.rejects(b.save(value),/Outro painel/); assert.throws(()=>b.clear(),/Outro painel/); });
test('rejeita conteúdo adulterado', async () => {const s=storage(), a=await draftVault('a','hml',s); await a.save(value); const [k,raw]=[...s.map][0];const data=JSON.parse(raw);data.data[0]^=1;s.setItem(k,JSON.stringify(data)); await assert.rejects((await draftVault('a','hml',s)).load()); });
