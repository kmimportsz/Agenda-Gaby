# Banco, backups e restauração

O esquema privado `agenda_gaby` organiza membros, agendamentos, regras, histórico, operações idempotentes e backups. Cada atendimento tem UUID permanente e versão. Uma função compara os campos alterados com a versão editada no dispositivo. Mudanças em campos independentes podem coexistir. Mudanças concorrentes no mesmo campo pedem revisão.

O SQL serializa gravações, fechamentos e validações de disponibilidade no banco. A importação usa uma chave de igualdade por data, horário e nome normalizado. Ela consulta os valores atuais durante a transação, preservando a situação e a data de conclusão dos registros existentes. O cliente consulta atualizações periodicamente enquanto a aplicação está aberta e ao retornar ao primeiro plano.

As tabelas têm RLS e não concedem leitura ou gravação direta ao navegador. A API `public.gaby_link` verifica o hash do token, validade e revogação antes de executar as operações. O UUID do link identifica as alterações no histórico e suporta a reexecução idempotente dos pedidos. `editor` não pode administrar períodos fechados ou bloqueados. O esquema privado deve ficar fora da lista de schemas expostos do Data API. Mantenha a chave de operação administrativa fora do frontend. Nenhuma senha ou credencial secreta é necessária para compilar o site.

## Links privados

1. Em um terminal privado, gere 32 bytes aleatórios e calcule seu hash SHA-256. Use o token hexadecimal de 64 caracteres no fragmento `#acesso=TOKEN`. Registre somente o hash hexadecimal abaixo. O hash é calculado sobre os bytes do token, após decodificar o hexadecimal.
2. Use `admin` para o link da proprietária ou `editor` para um link que pode editar a agenda sem alterar bloqueios. Defina `expires_at` se precisar limitar a validade. Guarde o UUID retornado para identificar o link em uma revogação.

```sql
insert into agenda_gaby.access_links(token_hash,role)
values (decode('<HASH HEXADECIMAL>','hex'),'admin')
returning id;
```

Para revogar um link, use o UUID retornado na emissão. A API recusa a próxima chamada com esse token. Um dispositivo offline pode manter a cópia local que já recebeu até reconectar. Antes de trocar um link, sincronize os dispositivos e resolva edições pendentes no link antigo.

```sql
update agenda_gaby.access_links set revoked_at=now()
where id='<UUID DO LINK>'::uuid and revoked_at is null;
```

Entregue o link por canal privado. Mantenha o token fora de commits, logs e arquivos públicos. Após restaurar dados de um ambiente antigo, emita um link novo se o cadastro de links precisar ser recriado.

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

4. Para perda do banco inteiro, restaure primeiro os usuários e UUIDs correspondentes do Supabase Auth. Aplique as migrações para recriar as funções públicas, o esquema de links privados e o agendamento. Restaure os dados do dump em um banco isolado com `pg_restore --data-only --single-transaction` e teste autenticação, contagens, regras, histórico e conflitos antes de considerar a troca do endpoint de produção. Esse procedimento depende da disponibilidade do dump externo e dos usuários correspondentes.
