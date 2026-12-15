# Agendamento Gaby · Guia de uso e operação

A [homologação no GitHub Pages](https://kmimportsz.github.io/Agenda-Gaby/homologacao/) tem dados próprios. Os seis procedimentos, preços e imagens são exemplos para aprovação. As imagens foram geradas para o projeto. O envio começa desligado. Use dados fictícios, inclusive para Pix. A [Agenda atual](https://kmimportsz.github.io/Agenda-Gaby/) continua em produção sem esta atualização.

## Primeiro acesso da Gaby

1. Abra o primeiro acesso privado recebido na conversa e guarde os dois links personalizados. Use-os no mesmo navegador que pretende usar no dia a dia. Não use o acesso de produção aqui. O fragmento de acesso é retirado do endereço e guardado pelo navegador após validação. Não compartilhe o link. Uma janela privada ou outro dispositivo exige o link novamente.
2. No [Painel Gaby](https://kmimportsz.github.io/Agenda-Gaby/homologacao/painel/), toque em **Procedimentos** e abra cada cartão. Cadastre os preços e durações reais antes de qualquer abertura ao público. Um adicional é outro serviço do catálogo. Marque **Apenas como adicional** para escondê-lo da vitrine e selecione-o nos serviços compatíveis. Para retirar um item sem apagá-lo, desmarque **Ativo**.
3. Em **Meu estúdio**, personalize nome, especialidade, cores, apresentação, endereço, capa e perfil. A opção **Original** baixa o arquivo enviado. Confira o contraste na prévia. Escolha imagens autorizadas em JPG, PNG ou WebP de até 12 MB. A leitura de HEIC depende do navegador. Fotos grandes que excedam o limite da versão otimizada precisam ser reenviadas em tamanho compatível.
4. Em **Horários**, ajuste cada dia, as pausas, o período de férias e a antecedência. O padrão inicial é das 08h às 22h todos os dias. O site oferece somente inícios em hora cheia que caibam no expediente. Abrindo às 08h35, a primeira opção possível é 09h. Uma duração de duas horas permite o último início às 20h. Na Agenda os minutos continuam editáveis. A pausa entre clientes vem em 15 minutos e aceita zero. Para repetir o almoço, informe as duas datas e o período de almoço. Folgas semanais ficam na opção de cada dia. O fechamento feito na Agenda continua valendo. **Encaixe** grava imediatamente e exige autorização explícita de Gaby.
5. Ajuste o tempo estimado para horários antigos. Esses registros não têm duração individual. O valor inicial de 90 minutos evita oferecer janelas pequenas antes de Gaby conferir a rotina. Os pedidos online guardam a duração dos itens na data do pedido.
6. Em **Políticas e Pix**, informe orientações, mensagem complementar e chave. O sinal é definido em reais em cada serviço. Zero desliga a cobrança. O preço promocional substitui o cheio. Não há cobrança automática. Procedimentos sob consulta ficam sem sinal próprio.
7. **Prévia** mostra o rascunho sem permitir envio. A disponibilidade ainda consulta os horários e procedimentos publicados. Para validar um serviço novo, publique primeiro com a chave de agendamento desligada. Rascunhos ainda não publicados ficam na tela até sair dela. Fotos enviadas são preservadas mesmo quando substituídas.
8. **Publicar** grava somente no ambiente aberto. Mantenha o agendamento desligado até a aprovação. Para ensaiar a fila, Gaby pode autorizar a abertura temporária na homologação e desativá-la depois. O catálogo de teste não é copiado para produção.

## Atendimento

- A cliente escolhe um procedimento e os adicionais, vê somente horários livres e envia nome e WhatsApp com DDD. Para terceiros, informa quem receberá o atendimento. O mesmo telefone pode ser usado várias vezes. A lista de espera aceita interesse em um dia sem reservar horário.
- Na tela do pedido, a cliente copia o link individual e, se houver sinal, a chave Pix. Ela envia uma foto do comprovante. O link privado permite consultar a situação, pedir mudança de horário ou cancelar antes do atendimento. **Meus agendamentos** usa links deste navegador ou um link colado. Um número de telefone sozinho não abre pedidos.
- Na [Agenda de homologação](https://kmimportsz.github.io/Agenda-Gaby/homologacao/agenda/), abra **Solicitações**. Confira o crédito bancário antes de marcar o Pix como recebido. Aprovar registra o horário e o valor uma vez. Recusar ou deixar expirar libera o horário. Cancelamentos e comprovantes aparecem na central. Verifique manualmente a devolução de valores em pedidos encerrados. Não há estorno automático.
- Na remarcação, o horário anterior continua confirmado enquanto o novo aguarda decisão. Em **Lista de espera**, Gaby pode negociar outra vaga. Em **Metas**, confira valores previstos, sinais e recebimentos. Ao atualizar o valor recebido, informe o total já pago, incluindo o sinal.
- Abra os detalhes de um atendimento e toque em **Confirmar presença pelo WhatsApp**. O aplicativo abre o texto para revisão e envio manual. Um registro antigo sem telefone abre o seletor do WhatsApp. Uma confirmação de pedido online pode incluir endereço, cuidados e texto personalizado.

## Ambientes e segurança

O projeto React/Vite mantém as rotas relativas do GitHub Pages. O build normal abre a Agenda em `./`, o painel em `?painel` e o agendamento em `?agendar`. A homologação fica em `homologacao/`, com diretórios independentes `painel/` e `agenda/`. A vitrine é pública, sem links para administração. Os registros e configurações ficam protegidos. A homologação usa a mesma instância KmIA em um esquema isolado `agenda_gaby_hml`, RPCs `gaby_hml_*`, tarefas, trava e links de acesso próprios. A versão normal usa `agenda_gaby`. Não exponha nenhum dos esquemas privados no Data API.

O backend valida links pelo hash de 32 bytes aleatórios. Só a função de administração admite link com papel admin válido. Para renovar ou revogar um link siga [Banco e acesso](banco.md), usando somente o esquema do ambiente escolhido. O link inicial da homologação vence em 13/01/2027 às 17h20 de Brasília. Os endereços públicos de painel e agenda não concedem acesso por si só. Limpe os dados de sites ao emprestar o aparelho.

A configuração publicada tem revisão para evitar que dois celulares sobrescrevam edições. A API calcula preços, promoções, compatibilidade, sinal e duração. Toda escrita passa pela trava transacional da agenda. A fila nasce em `online`. Na aprovação, o identificador também identifica o único registro oficial em `rows` e o lançamento de `appointment_finance`. A lista de espera usa a tabela antiga. Alterações na Agenda atualizam pedidos pelo gatilho de sincronização. O navegador consulta as mudanças periodicamente e valida a disponibilidade de novo ao enviar. Limites de frequência, campo invisível, chave idempotente e desafio computacional reduzem automação. Não eliminam ataques distribuídos. O limite de origem depende do cabeçalho de IP fornecido pelo gateway.

## Teste e publicação

Use Node 24 e PostgreSQL 17. Para as suítes novas use uma instância descartável local com usuário postgres, porta 55432 e socket Unix em `GABY_SOCKET`. O valor padrão do socket no Cloud é `/workspace/work`. As suítes criam bancos com prefixo trial. Descarte o ambiente de teste ao concluir. Nunca indique uma instância com dados reais.

```sh
npm ci
npm test
npm run verify:online
bash staging/browser.sh
WEBKIT=true bash staging/browser.sh
npm run test:e2e
npm run build:hml
```

O teste móvel Chromium usa /usr/bin/chromium e o WebKit usa Playwright. `npm run build:stage` cria a variante para o servidor PostgreSQL local, com transporte HTTP limitado às três RPCs. `staging/hml.mjs` produz SQL para uma homologação vazia a partir das migrações e de HML_TOKEN_HASH, somente o hash hexadecimal. A instalação recusa sobrepor um ambiente existente.

### Promoção futura

1. Antes de alterar a produção, faça um dump externo protegido e ensaie a restauração completa em instância separada conforme [banco.md](banco.md). Verifique também as definições públicas das RPCs via migrações, as tarefas do Cron e a integridade dos arquivos.
2. Aplique nesta ordem as três migrações novas `20261214200319_online_agenda.sql`, `20261215013101_horarios_inteiros.sql` e `20261215013418_push_queue.sql` após confirmar a compatibilidade. Publique a função gaby-push no Supabase com o marcador hml desligado e a verificação de autorização pelo ticket da função. A aplicação dessas migrações não importa a homologação. O catálogo começa vazio e a opção online vem desligada. Confira o acesso privado, a fila existente, os bloqueios e o backup diário. Aguarde a sincronização de celulares usados offline antes da troca.
3. O fluxo do GitHub Pages já publica a main. Integre a branch somente durante a promoção autorizada. O commit cfa2c90 da main contém apenas public/homologacao. Preserve esse diretório se for manter os testes. Para atualizar apenas a homologação, copie a saída de npm run build:hml para esse diretório em uma cópia limpa da main. Compare os hashes de todos os arquivos originais antes e depois do deploy. O build normal é `npm run build`. Não defina VITE_STAGE em produção. Não inclua credenciais de servidor, tokens de acesso ou dumps no repositório. O plano de reversão começa pela desativação do agendamento e pelo retorno ao frontend anterior, preservando as tabelas e conciliando qualquer pedido pendente.
4. Depois da revisão de Gaby, divulgue apenas a rota pública `?agendar`.

### Notificações push opcionais

A central funciona sem push. Na homologação, a função Supabase Edge `gaby-push-hml` está publicada. A assinatura usa a chave privada VAPID gerada no servidor e guardada numa tabela sem acesso direto para o navegador. O cliente obtém somente a chave pública. O envio aceita um ticket de uso único associado a um evento real e válido por cinco minutos. Não envie chaves privadas ao GitHub ou ao Vite.

No iOS 16.4 ou posterior, use o Safari para adicionar a Agenda à Tela de Início. Abra pelo ícone e autorize o link privado nesse contexto. Em Solicitações, toque em Ativar notificações e permita o envio. Teste com um pedido autorizado em ambiente isolado. O aviso não contém dados pessoais. A entrega real depende do dispositivo, da permissão, do navegador e da conectividade. Se a aba for fechada antes da chamada de entrega, consulte a central. O evento permanece no banco.

A função usa `SUPABASE_DB_URL` e `SUPABASE_URL` no servidor. No deploy de homologação, o código implantado usa `const hml=true`. A fonte em `supabase/functions/gaby-push/index.ts` usa false por padrão para a futura versão definitiva. O endpoint oferece uma leitura pública da chave de assinatura e valida o ticket no POST, por isso a autenticação JWT obrigatória do gateway fica desligada para esta função. O processo Node opcional em scripts/push.mjs só deve ser usado com as mesmas chaves e sem outro consumidor concorrente.

### Backup e restauração

A rotina diária da Agenda conserva a cópia antiga e grava em paralelo `online_archive` com checksum SHA-256, configurações, eventos e solicitações, inclusive seus comprovantes. Fotos ficam em `photo_archive` por identificador imutável, com original e versão de exibição. O arquivo inicial e o backup diário ficam no mesmo projeto. Monitore o espaço de banco, em especial com comprovantes, e mantenha cópia externa criptografada.

Em uma instância isolada, após restaurar o dump e validar a data, confira a integridade e faça o ensaio a seguir. Use o sufixo _hml em todas as referências para uma cópia de homologação.

```sql
select day, checksum=sha256(convert_to(payload::text,'UTF8')) as valido
from agenda_gaby.online_archive order by day desc;
begin;
select agenda_gaby.restore_missing('<AAAA-MM-DD>'::date);
select agenda_gaby.restore_online('<AAAA-MM-DD>'::date,true);
-- Compare as contagens e confira os vínculos com rows e appointment_finance.
rollback;
```

A recuperação seletiva insere IDs ausentes. O argumento true restaura a configuração com agendamento pausado. Faça a recuperação de linhas financeiras e de regras pelo dump antes de liberar uma restauração integral. Reconcilie horários, revogue links antigos quando necessário e recadastre dispositivos de push. Só efetive a restauração após verificar o ensaio e preservar a versão anterior.
