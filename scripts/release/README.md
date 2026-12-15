# Integração ao banco oficial

O banco oficial precisa das seis migrações anteriores ao módulo online. O esquema de homologação permanece separado. Não importar seus dados.

1. Antes de integrar, executar uma única vez backup.sql no projeto oficial com Vault e pgcrypto. O esquema protegido guarda o conteúdo das tabelas, sequências, funções e agendamentos do cron. A chave fica no Vault do mesmo projeto. A cópia não cobre a perda do projeto inteiro.
2. Executar validate.sql como proprietário. A verificação recusa uma linha anterior ausente ou alterada. Se houver uma edição legítima posterior, conferir a diferença e criar outro ponto protegido com identificadores distintos antes de avançar. Nunca sobrescrever registros recentes.
3. Gerar a transação com `node scripts/release/integrate.mjs`. Aplicar uma vez, com parada em erro. Ela verifica a cópia antes e depois das três migrações, mantém o catálogo vazio e os pedidos pausados. Não repetir se agenda_gaby.studio já existir.
4. Conferir public.gaby_online('catalog'), recusa de admin.desk anônimo, RLS, rotinas diárias e integridade. Para o painel usar o link privado já autorizado como admin, mantendo o fragmento de acesso ao trocar a rota para painel/. O link funciona como chave pessoal. Revogar se for divulgado. Nunca incluí-lo no repositório.
5. Para ensaiar restauração usar somente o banco trial criado por npm run verify:online. Com clientes PostgreSQL 17 e age no PATH, definir GABY_SOCKET para o diretório local e executar `bash staging/recovery.sh trialNUMERO`. O ensaio usa chave efêmera e restaura em outro banco do ambiente descartável.

As páginas ficam na raiz (Agenda), em painel/ e em agendar/. O catálogo fica fechado se a função ainda não estiver disponível. Isso não comprova integração. Homologação usa outra compilação e outras funções.
