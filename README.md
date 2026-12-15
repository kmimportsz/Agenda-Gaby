# Agenda Gaby

Nesta branch, consulte o [guia do Agendamento Gaby e do painel](docs/agendamento.md) e o [relatório de homologação](docs/homologacao.md). O catálogo de teste é isolado da Agenda em produção.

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

## Banco e acesso pelo link

Abra o endereço exclusivo que contém `#acesso=...`. A agenda valida o token no Supabase e abre sem formulário. O navegador retira o fragmento da barra de endereços após lê-lo e mantém o acesso neste dispositivo depois da validação. Em outro dispositivo, abra o mesmo link exclusivo. Use **Sair** para limpar o acesso e a cópia local deste navegador depois de sincronizar.

O projeto **KmIA** usa o esquema privado `agenda_gaby`. A API exige o token para cada operação e mantém as tabelas protegidas por RLS e permissões SQL. O repositório contém a chave publicável do Data API. Em um ambiente de teste, defina `VITE_SUPABASE_URL` e `VITE_SUPABASE_KEY`.

Aplique as migrações em ordem e siga o [procedimento para emitir, revogar ou trocar um link](docs/banco.md#links-privados). Mantenha o link completo em local privado, pois ele concede a permissão correspondente a quem o abre.

## Publicação no GitHub Pages

1. No repositório, abra [Settings → Pages](https://github.com/kmimportsz/Agenda-Gaby/settings/pages).
2. Em **Build and deployment → Source**, selecione **GitHub Actions**.
3. Em [Actions → Agenda Gaby](https://github.com/kmimportsz/Agenda-Gaby/actions/workflows/pages.yml), selecione **Run workflow → main → Run workflow**. O job de publicação informa a URL após passar nos testes.
4. Abra a URL base em uma janela privada e confirme que a agenda só abre ao usar um link exclusivo válido.

Para publicar atualizações, mantenha as migrações compatíveis com o frontend anterior, teste em banco isolado, aplique a migração aditiva e publique o commit em `main`. A interface usa caminhos relativos para funcionar sob `/Agenda-Gaby/`. Se a política da conta realmente impedir o Pages, o mesmo `dist/` é compatível com Cloudflare Pages com comando `npm run build` e diretório de saída `dist`.

## Uso no iPhone

Abra o link exclusivo no Safari e toque em **Compartilhar → Adicionar à Tela de Início → Adicionar**. Se o iPhone abrir a PWA com armazenamento separado, abra o link exclusivo nesse contexto para autorizar o acesso. Após o primeiro carregamento conectado, a PWA pode abrir a agenda da sessão armazenada e preservar edições pendentes. A divulgação de disponibilidade exige conexão e sincronização.

## Operação e recuperação

- **Lixeira:** abra **Mais ações → Lixeira → Recuperar** em até 30 dias. Após esse prazo o frontend retira o registro da lista recuperável.
- **Versão anterior:** abra as opções do atendimento, selecione **Ver histórico** e escolha a versão. A restauração passa pelos controles de concorrência e fechamento.
- **Conflitos:** escolha manter o banco ou reaplicar sua mudança após revisar a alteração. O app nunca confirma “Tudo salvo” enquanto houver mudanças pendentes.
- **Divulgação:** a agenda verifica o banco ao selecionar e imediatamente antes de publicar. A duração estimada vale para possíveis sobreposições. A mensagem informa que os horários ficam sujeitos à disponibilidade na confirmação, pois publicar não faz reserva.

Veja [Banco, backups e restauração](docs/banco.md) e [Relatório de validação](docs/testes.md).
