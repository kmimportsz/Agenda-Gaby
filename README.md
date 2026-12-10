# Agenda Gaby

Agenda privada de atendimentos de estética, feita para abrir no dia atual, editar diretamente e salvar automaticamente. Interface em português do Brasil, adaptada ao iPhone. [Abrir Agenda Gaby](https://kmimportsz.github.io/Agenda-Gaby/).

- Agenda diária e calendário mensal com totais, pendências e conclusões.
- Colagem de texto com prévia editável, alertas de horários, revisão de linhas ambíguas e importação idempotente.
- Edição, remarcação, duplicação, conclusão com horário registrado, cancelamento, histórico e lixeira.
- Fechamentos por período, PDF A4, planilha Excel e envio da agenda para contatos autorizados.
- Disponibilidade selecionada manualmente, validada no banco na seleção e novamente antes da geração, com WhatsApp, cópia e imagem para Stories.
- Bloqueios de horários e fechamento de períodos com permissão de administrador.
- Fila persistente no dispositivo, sincronização automática, proteção contra edições desatualizadas e instalação como PWA.

## Desenvolvimento

Requisitos: Node.js 24, npm e Docker para a suíte de PostgreSQL.

```sh
npm ci
npm run dev
npm test
bash tests/postgres.sh
npx playwright install chromium
npm run test:e2e
npm run build
```

Os testes funcionais apontam para uma API simulada em um servidor local e usam somente dados fictícios. A suíte SQL cria e descarta um PostgreSQL isolado. Para testes manuais integrados, aponte as variáveis do `.env.local` para um projeto de teste. A configuração padrão usa o KmIA. Nunca cadastre dados de teste no banco de produção.

## Banco e acesso

A infraestrutura usa Supabase Auth e PostgreSQL no projeto **KmIA**. As tabelas ficam no esquema `agenda_gaby`. O navegador faz chamadas autenticadas às funções `public.gaby_*`. O acesso a cada função depende da lista privada de membros. O arquivo `src/backend-config.js` contém somente a URL e a chave publicável do Data API. Em outro ambiente, defina `VITE_SUPABASE_URL` e `VITE_SUPABASE_KEY`. Chaves secretas, senhas e conexões administrativas ficam no ambiente seguro.

1. Aplique as migrações de `supabase/migrations` em ordem. O backup automático requer `pg_cron`.
2. No painel **Authentication → Users**, identifique uma conta autorizada ou crie uma conta individual com senha forte e confirmação administrativa. Para login por nome de usuário, cadastre o identificador interno no formato `usuario@agenda-gaby.example` e informe apenas `usuario` à pessoa. Contas existentes com e-mail também podem entrar com o identificador completo.
3. Conceda acesso com o UUID da conta. Use `admin` para quem administra bloqueios e `editor` para as demais pessoas autorizadas.

```sql
insert into agenda_gaby.members (user_id, role)
values ('<UUID da conta no Supabase Auth>'::uuid, 'admin');
```

O app não oferece cadastro público. Uma sessão válida de outro produto no KmIA continua sem acesso até receber permissão explícita. Revogue o acesso removendo a linha correspondente de `agenda_gaby.members` e encerre a sessão nos dispositivos sob seu controle. No mesmo dispositivo, saia pelo menu da agenda para limpar a cópia local após sincronizar.

## Publicação no GitHub Pages

1. No repositório, abra [Settings → Pages](https://github.com/kmimportsz/Agenda-Gaby/settings/pages).
2. Em **Build and deployment → Source**, selecione **GitHub Actions**.
3. Em [Actions → Agenda Gaby](https://github.com/kmimportsz/Agenda-Gaby/actions/workflows/pages.yml), selecione **Run workflow → main → Run workflow**. O job de publicação informa a URL após passar nos testes.
4. Abra a URL em uma janela privada e confirme que a tela pede autenticação. Entre com uma conta autorizada para confirmar a conexão ao banco.

Para publicar atualizações, mantenha as migrações compatíveis com o frontend anterior, teste em banco isolado, aplique a migração aditiva e publique o commit em `main`. A interface usa caminhos relativos para funcionar sob `/Agenda-Gaby/`. Se a política da conta realmente impedir o Pages, o mesmo `dist/` é compatível com Cloudflare Pages com comando `npm run build` e diretório de saída `dist`.

## Uso no iPhone

Abra a URL publicada no Safari, toque em **Compartilhar → Adicionar à Tela de Início → Adicionar**. Abra o ícone e entre com sua conta. Após o primeiro carregamento conectado, a PWA pode abrir a agenda da sessão armazenada e preservar edições pendentes. A divulgação de disponibilidade exige conexão e sincronização.

## Operação e recuperação

- **Lixeira:** abra **Mais ações → Lixeira → Recuperar** em até 30 dias. Após esse prazo o frontend retira o registro da lista recuperável.
- **Versão anterior:** abra as opções do atendimento, selecione **Ver histórico** e escolha a versão. A restauração passa pelos controles de concorrência e fechamento.
- **Conflitos:** escolha manter o banco ou reaplicar sua mudança após revisar a alteração. O app nunca confirma “Tudo salvo” enquanto houver mudanças pendentes.
- **Divulgação:** a agenda verifica o banco ao selecionar e imediatamente antes de publicar. A duração estimada vale para possíveis sobreposições. A mensagem informa que os horários ficam sujeitos à disponibilidade na confirmação, pois publicar não faz reserva.

Veja [Banco, backups e restauração](docs/banco.md) e [Relatório de validação](docs/testes.md).
