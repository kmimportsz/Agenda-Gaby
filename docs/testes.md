# Relatório de validação

A validação usou um PostgreSQL 17 isolado, Chromium e WebKit com API simulada nos testes do frontend e um teste de acesso anônimo no KmIA. A amostra privada foi lida diretamente do anexo em ambiente isolado, sem copiar nomes para o código, o banco KmIA ou os logs.

| Validação | Resultado observado |
| --- | --- |
| Amostra privada, dezembro de 2026 | **39 registros em 10 dias**. Contagem por dia 10, 11, 17, 19, 20, 21, 22, 23, 24 e 29: 4, 2, 1, 3, 5, 6, 7, 7, 2 e 2. Todos os nomes e horários comparados com a entrada. |
| Importação desorganizada | **12 registros em 6 dias**, dois em cada data. Horários, ordem e nomes conferidos. Três reimportações sem duplicatas e uma reimportação após concluir, preservando situação e timestamp. |
| Volume | 1.000 registros fictícios interpretados e 1.000 persistidos em PostgreSQL isolado, com checagens em 25 datas. |
| Interpretador | Cabeçalhos, meses e anos diferentes, nomes compostos, acentos, WhatsApp, horários de madrugada, horários coincidentes, horários próximos e linhas incompletas. |
| Agenda, calendário e relatórios | Criação e edição, totais no calendário, busca, conclusão e reversão, cancelamento, remarcação, intervalos diário, semanal e mensal, histórico e lixeira. |
| Segurança | Anônimo sem execução de RPC, conta externa sem acesso, leitura direta de tabelas negada, editor sem autorização para bloqueios, proteção contra sobrescrita de um campo e combinação de alterações independentes. O endpoint de produção respondeu HTTP 401 à consulta anônima. |
| Disponibilidade | Três corridas em conexões independentes de banco. Na interface, duas sessões independentes reproduziram a inclusão feita após a prévia e confirmaram que o botão de cópia aborta e remove o horário ocupado. Consulta ao banco indisponível também abortou a operação. |
| Regras de horário | Sobreposições com duração, margem, horários intermediários e de madrugada, bloqueio, fechamento, reabertura e liberação após cancelamento. |
| Offline | O navegador simulou a queda da conexão durante uma edição, recarregou a aplicação via service worker, recuperou a fila e confirmou a gravação após reconectar. |
| Arquivos | PDF gerado e conteúdo conferido, arquivo Excel aberto como OOXML e conteúdos conferidos, PNG validado com 1080 × 1920 pixels. |
| Backup | Geração de backup e recuperação não destrutiva de um registro ausente no PostgreSQL isolado. Segunda recuperação preservou a linha. Um registro na lixeira há mais de 30 dias deixou de aparecer na interface e permaneceu no banco. |
| Interface | Os três testes de navegador passaram em Chromium e WebKit. A viewport do iPhone foi emulada e verificada quanto à largura, manifesto, navegação e redução de movimento. |

As correções encontradas em teste incluíram a recuperação do contexto após uma data inválida, a leitura offline de assets precacheados e a substituição da dependência de gravação de Excel.

A execução em dispositivo físico continua pendente para Safari do iPhone, instalação pelo menu Compartilhar e abertura do aplicativo WhatsApp. Os testes de concorrência exercitam PostgreSQL com dois usuários fictícios e Chromium e WebKit com API simulada. O projeto KmIA contém apenas a estrutura de produção e o backup inicial, sem agendamentos de teste. A primeira execução automática diária deve ser confirmada após o horário agendado.


## Acesso por link exclusivo

A suíte PostgreSQL verifica bloqueio sem token, com token inválido, expirado ou revogado, acesso direto negado às tabelas de dados e credenciais, permissões de administração, gravação, histórico, disponibilidade e consulta por um segundo link. A suíte de navegador verifica abertura sem formulário, remoção do token da barra de endereços, persistência após recarga, recuperação offline, sincronização entre duas sessões e revogação durante o uso. As suítes usam dados fictícios em ambientes isolados.
