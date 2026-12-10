import {test,expect,devices} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {unzipSync,strFromU8} from 'fflate';

const admin={id:'00000000-0000-4000-8000-000000000001',email:'editor@agenda-gaby.example',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}};

function database() {
  const entries=new Map();
  const rules=new Map();
  let fail=false;
  const session={user:admin,access_token:'test.token.only',token_type:'bearer',expires_in:3600,
    expires_at:Math.floor(Date.now()/1000)+3600,refresh_token:'test'};
  async function connect(context) {
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'clipboard',{value:{
        writeText:async text=>{window.copiedText=text;},
        write:async ([item])=>{window.copiedText=await (await item.getType('text/plain')).text();},
      }});
    });
    await context.route('https://vpqgdqijdxfymuznfksn.supabase.co/**',async route=>{
      const req=route.request();
      const path=new URL(req.url()).pathname;
      const body=req.postDataJSON()||{};
      if (fail||!['/auth/v1/token','/auth/v1/logout'].includes(path)&&!path.includes('/rpc/')) {
        return route.fulfill({status:503,json:{message:'Banco indisponível'}});
      }
      if(path==='/auth/v1/token') return route.fulfill({json:session});
      if(path==='/auth/v1/logout') return route.fulfill({status:204});
      if(path.endsWith('/gaby_snapshot')) return route.fulfill({json:{rows:[...entries.values()],rules:[...rules.values()],role:'admin'}});
      if(path.endsWith('/gaby_rule')) {
        if(body.remove)rules.delete(body.rule.id);else rules.set(body.rule.id,body.rule);
        return route.fulfill({json:null});
      }
      if(path.endsWith('/gaby_write')) {
        const results=body.entries.map(({id,patch})=>{
          if(body.import_mode&&[...entries.values()].some(row=>row.day===patch.day&&row.time===patch.time&&row.name===patch.name))return {id,state:'duplicate'};
          const previous=entries.get(id);
          const row={id,status:'pending',deleted_at:null,completed_at:null,...previous,...patch,version:(previous?.version||0)+1};
          row.completed_at=row.status==='done'?row.completed_at||new Date().toISOString():null;
          entries.set(id,row);
          return {id,state:'saved'};
        });
        return route.fulfill({json:results});
      }
      if(path.endsWith('/gaby_availability')) {
        const result=body.slots.map(slot=>({...slot,reason:[...entries.values()].some(r=>r.day===slot.day&&r.time===slot.time&&r.status!=='cancelled'&&!r.deleted_at)?'Horário ocupado':null}));
        return route.fulfill({json:result});
      }
      return route.fulfill({json:[]});
    });
  }
  return {connect,entries,fail:state=>{fail=state;}};
}

async function login(page) {
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Acesso privado'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Colar agenda'})).toHaveCount(0);
  await page.getByLabel('Conta autorizada').fill('editor');
  await page.getByLabel('Senha').fill('senha somente de teste');
  await page.getByRole('button',{name:'Entrar na agenda'}).click();
  await expect(page.getByText('Tudo salvo ✓')).toBeVisible();
}
async function add(page,name,time) {
  await page.getByRole('button',{name:'Novo horário'}).click();
  const row=page.locator('.appointment').filter({has:page.locator('input[placeholder="Nome do atendimento"][value=""]')});
  await row.getByLabel('Horário do atendimento').fill(time);
  await row.getByLabel('Nome do atendimento').fill(name);
  await expect(page.getByText('Tudo salvo ✓')).toBeVisible();
}

test('agenda, calendário, importação, conclusão, relatórios e arquivos',async({browser})=>{
  const db=database();
  const context=await browser.newContext();
  await db.connect(context);
  const page=await context.newPage();
  await login(page);
  await page.getByRole('button',{name:'Colar agenda'}).click();
  await page.getByLabel('Texto da agenda').fill('02:30 Cliente fictícia A\n17h45 Cliente fictícia B');
  await page.getByRole('button',{name:'Conferir importação'}).click();
  await expect(page.getByText('2 registros em 1 dias', {exact:false})).toBeVisible();
  await page.getByRole('button',{name:'Importar 2 agendamentos'}).click();
  await expect(page.getByText('Tudo salvo ✓')).toBeVisible();
  await expect(page.getByRole('button',{name:/2 agendamentos, 0 concluídos, 2 pendentes/})).toBeVisible();
  await page.getByRole('button',{name:'Concluir atendimento'}).first().click();
  await expect(page.getByRole('button',{name:/2 agendamentos, 1 concluídos, 1 pendentes/})).toBeVisible();
  await expect(page.getByText('Tudo salvo ✓')).toBeVisible();
  await page.getByRole('button',{name:'Fechamentos',exact:false}).click();
  const pdfReady=page.waitForEvent('download');
  await page.getByRole('button',{name:'Salvar em PDF'}).click();
  const pdf=await pdfReady;
  expect(pdf.suggestedFilename()).toBe('Agenda-Gaby.pdf');
  const pdfBytes=await readFile(await pdf.path());
  expect(pdfBytes.subarray(0,4).toString()).toBe('%PDF');
  expect(pdfBytes.toString('latin1')).toContain('Cliente fict');
  const workbookReady=page.waitForEvent('download');
  await page.getByRole('button',{name:'Exportar Excel'}).click();
  const xlsx=await workbookReady;
  const archive=unzipSync(await readFile(await xlsx.path()));
  expect(strFromU8(archive['xl/workbook.xml'])).toContain('Agenda Gaby');
  expect(strFromU8(archive['xl/worksheets/sheet1.xml'])).toContain('D2');
  expect(Object.values(archive).some(entry=>strFromU8(entry).includes('Concluído'))).toBeTruthy();
  await page.getByRole('button',{name:'Fechar',exact:true}).click();
  await page.getByRole('button',{name:'Desfazer conclusão'}).click();
  await expect(page.getByRole('button',{name:/2 agendamentos, 0 concluídos, 2 pendentes/})).toBeVisible();
  await page.getByRole('textbox',{name:'Pesquisar por nome'}).fill('ficTicia B');
  await expect(page.getByRole('button',{name:/Cliente fictícia B/})).toBeVisible();
  await context.close();
});

test('fila sobrevive a recarga e grava quando o banco retorna; iPhone e movimento reduzido',async({browser})=>{
  const db=database();
  const context=await browser.newContext({...devices['iPhone 13'],reducedMotion:'reduce'});
  await db.connect(context);
  const page=await context.newPage();
  await login(page);
  expect(await page.locator('.silk-back').first().evaluate(node=>getComputedStyle(node).animationName)).toBe('none');
  expect(await page.locator('html').evaluate(node=>node.scrollWidth<=innerWidth)).toBeTruthy();
  const validManifest=await page.request.get('/manifest.webmanifest');
  expect((await validManifest.json()).display).toBe('standalone');
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await page.reload();
  await expect(page.getByText('Tudo salvo ✓')).toBeVisible();
  await page.getByRole('button',{name:'Novo horário'}).click();
  await page.getByLabel('Nome do atendimento').fill('Rascunho recuperado');
  await context.setOffline(true);
  await expect(page.getByText('Sem conexão',{exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Nome do atendimento')).toHaveValue('Rascunho recuperado');
  await page.getByRole('button',{name:'Horários disponíveis'}).click();
  await expect(page.getByRole('button',{name:'Copiar mensagem'})).toBeDisabled();
  await page.getByRole('button',{name:'Fechar',exact:true}).click();
  await context.setOffline(false);
  await expect(page.getByText('Tudo salvo ✓')).toBeVisible();
  expect([...db.entries.values()].map(r=>r.name)).toContain('Rascunho recuperado');
  await page.getByRole('button',{name:'Calendário',exact:true}).click();
  await expect(page.getByRole('region',{name:'Calendário mensal'})).toBeVisible();
  await context.close();
});

test('duas sessões, segunda consulta bloqueia horário ocupado e falha do banco aborta material',async({browser})=>{
  const db=database();
  const a=await browser.newContext();
  const b=await browser.newContext();
  await db.connect(a);await db.connect(b);
  const first=await a.newPage(), second=await b.newPage();
  await login(first);await login(second);
  await first.getByRole('button',{name:'Horários disponíveis'}).click();
  await first.getByLabel('Horário personalizado').fill('14:30');
  await first.getByRole('button',{name:'Selecionar horário'}).click();
  await expect(first.getByText(/14h30/)).toBeVisible();
  await first.getByRole('checkbox').check();
  await add(second,'Cliente que não deve ser divulgada','14:30');
  await first.getByRole('button',{name:'Copiar mensagem'}).click();
  await expect(first.getByText(/Este horário acabou de ser ocupado/)).toBeVisible();
  expect(await first.evaluate(()=>window.copiedText)).toBeUndefined();
  await first.getByRole('button',{name:'03:00',exact:true}).click();
  await expect(first.getByText(/3h/)).toBeVisible();
  await first.getByRole('checkbox').check();
  db.fail(true);
  await first.getByRole('button',{name:'Copiar mensagem'}).click();
  await expect(first.getByText('Banco indisponível')).toBeVisible();
  expect(await first.evaluate(()=>window.copiedText)).toBeUndefined();
  db.fail(false);
  await first.getByLabel('Tema').selectOption('christmas');
  await first.getByRole('button',{name:'Copiar mensagem'}).click();
  await expect.poll(()=>first.evaluate(()=>window.copiedText)).toContain('AGENDA DE DEZEMBRO');
  expect(await first.evaluate(()=>window.copiedText)).not.toContain('Cliente');
  const imageReady=first.waitForEvent('download');
  await first.getByRole('button',{name:'Salvar como imagem para Stories'}).click();
  const png=await imageReady;
  const bytes=await readFile(await png.path());
  expect(bytes.subarray(1,4).toString()).toBe('PNG');
  expect([bytes.readUInt32BE(16),bytes.readUInt32BE(20)]).toEqual([1080,1920]);
  await a.close();await b.close();
});
