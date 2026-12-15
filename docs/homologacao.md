# Relatório de homologação · 14/12/2026

[Aplicação privada](https://agendamento-gaby-hml.inventivetoucan16.chatgpt.site/) · [Guia da Gaby e restauração](agendamento.md)

A versão publicada é privada para a conta proprietária do Site. O esquema isolado utiliza o Supabase KmIA. O GitHub Pages e o esquema de produção agenda_gaby continuam com a versão anterior. Nenhum serviço pago foi contratado.

## Origem e preservação

A revisão partiu do commit 865fa67ac2303c29b7bb5c83fa50a408173d09b1. Foram lidos o código do React/Vite, o armazenamento local e sua fila de sincronização, as seis migrações anteriores, as regras de acesso, a rotina de publicação e a documentação operacional. O banco real tinha dez tabelas privadas protegidas por RLS. As definições locais de funções de snapshot, links, regras, financeiro e backup foram comparadas às do projeto. A apresentação pública do DottoVip serviu de referência funcional. O material visual de teste é original.

A verificação do backup diário de 14/12 foi feita por consulta de leitura. As 53 entradas do conjunto de horários puderam ser convertidas novamente ao tipo da tabela, sem gravação. O SHA-256 do conteúdo JSONB na instância era `6e008873e0fd464ce00b3b39599859bed8aa54ae6a68ff9f473e4e99445ac2c5`. Uma tentativa de cópia integral adicional no mesmo projeto foi recusada pela revisão automática por envolver dados privados. Nenhuma cópia de produção foi levada à homologação. Essa leitura não equivale à restauração de um dump externo completo.

## Resultados observados

| Verificação | Evidência e resultado |
|---|---|
| Domínio da Agenda | 5 de 5 testes passaram com npm test. |
| Regressão da Agenda | 7 de 7 testes Playwright passaram no Chromium com o backend simulado da suíte anterior. Incluem calendário, relatórios, fila offline, sessão revogada, espera, metas e largura de 320 px. |
| Migrações | As sete migrações foram aplicadas em PostgreSQL 17.11 descartável, retirando o trecho de pg_cron ausente nesse servidor. As três suítes SQL anteriores de link, negócio e lista de espera passaram após a atualização. |
| Concorrência | Duas conexões solicitaram a mesma vaga simultaneamente. Uma obteve a reserva. A outra foi recusada. Repetir a primeira chave não duplicou a reserva. Uma gravação manual em intervalo ocupado também foi recusada. |
| Agenda e disponibilidade | Testados adicionais compatíveis e incompatíveis, soma de tempo e preço, promoção, intervalo padrão e zero, bloqueio configurado, período máximo e passado, decisão após novo bloqueio, encaixe autorizado, recusa, expiração e cancelamento. Mudanças manuais de dia ou hora e situação se refletem no pedido. |
| Remarcação | Rejeitar manteve o horário original. Aprovar moveu o mesmo atendimento. O catálogo alterado não modificou preço nem duração do pedido anterior. |
| Privacidade e Pix | Link incorreto e papel editor não abriram a administração. O retorno de situação não incluiu telefone nem arquivo do comprovante. O banco recusou aprovação sem conferência de sinal. Sinal conferido entrou no financeiro. Houve teste de limite de frequência e de desafio inválido. Nenhum dinheiro foi transferido. |
| Recuperação controlada | Em base descartável, foram removidos uma solicitação expirada e um arquivo, e a configuração foi alterada. A restauração recuperou o registro e arquivo, com configuração em pausa. |
| Interface móvel | Chromium e WebKit em duas sessões de 390 × 844. Testados upload, recuperação byte a byte do original, prévia, publicação no banco descartável, filtro, adicional, terceiro, solicitação, aprovação e cancelamento. Capturas adicionais em 320 e 1366 px. |
| API da homologação | O PostgREST remoto respondeu 200 ao catálogo, ao painel autenticado, à Agenda e à lista de espera. O painel e o comprovante sem link retornaram 401. Nenhuma das 18 tabelas permite SELECT direto como anon ou authenticated. Foram verificadas duas tarefas de Cron ativas e a integridade do primeiro arquivo de configuração. |
| Publicação | O serviço de hospedagem retornou sucesso para o site privado. O mesmo build foi exercitado no Chromium local contra as RPCs da homologação, via transporte HTTPS do Node pelo proxy do ambiente, após erro de certificado no Chromium. Acesso ao catálogo, consulta de horários, link privado, painel em pausa e central vazia conferidos. |
| Push | O autoteste local de Web Push gerou assinatura e carga criptografada sem enviar notificações. |

## Limites

- O teste móvel usou motores de navegador, sem um iPhone físico. Faltam verificação no Safari real, instalação pela Tela de Início, consentimento e recebimento efetivo de push. As chaves VAPID e o processo remetente não foram ativados.
- A publicação privada foi confirmada pelo provedor. A abertura interativa pelo proprietário na URL final e a passagem pela autenticação do Site dependem da conta dele.
- Os exercícios de gravação e concorrência ocorreram em PostgreSQL isolado. No ambiente Supabase de homologação as reservas permaneceram pausadas. Nenhum lançamento real foi aprovado ou cancelado.
- Não foi feita restauração integral de produção, teste de carga prolongado, auditoria independente, envio de WhatsApp ou conferência bancária real. A validação não cobre todas as combinações possíveis das telas e regras.
- Os exemplos de cílios e sobrancelhas, horários, valores e textos aguardam aprovação. A configuração em homologação não migra automaticamente para produção.

Os comandos de reprodução e os procedimentos para uma eventual promoção estão no [guia de operação](agendamento.md).
