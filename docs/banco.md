# Banco, backups e restauração

O esquema privado `agenda_gaby` organiza membros, agendamentos, regras, histórico, operações idempotentes e backups. Cada atendimento tem UUID permanente e versão. Uma função compara os campos alterados com a versão editada no dispositivo. Mudanças em campos independentes podem coexistir. Mudanças concorrentes no mesmo campo pedem revisão.

O SQL serializa gravações, fechamentos e validações de disponibilidade no banco. A importação usa uma chave de igualdade por data, horário e nome normalizado. Ela consulta os valores atuais durante a transação, preservando a situação e a data de conclusão dos registros existentes. O cliente consulta atualizações periodicamente enquanto a aplicação está aberta e ao retornar ao primeiro plano.

As tabelas têm RLS e não concedem leitura ou gravação às contas da aplicação. As funções internas com privilégios verificam o UUID autenticado e a permissão individual em todas as operações. `editor` não pode administrar períodos fechados ou bloqueados. O esquema privado deve ficar fora da lista de schemas expostos do Data API. Mantenha a chave de operação administrativa fora do frontend. Nenhuma senha ou credencial secreta é necessária para compilar o site.

## Backup automático

A segunda migração substitui a rotina de backup pela versão sem exclusão definitiva, grava um snapshot inicial e agenda `agenda-gaby-daily-backup` via `pg_cron` às 06:15 UTC (03:15 em Brasília). Confirme a execução e o horário no painel de Cron do Supabase. O snapshot inclui agendamentos, bloqueios, membros e histórico, e fica inacessível a contas do aplicativo. A lixeira permite recuperação pela interface durante os 30 primeiros dias; os dados permanecem no banco para recuperação administrativa. O backup automático fica no mesmo banco. Uma cópia externa protegida é necessária para recuperar após perda de todo o projeto.

Consulta administrativa:

```sql
select day, jsonb_array_length(payload->'rows') as total
from agenda_gaby.backups
order by day desc;
```

## Cópia externa

Use a string PostgreSQL administrativa do painel do Supabase no seu ambiente privado e o `pg_dump` compatível com a versão do servidor. Guarde o resultado criptografado em local privado. O repositório público e os artefatos de deploy recebem somente código.

```sh
pg_dump --dbname="$AGENDA_DB_URL" --schema=agenda_gaby --format=custom --file=agenda-gaby.dump
pg_restore --list agenda-gaby.dump
```

## Recuperação administrativa

1. Antes de qualquer ação destrutiva, faça e verifique uma cópia externa atual. Inspecione o backup desejado e faça um ensaio em banco isolado.
2. Para uma linha excluída acidentalmente, prefira a lixeira. Para uma alteração, prefira o histórico do atendimento.
3. Para preencher registros ausentes a partir de um backup diário, execute a função abaixo como administrador do banco. Ela restaura IDs ausentes que estavam ativos no backup, preservando as versões atuais dos registros presentes.

```sql
select agenda_gaby.restore_missing('<AAAA-MM-DD>'::date);
```

4. Para perda do banco inteiro, restaure primeiro os usuários e UUIDs correspondentes do Supabase Auth. Aplique as migrações para recriar as funções públicas e o agendamento. Restaure os dados do dump em um banco isolado com `pg_restore --data-only --single-transaction` e teste autenticação, contagens, regras, histórico e conflitos antes de considerar a troca do endpoint de produção. Esse procedimento depende da disponibilidade do dump externo e dos usuários correspondentes.
