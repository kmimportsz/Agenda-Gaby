import {test,expect,devices} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {unzipSync,strFromU8} from 'fflate';

function database() {
  const account=randomBytes(32).toString('hex');
  const control='http://localhost:4178/__test/'+account;
  async function connect(context) {
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'clipboard',{value:{
        writeText:async text=>{window.copiedText=text;},
        write:async ([item])=>{window.copiedText=await (await item.getType('text/plain')).text();},
      }});
    });
  }
  return {account,connect,register:()=>fetch(control),revoke:()=>fetch(control,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revoked:true})}),rows:async()=>await (await fetch(control)).json(),
    fail:async fail=>await fetch(control,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({fail})})};
}

async function login(page,account) {
  await page.goto('/#acesso='+account);
  await expect(page.getByRole('navigation',{name:'Áreas da agenda'})).toBeVisible();
  await page.getByRole('navigation',{name:'Áreas da agenda'}).getByRole('button',{name:'Agenda',exact:true}).click();
  await expect(page.getByRole('button',{name:'Colar agenda'})).toBeVisible();
  await expect.poll(()=>new URL(page.url()).hash).toBe('');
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
  await db.register();
  await db.connect(context);
  const page=await context.newPage();
  await login(page,db.account);
  await page.getByRole('button',{name:'Colar agenda'}).click();
  await page.getByLabel('Texto da agenda').fill('02:30 Cliente fictícia A\n17h45 Cliente fictícia B');
  await page.getByRole('button',{name:'Conferir importação'}).click();
  await expect(page.getByText('2 registros em 1 dias', {exact:false})).toBeVisible();
  await page.getByRole('button',{name:'Importar 2 agendamentos'}).click();
  await expect(page.getByText('Tudo salvo ✓')).toBeVisible();
  await page.getByRole('button',{name:'Calendário',exact:true}).click();
  await expect(page.getByRole('button',{name:/2 agendamentos, 0 concluídos, 2 pendentes/})).toBeVisible();
  await page.getByRole('button',{name:'Agenda diária',exact:true}).click();
  await page.getByRole('button',{name:'Concluir atendimento'}).first().click();
  await page.getByRole('button',{name:'Calendário',exact:true}).click();
  await expect(page.getByRole('button',{name:/2 agendamentos, 1 concluídos, 1 pendentes/})).toBeVisible();
  await page.getByRole('button',{name:'Agenda diária',exact:true}).click();
  await expect(page.getByText('Tudo salvo ✓')).toBeVisible();
  await page.getByRole('button',{name:'Calendário',exact:true}).click();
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
  await page.getByRole('button',{name:'Agenda diária',exact:true}).click();
  await page.getByRole('button',{name:'Desfazer conclusão'}).click();
  await page.getByRole('button',{name:'Calendário',exact:true}).click();
  await expect(page.getByRole('button',{name:/2 agendamentos, 0 concluídos, 2 pendentes/})).toBeVisible();
  await page.getByRole('button',{name:'Agenda diária',exact:true}).click();
  await page.getByRole('textbox',{name:'Pesquisar por nome'}).fill('ficTicia B');
  await expect(page.getByRole('button',{name:/Cliente fictícia B/})).toBeVisible();
  await context.close();
});

test('fila sobrevive a recarga e grava quando o banco retorna; iPhone e movimento reduzido',async({browser})=>{
  const db=database();
  const context=await browser.newContext({...devices['iPhone 13'],reducedMotion:'reduce'});
  await db.register();
  await db.connect(context);
  const page=await context.newPage();
  await login(page,db.account);
  expect(await page.locator('.silk-back').first().evaluate(node=>getComputedStyle(node).animationName)).toBe('none');
  expect(await page.locator('html').evaluate(node=>node.scrollWidth<=innerWidth)).toBeTruthy();
  const validManifest=await page.request.get('/manifest.webmanifest');
  expect((await validManifest.json()).display).toBe('standalone');
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await page.reload();
  await page.getByRole('navigation',{name:'Áreas da agenda'}).getByRole('button',{name:'Agenda',exact:true}).click();
  await expect(page.getByText('Tudo salvo ✓')).toBeVisible();
  await page.getByRole('button',{name:'Novo horário'}).click();
  await page.getByLabel('Nome do atendimento').fill('Rascunho recuperado');
  await context.setOffline(true);
  await expect(page.getByText('Sem conexão',{exact:true})).toBeVisible();
  await page.reload();
  await page.getByRole('navigation',{name:'Áreas da agenda'}).getByRole('button',{name:'Agenda',exact:true}).click();
  await expect(page.getByLabel('Nome do atendimento')).toHaveValue('Rascunho recuperado');
  await page.getByRole('button',{name:'Horários disponíveis'}).click();
  await expect(page.getByRole('button',{name:'Copiar mensagem'})).toBeDisabled();
  await page.getByRole('button',{name:'Fechar',exact:true}).click();
  await context.setOffline(false);
  await expect(page.getByText('Tudo salvo ✓')).toBeVisible();
  expect((await db.rows()).map(r=>r.name)).toContain('Rascunho recuperado');
  await page.getByRole('button',{name:'Calendário',exact:true}).click();
  await expect(page.getByRole('region',{name:'Calendário mensal'})).toBeVisible();
  await context.close();
});

test('duas sessões, segunda consulta bloqueia horário ocupado e falha do banco aborta material',async({browser})=>{
  const db=database();
  const a=await browser.newContext();
  const b=await browser.newContext();
  await db.register();
  await db.connect(a);await db.connect(b);
  const first=await a.newPage(), second=await b.newPage();
  await login(first,db.account);await login(second,db.account);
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
  await db.fail(true);
  await first.getByRole('button',{name:'Copiar mensagem'}).click();
  await expect(first.getByText('Banco indisponível')).toBeVisible();
  expect(await first.evaluate(()=>window.copiedText)).toBeUndefined();
  await db.fail(false);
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

test('sem link ou com token inválido não há acesso e a revogação bloqueia uma sessão aberta',async({browser})=>{
  const db=database();
  await db.register();
  const context=await browser.newContext();
  const page=await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Link exclusivo'})).toBeVisible();
  await expect(page.getByLabel('Nome do atendimento')).toHaveCount(0);
  await expect(page.getByLabel('Link privado ou chave de acesso')).toBeVisible();
  await page.goto('/#acesso='+randomBytes(32).toString('hex'));
  await expect(page.getByRole('heading',{name:'Acesso restrito'})).toBeVisible();
  await login(page,db.account);
  await add(page,'Agenda sincronizada','08:45');
  const second=await browser.newContext();
  const other=await second.newPage();
  await login(other,db.account);
  await expect(other.getByLabel('Nome do atendimento')).toHaveValue('Agenda sincronizada');
  await db.revoke();
  await expect(page.getByRole('heading',{name:'Acesso restrito'})).toBeVisible();
  await expect(other.getByRole('heading',{name:'Acesso restrito'})).toBeVisible();
  await expect(page.getByLabel('Nome do atendimento')).toHaveCount(0);
  await context.close();
  await second.close();
});


test('mensagem compartilhada, lista de espera e meta mensal',async({browser})=>{
 const db=database();const context=await browser.newContext();await db.register();await db.connect(context);
 const page=await context.newPage();await login(page,db.account);
 await page.getByRole('button',{name:'Metas',exact:true}).click();
 await expect(page.getByText(/de R\$.*15\.000,00/)).toBeVisible();
 await page.evaluate(()=>{location.hash=new URLSearchParams({mensagem:'Nome: Cliente fictícia\nQuero extensão dia 22/12 às 14h30'}).toString();});
 await expect(page.getByLabel('Nome da cliente')).toHaveValue('Cliente fictícia');
 await expect(page.getByLabel('Procedimento')).toHaveValue('extensao');
 await expect(page.getByLabel('Horário preferido')).toHaveValue('14:30');
 await page.getByLabel('Valor previsto (R$)').fill('160');
 await page.getByRole('button',{name:'Salvar na lista de espera'}).click();
 await expect(page.locator('.wait-card .wait-status').filter({hasText:'Aguardando sinal'})).toBeVisible();
 await expect(page.locator('.business-grid strong').filter({hasText:'R$ 160,00'})).toBeVisible();
 await page.getByRole('button',{name:'Confirmar sinal'}).click();
 await expect(page.getByRole('button',{name:'Confirmar e enviar para agenda'})).toBeDisabled();
 await page.getByLabel('Data confirmada').fill('2099-12-22');
 await page.getByLabel('Duração em minutos').fill('60');
 await page.getByLabel('Confirmo que recebi o sinal').check();
 await page.getByRole('button',{name:'Confirmar e enviar para agenda'}).click();
 await expect(page.getByText('Sinal confirmado. Atendimento inserido na agenda.')).toBeVisible();
 await page.getByLabel('Filtrar').selectOption('confirmed');
 await expect(page.getByText('Enviado para agenda')).toBeVisible();
 expect((await db.rows()).filter(r=>r.name==='Cliente fictícia').length).toBe(1);
 await context.close();
});

test('iPhone estreito: calendário completo, formulário e estimativa por ticket editável',async({browser})=>{
 const db=database();const context=await browser.newContext({...devices['iPhone 13'],viewport:{width:320,height:667}});await db.register();
 const page=await context.newPage();await login(page,db.account);
 await add(page,'Cliente teste mobile','14:00');
 await page.getByRole('button',{name:'Calendário',exact:true}).click();
 await expect(page.getByRole('region',{name:'Calendário mensal'})).toBeVisible();
 expect(await page.locator('.calendar-grid').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy();
 expect(await page.locator('html').evaluate(el=>el.scrollWidth<=innerWidth)).toBeTruthy();
 await page.getByRole('button',{name:'Metas',exact:true}).click();
 await expect(page.locator('.goal-hero strong')).toContainText('160,00');
 await page.getByRole('button',{name:'Editar meta e ticket médio'}).click();
 await page.getByLabel('Ticket médio (R$)').fill('200');
 await page.getByRole('button',{name:'Salvar meta'}).click();
 await expect(page.locator('.goal-hero strong')).toContainText('200,00');
 await page.getByRole('button',{name:'Lista de espera',exact:true}).click();
 await page.getByRole('button',{name:'Nova cliente'}).click();
 expect(await page.locator('.business-form').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy();
 expect(await page.getByLabel('Valor previsto (R$)').inputValue()).toBe('200');
 await context.close();
});


test('desistência e exclusão retiram o potencial; confirmação não exige duração',async({browser})=>{
 const db=database();const context=await browser.newContext({...devices['iPhone 13']});await db.register();
 const page=await context.newPage();await login(page,db.account);
 await page.getByRole('button',{name:'Lista de espera',exact:true}).click();
 await page.getByRole('button',{name:'Nova cliente'}).click();
 await page.getByLabel('Nome da cliente').fill('Teste opcional');
 await page.getByLabel('Data preferida').fill('2099-12-22');
 await page.getByRole('button',{name:'Salvar na lista de espera'}).click();
 await expect(page.locator('.wait-card')).toHaveCount(1);
 await expect(page.locator('.business-grid strong').last()).toContainText('160,00');
 await page.getByRole('button',{name:'Editar',exact:true}).click();
 await page.getByLabel('Situação').selectOption('withdrawn');
 await page.getByRole('button',{name:'Salvar na lista de espera'}).click();
 await expect(page.locator('.wait-card')).toHaveCount(0);
 await expect(page.locator('.business-grid strong').last()).toContainText('0,00');
 await page.getByLabel('Filtrar').selectOption('all');
 await expect(page.locator('.wait-card .wait-status')).toContainText('Desistência');
 page.once('dialog',d=>d.accept());
 await page.getByRole('button',{name:'Excluir',exact:true}).click();
 await expect(page.locator('.wait-card')).toHaveCount(0);
 await page.getByRole('button',{name:'Nova cliente'}).click();
 await page.getByLabel('Nome da cliente').fill('Teste confirmação');
 await page.getByLabel('Data preferida').fill('2099-12-22');
 await page.getByLabel('Horário preferido').fill('14:00');
 await page.getByRole('button',{name:'Salvar na lista de espera'}).click();
 await page.getByRole('button',{name:'Confirmar sinal'}).click();
 await expect(page.getByLabel('Duração em minutos')).not.toHaveAttribute('required','');
 await page.getByLabel('Confirmo que recebi o sinal').check();
 await page.getByRole('button',{name:'Confirmar e enviar para agenda'}).click();
 await expect(page.getByText('Sinal confirmado. Atendimento inserido na agenda.')).toBeVisible();
 await expect(page.locator('.business-grid strong').last()).toContainText('0,00');
 await context.close();
});

test('links do Pages removem a origem do ChatGPT sem perder acesso nem pedido',async({page})=>{
  const db=database();
  await db.register();
  await page.goto('/agenda/?utm_source=chatgpt.com&via=dia#acesso='+db.account);
  await expect(page.getByRole('navigation',{name:'Áreas da agenda'})).toBeVisible();
  expect(new URL(page.url()).search).toBe('?via=dia');
  await page.route('**/rpc/gaby_online',route=>{
    const {op,token}=route.request().postDataJSON();
    if(token||op!=='catalog')return route.fulfill({status:403,json:{}});
    return route.fulfill({json:{name:'Rainhas Glow Up',services:[],open:false,days:60,color:'#ae4766'}});
  });
  await page.setViewportSize({width:375,height:812});
  await page.goto('/agendar/?utm_source=chatgpt.com');
  await expect(page.getByText('Pedidos online pausados.',{exact:false})).toBeVisible();
  expect(await page.locator('html').evaluate(el=>el.scrollWidth<=innerWidth)).toBe(true);
  expect(await page.locator('body').innerText()).not.toMatch(/Painel Gaby|Agenda Gaby|Acesso da Gaby/);
  const order=randomBytes(32).toString('hex');
  await page.goto('/agendar/?utm_source=chatgpt.com#pedido='+order);
  await expect(page).toHaveURL('http://localhost:4178/agendar/#pedido='+order);
});

test('navegador incorporado sem armazenamento persistente ou timeout nativo mantém acesso',async({page})=>{
  const db=database();
  await db.register();
  await page.addInitScript(()=>{
    Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Denied','SecurityError')}});
    Object.defineProperty(AbortSignal,'timeout',{value:undefined});
  });
  await login(page,db.account);
  await page.reload();
  await expect(page.getByRole('navigation',{name:'Áreas da agenda'})).toBeVisible();
});

test('uma alteração ilegível fica preservada sem bloquear a agenda',async({page})=>{
  const db=database();
  await db.register();
  await login(page,db.account);
  const key=await page.evaluate(()=>{
    const key=Object.keys(localStorage).find(k=>k.endsWith(':cache')).replace(/cache$/,'op:bad');
    localStorage.setItem(key,'{');
    return key;
  });
  await page.reload();
  await expect(page.getByRole('navigation',{name:'Áreas da agenda'})).toBeVisible();
  expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBe('{');
});

test('resposta vazia de gravação não descarta atendimento local',async({page})=>{
  const db=database();await db.register();await login(page,db.account);
  await page.route('**/rpc/gaby_link',route=>{
    const body=route.request().postDataJSON();
    return body.operation==='write'?route.fulfill({json:[]}):route.continue();
  });
  await page.getByRole('button',{name:'Novo horário'}).click();
  const row=page.locator('.appointment').filter({has:page.locator('input[placeholder="Nome do atendimento"][value=""]')});
  await row.getByLabel('Nome do atendimento').fill('Cliente pendente');
  await expect(page.getByText('Falha ao salvar ou sincronizar',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.includes(':op:')))).toBe(true);
  await page.unroute('**/rpc/gaby_link');
  await expect(page.getByText('Tudo salvo ✓')).toBeVisible({timeout:15000});
  expect((await db.rows()).some(r=>r.name==='Cliente pendente')).toBe(true);
});

test('armazenamento que falha durante o uso não derruba a agenda',async({page})=>{
  const db=database();await db.register();await login(page,db.account);
  await page.evaluate(()=>{
    const original=Object.keys;
    Object.keys=function(value){if(value===localStorage)throw new DOMException('Denied','SecurityError');return original(value);};
    window.restoreAgendaKeys=()=>{Object.keys=original;};
  });
  await expect(page.getByText('Armazenamento indisponível',{exact:true})).toBeVisible({timeout:12000});
  await expect(page.getByRole('navigation',{name:'Áreas da agenda'})).toBeVisible();
  await page.evaluate(()=>window.restoreAgendaKeys());
  await expect(page.getByText('Tudo salvo ✓')).toBeVisible({timeout:15000});
});

test('autoriza novo dispositivo colando link privado sem depender do fragmento',async({page})=>{
  const db=database();await db.register();
  await page.goto('/');
  const field=page.getByLabel('Link privado ou chave de acesso');
  await field.fill('https://kmimportsz.github.io/Agenda-Gaby/');
  await page.getByRole('button',{name:'Entrar na agenda'}).click();
  await expect(page.getByRole('alert')).toContainText('chave de 64 caracteres');
  await field.fill('https://kmimportsz.github.io/Agenda-Gaby/#acesso='+db.account);
  await page.getByRole('button',{name:'Entrar na agenda'}).click();
  await expect(page.getByRole('navigation',{name:'Áreas da agenda'})).toBeVisible();
  await expect(page.getByText('Tudo salvo ✓')).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  await page.reload();
  await expect(page.getByRole('navigation',{name:'Áreas da agenda'})).toBeVisible();
});
